import http from 'node:http';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { existsSync, rmSync } from 'node:fs';
import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import { calligramHome, workerJsonPath, workerLockPath } from './paths.mjs';
import { ensurePrivateRoot, readJsonFile, writeJsonAtomic } from './fsutil.mjs';
import { withLock } from './lock.mjs';
import { ensureToken } from './token.mjs';
import { createServer, listenLocal } from './server.mjs';
import { logEvent } from './log.mjs';
import { TICK_MS } from './summarizer.mjs';

export const DEFAULT_PORT = 47615;

const WORKER = fileURLToPath(new URL('../scripts/worker.mjs', import.meta.url));

// cwd is the user's home folder: never the caller's project (a worker that lives until shutdown would lock it on Windows) and never the data home (users may delete ~/.calligram by hand).
export function spawnDetachedWorker({ env, homedir = os.homedir, spawnFn = spawn }) {
  const child = spawnFn(process.execPath, [WORKER], { detached: true, stdio: 'ignore', windowsHide: true, env, cwd: homedir() });
  child.on('error', (e) => logEvent(calligramHome(env, homedir), 'worker_spawn_failed', { code: e?.code }));
  child.unref();
}

export function readWorkerInfo(home) {
  const r = readJsonFile(workerJsonPath(home));
  const v = r.ok ? r.value : null;
  if (!v || !Number.isInteger(v.pid) || !Number.isInteger(v.port) || typeof v.version !== 'string' || typeof v.startedAt !== 'string') return null;
  return { pid: v.pid, port: v.port, version: v.version, startedAt: v.startedAt };
}

// No network: hooks call this. EPERM means the pid exists but is not ours to signal, so it counts as alive.
export function workerLooksAlive(home, version) {
  const info = readWorkerInfo(home);
  if (!info || info.version !== version) return false;
  try { process.kill(info.pid, 0); return true; } catch (e) { return e?.code !== 'ESRCH'; }
}

const pidGone = (pid) => { try { process.kill(pid, 0); return false; } catch (e) { return e?.code === 'ESRCH'; } };

// Challenge-response: no credential is sent. A listener is "ours" only if it returns HMAC-SHA256(token, nonce).
// state: 'ok' (proved), 'foreign' (something answered but could not prove it), 'none' (nothing usable answered).
export function probeWorker({ port, token, timeoutMs = 800 }) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const nonce = randomBytes(16).toString('hex');
    const want = createHmac('sha256', token).update(nonce).digest();
    try {
      const req = http.request({ host: '127.0.0.1', port, path: `/api/ping?n=${nonce}`, method: 'GET', timeout: timeoutMs,
        headers: { host: `127.0.0.1:${port}` } }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try {
            const j = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const mac = typeof j.mac === 'string' && /^[0-9a-f]{64}$/.test(j.mac) ? Buffer.from(j.mac, 'hex') : null;
            const proved = res.statusCode === 200 && mac && timingSafeEqual(mac, want) && Number.isInteger(j.pid) && typeof j.version === 'string';
            finish(proved ? { state: 'ok', pid: j.pid, version: j.version } : { state: 'foreign' });
          } catch { finish({ state: 'foreign' }); }
        });
        res.on('error', () => finish({ state: 'none' }));
      });
      req.on('timeout', () => { req.destroy(); finish({ state: 'none' }); });
      req.on('error', () => finish({ state: 'none' }));
      req.end();
    } catch { finish({ state: 'none' }); }
  });
}

export async function pingWorker(opts) {
  const r = await probeWorker(opts);
  return r.state === 'ok' ? { pid: r.pid, version: r.version } : null;
}

// The worker named by worker.json, only if it is alive and proves it holds the token; null otherwise.
export async function findWorker(home, token) {
  const info = readWorkerInfo(home);
  if (!info || pidGone(info.pid)) return null;
  const r = await probeWorker({ port: info.port, token });
  return r.state === 'ok' ? { ...info, pid: r.pid, version: r.version } : null;
}

