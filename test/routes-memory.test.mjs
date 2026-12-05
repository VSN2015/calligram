import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { makeSandbox } from './helpers/sandbox.mjs';
import { startTestServer } from './helpers/server.mjs';
import { writeProject, writeReplies } from './helpers/fakeproject.mjs';
import { writeSummary } from '../lib/summary.mjs';
import { withLock } from '../lib/lock.mjs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { sessionStartContext } from '../lib/memory.mjs';

const SUM = (session, title, to) => ({ v: 1, session, from: '2026-12-01T00:00:00.000Z', to, upto: 'u1', title, done: [], decisions: [], open: [], refs: [] });
async function up(t, fields) {
  const sb = makeSandbox();
  const paths = writeProject(sb.home, 'a', fields);
  const s = await startTestServer(sb);
  t.after(async () => { await s.close(); sb.cleanup(); });
  const post = (body, o = {}) => s.req({ method: 'POST', path: '/api/projects/a/memory', body: typeof body === 'string' ? body : JSON.stringify(body), ...o });
  return { sb, paths, s, post, get: () => s.req({ path: '/api/projects/a/memory' }) };
}

test('GET returns mode, excluded, the summaries in use (titles only), calls today and the pause state', async (t) => {
  const { paths, get, s } = await up(t, { memory: 'closing', memoryExcluded: ['x1'] });
  writeSummary(paths, SUM('s1', 'Fix the parser', '2026-12-02T00:00:00.000Z'));
  const r = await get();
  assert.equal(r.status, 200);
  const j = r.json();
  assert.equal(j.mode, 'closing'); assert.deepEqual(j.excluded, ['x1']);
  assert.deepEqual(j.summaries, [{ session: 's1', title: 'Fix the parser', from: '2026-12-01T00:00:00.000Z', to: '2026-12-02T00:00:00.000Z' }]);
  assert.equal(j.calls.project, 0); assert.equal(j.calls.projectLimit, 10); assert.equal(j.calls.globalLimit, 30); assert.match(j.calls.day, /^\d{4}-\d\d-\d\d$/);
  assert.equal(j.paused, null); assert.equal(j.pausedUntil, null); assert.equal(j.available, false);
  assert.equal((await s.req({ path: '/api/projects/a/memory', auth: false })).status, 401);
});
test('POST validates origin, size and body; a mode change shows in the next GET and in the next session-start block', async (t) => {
  const { sb, paths, post, get, s } = await up(t);
  writeReplies(sb, 'a', '2026-12-19', [{ text: 'CANARY '.repeat(80), session: 'sess1', ts: '2026-12-19T05:00:00.000Z' }]);
  const block = () => sessionStartContext({ paths, now: new Date('2026-12-20T12:00:00Z'), tz: 'UTC' });
  assert.ok(block());
  assert.equal((await post({ mode: 'off' }, { headers: { origin: 'http://evil.example' } })).status, 403);
  assert.equal((await post({ mode: 'off' }, { headers: { origin: undefined } })).status, 403);
  assert.equal((await post('{nope')).status, 400); assert.equal((await post('{nope')).json().error, 'bad_request');
  assert.equal((await post({})).json().error, 'bad_request');
  assert.equal((await post({ mode: 'x' })).json().error, 'bad_mode');
  assert.equal((await post({ exclude: '../x' })).json().error, 'bad_session');
  const big = await post(JSON.stringify({ mode: 'off', pad: 'x'.repeat(2000) }));
  assert.equal(big.status, 413); assert.equal(big.json().error, 'too_large');
  const ok = await post({ mode: 'off' });
  assert.equal(ok.status, 200); assert.equal(ok.json().mode, 'off');
  assert.equal((await get()).json().mode, 'off');
  assert.equal(block(), null);
  assert.equal((await post({ mode: 'ai' })).json().mode, 'ai');
  assert.ok(block());
  assert.equal((await s.req({ method: 'PUT', path: '/api/projects/a/memory' })).status, 405);
});
test('unknown or unreadable projects are 404 or 409 and nothing is created', async (t) => {
  const { sb, paths, post, s } = await up(t);
  const before = readdirSync(sb.home).sort();
  for (const method of ['GET', 'POST']) {
    const r = await s.req({ method, path: '/api/projects/nope/memory', body: method === 'POST' ? '{"mode":"off"}' : undefined });
    assert.equal(r.status, 404);
    assert.equal((await s.req({ method, path: '/api/projects/..%2Fx/memory', body: method === 'POST' ? '{"mode":"off"}' : undefined })).status, 404);
  }
  assert.deepEqual(readdirSync(sb.home).sort(), before);
  writeFileSync(paths.projectJson, '{corrupt');
  assert.equal((await post({ mode: 'off' })).status, 409);
  assert.equal(readFileSync(paths.projectJson, 'utf8'), '{corrupt');
  assert.equal((await s.req({ path: '/api/projects/a/memory' })).status, 409);
});
test('the text of a summary is JSON data only: a title with markup is returned as a plain string', async (t) => {
  const { paths, get } = await up(t);
  writeSummary(paths, SUM('s1', '<script>alert(1)</script> & <b>x</b>', '2026-12-02T00:00:00.000Z'));
  const r = await get();
  assert.match(r.headers['content-type'], /^application\/json/);
  assert.equal(r.json().summaries[0].title, '<script>alert(1)</script> & <b>x</b>');
  assert.equal(r.headers['x-content-type-options'], 'nosniff');
});
test('a bad memory value in an otherwise valid project.json is a 409 on GET and on exclude, and a held lock is a 503 busy', async (t) => {
  const { paths, post, get } = await up(t, { memory: 'Off' });
  assert.equal((await get()).status, 409);
  assert.equal((await post({ exclude: 's1' })).status, 409);
  assert.equal(JSON.parse(readFileSync(paths.projectJson, 'utf8')).memory, 'Off');
  const ok = await up(t);
  mkdirSync(ok.paths.state, { recursive: true });
  let release; const held = new Promise((r) => { release = r; });
  const holder = withLock(ok.paths.lock, () => held);
  await new Promise((r) => setTimeout(r, 50));
  const r = await ok.post({ mode: 'off' });
  release(); await holder;
  assert.equal(r.status, 503); assert.equal(r.json().error, 'busy');
});
test('POST exclude beyond the cap answers 409 too_many_excluded', async (t) => {
  const { post } = await up(t, { memoryExcluded: Array.from({ length: 200 }, (_, i) => `s${i}`) });
  const r = await post({ exclude: 'new' });
  assert.equal(r.status, 409); assert.equal(r.json().error, 'too_many_excluded');
});

