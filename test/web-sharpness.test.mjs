import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, sharpnessInfo, ladderModel, rightColumnFor } from '../web/js/sharpness.js';

const on = { ongoing: true, sessionMedian: null };
test('exactly 2000 characters is level 1; the levels are the spec values', () => {
  assert.deepEqual(LEVELS, [2000, 8000, 32000, 128000, 512000, 2000000, 8000000]);
  assert.equal(sharpnessInfo(1999, on).level, 0); assert.equal(sharpnessInfo(2000, on).level, 1);
  for (let i = 0; i < 7; i++) { assert.equal(sharpnessInfo(LEVELS[i], on).level, i + 1); assert.equal(sharpnessInfo(LEVELS[i] - 1, on).level, i); }
});
test('the line says how many characters are missing, and how many sessions that is, when the project has history', () => {
  assert.deepEqual(sharpnessInfo(1999, { ongoing: true, sessionMedian: 500 }), { level: 0, next: 1, missing: 1, sessions: 1 });
  assert.deepEqual(sharpnessInfo(2000, { ongoing: true, sessionMedian: 4000 }), { level: 1, next: 2, missing: 6000, sessions: 2 });
  assert.deepEqual(sharpnessInfo(2000, on), { level: 1, next: 2, missing: 6000, sessions: null });
  assert.deepEqual(sharpnessInfo(2000, { ongoing: true, sessionMedian: 0 }).sessions, null);
  assert.equal(sharpnessInfo(0, on).missing, 2000);
  assert.equal(sharpnessInfo(512000, on).missing, 2000000 - 512000);
});
test('the last level has no next level, and a finished range only states the level it reached', () => {
  assert.deepEqual(sharpnessInfo(8_000_000, on), { level: 7, next: null, missing: null, sessions: null });
  assert.deepEqual(sharpnessInfo(9_999_999, on).next, null);
  assert.deepEqual(sharpnessInfo(3000, { ongoing: false, sessionMedian: 10 }), { level: 1, next: null, missing: null, sessions: null });
});
test('the ladder shows only up to two rungs above where the picture stands', () => {
  for (const [n, shown] of [[0, 2], [1999, 2], [2000, 3], [8000, 4], [128000, 6], [512000, 7], [8_000_000, 7]]) assert.equal(ladderModel(n).shown, shown, String(n));
  assert.equal(ladderModel(8_000_000).rungs.length, 7);
});
test('current and next are marked and only they carry a thumbnail', () => {
  const m = ladderModel(40000);
  assert.deepEqual(m.rungs.map((r) => r.state), ['reached', 'reached', 'current', 'next', 'upcoming']);
  assert.deepEqual(m.rungs.map((r) => r.thumb), [false, false, true, true, false]);
  assert.deepEqual(ladderModel(100).rungs.map((r) => r.state), ['next', 'upcoming']);
});
test('the coloured column touches the centre of a rung exactly when the picture reaches that level', () => {
  for (let i = 0; i < 7; i++) { const m = ladderModel(LEVELS[i]); assert.ok(Math.abs(m.fill - (i + 0.5) / m.shown) < 1e-12, `level ${i + 1}`); }
  assert.ok(Math.abs(ladderModel(1000).fill - 0.25 * 0.5) < 1e-12);
  const a = ladderModel(3000).fill, b = ladderModel(7000).fill; assert.ok(a < b && b < 1);
});
test('opening a reply makes the panel take the right column, closing it brings the ladder back', () => {
  assert.equal(rightColumnFor('msg_1'), 'panel'); assert.equal(rightColumnFor(null), 'ladder');
});
