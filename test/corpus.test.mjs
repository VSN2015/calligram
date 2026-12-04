import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { writeProject, writeReplies } from './helpers/fakeproject.mjs';
import { loadCorpus, sessionMedian, MAX_CHARS } from '../lib/corpus.mjs';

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
