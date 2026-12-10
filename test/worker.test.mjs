import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, existsSync, readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeSandbox, readLogs, waitFor } from './helpers/sandbox.mjs';
import { writeProject } from './helpers/fakeproject.mjs';
import { createAi } from '../lib/ai.mjs';
import { noClaudeAi } from './helpers/server.mjs';
import { readPicture } from '../lib/pictures.mjs';
import { startWorker, readWorkerInfo, pingWorker, workerLooksAlive, DEFAULT_PORT } from '../lib/worker.mjs';
import { readToken } from '../lib/token.mjs';
import { workerJsonPath } from '../lib/paths.mjs';
import { writeReplies } from './helpers/fakeproject.mjs';
import { markNoticeShown } from '../lib/notice.mjs';
import { readSummary } from '../lib/summary.mjs';
import { SUMMARY_SYSTEM_PROMPT } from '../lib/summary-prompt.mjs';
import { mkdirSync as mk } from 'node:fs';

async function setup(t) {
  const sb = makeSandbox();
  const dir = mkdtempSync(join(tmpdir(), 'calligram-code-'));
  const codeFile = join(dir, 'code.mjs');
  writeFileSync(codeFile, '');
  const started = [];
  t.after(async () => { for (const w of started) await w.stop(); sb.cleanup(); rmSync(dir, { recursive: true, force: true }); });
  const start = async (extra = {}) => {
    const w = await startWorker({ home: sb.home, env: sb.env, version: '1.0.0', codeFile, port: 0, tz: 'UTC', homedir: sb.homedir, ai: noClaudeAi(sb), ...extra });
    if (w.ok) started.push(w);
    return w;
  };
  return { sb, codeFile, start };
}

test('startWorker listens on loopback, writes worker.json and answers an authorised ping', async (t) => {
  const { sb, start } = await setup(t);
  const w = await start();
  assert.equal(w.ok, true);
  const info = readWorkerInfo(sb.home);
  assert.deepEqual([info.pid, info.port, info.version], [process.pid, w.port, '1.0.0']);
  assert.equal(typeof info.startedAt, 'string');
  assert.deepEqual(await pingWorker({ port: w.port, token: readToken(sb.home) }), { pid: process.pid, version: '1.0.0' });
  assert.equal(await pingWorker({ port: w.port, token: 'f'.repeat(64) }), null); // wrong key: the mac does not verify
  assert.equal(workerLooksAlive(sb.home, '1.0.0'), true);
  assert.equal(workerLooksAlive(sb.home, '2.0.0'), false);
  assert.equal(DEFAULT_PORT, 47615);
  assert.match(readLogs(sb), /worker_started/);
});

test('readWorkerInfo returns null for missing or corrupt files', async (t) => {
  const { sb } = await setup(t);
  assert.equal(readWorkerInfo(sb.home), null);
  mkdirSync(sb.home, { recursive: true });
  writeFileSync(workerJsonPath(sb.home), '{nope');
  assert.equal(readWorkerInfo(sb.home), null);
  writeFileSync(workerJsonPath(sb.home), JSON.stringify({ pid: 'x' }));
  assert.equal(readWorkerInfo(sb.home), null);
  assert.equal(workerLooksAlive(sb.home, '1.0.0'), false);
});

test('a second start in the same home is refused, also when two start at once', async (t) => {
  const { start } = await setup(t);
  const r = await Promise.all([start(), start()]);
  assert.deepEqual(r.map((x) => x.ok).sort(), [false, true]);
  assert.equal(r.find((x) => !x.ok).reason, 'already_running');
});

test('a stale worker.json (dead pid) is replaced and nobody is signalled', async (t) => {
  const { sb, start } = await setup(t);
  const child = spawn(process.execPath, ['-e', '0']);
  await new Promise((r) => child.on('exit', r));
  mkdirSync(sb.home, { recursive: true });
  writeFileSync(workerJsonPath(sb.home), JSON.stringify({ pid: child.pid, port: 1, version: '0.0.1', startedAt: 'x' }));
  const w = await start();
  assert.equal(w.ok, true);
  assert.equal(readWorkerInfo(sb.home).pid, process.pid);
});

