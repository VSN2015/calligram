import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { workerJsonPath } from '../lib/paths.mjs';
import { makeSandbox, readLogs } from './helpers/sandbox.mjs';
import { writeProject } from './helpers/fakeproject.mjs';
import { runOpen, formatOpenResult, openUrl } from '../lib/open.mjs';
import { startWorker } from '../lib/worker.mjs';
import { readToken } from '../lib/token.mjs';
import { resolveProjectRoot, projectSlug } from '../lib/gitroot.mjs';

function setup(t) {
  const sb = makeSandbox(); const workers = [];
  t.after(async () => { for (const w of workers) await w.stop(); sb.cleanup(); });
  const spawnWorker = () => { startWorker({ home: sb.home, version: '1.0.0', codeFile: import.meta.filename, port: 0, tz: 'UTC', homedir: sb.homedir }).then((w) => w.ok && workers.push(w)); };
  const urls = [];
  const base = { env: sb.env, homedir: sb.homedir, cwd: sb.cwd, openBrowser: (u) => urls.push(u), spawnWorker, waitMs: 5000 };
  return { sb, urls, base, workers };
}
const slugOf = (sb) => projectSlug(resolveProjectRoot(sb.cwd, { userHome: sb.userHome }).root);

test('runOpen starts the worker, then opens a single-use ?c= URL (never the token) with the current project', async (t) => {
  const { sb, urls, base, workers } = setup(t);
  const slug = slugOf(sb); writeProject(sb.home, slug);
  const r = await runOpen(base);
  assert.equal(r.ok, true);
  assert.equal(urls.length, 1);
  assert.match(urls[0], new RegExp(`^http://127\\.0\\.0\\.1:${workers[0].port}/\\?c=[0-9a-f]{32}&p=${slug}$`));
  assert.ok(!urls[0].includes(readToken(sb.home)));
  assert.ok(!JSON.stringify(r).includes(readToken(sb.home)));
  // the code works once: it trades for a session cookie that is not the token
  const get = (path, headers = {}) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: workers[0].port, path, headers: { host: `127.0.0.1:${workers[0].port}`, ...headers } }, (res) => { res.resume(); res.on('end', () => resolve(res)); }).on('error', reject);
  });
  const first = await get(urls[0].slice(urls[0].indexOf('/?')));
  assert.equal(first.statusCode, 302);
  assert.ok(!JSON.stringify(first.headers).includes(readToken(sb.home)));
  assert.equal((await get(urls[0].slice(urls[0].indexOf('/?')))).statusCode, 401);
});
test('runOpen skips the project when the current directory has no saved text', async (t) => {
  const { urls, base, workers } = setup(t);
  assert.equal((await runOpen(base)).ok, true);
  assert.match(urls[0], new RegExp(`^http://127\\.0\\.0\\.1:${workers[0].port}/\\?c=[0-9a-f]+$`));
});
test('runOpen never opens a URL to a listener that cannot prove it holds the token, and never sends it the token', async (t) => {
  const { sb, urls, base } = setup(t);
  const seen = [];
  const fake = http.createServer((req, res) => { seen.push({ method: req.method, url: req.url, headers: req.headers }); res.end(JSON.stringify({ ok: true, pid: process.pid, version: '1.0.0', mac: 'd'.repeat(64), code: 'x' })); });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  t.after(() => { fake.closeAllConnections(); fake.close(); });
  mkdirSync(sb.home, { recursive: true });
  writeFileSync(workerJsonPath(sb.home), JSON.stringify({ pid: process.pid, port: fake.address().port, version: '1.0.0', startedAt: 'x' }));
  assert.deepEqual(await runOpen({ ...base, spawnWorker: () => {}, waitMs: 200 }), { ok: false, reason: 'worker_unavailable' });
  assert.deepEqual(urls, []);
  const token = readToken(sb.home);
  assert.ok(seen.length > 0);
  assert.ok(seen.every((r) => r.method === 'GET' && r.url.startsWith('/api/ping?n=') && !JSON.stringify(r.headers).includes(token)));
});
test('openUrl reports a launcher that cannot start instead of pretending it opened', async () => {
  const bad = (c, a, o) => spawn('/nonexistent/calligram-opener', a, o);
  // platform and env are pinned so the Linux no-display refusal cannot decide the outcome on any host
  await assert.rejects(openUrl('http://127.0.0.1:1/', bad, 'darwin', {}), { code: 'ENOENT' });
  const good = (c, a, o) => spawn(process.execPath, ['-e', '0'], o);
  await openUrl('http://127.0.0.1:1/', good, 'darwin', {});
});
test("openUrl starts the launcher in the user's home folder, so a browser it starts does not lock the project folder on Windows", async () => {
  for (const platform of ['win32', 'darwin', 'linux']) {
    let opts;
    const fake = (c, a, o) => { opts = o; return spawn(process.execPath, ['-e', '0'], { stdio: 'ignore' }); };
    await openUrl('http://127.0.0.1:1/', fake, platform, { DISPLAY: ':0' });
    assert.equal(opts.cwd, os.homedir(), platform);
  }
});
test('runOpen reports browser_failed when the launcher rejects asynchronously', async (t) => {
  const { base } = setup(t);
  assert.deepEqual(await runOpen({ ...base, openBrowser: () => Promise.reject(new Error('x')) }), { ok: false, reason: 'browser_failed' });
});
test('runOpen reports worker_unavailable instead of hanging when nothing ever starts', async (t) => {
  const { base } = setup(t); const t0 = Date.now();
  assert.deepEqual(await runOpen({ ...base, spawnWorker: () => {}, waitMs: 100 }), { ok: false, reason: 'worker_unavailable' });
  assert.ok(Date.now() - t0 < 1000);
});
test('runOpen reports browser_failed when the browser cannot be opened', async (t) => {
  const { base } = setup(t);
  assert.deepEqual(await runOpen({ ...base, openBrowser: () => { throw new Error('x'); } }), { ok: false, reason: 'browser_failed' });
});
test('formatOpenResult never contains the token or an address', () => {
  for (const r of [{ ok: true, url: `http://127.0.0.1:1/?c=${'a'.repeat(32)}` }, { ok: false, reason: 'worker_unavailable' }, { ok: false, reason: 'unsafe_home' }, { ok: false, reason: 'browser_failed' }])
    assert.doesNotMatch(formatOpenResult(r), /a{8}|127\.0\.0\.1|https?:\/\/|\?c=/);
});
test('the open skill runs scripts/open.mjs, is user-only and tells Claude not to repeat the output', () => {
  const s = readFileSync(new URL('../skills/open/SKILL.md', import.meta.url), 'utf8');
  assert.match(s, /^---\nname: open\n/);
  assert.match(s, /disable-model-invocation: true/);
  assert.match(s, /node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/open\.mjs"/);
  assert.match(s, /not (repeat|print)/i);
});
test('scripts/open.mjs with an unusable home prints one plain line: no token, URL, absolute path or stack trace', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  mkdirSync(sb.root, { recursive: true });
  const blocker = join(sb.root, 'blocker'); writeFileSync(blocker, 'file');
  mkdirSync(join(sb.root, 'h2', 'token'), { recursive: true }); // token path is a directory: ensureToken throws
  for (const home of [join(blocker, 'sub'), join(sb.root, 'h2')]) {
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/open.mjs', import.meta.url))], { cwd: sb.cwd, encoding: 'utf8', env: { ...process.env, CALLIGRAM_HOME: home, HOME: sb.userHome, USERPROFILE: sb.userHome } });
    const out = r.stdout + r.stderr;
    assert.equal(r.status, 1);
    assert.doesNotMatch(out, /[0-9a-f]{32}|https?:|127\.0\.0\.1|\n\s+at |Error|\/Users|\/tmp|\/var|\/private|file:/);
    assert.equal(out.trim().split('\n').length, 1);
  }
});

