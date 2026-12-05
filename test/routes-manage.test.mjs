import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox, waitFor } from './helpers/sandbox.mjs';
import { startTestServer } from './helpers/server.mjs';
import { writeProject, writeReplies, PNG_1PX } from './helpers/fakeproject.mjs';
import { createAi } from '../lib/ai.mjs';
import { createPicture, readPicture } from '../lib/pictures.mjs';
import { withLock } from '../lib/lock.mjs';

const GOOD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="5" height="5" fill="#fff"/></svg>';
const RANGE = { kind: 'day', anchor: '2026-12-03' };
async function up(t, { ai, fields } = {}) {
  const sb = makeSandbox();
  const paths = writeProject(sb.home, 'a', { name: 'My App', ...fields });
  const s = await startTestServer(sb, ai ? { ai: ai(sb) } : {});
  t.after(async () => { await s.close(); sb.cleanup(); });
  const mk = (i) => createPicture(paths, { range: RANGE, style: 'fill', image: { ext: 'png', bytes: PNG_1PX }, now: new Date(2026, 11, 3, 10, 0, i) });
  const del = (id, slug = 'a') => s.req({ method: 'POST', path: `/api/projects/${slug}/pictures/${id}/delete` });
  const wipe = (body, slug = 'a', o = {}) => s.req({ method: 'POST', path: `/api/projects/${slug}/wipe`, body: typeof body === 'string' ? body : JSON.stringify(body), ...o });
  return { sb, paths, s, mk, del, wipe };
}
const ls = (d) => { try { return readdirSync(d).sort(); } catch { return []; } };

test('deleting a picture removes its record and its subject file and nothing else: replies, other pictures and their subjects stay', async (t) => {
  const { sb, paths, mk, del, s } = await up(t);
  writeReplies(sb, 'a', '2026-12-03', ['hello']);
  const [x, y] = [mk(1), mk(2)];
  const r = await del(x.id);
  assert.equal(r.status, 200); assert.deepEqual(r.json(), { ok: true });
  assert.equal(readPicture(paths, x.id), null);
  assert.ok(!existsSync(join(paths.dir, x.subject.file)));
  assert.deepEqual(readPicture(paths, y.id), y);
  assert.ok(existsSync(join(paths.dir, y.subject.file)));
  assert.deepEqual(ls(paths.replies), ['2026-12-03.jsonl']);
  assert.deepEqual((await s.req({ path: '/api/projects/a/pictures' })).json(), [{ ...y, ongoing: false }]);
});

test('deleting twice gives 404; an id with .. or of another project gives 404 and touches no file outside subjects/<id>.*', async (t) => {
  const { sb, paths, mk, del } = await up(t);
  const other = writeProject(sb.home, 'b');
  const o = createPicture(other, { range: RANGE, style: 'fill', image: { ext: 'png', bytes: PNG_1PX } });
  const x = mk(1);
  writeFileSync(join(paths.dir, 'keep.txt'), 'k');
  assert.equal((await del(x.id)).status, 200);
  assert.equal((await del(x.id)).status, 404);
  for (const id of ['..%2fproject', '..', 'p-1', encodeURIComponent('../replies')]) assert.equal((await del(id)).status, 404);
  assert.equal((await del(o.id)).status, 404); // another project's id, via this slug
  assert.equal((await del(o.id, '..%2fb')).status, 404);
  assert.equal((await del(x.id, 'nope')).status, 404);
  assert.ok(existsSync(paths.projectJson)); assert.ok(existsSync(join(paths.dir, 'keep.txt')));
  assert.deepEqual(readPicture(other, o.id), o); assert.ok(existsSync(join(other.dir, o.subject.file)));
});