const recent = () => new Date(Date.now() - 3600000).toISOString();
test('GET memory carries claudeMem, maxExcluded 200, trusted, and the sessions the memory block would use, with a title only in mode ai', async (t) => {
  const { sb, paths, get, post } = await up(t, { memory: 'ai' });
  const day = recent().slice(0, 10);
  writeReplies(sb, 'a', day, [{ text: 'closing words '.repeat(30), session: 'sa', ts: recent() }]);
  writeSummary(paths, { ...SUM('sa', 'Titled', recent()), from: new Date(Date.now() - 7200000).toISOString() });
  let j = (await get()).json();
  assert.equal(j.claudeMem, false); assert.equal(j.maxExcluded, 200); assert.equal(j.calls.trusted, true);
  assert.deepEqual(j.sessions, [{ session: 'sa', last: j.sessions[0].last, title: 'Titled' }]);
  assert.equal(Date.parse(j.sessions[0].last) > 0, true);
  j = (await post({ mode: 'closing' })).json();
  assert.deepEqual(j.sessions.map((s) => [s.session, s.title]), [['sa', null]]);
  mkdirSync(join(sb.userHome, '.claude-mem'));
  assert.equal((await get()).json().claudeMem, true);
});
test('sessions are empty in mode off and when removed.json is unreadable, skip excluded sessions and removed text, and the old summaries field is unchanged', async (t) => {
  const { sb, paths, get, post } = await up(t, { memory: 'ai', memoryExcluded: ['sx'] });
  const day = recent().slice(0, 10);
  writeReplies(sb, 'a', day, [
    { text: 'one '.repeat(80), session: 'sa', ts: recent(), uuid: 'ua' },
    { text: 'two '.repeat(80), session: 'sx', ts: recent(), uuid: 'ux' },
    { text: 'three '.repeat(80), session: 'sr', ts: recent(), uuid: 'ur' },
  ]);
  writeSummary(paths, { ...SUM('sa', 'T', recent()), from: new Date(Date.now() - 7200000).toISOString() });
  mkdirSync(paths.state, { recursive: true });
  writeFileSync(paths.removed, JSON.stringify({ v: 1, items: [{ uuid: 'ur' }] }));
  const j = (await get()).json();
  assert.deepEqual(j.sessions.map((s) => s.session), ['sa']);
  assert.deepEqual(j.summaries.map((s) => s.session), ['sa']);
  assert.equal((await post({ mode: 'off' })).json().sessions.length, 0);
  await post({ mode: 'ai' });
  writeFileSync(paths.removed, '{corrupt');
  const k = (await get()).json();
  assert.deepEqual(k.sessions, []); assert.equal(k.summaries.length, 1);
});
test('items keep the cleaned model text as is (control characters already stripped) and the route answers 404 for an unknown project and for POST', async (t) => {
  const { sb, paths, s } = await up(t, { memory: 'ai' });
  const day = new Date().toISOString().slice(0, 10);
  writeReplies(sb, 'a', day, [{ text: 'x'.repeat(1600), session: 's1', ts: new Date().toISOString() }]);
  writeSummary(paths, { ...SUM('s1', 'T', new Date().toISOString()), from: new Date(Date.now() - 1000).toISOString(), open: ['<b>do</b> & "this"', 'two'] });
  const r = await s.req({ path: '/api/projects/a/next-steps' });
  assert.equal(r.status, 200);
  assert.match(r.headers['content-type'], /^application\/json/);
  assert.deepEqual(r.json(), { items: ['<b>do</b> & "this"', 'two'] });
  assert.equal((await s.req({ path: '/api/projects/nope/next-steps' })).status, 404);
  assert.equal((await s.req({ method: 'POST', path: '/api/projects/a/next-steps', body: '{}' })).status, 404);
  assert.equal((await s.req({ path: '/api/projects/a/next-steps', auth: false })).status, 401);
});

test('GET and POST memory carry reminders: on by default, off after an explicit false, and a string value is a 400', async (t) => {
  const { get, post } = await up(t);
  assert.equal((await get()).json().reminders, true);
  const off = await post({ reminders: false });
  assert.equal(off.status, 200); assert.equal(off.json().reminders, false);
  assert.equal((await get()).json().reminders, false);
  assert.equal((await post({ reminders: 'true' })).status, 400);
  assert.equal((await post({ reminders: 'true' })).json().error, 'bad_request');
  assert.equal((await post({ reminders: true })).json().reminders, true);
});
