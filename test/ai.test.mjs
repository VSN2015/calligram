import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox, readLogs, waitFor } from './helpers/sandbox.mjs';
import { writeProject } from './helpers/fakeproject.mjs';
import { createAi, AI_FAIL_CODES } from '../lib/ai.mjs';
import { DRAW_SYSTEM_PROMPT, DRAW_TIMEOUT_MS, drawPrompt } from '../lib/draw.mjs';
import { sanitizeSvg } from '../lib/svg.mjs';
import { RUN_CODES, SMALLEST_MODEL } from '../lib/claude-run.mjs';
import { readPicture } from '../lib/pictures.mjs';
import { createServer } from '../lib/server.mjs';

const GOOD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000"><defs><linearGradient id="g"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient></defs><rect width="1600" height="1000" fill="url(#g)"/><circle cx="800" cy="500" r="300" fill="#fff"/></svg>';
const RANGE = { kind: 'day', anchor: '2026-12-03' };
const COMMAND = { file: '/fake/claude', prefix: [] };
const input = (phrase = 'a cat') => ({ range: RANGE, style: 'glow', phrase });
const okRun = (text = GOOD) => async () => ({ ok: true, text, costUsd: 0.001, models: ['haiku'] });
// A fake run may wait on a gate and ignore the abort signal: a test failing before it opens its gate would hang shutdown. Every gate is opened when the test ends.
const gates = [];
const gate = () => { let open; const p = new Promise((r) => { open = r; }); gates.push(open); return { p, open }; };
const status = (paths, id) => readPicture(paths, id)?.subject.status;

function setup(t, o = {}) {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const paths = writeProject(sb.home, 'alpha');
  mkdirSync(paths.replies, { recursive: true }); writeFileSync(join(paths.replies, 'x.jsonl'), 'CANARY-REPLY-TEXT\n');
  const calls = [];
  const run = o.run ?? okRun();
  const ai = createAi({ home: sb.home, env: sb.env, resolve: () => COMMAND, ...o, run: (a) => { calls.push(a); return run(a); } });
  t.after(() => { for (const open of gates.splice(0)) open(); return ai.shutdown(); });
  return { sb, paths, ai, calls };
}

test('a drawing returns at once as drawing, then becomes ready with a sanitised file', async (t) => {
  const { sb, paths, ai } = setup(t);
  const r = ai.startDrawing('alpha', paths, input());
  assert.equal(r.ok, true); assert.equal(r.record.subject.status, 'drawing');
  await waitFor(() => status(paths, r.record.id) === 'ready');
  assert.equal(readFileSync(join(paths.dir, r.record.subject.file), 'utf8'), sanitizeSvg(GOOD).svg);
  if (process.platform !== 'win32') assert.equal(statSync(join(sb.home, 'run')).mode & 0o777, 0o700);
  const log = readLogs(sb);
  assert.match(log, /draw_started/); assert.match(log, /draw_done/); assert.doesNotMatch(log, /a cat/);
});
test('run receives the smallest model, the fixed system prompt, the caller env (passed through; headlessEnv is tested with the runner) and a neutral cwd; never reply text', async (t) => {
  const { sb, paths, ai, calls } = setup(t, { env: { CALLIGRAM_HEADLESS: '1' } });
  const r = ai.startDrawing('alpha', paths, input('a cat'));
  await waitFor(() => calls.length === 1);
  const c = calls[0];
  assert.equal(c.model, SMALLEST_MODEL); assert.equal(c.system, DRAW_SYSTEM_PROMPT); assert.equal(c.prompt, drawPrompt('a cat'));
  assert.equal(c.timeoutMs, DRAW_TIMEOUT_MS); assert.equal(c.env.CALLIGRAM_HEADLESS, '1'); assert.equal(c.cwd, join(sb.home, 'run'));
  assert.equal(c.command, COMMAND);
  assert.equal(JSON.stringify({ ...c, signal: undefined }).includes('CANARY-REPLY-TEXT'), false);
  await waitFor(() => status(paths, r.record.id) === 'ready');
});
test('each failure code from the runner lands on the record as failed with that code, and the log holds the code but not the phrase', async (t) => {
  for (const code of RUN_CODES.filter((c) => c !== 'cancelled')) {
    const { sb, paths, ai } = setup(t, { run: async () => ({ ok: false, code }) });
    const r = ai.startDrawing('alpha', paths, input('ZEBRA-PHRASE'));
    await waitFor(() => status(paths, r.record.id) === 'failed');
    assert.equal(readPicture(paths, r.record.id).subject.error, code);
    const log = readLogs(sb); assert.match(log, /draw_failed/); assert.match(log, new RegExp(code)); assert.doesNotMatch(log, /ZEBRA-PHRASE/);
  }
  assert.ok(AI_FAIL_CODES.includes('bad_output') && AI_FAIL_CODES.includes('interrupted'));
  assert.equal(AI_FAIL_CODES.includes('cancelled'), false);
});
test('output that is not an SVG becomes bad_output', async (t) => {
  for (const text of ['sorry, no', '<!DOCTYPE svg>' + GOOD, '<svg viewBox="0 0 10 10"><script>x()</script></svg>']) {
    const { paths, ai } = setup(t, { run: okRun(text) });
    const r = ai.startDrawing('alpha', paths, input());
    await waitFor(() => status(paths, r.record.id) === 'failed');
    assert.equal(readPicture(paths, r.record.id).subject.error, 'bad_output');
    assert.equal(existsSync(join(paths.dir, r.record.subject.file)), false);
  }
});
test('only one drawing runs at a time, the second waits, and a full queue refuses without leaving a record', async (t) => {
  const g = gate(); let now = 0; let max = 0;
  const { paths, ai } = setup(t, { maxPending: 1, run: async () => { now++; max = Math.max(max, now); await g.p; now--; return { ok: true, text: GOOD }; } });
  const a = ai.startDrawing('alpha', paths, input('one')); const b = ai.startDrawing('alpha', paths, input('two')); const c = ai.startDrawing('alpha', paths, input('three'));
  assert.deepEqual([a.ok, b.ok, c], [true, true, { ok: false, code: 'queue_full' }]);
  assert.equal(readdirSync(paths.pictures).length, 2);
  assert.deepEqual([ai.status().busy, ai.status().pending], [true, 2]);
  g.open();
  await waitFor(() => status(paths, a.record.id) === 'ready' && status(paths, b.record.id) === 'ready');
  assert.equal(max, 1);
});
test('no claude means no record and reason no_claude; status() reports it without running anything', async (t) => {
  const { paths, ai, calls } = setup(t, { resolve: () => null });
  assert.deepEqual(ai.status(), { available: false, reason: 'no_claude', busy: false, pending: 0, summaryPending: 0, timeoutMs: DRAW_TIMEOUT_MS });
  assert.deepEqual(ai.startDrawing('alpha', paths, input()), { ok: false, code: 'no_claude' });
  assert.equal(existsSync(paths.pictures), false); assert.equal(calls.length, 0);
});
test('empty, over-long and non-string phrases are bad_phrase; messy ones are cleaned and the cleaned text is stored and sent; bad range and style likewise', async (t) => {
  const { paths, ai, calls } = setup(t);
  for (const p of ['', '   ', 'x'.repeat(201), 5, null, undefined]) assert.deepEqual(ai.startDrawing('alpha', paths, { ...input(), phrase: p }), { ok: false, code: 'bad_phrase' });
  assert.deepEqual(ai.startDrawing('alpha', paths, { ...input(), range: { kind: 'day', anchor: 'x' } }), { ok: false, code: 'bad_range' });
  assert.deepEqual(ai.startDrawing('alpha', paths, { ...input(), style: 'neon' }), { ok: false, code: 'bad_style' });
  assert.deepEqual(ai.startDrawing('alpha', paths, undefined), { ok: false, code: 'bad_phrase' });
  assert.equal(existsSync(paths.pictures), false);
  for (const [raw, clean] of [[' x ', 'x'], ['<b>', 'b'], ['a\nb', 'a b']]) {
    const r = ai.startDrawing('alpha', paths, input(raw));
    assert.equal(r.record.subject.phrase, clean);
    await waitFor(() => calls.at(-1)?.prompt === drawPrompt(clean) && status(paths, r.record.id) === 'ready');
  }
});
test('retryDrawing: failed becomes drawing then ready; ready is not_failed; unknown is not_found; an upload picture is not_a_drawing', async (t) => {
  let n = 0;
  const { paths, ai } = setup(t, { run: async () => (n++ === 0 ? { ok: false, code: 'timeout' } : { ok: true, text: GOOD }) });
  const r = ai.startDrawing('alpha', paths, input());
  await waitFor(() => status(paths, r.record.id) === 'failed');
  const re = ai.retryDrawing('alpha', paths, r.record.id);
  assert.equal(re.ok, true); assert.equal(re.record.subject.status, 'drawing'); assert.equal('error' in re.record.subject, false);
  await waitFor(() => status(paths, r.record.id) === 'ready');
  assert.deepEqual(ai.retryDrawing('alpha', paths, r.record.id), { ok: false, code: 'not_failed' });
  assert.deepEqual(ai.retryDrawing('alpha', paths, 'p-20261203-000000-zzzz'), { ok: false, code: 'not_found' });
  const { createPicture } = await import('../lib/pictures.mjs');
  const { PNG_1PX } = await import('./helpers/fakeproject.mjs');
  const up = createPicture(paths, { range: RANGE, style: 'glow', image: { ext: 'png', bytes: PNG_1PX } });
  assert.deepEqual(ai.retryDrawing('alpha', paths, up.id), { ok: false, code: 'not_a_drawing' });
});
test('retry on a full queue leaves the failed record untouched', async (t) => {
  const g = gate(); let first = true;
  const { paths, ai } = setup(t, { maxPending: 0, run: async () => { if (first) { first = false; return { ok: false, code: 'timeout' }; } await g.p; return { ok: true, text: GOOD }; } });
  const a = ai.startDrawing('alpha', paths, input('one'));
  await waitFor(() => status(paths, a.record.id) === 'failed');
  const b = ai.startDrawing('alpha', paths, input('two'));
  assert.equal(b.ok, true);
  const before = readFileSync(join(paths.pictures, `${a.record.id}.json`), 'utf8');
  assert.deepEqual(ai.retryDrawing('alpha', paths, a.record.id), { ok: false, code: 'queue_full' });
  assert.equal(readFileSync(join(paths.pictures, `${a.record.id}.json`), 'utf8'), before);
  g.open();
});
test('settle turns a drawing record with no job into failed/interrupted and leaves a live one alone', async (t) => {
  const g = gate();
  const { paths, ai } = setup(t, { run: async () => { await g.p; return { ok: true, text: GOOD }; } });
  const live = ai.startDrawing('alpha', paths, input()).record;
  assert.equal(ai.has('alpha', live.id), true);
  assert.equal(ai.settle('alpha', paths, live).subject.status, 'drawing');
  const { createDrawing } = await import('../lib/pictures.mjs');
  const stale = createDrawing(paths, { range: RANGE, style: 'glow', phrase: 'old', now: new Date(2026, 11, 3, 1, 0, 0) });
  const s = ai.settle('alpha', paths, stale);
  assert.equal(s.subject.status, 'failed'); assert.equal(s.subject.error, 'interrupted');
  assert.equal(ai.settle('alpha', paths, s), s);
  g.open();
  await waitFor(() => status(paths, live.id) === 'ready');
});
test('shutdown aborts the running job (its signal fires), fails queued records as interrupted, and nothing else starts', async (t) => {
  let fired = false; let started = 0;
  const { paths, ai } = setup(t, { run: ({ signal }) => { started++; return new Promise((r) => signal.addEventListener('abort', () => { fired = true; setTimeout(() => r({ ok: false, code: 'cancelled' }), 20); })); } });
  const a = ai.startDrawing('alpha', paths, input('one')).record;
  await waitFor(() => started === 1);
  const b = ai.startDrawing('alpha', paths, input('two')).record;
  await ai.shutdown();
  assert.equal(fired, true); assert.equal(started, 1);
  for (const r of [a, b]) { assert.equal(status(paths, r.id), 'failed'); assert.equal(readPicture(paths, r.id).subject.error, 'interrupted'); }
  assert.deepEqual(ai.startDrawing('alpha', paths, input('three')), { ok: false, code: 'queue_full' });
});
test('a timeout fails the record only after the run has resolved, not when the timer elapses', async (t) => {
  const g = gate(); let resolved = false; let seen;
  const { paths, ai } = setup(t, { timeoutMs: 10, run: async (a) => { seen = a.timeoutMs; await g.p; resolved = true; return { ok: false, code: 'timeout' }; } });
  const r = ai.startDrawing('alpha', paths, input()).record;
  await new Promise((x) => setTimeout(x, 50));
  assert.equal(seen, 10); assert.equal(status(paths, r.id), 'drawing');
  g.open();
  await waitFor(() => status(paths, r.id) === 'failed');
  assert.equal(resolved, true); assert.equal(readPicture(paths, r.id).subject.error, 'timeout');
});
test('a job the queue refuses is not left drawing', async (t) => {
  const { paths, ai } = setup(t, { jobs: { canAccept: () => true, submit: () => 'full', has: () => false, size: () => 0, busy: () => false, shutdown: async () => {} } });
  const r = ai.startDrawing('alpha', paths, input()).record;
  assert.equal(status(paths, r.id), 'failed'); assert.equal(readPicture(paths, r.id).subject.error, 'claude_failed');
  assert.equal(ai.has('alpha', r.id), false);
});
test('a run that throws becomes claude_failed and does not crash', async (t) => {
  const { paths, ai } = setup(t, { run: async () => { throw new Error('boom'); } });
  const r = ai.startDrawing('alpha', paths, input()).record;
  await waitFor(() => status(paths, r.id) === 'failed');
  assert.equal(readPicture(paths, r.id).subject.error, 'claude_failed');
});

test('createAi exposes the jobs, resolve and run it uses, and createServer builds one summarizer on those same jobs', async (t) => {
  const { ai } = setup(t);
  assert.equal(typeof ai.jobs.submit, 'function'); assert.equal(typeof ai.resolve, 'function'); assert.equal(typeof ai.run, 'function');
  assert.equal(ai.resolve(), COMMAND);
  const sb = makeSandbox(); t.after(sb.cleanup);
  const submitted = [];
  const jobs = { ...ai.jobs, submit: (...a) => { submitted.push(a[0]); return ai.jobs.submit(...a); } };
  const ai2 = createAi({ home: sb.home, env: sb.env, resolve: () => null, jobs });
  assert.equal(ai2.jobs, jobs);
  const server = createServer({ home: sb.home, token: 'tok', version: '1', env: sb.env, ai: ai2 });
  assert.equal(typeof server.summarizer.status, 'function');
  assert.deepEqual(server.summarizer.status(writeProject(sb.home, 'a')), { available: false, paused: null, pausedUntil: null });
  await ai2.shutdown();
});

test('status().pending counts normal-lane jobs only: a running summary and five waiting summaries leave pending at 0 and summaryPending at 6', async (t) => {
  const { ai } = setup(t); const g = gate();
  for (let i = 0; i < 6; i++) assert.notEqual(ai.jobs.submit(`s${i}`, () => g.p, { background: true }), 'full');
  assert.equal(ai.status().pending, 0); assert.equal(ai.status().summaryPending, 6);
  ai.jobs.submit('n', async () => {});
  assert.equal(ai.status().pending, 1);
  g.open();
});
