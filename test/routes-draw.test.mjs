import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox, readLogs, waitFor } from './helpers/sandbox.mjs';
import { startTestServer } from './helpers/server.mjs';
import { writeProject, PNG_1PX } from './helpers/fakeproject.mjs';
import { DRAW_TIMEOUT_MS } from '../lib/draw.mjs';
import { createAi } from '../lib/ai.mjs';
import { sanitizeSvg } from '../lib/svg.mjs';
import { MAX_UPLOAD_BYTES } from '../lib/images.mjs';
import { readPicture, createPicture, createDrawing } from '../lib/pictures.mjs';

const GOOD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000"><defs><linearGradient id="g"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient></defs><rect width="1600" height="1000" fill="url(#g)"/><circle cx="800" cy="500" r="300" fill="#fff"/></svg>';
const HOSTILE = [
  '<svg viewBox="0 0 10 10"><script>alert(1)</script><rect width="5" height="5"/></svg>',
  '<svg viewBox="0 0 10 10" onload="x()"><rect width="5" height="5" onclick="x()"/></svg>',
  '<svg viewBox="0 0 10 10"><rect width="5" height="5" fill="url(http://evil.example/a#b)"/></svg>',
  '<svg viewBox="0 0 10 10"><foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject><rect width="5" height="5"/></svg>',
];
const NOISE = /script|\son\w+\s*=|javascript:|https?:|\/\/|foreignObject|<!|<\?|data:|@import|style|<text|<image|<use|<a[\s>]|href="(?!#)|&|xlink/i;
const scan = (svg) => svg.replace(' xmlns="http://www.w3.org/2000/svg"', '');
const COMMAND = { file: '/fake/claude', prefix: [] };
const Q = 'range=day&anchor=2026-12-03&style=fill';
// A fake run waits on its gate and ignores the abort signal, so a test that fails before opening its gate would leave shutdown (in s.close) waiting
// for ever: the failure turned into a hang. Every gate is opened when the test ends.
const gates = [];
const gate = () => { let open; const p = new Promise((r) => { open = r; }); gates.push(open); return { p, open }; };

async function up(t, { run = async () => ({ ok: true, text: GOOD }), resolve = () => COMMAND, maxPending } = {}) {
  const sb = makeSandbox();
  const paths = writeProject(sb.home, 'a');
  const ai = createAi({ home: sb.home, env: sb.env, resolve, run, maxPending });
  const s = await startTestServer(sb, { ai });
  t.after(async () => { for (const open of gates.splice(0)) open(); await s.close(); sb.cleanup(); });
  const draw = (phrase = 'a cat', qs = Q, body) => s.req({ method: 'POST', path: `/api/projects/a/drawings?${qs}`, body: body ?? JSON.stringify({ phrase }) });
  const status = (id) => readPicture(paths, id)?.subject.status;
  return { sb, s, paths, ai, draw, status };
}
const ls = (paths) => { try { return readdirSync(paths.pictures).sort(); } catch (e) { if (e.code === 'ENOENT') return []; throw e; } };
const subject = (s, id) => s.req({ path: `/api/projects/a/pictures/${id}/subject` });

test('GET /api/ai needs the token and reports availability, busy and pending', async (t) => {
  const g = gate();
  const { s, draw, status } = await up(t, { run: () => g.p.then(() => ({ ok: true, text: GOOD })) });
  assert.equal((await s.req({ path: '/api/ai', auth: false })).status, 401);
  assert.deepEqual((await s.req({ path: '/api/ai' })).json(), { available: true, reason: null, busy: false, pending: 0, summaryPending: 0, timeoutMs: DRAW_TIMEOUT_MS });
  const id = (await draw()).json().id;
  await waitFor(async () => true);
  assert.deepEqual((await s.req({ path: '/api/ai' })).json(), { available: true, reason: null, busy: true, pending: 1, summaryPending: 0, timeoutMs: DRAW_TIMEOUT_MS });
  g.open(); await waitFor(() => status(id) === 'ready');
  const none = await up(t, { resolve: () => null });
  assert.deepEqual((await none.s.req({ path: '/api/ai' })).json(), { available: false, reason: 'no_claude', busy: false, pending: 0, summaryPending: 0, timeoutMs: DRAW_TIMEOUT_MS });
});

test('POST drawings returns 202 with a drawing record; it becomes ready; the subject is the sanitised SVG under the sandbox policy', async (t) => {
  const g = gate();
  const { s, draw, status } = await up(t, { run: () => g.p.then(() => ({ ok: true, text: GOOD })) });
  const r = await draw();
  assert.equal(r.status, 202);
  const rec = r.json();
  assert.equal(rec.subject.status, 'drawing'); assert.equal(rec.subject.phrase, 'a cat'); assert.equal(rec.style, 'fill');
  const early = await subject(s, rec.id);
  assert.equal(early.status, 404); assert.deepEqual(early.json(), { error: 'not_ready' });
  g.open(); await waitFor(() => status(rec.id) === 'ready');
  const got = await subject(s, rec.id);
  assert.equal(got.status, 200);
  assert.equal(got.headers['content-type'], 'image/svg+xml');
  assert.equal(got.headers['x-content-type-options'], 'nosniff');
  assert.equal(got.headers['content-security-policy'], "default-src 'none'; sandbox");
  assert.equal(got.text, sanitizeSvg(GOOD).svg);
  assert.equal((await draw('x', 'range=all')).json().style, 'glow');
});

test('bad bodies and parameters are refused and leave no files', async (t) => {
  const { s, paths, draw, ai } = await up(t);
  const before = ls(paths);
  const refused = async (r, status, error) => { assert.equal(r.status, status); assert.equal(r.json().error, error); assert.deepEqual(ls(paths), before); };
  await refused(await draw('', Q, 'not json'), 400, 'bad_phrase');
  await refused(await draw('', Q, '{}'), 400, 'bad_phrase');
  await refused(await draw('', Q, '[1]'), 400, 'bad_phrase');
  await refused(await draw('', Q, '{"phrase":5}'), 400, 'bad_phrase');
  await refused(await draw('x'.repeat(201)), 400, 'bad_phrase');
  await refused(await draw('x', Q, JSON.stringify({ phrase: 'x'.repeat(5000) })), 413, 'too_large');
  await refused(await draw('x', 'range=year&anchor=2026'), 400, 'bad_range');
  await refused(await draw('x', 'range=day&anchor=2026-12-03&style=A'), 400, 'bad_style');
  await refused(await s.req({ method: 'POST', path: `/api/projects/nope/drawings?${Q}`, body: '{"phrase":"x"}' }), 404, 'not_found');
  await refused(await s.req({ method: 'POST', path: '/api/projects/a/pictures/p-20261203-000000-abcd/retry' }), 404, 'not_found');
  assert.equal(ai.status().busy, false);

  const none = await up(t, { resolve: () => null });
  await refused2(none, 503, 'no_claude');
  const g = gate();
  const full = await up(t, { run: () => g.p.then(() => ({ ok: true, text: GOOD })), maxPending: 0 });
  assert.equal((await full.draw('one')).status, 202);
  const n = ls(full.paths).length;
  const r = await full.draw('two');
  assert.equal(r.status, 429); assert.equal(r.json().error, 'queue_full'); assert.equal(ls(full.paths).length, n);
  g.open();
  async function refused2(x, status, error) { const r = await x.draw(); assert.equal(r.status, status); assert.equal(r.json().error, error); assert.deepEqual(ls(x.paths), []); }
});

test('a POST to drawings without a same-origin Origin is refused, like every POST', async (t) => {
  const { s, paths } = await up(t);
  for (const origin of [undefined, 'http://evil.example']) {
    const r = await s.req({ method: 'POST', path: `/api/projects/a/drawings?${Q}`, body: '{"phrase":"x"}', headers: { origin } });
    assert.equal(r.status, 403); assert.equal(r.json().error, 'bad_origin');
  }
  assert.deepEqual(ls(paths), []);
});

test('a hostile model reply is rebuilt or refused; prose becomes failed bad_output; the phrase "<script>…" is stored without angle brackets', async (t) => {
  for (const text of [...HOSTILE, 'sorry, I cannot draw that']) {
    const { s, paths, draw, status } = await up(t, { run: async () => ({ ok: true, text }) });
    const rec = (await draw('<script>alert(1)</script> cat')).json();
    assert.doesNotMatch(rec.subject.phrase, /[<>]/);
    await waitFor(() => status(rec.id) !== 'drawing');
    if (status(rec.id) === 'ready') assert.doesNotMatch(scan(readFileSync(join(paths.dir, rec.subject.file), 'utf8')), NOISE, text);
    else assert.equal(readPicture(paths, rec.id).subject.error, 'bad_output');
  }
  const { paths, draw, status } = await up(t, { run: async () => ({ ok: true, text: 'prose only' }) });
  const rec = (await draw()).json();
  await waitFor(() => status(rec.id) === 'failed');
  assert.equal(readPicture(paths, rec.id).subject.error, 'bad_output');
});

test('retry: failed → 202 → ready; ready → 409 not_failed; unknown id → 404; an upload picture → 400 not_a_drawing', async (t) => {
  let ok = false;
  const { s, paths, draw, status } = await up(t, { run: async () => (ok ? { ok: true, text: GOOD } : { ok: false, code: 'timeout' }) });
  const id = (await draw()).json().id;
  await waitFor(() => status(id) === 'failed');
  const retry = (i) => s.req({ method: 'POST', path: `/api/projects/a/pictures/${i}/retry` });
  assert.equal((await retry('p-20261203-000000-abcd')).status, 404);
  ok = true;
  const r = await retry(id);
  assert.equal(r.status, 202); assert.equal(r.json().subject.status, 'drawing'); assert.equal(r.json().subject.error, undefined);
  await waitFor(() => status(id) === 'ready');
  const again = await retry(id);
  assert.equal(again.status, 409); assert.equal(again.json().error, 'not_failed');
  const up1 = createPicture(paths, { range: { kind: 'all' }, style: 'fill', image: { ext: 'png', bytes: PNG_1PX } });
  const u = await retry(up1.id);
  assert.equal(u.status, 400); assert.equal(u.json().error, 'not_a_drawing');
  const sub = await s.req({ method: 'POST', path: `/api/projects/a/pictures/${up1.id}/subject`, body: PNG_1PX });
  assert.equal(sub.status, 400); assert.equal(sub.json().error, 'not_a_drawing');
});

test('alternative upload: a PNG on a failed drawing makes it an upload and serves the PNG; SVG bytes are 415; a non-failed drawing is 409; too large is 413', async (t) => {
  const { s, paths, draw, status } = await up(t, { run: async () => ({ ok: false, code: 'timeout' }) });
  const id = (await draw()).json().id;
  await waitFor(() => status(id) === 'failed');
  const put = (i, body) => s.req({ method: 'POST', path: `/api/projects/a/pictures/${i}/subject`, body });
  assert.equal((await put(id, GOOD)).status, 415);
  assert.equal((await put(id, '')).status, 400);
  try { assert.equal((await put(id, Buffer.concat([PNG_1PX, Buffer.alloc(MAX_UPLOAD_BYTES)]))).status, 413); } catch (e) { assert.match(e.code ?? '', /ECONNRESET|EPIPE/); }
  assert.equal(status(id), 'failed');
  const ok = await put(id, PNG_1PX);
  assert.equal(ok.status, 200); assert.equal(ok.json().subject.kind, 'upload');
  const got = await subject(s, id);
  assert.equal(got.headers['content-type'], 'image/png'); assert.deepEqual(got.body, PNG_1PX);
  assert.equal(existsSync(join(paths.dir, `subjects/${id}.svg`)), false);
  const g = gate();
  const live = await up(t, { run: () => g.p.then(() => ({ ok: true, text: GOOD })) });
  const lid = (await live.draw()).json().id;
  const r = await live.s.req({ method: 'POST', path: `/api/projects/a/pictures/${lid}/subject`, body: PNG_1PX });
  assert.equal(r.status, 409); assert.equal(r.json().error, 'not_failed');
  g.open();
});

test('the old upload route still refuses SVG', async (t) => {
  const { s } = await up(t);
  const r = await s.req({ method: 'POST', path: `/api/projects/a/pictures?${Q}`, body: GOOD });
  assert.equal(r.status, 415); assert.equal(r.json().error, 'unsupported_type');
});

test('a drawing record with no live job reads as failed/interrupted, in the single read and in the list', async (t) => {
  const { s, paths } = await up(t);
  const rec = createDrawing(paths, { range: { kind: 'all' }, style: 'fill', phrase: 'orphan' });
  const one = (await s.req({ path: `/api/projects/a/pictures/${rec.id}` })).json();
  assert.equal(one.subject.status, 'failed'); assert.equal(one.subject.error, 'interrupted');
  const rec2 = createDrawing(paths, { range: { kind: 'all' }, style: 'fill', phrase: 'orphan two' });
  const list = (await s.req({ path: '/api/projects/a/pictures' })).json();
  assert.equal(list.find((p) => p.id === rec2.id).subject.error, 'interrupted');
  assert.equal(readPicture(paths, rec2.id).subject.status, 'failed');
});

test('logs never hold the phrase or any model text', async (t) => {
  let n = 0;
  const { sb, draw, status } = await up(t, { run: async () => (n++ ? { ok: false, code: 'timeout' } : { ok: true, text: GOOD }) });
  const a = (await draw('ZEBRA-CANARY-PHRASE')).json().id;
  await waitFor(() => status(a) === 'ready');
  const b = (await draw('ZEBRA-CANARY-PHRASE')).json().id;
  await waitFor(() => status(b) === 'failed');
  const log = readLogs(sb);
  assert.match(log, /draw_done/); assert.match(log, /draw_failed/);
  assert.doesNotMatch(log, /ZEBRA|linearGradient|<svg/);
});
