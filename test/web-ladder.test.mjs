import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sharpnessLine, rungText } from '../web/js/ladder.js';
import { sharpnessInfo, ladderModel } from '../web/js/sharpness.js';
import { makeT } from '../web/js/strings.js';

const en = makeT('en'), vi = makeT('vi');
const on = (m) => ({ ongoing: true, sessionMedian: m });

test('the line gives the level, the characters still missing and, with history, the sessions', () => {
  assert.equal(sharpnessLine(sharpnessInfo(9000, on(null)), en, 'en'), 'Sharpness 2 · 23,000 more characters to sharpness 3');
  assert.equal(sharpnessLine(sharpnessInfo(9000, on(2500)), en, 'en'), 'Sharpness 2 · 23,000 more characters to sharpness 3 · about 10 more sessions');
  assert.equal(sharpnessLine(sharpnessInfo(9000, on(23000)), en, 'en'), 'Sharpness 2 · 23,000 more characters to sharpness 3 · about 1 more session');
  assert.equal(sharpnessLine(sharpnessInfo(9000, on(2500)), vi, 'vi'), 'Độ nét 2 · còn 23.000 chữ nữa tới độ nét 3 · khoảng 10 phiên nữa');
});
test('a sketch says sketch and aims at level 1; the last level says so; a past picture only states its level', () => {
  assert.equal(sharpnessLine(sharpnessInfo(700, on(null)), en, 'en'), 'Sketch · 1,300 more characters to sharpness 1');
  assert.equal(sharpnessLine(sharpnessInfo(8000000, on(null)), en, 'en'), 'Sharpness 7 · highest level');
  assert.equal(sharpnessLine(sharpnessInfo(9000, { ongoing: false, sessionMedian: null }), en, 'en'), 'Sharpness 2');
  assert.equal(sharpnessLine(sharpnessInfo(700, { ongoing: false, sessionMedian: null }), en, 'en'), 'Sketch');
});
test('a rung is named by its level; only the current and next rungs carry a tag', () => {
  const tags = ladderModel(9000).rungs.map((r) => rungText(r, en));
  assert.deepEqual(tags, [{ title: 'Sharpness 1', tag: '' }, { title: 'Sharpness 2', tag: 'you are here' }, { title: 'Sharpness 3', tag: 'next' }, { title: 'Sharpness 4', tag: '' }]);
  assert.equal(rungText(ladderModel(9000).rungs[1], vi).tag, 'đang ở đây');
});
