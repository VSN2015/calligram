import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { makeSandbox } from './helpers/sandbox.mjs';
import { startTestServer } from './helpers/server.mjs';
import { writeProject, writeReplies, PNG_1PX } from './helpers/fakeproject.mjs';

async function up(t, opts) {
  const sb = makeSandbox();
  const paths = writeProject(sb.home, 'a', { name: 'Alpha' });
  const s = await startTestServer(sb, opts);
  t.after(async () => { await s.close(); sb.cleanup(); });
  return { sb, s, paths };
}
const mk = async (s, qs) => (await s.req({ method: 'POST', path: `/api/projects/a/pictures?${qs}`, body: PNG_1PX })).json();
const today = () => new Date().toISOString().slice(0, 10); // server runs with tz UTC

test('data returns the corpus, the picture, ongoing and the session median for an ongoing picture', async (t) => {
  const { sb, s } = await up(t);
  writeReplies(sb, 'a', today(), [{ text: 'one', session: 'A' }, { text: 'two!', session: 'B' }, { text: 'three', session: 'C' }]);
  const pic = await mk(s, `range=day&anchor=${today()}`);
  const r = await s.req({ path: `/api/projects/a/pictures/${pic.id}/data` });
  assert.equal(r.status, 200);
  const d = r.json();
  assert.equal(d.v, 1); assert.deepEqual(d.project, { slug: 'a', name: 'Alpha' }); assert.deepEqual(d.picture, pic);
  assert.equal(d.ongoing, true); assert.equal(d.sessionMedian, 4); assert.equal(d.chars, 12);
  assert.deepEqual(d.blocks.map((b) => b.text), ['one', 'two!', 'three']);
});
test('a picture of a past day is not ongoing and carries no session median', async (t) => {
  const { sb, s } = await up(t);
  writeReplies(sb, 'a', '2026-12-03', [{ text: 'x', session: 'A' }, { text: 'y', session: 'B' }, { text: 'z', session: 'C' }]);
  writeReplies(sb, 'a', '2026-12-02', ['other day']);
  const pic = await mk(s, 'range=day&anchor=2026-12-03');
  const d = (await s.req({ path: `/api/projects/a/pictures/${pic.id}/data` })).json();
  assert.equal(d.ongoing, false); assert.equal(d.sessionMedian, null); assert.deepEqual(d.blocks.map((b) => b.text), ['x', 'y', 'z']);
});
test('removed replies are not returned', async (t) => {
  const { sb, s, paths } = await up(t);
  writeReplies(sb, 'a', '2026-12-03', [{ text: 'keep', uuid: 'k' }, { text: 'gone', uuid: 'g' }, { text: 'gone-msg', uuid: 'h', msg: 'M' }]);
  writeFileSync(paths.removed, JSON.stringify({ v: 1, items: [{ uuid: 'g' }, { uuid: 'zz', msg: 'M' }] }));
  const pic = await mk(s, 'range=day&anchor=2026-12-03');
  const d = (await s.req({ path: `/api/projects/a/pictures/${pic.id}/data` })).json();
  assert.deepEqual(d.blocks.map((b) => b.text), ['keep']); assert.equal(d.chars, 4);
});
test('a hostile reply is returned as inert data', async (t) => {
  const { sb, s } = await up(t);
  const texts = ['</script><img src=x onerror=alert(1)>', 'plain', 'lone \ud800 surrogate', 'nul \u0000 byte'];
  writeReplies(sb, 'a', '2026-12-03', [{ text: texts[0], msg: '__proto__' }, { text: texts[1], msg: 'constructor' }, texts[2], texts[3]]);
  const pic = await mk(s, 'range=day&anchor=2026-12-03');
  const r = await s.req({ path: `/api/projects/a/pictures/${pic.id}/data` });
  assert.equal(r.status, 200); assert.match(r.headers['content-type'], /^application\/json/);
  const d = r.json();
  assert.deepEqual(d.blocks.map((b) => b.text), texts);
  assert.deepEqual(d.blocks.map((b) => b.msg).slice(0, 2), ['__proto__', 'constructor']);
});
test('too_big maps to 413 with the char count and no text', async (t) => {
  const { sb, s } = await up(t, { maxChars: 100 });
  writeReplies(sb, 'a', '2026-12-03', ['secret-word '.repeat(13)]);
  const pic = await mk(s, 'range=day&anchor=2026-12-03');
  const r = await s.req({ path: `/api/projects/a/pictures/${pic.id}/data` });
  assert.equal(r.status, 413);
  assert.deepEqual(r.json(), { error: 'too_big', chars: 156 });
  assert.ok(!r.text.includes('secret'));
});
test('data for an unknown picture or project is 404; a corrupt removed.json is not served', async (t) => {
  const { sb, s, paths } = await up(t);
  assert.equal((await s.req({ path: '/api/projects/a/pictures/p-20261203-000000-abcd/data' })).status, 404);
  writeReplies(sb, 'a', '2026-12-03', ['x']);
  const pic = await mk(s, 'range=day&anchor=2026-12-03');
  writeFileSync(paths.removed, '{oops');
  assert.equal((await s.req({ path: `/api/projects/a/pictures/${pic.id}/data` })).status, 503);
});
test('status reports blocked reasons and the health state; an unknown project is 404', async (t) => {
  const { s, paths } = await up(t);
  assert.deepEqual((await s.req({ path: '/api/projects/a/status' })).json(), { name: 'Alpha', health: null, blocked: [] });
  writeFileSync(paths.removed, '{oops');
  assert.deepEqual((await s.req({ path: '/api/projects/a/status' })).json().blocked, ['removed_unreadable']);
  assert.equal((await s.req({ path: '/api/projects/nope/status' })).status, 404);
  assert.deepEqual((await s.req({ path: '/api/projects' })).json(), [{ slug: 'a', name: 'Alpha' }]);
});
test('GET /stamp returns the stamp of the project, 404 for an unknown one, and the same value twice in a row', async (t) => {
  const { sb, s } = await up(t);
  writeReplies(sb, 'a', '2026-12-03', ['x']);
  const a = await s.req({ path: '/api/projects/a/stamp' });
  assert.equal(a.status, 200);
  assert.match(a.json().stamp, /^[0-9a-f]{12}$/);
  assert.deepEqual(Object.keys(a.json()), ['stamp']);
  assert.equal((await s.req({ path: '/api/projects/a/stamp' })).json().stamp, a.json().stamp);
  writeReplies(sb, 'a', '2026-12-04', ['y']);
  assert.notEqual((await s.req({ path: '/api/projects/a/stamp' })).json().stamp, a.json().stamp);
  assert.equal((await s.req({ path: '/api/projects/nope/stamp' })).status, 404);
  assert.equal((await s.req({ path: '/api/projects/..%2Fx/stamp' })).status, 404);
});
