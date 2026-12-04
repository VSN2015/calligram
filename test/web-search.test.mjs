import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTextIndex, layoutText } from '../web/js/text.js';
import { buildSearchIndex, findMatches, makeRangeSet, toCellRanges } from '../web/js/search.js';

const si = (t) => buildSearchIndex(buildTextIndex([{ text: t }]));
test('"sua loi" finds "Sửa lỗi" in NFC and NFD, any case, and reports whole graphemes', () => {
  assert.deepEqual(findMatches(si('xin Sửa lỗi nhé'), 'sua loi').ranges, [[4, 11]]);
  assert.deepEqual(findMatches(si('xin Sủa lõi nhé'), 'SỬA LỖI').ranges, [[4, 11]]);
  assert.deepEqual(findMatches(si('xin Sửa lỗi nhé'.normalize('NFD')), 'sua loi').ranges, [[4, 11]]);
  assert.deepEqual(findMatches(si('Đường đi'), 'duong di').ranges, [[0, 8]]);
});
test('an empty or blank query finds nothing; spaces in the query are collapsed', () => {
  for (const q of ['', '   ', '\n']) assert.deepEqual(findMatches(si('abc'), q), { ranges: [], truncated: false });
  assert.equal(findMatches(si('lỗi  nặng'), 'loi    nang').ranges.length, 1);
});
test('special characters are literal text, not a pattern', () => {
  const s = si('a.b a+b (x) *');
  assert.equal(findMatches(s, 'a.b').ranges.length, 1); assert.equal(findMatches(s, '(x)').ranges.length, 1);
  assert.equal(findMatches(s, '*').ranges.length, 1); assert.equal(findMatches(s, 'a+b').ranges.length, 1);
});
test('matches do not overlap, are ordered, work across emoji, and are cut off at the limit', () => {
  assert.deepEqual(findMatches(si('aaaa'), 'aa').ranges, [[0, 2], [2, 4]]);
  assert.deepEqual(findMatches(si('😀 loi 😀'), 'loi').ranges, [[2, 5]]);
  const r = findMatches(si('ab '.repeat(10)), 'ab', { limit: 3 }); assert.equal(r.ranges.length, 3); assert.equal(r.truncated, true);
  const ok = findMatches(si('ab ab'), 'ab', { limit: 2 }); assert.equal(ok.ranges.length, 2); assert.equal(ok.truncated, false);
});
test('a match may span the space that joins two blocks', () => {
  const ix = buildTextIndex([{ text: 'sửa' }, { text: 'lỗi' }]);
  assert.deepEqual(findMatches(buildSearchIndex(ix), 'sua loi').ranges, [[0, 7]]);
});
test('two hits inside one grapheme never produce overlapping ranges', () => {
  // NFD "e" + two combining marks is one grapheme; folded it is "e", so "e" matches once
  const r = findMatches(si('ẹ́x'), 'e').ranges;
  assert.deepEqual(r, [[0, 1]]);
});
test('makeRangeSet answers "does anything in [a, b) light up" and counts', () => {
  const set = makeRangeSet([[2, 4], [10, 12], [20, 21]]);
  assert.deepEqual([[0, 2], [0, 3], [4, 10], [3, 11], [11, 30], [21, 99]].map(([a, b]) => set.intersects(a, b)), [false, true, false, true, true, false]);
  assert.equal(set.count, 3); assert.equal(makeRangeSet([]).intersects(0, 100), false);
});
test('toCellRanges maps grapheme ranges to cell ranges, counting wide characters as two cells', () => {
  const lay = layoutText(buildTextIndex([{ text: 'ab中cd' }]), 10);
  assert.deepEqual(toCellRanges(lay, [[1, 3], [3, 5]]), [[1, 4], [4, 6]]);
});
test('toCellRanges uses width 1 at one column, like layoutText, so ranges stay inside the layout', () => {
  const lay = layoutText(buildTextIndex([{ text: 'ab中cd' }]), 1);
  assert.deepEqual(toCellRanges(lay, [[1, 3], [0, 5]]), [[1, 3], [0, 5]]);
  assert.equal(lay.total, 5);
});
test('toCellRanges counts the spare cell when a wide character wraps', () => {
  const lay = layoutText(buildTextIndex([{ text: 'abc中d' }]), 4);
  assert.deepEqual(toCellRanges(lay, [[3, 4]]), [[4, 6]]);
});
