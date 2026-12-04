import test from 'node:test';
import assert from 'node:assert/strict';
import { stepIndex, isBlank, queryFromSearch, highlightsFor, countText } from '../web/js/find.js';
import { makeT } from '../web/js/strings.js';

test('stepIndex walks forward and back with wrap-around', () => {
  assert.equal(stepIndex(-1, 3, 1), 0);
  assert.equal(stepIndex(-1, 3, -1), 2);
  assert.equal(stepIndex(2, 3, 1), 0);
  assert.equal(stepIndex(0, 3, -1), 2);
  assert.equal(stepIndex(1, 3, 1), 2);
  assert.equal(stepIndex(0, 0, 1), -1);
});

test('isBlank is true for empty and whitespace-only queries', () => {
  assert.ok(isBlank('') && isBlank('  \t') && isBlank(null));
  assert.ok(!isBlank(' a '));
});

test('queryFromSearch reads q once, decoded, and defaults to empty', () => {
  assert.equal(queryFromSearch('?p=a&i=1&q=sua%20loi'), 'sua loi');
  assert.equal(queryFromSearch('?p=a'), '');
  assert.equal(queryFromSearch('?q=(('), '((');
});

test('highlightsFor marks the current cell range and clears when empty', () => {
  const cells = [[1, 3], [5, 6]];
  assert.deepEqual(highlightsFor(cells, 1), { matches: cells, current: [5, 6] });
  assert.deepEqual(highlightsFor(cells, -1), { matches: cells, current: null });
  assert.deepEqual(highlightsFor([], 0), { matches: null, current: null });
  assert.deepEqual(highlightsFor(null, 0), { matches: null, current: null });
});

test('countText covers none, one, many and truncated in both languages', () => {
  const en = makeT('en'), vi = makeT('vi');
  assert.equal(countText(0, false, en), 'No matches');
  assert.equal(countText(1, false, en), '1 match');
  assert.equal(countText(3, false, en), '3 matches');
  assert.equal(countText(100000, true, en), 'More than 100,000 matches');
  assert.equal(countText(3, false, vi), '3 chỗ');
  assert.equal(countText(0, false, vi), 'Không có chỗ nào');
});
