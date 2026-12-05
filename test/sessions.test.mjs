import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { writeProject, writeReplies, writeFakeBulk } from './helpers/fakeproject.mjs';
import { closingOf, listRecentSessions, loadSessionChunk, CHUNK_CHARS, MEMORY_SESSIONS, INDEX_DAYS, MAX_SCAN_DAYS, CLOSING_MIN_CHARS } from '../lib/sessions.mjs';

const sb0 = (t) => { const sb = makeSandbox(); t.after(() => sb.cleanup()); return sb; };
const NONE = { uuids: new Set(), msgs: new Set() };
const long = (c) => c.repeat(CLOSING_MIN_CHARS);
const opts = (o = {}) => ({ now: new Date('2026-12-20T12:00:00Z'), tz: 'UTC', removed: NONE, excluded: new Set(), ...o });
const blk = (msg, text) => ({ msg, text });

test('constants', () => { assert.deepEqual([MEMORY_SESSIONS, INDEX_DAYS, MAX_SCAN_DAYS, CLOSING_MIN_CHARS], [4, 7, 30, 200]); });
test('closingOf: the last reply of 200 characters or more; consecutive blocks of one msg join with a blank line; a null msg stands alone; none long enough is null', () => {
  const a = long('a'), b = long('b'), c = long('c');
  assert.equal(closingOf([blk('m1', a), blk('m2', b), blk('m2', c), blk('m3', 'short')]), `${b}\n\n${c}`);
  assert.equal(closingOf([blk(null, a), blk(null, b)]), b);
  assert.equal(closingOf([blk('m1', `  ${a}  `)]), a);
  assert.equal(closingOf([blk('m1', 'x'), blk('m2', 'y')]), null);
  assert.equal(closingOf([blk(null, long('x') + '  ')]).length, 200);
  assert.equal(closingOf([]), null);
});
test('listRecentSessions: newest session first, the last substantial reply as closing, removed blocks and excluded or skipped sessions never appear', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  const d = '2026-12-19', T = (m) => `${d}T0${m}:00:00.000Z`;
  writeReplies(sb, 'a', d, [
    { text: long('o'), session: 'old', ts: T(1) }, { text: 'tail', session: 'old', ts: T(2) },
    { text: long('n'), session: 'new', ts: T(5) },
    { text: long('x'), session: 'ex', ts: T(6) }, { text: long('s'), session: 'sk', ts: T(7) },
    { text: long('r'), session: 'gone', ts: T(8), uuid: 'rm' },
  ]);
  const r = listRecentSessions(p, opts({ excluded: new Set(['ex']), skip: 'sk', removed: { uuids: new Set(['rm']), msgs: new Set() } }));
  assert.deepEqual(r, [
    { session: 'new', last: T(5), closing: long('n') },
    { session: 'old', last: T(2), closing: long('o') },
  ]);
});
test('the newest session is kept however old; older ones only within 7 days of now', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  for (const [day, s] of [['2026-12-19', 'd19'], ['2026-12-13', 'd13'], ['2026-12-12', 'd12']]) writeReplies(sb, 'a', day, [{ text: 'x', session: s }]);
  assert.deepEqual(listRecentSessions(p, opts()).map((s) => s.session), ['d19', 'd13']);
  const sb2 = sb0(t); const p2 = writeProject(sb2.home, 'a');
  writeReplies(sb2, 'a', '2026-10-01', [{ text: 'x', session: 'ancient' }]);
  assert.deepEqual(listRecentSessions(p2, opts()).map((s) => s.session), ['ancient']);
});
test('thirty one-session days with limit 4 return exactly the four newest sessions', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  for (let i = 1; i <= 30; i++) writeReplies(sb, 'a', `2026-12-${String(i).padStart(2, '0')}`, [{ text: 'x', session: `s${i}` }]);
  const r = listRecentSessions(p, opts({ now: new Date('2026-12-30T12:00:00Z'), limit: 4 }));
  assert.deepEqual(r.map((s) => s.session), ['s30', 's29', 's28', 's27']);
});
test('a session whose closing sits in the previous day file still gets it', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  writeReplies(sb, 'a', '2026-12-18', [{ text: long('c'), session: 'A', msg: 'm' }]);
  writeReplies(sb, 'a', '2026-12-19', [{ text: 'tiny', session: 'A', msg: 'm2' }, { text: 'other', session: 'B' }]);
  const r = listRecentSessions(p, opts());
  assert.equal(r.find((s) => s.session === 'A').closing, long('c'));
});
test('an archive of 30 days and 900,000 characters lists in under 500 ms', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  writeFakeBulk(sb, 'a', { chars: 900_000, days: 30 });
  const t0 = performance.now();
  const r = listRecentSessions(p, opts({ now: new Date('2026-01-30T12:00:00Z') }));
  assert.ok(performance.now() - t0 < 500);
  assert.ok(r.length > 0);
});
test('no archive, empty files, torn lines and junk give an empty list and no throw', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  assert.deepEqual(listRecentSessions(p, opts()), []);
  mkdirSync(p.replies, { recursive: true });
  writeFileSync(join(p.replies, '2026-12-19.jsonl'), '');
  writeFileSync(join(p.replies, '2026-12-18.jsonl'), '{"v":1,"uuid":"u","te\nnot json\n[]\n');
  assert.deepEqual(listRecentSessions(p, opts()), []);
});
test('four sessions on the newest day: the one whose only long reply is in the previous file keeps its closing', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  const d = '2026-12-19', T = (m) => `${d}T0${m}:00:00.000Z`;
  writeReplies(sb, 'a', '2026-12-18', [{ text: long('c'), session: 'A', msg: 'm', ts: '2026-12-18T05:00:00.000Z' }]);
  writeReplies(sb, 'a', d, [{ text: 'tiny', session: 'A', msg: 'm2', ts: T(1) }, { text: long('b'), session: 'B', ts: T(2) }, { text: long('d'), session: 'D', ts: T(3) }, { text: long('e'), session: 'E', ts: T(4) }]);
  const r = listRecentSessions(p, opts());
  assert.equal(r.length, 4);
  assert.equal(r.find((s) => s.session === 'A').closing, long('c'));
});
test('the newest session is over 7 days old: its closing in the earlier file is still found', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  writeReplies(sb, 'a', '2026-11-01', [{ text: long('c'), session: 'A', msg: 'm', ts: '2026-11-01T05:00:00.000Z' }]);
  writeReplies(sb, 'a', '2026-11-02', [{ text: 'tiny', session: 'A', msg: 'm2', ts: '2026-11-02T01:00:00.000Z' }]);
  assert.equal(listRecentSessions(p, opts())[0].closing, long('c'));
});