// True only when both parse as dot-separated integers and `running` is strictly older than `mine`.
const isOlder = (running, mine) => {
  const parse = (v) => (/^\d+(\.\d+)*$/.test(v) ? v.split('.').map(Number) : null);
  const a = parse(running), b = parse(mine);
  if (!a || !b) return false;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d < 0;
  }
  return false;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function startWorker({ home, version, codeFile, port, codeCheckMs = 30000, homedir, tz, env, drawTimeoutMs, ai, memoryTickMs = TICK_MS, memoryStartDelayMs = 5000 }) {
  if (!ensurePrivateRoot(home)) return { ok: false, reason: 'unsafe_home' };
  const locked = await withLock(workerLockPath(home), async () => {
    const token = ensureToken(home);
    const old = readWorkerInfo(home);
    if (old && !pidGone(old.pid)) {
      const probe = await probeWorker({ port: old.port, token });
      const answer = probe.state === 'ok' ? probe : null;
      // Alive and answering, but not holding our token: do not pile a second listener onto the next port.
      if (probe.state === 'foreign' && old.pid !== process.pid) { logEvent(home, 'worker_token_mismatch', { port: old.port }); return { ok: false, reason: 'token_mismatch' }; }
      // Never replace a worker that is newer, equal or of unknown order: an old plugin path must not kill a new worker.
      if (answer && !isOlder(answer.version, version)) return { ok: false, reason: 'already_running' };
      // Signal only a process that just proved, with our token, that it is the worker named in worker.json.
      if (answer && answer.pid === old.pid && old.pid !== process.pid) {
        try { process.kill(old.pid, 'SIGTERM'); } catch { /* already gone */ }
        const end = Date.now() + 3000;
        while (Date.now() < end && await pingWorker({ port: old.port, token })) await sleep(50);
      }
    }
    const server = createServer({ home, token, version, tz, homedir, env, drawTimeoutMs, ai, userHome: homedir?.() });
    let actual;
    try { actual = await listenLocal(server, port ?? DEFAULT_PORT); } catch { return { ok: false, reason: 'no_port' }; }
    try {
      writeJsonAtomic(workerJsonPath(home), { pid: process.pid, port: actual, version, startedAt: new Date().toISOString() });
    } catch (e) { server.close(); throw e; }
    logEvent(home, 'worker_started', { port: actual, version });
    return { server, actual };
  });
  if (!locked.acquired) return { ok: false, reason: 'already_running' };
  if (locked.value.ok === false) return locked.value;
  const { server, actual } = locked.value;

  let timer, memoryFirst, memoryTimer;
  let stopping = null;
  let resolveStopped;
  const stopped = new Promise((r) => { resolveStopped = r; });
  const stop = () => stopping ??= (async () => {
    clearInterval(timer);
    clearTimeout(memoryFirst);
    clearInterval(memoryTimer);
    try {
      server.summarizer.shutdown(); // before ai: no new summary may start while jobs are dropped
      await server.ai.shutdown(); // detached claude process groups get no terminal Ctrl-C
    } catch { /* the server must still close */ } finally {
      await new Promise((r) => { server.closeAllConnections(); server.close(() => r()); });
      if (readWorkerInfo(home)?.pid === process.pid) rmSync(workerJsonPath(home), { force: true });
      resolveStopped();
    }
  })();
  timer = setInterval(() => {
    if (!existsSync(codeFile)) { logEvent(home, 'worker_stopped', { reason: 'code_removed' }); stop(); }
  }, codeCheckMs);
  if (memoryTickMs !== null) {
    const tick = () => server.summarizer.tick().catch(() => {});
    memoryFirst = setTimeout(() => { tick(); memoryTimer = setInterval(tick, memoryTickMs); }, memoryStartDelayMs);
  }
  return { ok: true, port: actual, stopped, stop };
}