async function stopAndClean(sb) { // wait for the worker to exit so Windows can remove its cwd
  try {
    const pid = JSON.parse(readFileSync(workerJsonPath(sb.home), 'utf8')).pid;
    process.kill(pid, 'SIGTERM');
    for (let i = 0; i < 50; i++) { try { process.kill(pid, 0); } catch { break; } await new Promise((r) => setTimeout(r, 100)); }
  } catch { /* no worker */ }
  sb.cleanup();
}
const runBin = (sb, args, env = {}) => spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/open.mjs', import.meta.url)), ...args], { cwd: sb.cwd, encoding: 'utf8', env: { ...process.env, CALLIGRAM_HOME: sb.home, HOME: sb.userHome, USERPROFILE: sb.userHome, CALLIGRAM_PORT: '0', CLAUDE_CONFIG_DIR: sb.claude, ...env } });
test('scripts/open.mjs --print-url prints one login URL, opens no browser, and the code logs in once', async (t) => {
  const sb = makeSandbox(); t.after(() => stopAndClean(sb));
  const opener = join(sb.root, 'bin'); mkdirSync(opener, { recursive: true });
  const marker = join(sb.root, 'opened'); for (const n of ['xdg-open', 'open']) writeFileSync(join(opener, n), `#!/bin/sh\necho x > "${marker}"\n`, { mode: 0o755 });
  const r = runBin(sb, ['--print-url'], { PATH: `${opener}:${process.env.PATH}` });
  assert.equal(r.status, 0);
  assert.equal(r.stderr, '');
  assert.match(r.stdout, /^http:\/\/127\.0\.0\.1:\d+\/\?c=[0-9a-f]{32}\n$/);
  assert.throws(() => readFileSync(marker));
  const u = new URL(r.stdout.trim());
  const get = () => new Promise((resolve, reject) => { http.get({ host: '127.0.0.1', port: u.port, path: u.pathname + u.search, headers: { host: u.host } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); }).on('error', reject); });
  assert.equal(await get(), 302);
  assert.equal(await get(), 401);
});
test('scripts/open.mjs without a browser tells the user to run --print-url themselves and shows no address or code', (t) => {
  const sb = makeSandbox(); t.after(() => stopAndClean(sb));
  const empty = join(sb.root, 'empty'); mkdirSync(empty, { recursive: true });
  const r = runBin(sb, [], { PATH: empty });
  const out = r.stdout + r.stderr;
  assert.equal(r.status, 1);
  assert.match(out, /--print-url/);
  assert.doesNotMatch(out, /[0-9a-f]{32}|https?:|127\.0\.0\.1|\?c=/);
});
test('openUrl on Linux without DISPLAY or WAYLAND_DISPLAY fails without starting xdg-open, so the --print-url hint shows', async (t) => {
  const { base } = setup(t); let called = 0;
  const spy = () => { called++; return spawn(process.execPath, ['-e', '0'], { stdio: 'ignore' }); };
  const open = (env) => (u) => openUrl(u, spy, 'linux', env);
  const r = await runOpen({ ...base, openBrowser: open({}) });
  assert.deepEqual(r, { ok: false, reason: 'browser_failed' });
  assert.match(formatOpenResult(r), /--print-url/);
  assert.equal(called, 0);
  assert.equal((await runOpen({ ...base, openBrowser: open({ DISPLAY: ':0' }) })).ok, true);
  assert.equal(called, 1);
});
