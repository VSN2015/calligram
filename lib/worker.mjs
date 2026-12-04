import http from 'node:http';
import { existsSync, rmSync } from 'node:fs';
import { workerJsonPath, workerLockPath } from './paths.mjs';
import { ensurePrivateRoot, readJsonFile, writeJsonAtomic } from './fsutil.mjs';
import { withLock } from './lock.mjs';
import { ensureToken } from './token.mjs';
import { createServer, listenLocal } from './server.mjs';
import { logEvent } from './log.mjs';

export const DEFAULT_PORT = 47615;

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

export function pingWorker({ port, token, timeoutMs = 800 }) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    try {
      const req = http.request({ host: '127.0.0.1', port, path: '/api/ping', method: 'GET', timeout: timeoutMs,
        headers: { host: `127.0.0.1:${port}`, 'x-calligram-token': token } }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try {
            const j = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            finish(res.statusCode === 200 && Number.isInteger(j.pid) && typeof j.version === 'string' ? { pid: j.pid, version: j.version } : null);
          } catch { finish(null); }
        });
        res.on('error', () => finish(null));
      });
      req.on('timeout', () => { req.destroy(); finish(null); });
      req.on('error', () => finish(null));
      req.end();
    } catch { finish(null); }
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function startWorker({ home, version, codeFile, port, codeCheckMs = 30000, homedir, tz }) {
  if (!ensurePrivateRoot(home)) return { ok: false, reason: 'unsafe_home' };
  const locked = await withLock(workerLockPath(home), async () => {
    const token = ensureToken(home);
    const old = readWorkerInfo(home);
    if (old) {
      const answer = await pingWorker({ port: old.port, token });
      if (answer && answer.version === version) return { ok: false, reason: 'already_running' };
      // Signal only a process that just proved, with our token, that it is the worker named in worker.json.
      if (answer && answer.pid === old.pid) {
        try { process.kill(old.pid, 'SIGTERM'); } catch { /* already gone */ }
        const end = Date.now() + 3000;
        while (Date.now() < end && await pingWorker({ port: old.port, token })) await sleep(50);
      }
    }
    const server = createServer({ home, token, version, tz, homedir, userHome: homedir?.() });
    let actual;
    try { actual = await listenLocal(server, port ?? DEFAULT_PORT); } catch { return { ok: false, reason: 'no_port' }; }
    writeJsonAtomic(workerJsonPath(home), { pid: process.pid, port: actual, version, startedAt: new Date().toISOString() });
    logEvent(home, 'worker_started', { port: actual, version });
    return { server, actual };
  });
  if (!locked.acquired) return { ok: false, reason: 'already_running' };
  if (locked.value.ok === false) return locked.value;
  const { server, actual } = locked.value;

  let timer;
  let stopping = null;
  let resolveStopped;
  const stopped = new Promise((r) => { resolveStopped = r; });
  const stop = () => stopping ??= (async () => {
    clearInterval(timer);
    await new Promise((r) => { server.closeAllConnections(); server.close(() => r()); });
    if (readWorkerInfo(home)?.pid === process.pid) rmSync(workerJsonPath(home), { force: true });
    resolveStopped();
  })();
  timer = setInterval(() => {
    if (!existsSync(codeFile)) { logEvent(home, 'worker_stopped', { reason: 'code_removed' }); stop(); }
  }, codeCheckMs);
  return { ok: true, port: actual, stopped, stop };
}
