import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { writeProject, writeReplies } from './helpers/fakeproject.mjs';
import { loadCorpus, sessionMedian, readDay, dayFiles, MAX_CHARS } from '../lib/corpus.mjs';

const sb0 = (t) => { const sb = makeSandbox(); t.after(() => sb.cleanup()); return sb; };
const texts = (r) => r.blocks.map((b) => b.text);

test('a day range reads only that day file; a week reads its seven; all reads every day file', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  writeReplies(sb, 'a', '2026-12-02', ['d2']); writeReplies(sb, 'a', '2026-12-03', ['d3']); writeReplies(sb, 'a', '2026-12-04', ['d4']);
  writeReplies(sb, 'a', '2026-12-07', ['next-week']);
  assert.deepEqual(texts(loadCorpus(p, { kind: 'day', anchor: '2026-12-03' })), ['d3']);
  assert.deepEqual(texts(loadCorpus(p, { kind: 'week', anchor: '2026-12-03' })), ['d2', 'd3', 'd4']);
  assert.deepEqual(texts(loadCorpus(p, { kind: 'all' })), ['d2', 'd3', 'd4', 'next-week']);
  assert.equal(MAX_CHARS, 10_000_000);
});
test('blocks come back in time order across sessions and files, stable on equal times', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  const T = (m) => `2026-12-03T07:0${m}:00.000Z`;
  writeReplies(sb, 'a', '2026-12-03', [
    { text: 'a1', session: 'A', ts: T(1) }, { text: 'a3', session: 'A', ts: T(3) },
    { text: 'b2', session: 'B', ts: T(2) }, { text: 'b2b', session: 'B', ts: T(2) },
  ]);
  assert.deepEqual(texts(loadCorpus(p, { kind: 'all' })), ['a1', 'b2', 'b2b', 'a3']);
});
test('records whose session is not a non-empty string are skipped by readDay, so recall and sessions never see them', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  mkdirSync(p.replies, { recursive: true });
  const row = (o) => JSON.stringify({ v: 1, uuid: 'u', msg: null, ts: '2026-12-03T07:00:00.000Z', text: 'x', ...o });
  writeFileSync(join(p.replies, '2026-12-03.jsonl'), [row({ session: 5 }), row({}), row({ session: '' }), row({ session: 'ok', uuid: 'k' })].join('\n'));
  assert.deepEqual(readDay(p, '2026-12-03').map((b) => b.session), ['ok']);
});
test('a torn last line, foreign records and records without text are skipped, the rest kept', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  mkdirSync(p.replies, { recursive: true });
  const good = JSON.stringify({ v: 1, uuid: 'g', msg: null, session: 's', ts: '2026-12-03T07:00:00.000Z', text: 'good' });
  writeFileSync(join(p.replies, '2026-12-03.jsonl'), [
    good, '{"v":2,"uuid":"z","ts":"2026-12-03T07:01:00.000Z","text":"v2"}', '{"v":1,"uuid":"y","ts":"2026-12-03T07:02:00.000Z"}',
    '{"v":1,"uuid":"x","ts":"2026-12-03T07:00:00.000Z","te',
  ].join('\n'));
  const r = loadCorpus(p, { kind: 'all' });
  assert.deepEqual(r.blocks, [{ uuid: 'g', msg: null, session: 's', ts: '2026-12-03T07:00:00.000Z', text: 'good' }]);
  assert.equal(r.chars, 4);
});
test('another project’s text never appears', (t) => {
  const sb = sb0(t); const a = writeProject(sb.home, 'a'); writeProject(sb.home, 'b');
  writeReplies(sb, 'a', '2026-12-03', ['alpha']); writeReplies(sb, 'b', '2026-12-03', ['bravo']);
  assert.deepEqual(texts(loadCorpus(a, { kind: 'all' })), ['alpha']);
});
test('an empty range, a missing replies folder and a range with no files give no blocks', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  assert.deepEqual(loadCorpus(p, { kind: 'all' }), { ok: true, blocks: [], chars: 0 });
  writeReplies(sb, 'a', '2026-12-03', ['x']);
  assert.deepEqual(loadCorpus(p, { kind: 'day', anchor: '2026-11-01' }), { ok: true, blocks: [], chars: 0 });
  writeFileSync(join(p.replies, '2026-12-04.jsonl'), '');
  assert.deepEqual(loadCorpus(p, { kind: 'day', anchor: '2026-12-04' }), { ok: true, blocks: [], chars: 0 });
});
test('chars counts text length, and a range over the cap is too_big instead of being loaded', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  writeReplies(sb, 'a', '2026-12-03', ['hello', 'world']);
  assert.equal(loadCorpus(p, { kind: 'all' }).chars, 10);
  assert.deepEqual(loadCorpus(p, { kind: 'all' }, { maxChars: 10 }).ok, true);
  const r = loadCorpus(p, { kind: 'all' }, { maxChars: 9 });
  assert.equal(r.ok, false); assert.equal(r.reason, 'too_big'); assert.ok(r.chars > 9); assert.equal(r.blocks, undefined);
});
test('sessionMedian: three sessions of 10, 20 and 30 chars give 20; fewer than three give null', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  assert.equal(sessionMedian(p), null);
  writeReplies(sb, 'a', '2026-12-02', [{ text: 'x'.repeat(10), session: 'A' }, { text: 'y'.repeat(20), session: 'B' }]);
  assert.equal(sessionMedian(p), null);
  writeReplies(sb, 'a', '2026-12-03', [{ text: 'z'.repeat(15), session: 'C' }, { text: 'z'.repeat(15), session: 'C' }]);
  assert.equal(sessionMedian(p), 20);
});
test('sessionMedian leaves out blocks the exclude callback drops (removed replies)', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  writeReplies(sb, 'a', '2026-12-02', [{ text: 'x'.repeat(10), session: 'A' }, { text: 'y'.repeat(20), session: 'B' }, { text: 'z'.repeat(30), session: 'C' }, { text: 'GONE'.repeat(100), session: 'D' }]);
  assert.equal(sessionMedian(p), 30);
  assert.equal(sessionMedian(p, { exclude: (b) => b.text.startsWith('GONE') }), 20);
});
test('readDay returns one day in file order, skips torn and foreign lines, and is empty for a missing day', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  mkdirSync(p.replies, { recursive: true });
  const mk = (uuid, ts) => JSON.stringify({ v: 1, uuid, msg: null, session: 's', ts, text: uuid });
  writeFileSync(join(p.replies, '2026-12-03.jsonl'), [
    mk('late', '2026-12-03T09:00:00.000Z'), '{"v":2,"uuid":"z","ts":"2026-12-03T07:01:00.000Z","text":"v2"}',
    '{"v":1,"uuid":"y","ts":"2026-12-03T07:02:00.000Z"}', mk('early', '2026-12-03T07:00:00.000Z'),
    '{"v":1,"uuid":"x","ts":"2026-12-03T07:00:00.000Z","te',
  ].join('\n'));
  assert.deepEqual(readDay(p, '2026-12-03').map((b) => b.uuid), ['late', 'early']);
  assert.deepEqual(readDay(p, '2026-12-04'), []);
});
test('dayFiles is ascending, ignores misnamed files, and is empty without a directory', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  assert.deepEqual(dayFiles(p), []);
  mkdirSync(p.replies, { recursive: true });
  for (const n of ['2026-12-05.jsonl', '2026-12-01.jsonl', 'notes.txt', '2026-12-02.jsonl.bak']) writeFileSync(join(p.replies, n), '');
  assert.deepEqual(dayFiles(p), ['2026-12-01', '2026-12-05']);
});