test('a picture whose drawing is queued or running cannot be deleted (409 drawing_in_progress)', async (t) => {
  let open; const p = new Promise((r) => { open = r; });
  const { s, paths } = await up(t, { ai: (sb) => createAi({ home: sb.home, env: sb.env, resolve: () => ({ file: '/fake/claude', prefix: [] }), run: () => p.then(() => ({ ok: true, text: GOOD })) }) });
  const id = (await s.req({ method: 'POST', path: '/api/projects/a/drawings?range=all', body: '{"phrase":"a cat"}' })).json().id;
  const r = await s.req({ method: 'POST', path: `/api/projects/a/pictures/${id}/delete` });
  assert.equal(r.status, 409); assert.equal(r.json().error, 'drawing_in_progress');
  assert.ok(readPicture(paths, id));
  open(); await waitFor(() => readPicture(paths, id)?.subject.status === 'ready');
  assert.equal((await s.req({ method: 'POST', path: `/api/projects/a/pictures/${id}/delete` })).status, 200);
});

test('wipe refuses a wrong name (case, trailing space, empty, another project name), a non-JSON or oversized body, and removes nothing', async (t) => {
  const { sb, paths, mk, wipe } = await up(t);
  writeProject(sb.home, 'b', { name: 'Other' });
  writeReplies(sb, 'a', '2026-12-03', ['hello']);
  const x = mk(1);
  const same = readFileSync(paths.projectJson, 'utf8');
  for (const c of ['my app', 'My App ', '', 'Other', ' My App']) {
    const r = await wipe({ confirm: c });
    assert.equal(r.status, 400); assert.equal(r.json().error, 'confirm_mismatch');
  }
  for (const b of ['{nope', '[]', 'null', '{}', '{"confirm":5}', '"My App"']) {
    const r = await wipe(b);
    assert.equal(r.status, 400); assert.equal(r.json().error, 'bad_request');
  }
  const big = await wipe(JSON.stringify({ confirm: 'My App', pad: 'x'.repeat(2000) }));
  assert.equal(big.status, 413); assert.equal(big.json().error, 'too_large');
  assert.equal(readFileSync(paths.projectJson, 'utf8'), same);
  assert.deepEqual(readPicture(paths, x.id), x); assert.deepEqual(ls(paths.replies), ['2026-12-03.jsonl']);
});

test('wipe with the exact name returns ok, the library then lists no pictures, /data of a new picture has no old text, and project.json keeps forgetBefore', async (t) => {
  const { sb, paths, mk, wipe, s } = await up(t);
  writeReplies(sb, 'a', '2026-12-03', [{ text: 'OLDSECRET '.repeat(10) }]);
  mk(1);
  const r = await wipe({ confirm: 'My App' });
  assert.equal(r.status, 200); assert.deepEqual(r.json(), { ok: true });
  assert.deepEqual((await s.req({ path: '/api/projects/a/pictures' })).json(), []);
  const pj = JSON.parse(readFileSync(paths.projectJson, 'utf8'));
  assert.match(pj.forgetBefore, /^\d{4}-\d\d-\d\dT/); assert.equal(pj.name, 'My App');
  const n = createPicture(paths, { range: RANGE, style: 'fill', image: { ext: 'png', bytes: PNG_1PX } });
  const d = await s.req({ path: `/api/projects/a/pictures/${n.id}/data` });
  assert.equal(d.status, 200); assert.ok(!d.text.includes('OLDSECRET')); assert.deepEqual(d.json().blocks, []);
});

test('wipe answers 503 busy while the sweep lock is held and 404 for an unknown project; every POST without Origin is refused by the guard', async (t) => {
  const { sb, paths, mk, wipe, del } = await up(t);
  const x = mk(1);
  mkdirSync(paths.state, { recursive: true });
  let release; const held = new Promise((r) => { release = r; });
  const lock = withLock(paths.lock, () => held);
  await waitFor(() => existsSync(paths.lock));
  const r = await wipe({ confirm: 'My App' });
  assert.equal(r.status, 503); assert.equal(r.json().error, 'busy');
  release(); await lock;
  assert.deepEqual(readPicture(paths, x.id), x);
  assert.equal((await wipe({ confirm: 'x' }, 'nope')).status, 404);
  assert.equal((await wipe({ confirm: 'My App' }, '..%2fb')).status, 404);
  assert.equal((await wipe({ confirm: 'My App' }, 'a', { headers: { origin: undefined } })).status, 403);
  assert.equal((await wipe({ confirm: 'My App' }, 'a', { headers: { origin: 'http://evil.example' } })).status, 403);
  const s2 = await del(x.id); assert.equal(s2.status, 200);
});