test('worker.json naming a live foreign process that does not answer is replaced and that process is NOT killed', async (t) => {
  const { sb, start } = await setup(t);
  const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{},60000)'], { stdio: 'ignore' });
  t.after(() => child.kill('SIGKILL'));
  const free = await new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
  mkdirSync(sb.home, { recursive: true });
  writeFileSync(workerJsonPath(sb.home), JSON.stringify({ pid: child.pid, port: free, version: '0.0.1', startedAt: 'x' }));
  const w = await start();
  assert.equal(w.ok, true);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(child.exitCode, null);
  assert.equal(child.signalCode, null);
  assert.doesNotThrow(() => process.kill(child.pid, 0));
  assert.equal(readWorkerInfo(sb.home).pid, process.pid);
});

test('a busy default port moves to the next one', async (t) => {
  const { start } = await setup(t);
  const blocker = net.createServer();
  await new Promise((r) => blocker.listen(0, '127.0.0.1', r));
  t.after(() => blocker.close());
  const p = blocker.address().port;
  const w = await start({ port: p });
  assert.equal(w.ok, true);
  assert.ok(w.port > p);
});

test('unsafe home is reported, not thrown', async (t) => {
  const { sb, start } = await setup(t);
  writeFileSync(sb.home, 'a file, not a directory');
  const w = await start();
  assert.deepEqual(w, { ok: false, reason: 'unsafe_home' });
});

test('it stops by itself when its code file disappears and removes only its own worker.json', async (t) => {
  const { sb, codeFile, start } = await setup(t);
  const w = await start({ codeCheckMs: 20 });
  rmSync(codeFile);
  let timer;
  const winner = await Promise.race([w.stopped.then(() => 'stopped'), new Promise((r) => { timer = setTimeout(() => r('timeout'), 3000); })]);
  clearTimeout(timer);
  assert.equal(winner, 'stopped');
  assert.equal(existsSync(workerJsonPath(sb.home)), false);
  assert.match(readLogs(sb), /worker_stopped[^\n]*code_removed|code_removed[^\n]*worker_stopped/);
});

test('stop() leaves a worker.json that belongs to another pid alone', async (t) => {
  const { sb, start } = await setup(t);
  const w = await start();
  const info = readWorkerInfo(sb.home);
  writeFileSync(workerJsonPath(sb.home), JSON.stringify({ ...info, pid: process.pid + 1 }));
  await w.stop();
  assert.equal(readWorkerInfo(sb.home).pid, process.pid + 1);
});

test('worker modules never import the collector or any network client', () => {
  for (const f of ['lib/worker.mjs', 'lib/server.mjs', 'lib/routes.mjs', 'lib/guard.mjs', 'lib/pictures.mjs', 'lib/corpus.mjs', 'lib/diagnose.mjs', 'lib/images.mjs', 'lib/ai.mjs', 'lib/claude-run.mjs', 'lib/jobs.mjs', 'lib/draw.mjs', 'lib/svg.mjs', 'lib/routes-draw.mjs', 'lib/summarizer.mjs', 'lib/summary-plan.mjs', 'lib/summary.mjs', 'lib/summary-prompt.mjs', 'lib/budget.mjs', 'lib/routes-memory.mjs', 'lib/sessions.mjs', 'lib/memory.mjs'].filter((f) => existsSync(new URL(`../${f}`, import.meta.url)))) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /sweep\.mjs|node:https|node:tls|node:dns|node:dgram|\bfetch\(/, f);
  }
});

