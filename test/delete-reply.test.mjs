import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox, FOLDER, ts, asst, writeTranscript, readArchive } from './helpers/sandbox.mjs';
import { writeReplies } from './helpers/fakeproject.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { withLock } from '../lib/lock.mjs';
import { loadRemoved } from '../lib/removed.mjs';
import { writeSummary, readSummary } from '../lib/summary.mjs';
import { deleteReply } from '../lib/delete-reply.mjs';
import { sweep } from '../lib/sweep.mjs';
import { slugOf } from './helpers/gitfix.mjs';

const NOW = new Date('2026-12-05T01:00:00.000Z');
const mk = (t) => { const sb = makeSandbox(); t.after(sb.cleanup); return { sb, p: projectPaths(sb.home, 'a-0123456789') }; };
const day = (p, d) => join(p.replies, `${d}.jsonl`);
const uuids = (p, d) => readFileSync(day(p, d), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l).uuid; } catch { return l; } });
const sum = (session, from = '2026-12-03T07:00:00.000Z') => ({ v: 1, session, from, to: '2026-12-03T08:00:00.000Z', upto: 'x', title: 't', done: [], decisions: [], open: [], refs: [] });

test('removing a reply by msg takes every block of it out of every day file, records each in removed.json, and leaves other replies and a torn last line untouched', async (t) => {
  const { sb, p } = mk(t);
  writeReplies(sb, 'a-0123456789', '2026-12-03', [{ uuid: 'a', msg: 'M', text: '1' }, { uuid: 'b', msg: 'K', text: '2' }, { uuid: 'c', msg: 'M', text: '3' }]);
  const before = readFileSync(day(p, '2026-12-03'), 'utf8').split('\n');
  writeFileSync(day(p, '2026-12-03'), readFileSync(day(p, '2026-12-03'), 'utf8') + '{"torn":'); // no final newline
  const r = await deleteReply(p, { msg: 'M' }, { now: NOW });
  assert.deepEqual(r, { ok: true, blocks: 2, sessions: ['s1'] });
  assert.equal(readFileSync(day(p, '2026-12-03'), 'utf8'), before[1] + '\n{"torn":');
  assert.deepEqual(JSON.parse(readFileSync(p.removed, 'utf8')).items.map((i) => [i.uuid, i.msg, i.at]), [['a', 'M', NOW.toISOString()], ['c', 'M', NOW.toISOString()]]);
});
test('a reply with msg null is removed by uuid and only that block', async (t) => {
  const { sb, p } = mk(t);
  writeReplies(sb, 'a-0123456789', '2026-12-03', [{ uuid: 'a', msg: null, text: '1' }, { uuid: 'b', msg: null, text: '2' }]);
  assert.deepEqual(await deleteReply(p, { uuid: 'a' }, { now: NOW }), { ok: true, blocks: 1, sessions: ['s1'] });
  assert.deepEqual(uuids(p, '2026-12-03'), ['b']);
});
test('a reply that spans midnight (two day files) is gone from both', async (t) => {
  const { sb, p } = mk(t);
  writeReplies(sb, 'a-0123456789', '2026-12-03', [{ uuid: 'a', msg: 'M', text: '1' }, { uuid: 'b', msg: 'K', text: '2' }]);
  writeReplies(sb, 'a-0123456789', '2026-12-04', [{ uuid: 'c', msg: 'M', text: '3' }]);
  assert.equal((await deleteReply(p, { msg: 'M' }, { now: NOW })).blocks, 2);
  assert.deepEqual(uuids(p, '2026-12-03'), ['b']);
  assert.equal(existsSync(day(p, '2026-12-04')), false); // became empty
});
test('the session summary is deleted so the planner rebuilds it, and other sessions summaries stay', async (t) => {
  const { sb, p } = mk(t);
  writeReplies(sb, 'a-0123456789', '2026-12-03', [{ uuid: 'a', msg: 'M', session: 's1', text: '1' }, { uuid: 'b', msg: 'K', session: 's2', text: '2' }]);
  writeSummary(p, sum('s1')); writeSummary(p, sum('s2'));
  await deleteReply(p, { msg: 'M' }, { now: NOW });
  assert.equal(existsSync(join(p.summaries, 's1.json')), false);
  assert.ok(readSummary(p, 's2'));
});
test('after deleting, a real sweep over a transcript that still holds the reply does not import it again', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const run = () => sweep({ folder: FOLDER, cwd: sb.cwd, env: sb.env, homedir: sb.homedir, tz: 'UTC' });
  const slug = slugOf(sb.cwd); const p = projectPaths(sb.home, slug);
  writeTranscript(sb, FOLDER, 's1', [asst({ uuid: 'u1', ts: ts(1), text: 'keep', msg: 'A' }), asst({ uuid: 'u2', ts: ts(2), text: 'gone', msg: 'B' })]);
  await run();
  assert.equal((await deleteReply(p, { msg: 'B' }, { now: NOW })).blocks, 1);
  writeTranscript(sb, FOLDER, 's1', [asst({ uuid: 'u1', ts: ts(1), text: 'keep', msg: 'A' }), asst({ uuid: 'u2', ts: ts(2), text: 'gone', msg: 'B' }), asst({ uuid: 'u3', ts: ts(3), text: 'late', msg: 'B' })]);
  await run();
  assert.deepEqual(readArchive(sb, slug).records.map((x) => x.uuid), ['u1']);
});
test('deleting twice gives not_found; a missing key, both keys, an empty or 201-char value give bad_key', async (t) => {
  const { sb, p } = mk(t);
  writeReplies(sb, 'a-0123456789', '2026-12-03', [{ uuid: 'a', msg: 'M', text: '1' }]);
  assert.equal((await deleteReply(p, { msg: 'M' }, { now: NOW })).ok, true);
  assert.deepEqual(await deleteReply(p, { msg: 'M' }), { ok: false, code: 'not_found' });
  for (const k of [{}, null, { msg: 'a', uuid: 'b' }, { msg: '' }, { uuid: 'x'.repeat(201) }, { msg: 5 }]) {
    assert.deepEqual(await deleteReply(p, k), { ok: false, code: 'bad_key' }, JSON.stringify(k));
  }
  assert.equal((await deleteReply(p, { msg: 'x'.repeat(200) })).code, 'not_found');
});
test('an unreadable removed.json gives removed_unreadable and changes nothing; a held lock gives busy after the timeout and changes nothing', async (t) => {
  const { sb, p } = mk(t);
  writeReplies(sb, 'a-0123456789', '2026-12-03', [{ uuid: 'a', msg: 'M', text: '1' }]);
  const snap = readFileSync(day(p, '2026-12-03'), 'utf8');
  writeFileSync(p.removed, '{nope');
  assert.deepEqual(await deleteReply(p, { msg: 'M' }), { ok: false, code: 'removed_unreadable' });
  assert.equal(readFileSync(p.removed, 'utf8'), '{nope');
  assert.equal(readFileSync(day(p, '2026-12-03'), 'utf8'), snap);
  writeFileSync(p.removed, '{"v":1,"items":[]}');
  let r; const t0 = Date.now();
  await withLock(p.lock, async () => { r = await deleteReply(p, { msg: 'M' }, { timeoutMs: 150 }); });
  assert.deepEqual(r, { ok: false, code: 'busy' });
  assert.ok(Date.now() - t0 >= 140);
  assert.equal(readFileSync(day(p, '2026-12-03'), 'utf8'), snap);
});
test('removed.json is written before the day files: with a rewrite that fails, the reply is still hidden by loadRemoved and the next delete of anything purges the leftover line', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async (t) => {
  const { sb, p } = mk(t);
  writeReplies(sb, 'a-0123456789', '2026-12-03', [{ uuid: 'a', msg: 'M', text: '1' }, { uuid: 'b', msg: 'K', text: '2' }, { uuid: 'c', msg: 'L', text: '3' }]);
  writeSummary(p, sum('s1'));
  chmodSync(p.replies, 0o500); // rename into it fails
  try { await assert.rejects(deleteReply(p, { msg: 'M' }, { now: NOW })); } finally { chmodSync(p.replies, 0o700); }
  assert.ok(loadRemoved(p).msgs.has('M'));
  assert.equal(existsSync(join(p.summaries, 's1.json')), false); // dropped before the rewrite
  assert.deepEqual(uuids(p, '2026-12-03'), ['a', 'b', 'c']);
  assert.equal((await deleteReply(p, { msg: 'K' }, { now: NOW })).ok, true);
  assert.deepEqual(uuids(p, '2026-12-03'), ['c']);
});
test('two deletes started together both succeed and both replies are in removed.json', async (t) => {
  const { sb, p } = mk(t);
  writeReplies(sb, 'a-0123456789', '2026-12-03', [{ uuid: 'a', msg: 'M', text: '1' }, { uuid: 'b', msg: 'K', text: '2' }, { uuid: 'c', msg: 'L', text: '3' }]);
  mkdirSync(p.state, { recursive: true });
  const rs = await Promise.all([deleteReply(p, { msg: 'M' }, { now: NOW }), deleteReply(p, { msg: 'K' }, { now: NOW })]);
  assert.deepEqual(rs.map((r) => r.ok), [true, true]);
  assert.deepEqual([...loadRemoved(p).msgs].sort(), ['K', 'M']);
  assert.deepEqual(uuids(p, '2026-12-03'), ['c']);
});