const delReply = (s, body, slug = 'a', o = {}) => s.req({ method: 'POST', path: `/api/projects/${slug}/replies/delete`, body: typeof body === 'string' ? body : JSON.stringify(body), ...o });

test('POST replies/delete removes the reply: the next /data has no trace of it and the response counts the blocks', async (t) => {
  const { sb, paths, s } = await up(t);
  writeReplies(sb, 'a', '2026-12-03', [{ uuid: 'a', msg: 'M', text: 'SECRETONE' }, { uuid: 'b', msg: 'K', text: 'keepme' }, { uuid: 'c', msg: 'M', text: 'SECRETTWO' }, { uuid: 'd', msg: null, text: 'nullmsg' }]);
  const r = await delReply(s, { msg: 'M' });
  assert.equal(r.status, 200); assert.equal(r.json().ok, true); assert.equal(r.json().blocks, 2);
  assert.equal((await delReply(s, { uuid: 'd' })).json().blocks, 1);
  const n = createPicture(paths, { range: RANGE, style: 'fill', image: { ext: 'png', bytes: PNG_1PX } });
  const d = await s.req({ path: `/api/projects/a/pictures/${n.id}/data` });
  assert.ok(!d.text.includes('SECRET') && !d.text.includes('nullmsg')); assert.ok(d.text.includes('keepme'));
});

test('bad bodies give 400, an unknown reply or project 404, a corrupt removed.json 409, a held lock 503, and a POST without Origin 403', async (t) => {
  const { sb, paths, s } = await up(t);
  writeReplies(sb, 'a', '2026-12-03', [{ uuid: 'a', msg: 'M', text: 'one' }]);
  for (const b of ['nope', '{}', '{"msg":5}', '{"msg":"a","uuid":"b"}', '{"msg":""}', 'null']) assert.equal((await delReply(s, b)).status, 400, b);
  assert.equal((await delReply(s, JSON.stringify({ msg: 'x'.repeat(2000) }))).status, 413);
  const nf = await delReply(s, { msg: 'zzz' });
  assert.equal(nf.status, 404); assert.equal(nf.json().error, 'not_found');
  assert.equal((await delReply(s, { msg: 'M' }, 'nope')).status, 404);
  assert.equal((await delReply(s, { msg: 'M' }, 'a', { headers: { origin: undefined } })).status, 403);
  writeFileSync(paths.removed, '{nope');
  const u = await delReply(s, { msg: 'M' });
  assert.equal(u.status, 409); assert.equal(u.json().error, 'removed_unreadable');
  writeFileSync(paths.removed, JSON.stringify({ v: 1, items: [] }));
  mkdirSync(paths.state, { recursive: true });
  let release; const held = new Promise((r) => { release = r; });
  const lock = withLock(paths.lock, () => held);
  await waitFor(() => existsSync(paths.lock));
  const b = await delReply(s, { msg: 'M' });
  assert.equal(b.status, 503); assert.equal(b.json().error, 'busy');
  release(); await lock;
});

test('the opened route records for an ongoing picture, answers 200 without recording for a past one, 404 for an unknown picture, and refuses a POST without Origin', async (t) => {
  const { paths, s } = await up(t);
  const mkR = (range, i) => createPicture(paths, { range, style: 'fill', image: { ext: 'png', bytes: PNG_1PX }, now: new Date(2026, 11, 3, 10, 0, i) }).id;
  const [live, past] = [mkR({ kind: 'all' }, 1), mkR(RANGE, 2)];
  const opened = (id, o = {}, slug = 'a') => s.req({ method: 'POST', path: `/api/projects/${slug}/pictures/${id}/opened`, ...o });
  const r = await opened(live);
  assert.equal(r.status, 200); assert.deepEqual(r.json(), { ok: true });
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(paths.opened, 'utf8')).items), [live]);
  assert.equal((await opened(past)).status, 200);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(paths.opened, 'utf8')).items), [live]); // the past one was not recorded
  assert.equal((await opened('p-20261203-100000-zzzz')).status, 404);
  assert.equal((await opened(live, {}, 'nope')).status, 404);
  assert.equal((await opened(live, { headers: { origin: undefined } })).status, 403);
});