test('claude-run.mjs imports only child_process, fs, path and os', () => {
  const src = readFileSync(new URL('../lib/claude-run.mjs', import.meta.url), 'utf8');
  const mods = [...src.matchAll(/(?:from|import\()\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
  assert.ok(mods.length > 0);
  for (const m of mods) assert.ok(['node:child_process', 'node:fs', 'node:path', 'node:os'].includes(m), m);
});

test('stop() aborts a running drawing before it returns, and the record reads interrupted', async (t) => {
  const { sb, start } = await setup(t);
  const paths = writeProject(sb.home, 'alpha');
  let aborted = false, started = false;
  const run = ({ signal }) => new Promise((resolve) => { started = true; signal.addEventListener('abort', () => { aborted = true; resolve({ ok: false, code: 'cancelled' }); }); });
  const ai = createAi({ home: sb.home, env: sb.env, resolve: () => ({ file: '/fake/claude', prefix: [] }), run });
  const w = await start({ ai });
  const r = ai.startDrawing('alpha', paths, { range: { kind: 'all' }, style: 'fill', phrase: 'a cat' });
  assert.equal(r.ok, true);
  await waitFor(() => started);
  await w.stop();
  assert.equal(aborted, true);
  assert.equal(readPicture(paths, r.record.id).subject.error, 'interrupted');
});

// A listener on the recorded port that does not hold the token: answers pings with a made-up mac.
async function fakeWorker(t, reply = (n) => ({ ok: true, pid: 1, version: '9.9.9', mac: 'f'.repeat(64) })) {
  const seen = [];
  const srv = http.createServer((req, res) => {
    seen.push({ url: req.url, headers: req.headers });
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(reply(new URL(req.url, 'http://x').searchParams.get('n'))));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => { srv.closeAllConnections(); srv.close(); });
  return { port: srv.address().port, seen };
}

test('a listener that cannot produce the mac is never trusted and never sent the token', async (t) => {
  const { sb, start } = await setup(t);
  const fake = await fakeWorker(t);
  assert.equal(await pingWorker({ port: fake.port, token: readToken(sb.home) ?? 'a'.repeat(64) }), null);
  assert.equal(fake.seen.length, 1);
  assert.match(fake.seen[0].url, /^\/api\/ping\?n=[0-9a-f]{32}$/);
  assert.equal(fake.seen[0].headers['x-calligram-token'], undefined);
  assert.equal(fake.seen[0].headers.cookie, undefined);
});

test('worker.json pointing at a live foreign listener: no second worker, no signal, worker_token_mismatch is logged', async (t) => {
  const { sb, start } = await setup(t);
  const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{},60000)'], { stdio: 'ignore' });
  t.after(() => child.kill('SIGKILL'));
  const fake = await fakeWorker(t, () => ({ ok: true, pid: child.pid, version: '0.0.1', mac: 'e'.repeat(64) }));
  mkdirSync(sb.home, { recursive: true });
  writeFileSync(workerJsonPath(sb.home), JSON.stringify({ pid: child.pid, port: fake.port, version: '0.0.1', startedAt: 'x' }));
  const w = await start();
  assert.deepEqual(w, { ok: false, reason: 'token_mismatch' });
  assert.equal(child.exitCode, null); assert.equal(child.signalCode, null);
  assert.equal(readWorkerInfo(sb.home).pid, child.pid);
  assert.match(readLogs(sb), /worker_token_mismatch/);
  assert.ok(fake.seen.every((r) => r.headers['x-calligram-token'] === undefined));
});

test('a dead pid in worker.json is stale without any ping', async (t) => {
  const { sb, start } = await setup(t);
  const child = spawn(process.execPath, ['-e', '0']);
  await new Promise((r) => child.on('exit', r));
  const fake = await fakeWorker(t);
  mkdirSync(sb.home, { recursive: true });
  writeFileSync(workerJsonPath(sb.home), JSON.stringify({ pid: child.pid, port: fake.port, version: '0.0.1', startedAt: 'x' }));
  assert.equal((await start()).ok, true);
  assert.equal(fake.seen.length, 0);
});

test('stop still closes the server and resolves when ai.shutdown rejects', async (t) => {
  const { sb, start } = await setup(t);
  const real = createAi({ home: sb.home, env: sb.env, resolve: () => null });
  const ai = Object.assign(Object.create(real), { shutdown: async () => { throw new Error('boom'); } });
  const w = await start({ ai });
  await w.stop();
  await w.stopped;
  assert.equal(readWorkerInfo(sb.home), null);
  assert.equal(await pingWorker({ port: w.port, token: readToken(sb.home), timeoutMs: 300 }), null);
});

// One project with the notice shown and one 3000-character session that went quiet two days ago.
function memorySetup(sb, run) {
  const paths = writeProject(sb.home, 'alpha');
  mk(paths.state, { recursive: true });
  markNoticeShown(paths, new Date());
  const day = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
  writeReplies(sb, 'alpha', day, [{ text: 'x'.repeat(3000), session: 's1', uuid: 'a1' }]);
  return { paths, ai: createAi({ home: sb.home, env: sb.env, resolve: () => ({ file: '/fake/claude', prefix: [] }), run }) };
}
const GOOD = JSON.stringify({ title: 'T', done: ['a'], decisions: [], open: [], refs: [] });

test('a running worker summarises a due session on its own tick and the summary file appears; memoryTickMs null never calls run', async (t) => {
  const { sb, start } = await setup(t);
  const calls = [];
  const { paths, ai } = memorySetup(sb, async (a) => { calls.push(a); return { ok: true, text: GOOD }; });
  const off = await start({ ai, memoryTickMs: null, memoryStartDelayMs: 10 });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(calls.length, 0);
  await off.stop(); // ai is shut down with it, so the second worker gets its own
  const ai2 = createAi({ home: sb.home, env: sb.env, resolve: () => ({ file: '/fake/claude', prefix: [] }), run: async (a) => { calls.push(a); return { ok: true, text: GOOD }; } });
  await start({ ai: ai2, memoryTickMs: 50, memoryStartDelayMs: 10 });
  await waitFor(() => readSummary(paths, 's1') !== null);
  assert.equal(readSummary(paths, 's1').title, 'T');
  assert.equal(calls.length, 1);
});

test('stopping the worker while a summary call runs aborts it through the signal, leaves no temp file, and the worker exits', async (t) => {
  const { sb, start } = await setup(t);
  let aborted = false, started = false;
  const run = ({ signal }) => new Promise((resolve) => { started = true; signal.addEventListener('abort', () => { aborted = true; resolve({ ok: false, code: 'cancelled' }); }); });
  const { paths, ai } = memorySetup(sb, run);
  const w = await start({ ai, memoryTickMs: 50, memoryStartDelayMs: 10 });
  await waitFor(() => started);
  await w.stop();
  await w.stopped;
  assert.equal(aborted, true);
  assert.equal(readSummary(paths, 's1'), null);
  assert.deepEqual(existsSync(paths.summaries) ? readdirSync(paths.summaries) : [], []);
});

test('while six summary jobs wait, a drawing is still accepted (not queue_full) and runs before them', async (t) => {
  const { sb, start } = await setup(t);
  const order = [];
  let release;
  const hold = new Promise((r) => { release = r; });
  const run = async (a) => { order.push(a.system === SUMMARY_SYSTEM_PROMPT ? 'summary' : 'draw'); await hold; return { ok: true, text: GOOD }; };
  const ai = createAi({ home: sb.home, env: sb.env, resolve: () => ({ file: '/fake/claude', prefix: [] }), run });
  const day = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
  const slugs = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'];
  for (const s of slugs) {
    const p = writeProject(sb.home, s); mk(p.state, { recursive: true }); markNoticeShown(p, new Date());
    writeReplies(sb, s, day, [{ text: 'x'.repeat(3000), session: 's1', uuid: 'a1' }]);
  }
  const w = await start({ ai, memoryTickMs: 60000, memoryStartDelayMs: 10 });
  t.after(() => release());
  await waitFor(() => order.length === 1); // one summary running, the rest queued
  await new Promise((r) => setTimeout(r, 200));
  const paths = writeProject(sb.home, 'draw');
  const r = ai.startDrawing('draw', paths, { range: { kind: 'all' }, style: 'fill', phrase: 'a cat' });
  assert.equal(r.ok, true, JSON.stringify(r));
  release();
  await waitFor(() => order.includes('draw'));
  assert.equal(order.indexOf('draw'), 1);
  await w.stop();
});

test('detached worker and sweep start in the user\'s home folder: not the caller\'s project (Windows locks a process cwd) and not ~/.calligram (users may delete it)', async (t) => {
  const { spawnDetachedSweep } = await import('../lib/hook.mjs');
  const { spawnDetachedWorker } = await import('../lib/worker.mjs');
  const sb = makeSandbox(); t.after(sb.cleanup);
  const seen = [];
  const fake = (file, args, opts) => { seen.push({ args, opts }); return { on() {}, unref() {} }; };
  const tp = join(sb.root, 't.jsonl');
  spawnDetachedWorker({ env: sb.env, homedir: sb.homedir, spawnFn: fake });
  spawnDetachedSweep({ transcriptPath: tp, cwd: sb.cwd, env: sb.env, homedir: sb.homedir, spawnFn: fake });
  assert.equal(seen.length, 2);
  for (const { opts } of seen) assert.equal(opts.cwd, sb.userHome);
  assert.deepEqual(seen[1].args.slice(1), [tp, '--cwd', sb.cwd]); // the project reaches the sweep as an argument, not through its cwd
});