test('loadSessionChunk: counts the whole session and what is pending after upto, in time order across day files', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  writeReplies(sb, 'a', '2026-12-02', [{ text: 'ccc', session: 'S', ts: '2026-12-02T09:00:00.000Z', uuid: 'c' }, { text: 'zz', session: 'other' }]);
  writeReplies(sb, 'a', '2026-12-01', [{ text: 'aa', session: 'S', ts: '2026-12-01T09:00:00.000Z', uuid: 'a' }, { text: 'b', session: 'S', ts: '2026-12-01T10:00:00.000Z', uuid: 'b' }]);
  const all = loadSessionChunk(p, 'S', { removed: NONE });
  assert.deepEqual([all.first, all.last, all.totalChars, all.pendingChars, all.chunk.map((b) => b.uuid), all.chunkLastUuid, all.more],
    ['2026-12-01T09:00:00.000Z', '2026-12-02T09:00:00.000Z', 6, 6, ['a', 'b', 'c'], 'c', false]);
  const r = loadSessionChunk(p, 'S', { removed: NONE, afterUuid: 'a' });
  assert.deepEqual([r.totalChars, r.pendingChars, r.chunk.map((b) => b.uuid)], [6, 4, ['b', 'c']]);
  assert.equal(CHUNK_CHARS, 40000);
});
test('loadSessionChunk: the chunk stops at maxChars, always holds one block, cuts a single oversize block, and sets more', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  writeReplies(sb, 'a', '2026-12-01', [{ text: 'aaaa', uuid: 'a' }, { text: 'bbbb', uuid: 'b' }, { text: 'cccc', uuid: 'c' }]);
  let r = loadSessionChunk(p, 's1', { removed: NONE, maxChars: 8 });
  assert.deepEqual([r.chunk.map((b) => b.uuid), r.chunkLastUuid, r.more, r.pendingChars], [['a', 'b'], 'b', true, 12]);
  r = loadSessionChunk(p, 's1', { removed: NONE, maxChars: 3 });
  assert.deepEqual([r.chunk.map((b) => b.text), r.chunkLastUuid, r.more], [['aaa'], 'a', true]);
  r = loadSessionChunk(p, 's1', { removed: NONE, afterUuid: 'b', maxChars: 3 });
  assert.deepEqual([r.chunk.map((b) => b.text), r.more], [['ccc'], false]);
});
test('loadSessionChunk: removed blocks never count or appear; an unknown afterUuid means the whole session; an absent session is empty', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  writeReplies(sb, 'a', '2026-12-01', [{ text: 'aa', uuid: 'a' }, { text: 'bb', uuid: 'b' }, { text: 'cc', uuid: 'c' }]);
  const removed = { uuids: new Set(['b']), msgs: new Set() };
  const r = loadSessionChunk(p, 's1', { removed, afterUuid: 'b' });
  assert.deepEqual([r.totalChars, r.pendingChars, r.chunk.map((b) => b.uuid)], [4, 4, ['a', 'c']]);
  assert.deepEqual(loadSessionChunk(p, 'nope', { removed: NONE }),
    { first: null, last: null, totalChars: 0, pendingChars: 0, chunk: [], chunkLastUuid: null, more: false });
});
