import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTextIndex, layoutText, groupReplies } from '../web/js/text.js';
import { makeT } from '../web/js/strings.js';
import { replyView, keyAtPoint, hintText, deleteBodyFor, deleteErrorKey, DEFAULT_STYLE } from '../web/js/reply.js';
import { DEFAULT_STYLE as SERVER_DEFAULT } from '../lib/pictures.mjs';

const t = makeT('en');
const HOSTILE = '<img src=x onerror=alert(1)>';
const blocks = [
  { uuid: 'a', msg: 'm1', session: 'abcdefghijkl', ts: '2026-12-03T07:00:00.000Z', text: `hello ${HOSTILE}` },
  { uuid: 'b', msg: 'm2', session: 's2', ts: '2026-12-03T07:01:00.000Z', text: '   \n ' },
  { uuid: 'c', msg: 'm1', session: 'abcdefghijkl', ts: '2026-12-03T07:02:00.000Z', text: 'second part' },
  { uuid: 'd', msg: null, session: 42, ts: '2026-12-03T07:03:00.000Z', text: 'tail' },
];
const index = buildTextIndex(blocks), groups = groupReplies(blocks), layout = layoutText(index, 10);

test('replyView returns hostile text verbatim as plain text and joins a reply split over blocks', () => {
  const v = replyView(blocks, groups, index, layout, 'm1', 'en', t);
  assert.equal(v.text, `hello ${HOSTILE}\n\nsecond part`);
  assert.ok(v.meta.includes('abcdefgh') && !v.meta.includes('abcdefghi'));
  assert.equal(v.cells.length, 2);
});

test('replyView filters a whitespace-only block (null blockRange) and survives a non-string session', () => {
  const v = replyView(blocks, groups, index, layout, 'm2', 'en', t);
  assert.equal(v.cells, null);
  const w = replyView(blocks, groups, index, layout, 'uuid:d', 'en', t);
  assert.equal(w.text, 'tail');
  assert.ok(w.meta.includes('42'));
  assert.equal(replyView(blocks, groups, index, layout, 'nope', 'en', t), null);
});

test('keyAtPoint maps a cell to its reply key and gives null past the end or off the picture', () => {
  const at = (cell) => keyAtPoint({ cellAt: () => cell }, layout, index, groups, 0, 0);
  assert.equal(at(0), 'm1');
  assert.equal(at(layout.cols * layout.rows), null);
  assert.equal(at(-1), null);
  assert.equal(at(layout.cols * layout.rows - 1) === null || typeof at(layout.cols * layout.rows - 1) === 'string', true);
  const sparse = layoutText(buildTextIndex([blocks[0]]), 1000);
  assert.equal(keyAtPoint({ cellAt: () => 999 }, sparse, sparse.index, groupReplies([blocks[0]]), 0, 0), null);
});

test('the hint says how many characters a letter stands for and how many times to zoom', () => {
  const s = hintText({ kind: 'represent', perBlock: 9, zoomMore: 3 }, t);
  assert.ok(s.includes('9') && s.includes('3'));
  assert.equal(hintText(null, t), '');
  assert.ok(hintText({ kind: 'almost' }, t).length > 0);
});

test('the web default style equals the server default', () => assert.equal(DEFAULT_STYLE, SERVER_DEFAULT));

test('deleteBodyFor sends msg when the block has one and uuid when msg is null, and null for an unknown key', () => {
  assert.deepEqual(deleteBodyFor(blocks, groups, 'm1'), { msg: 'm1' });
  assert.deepEqual(deleteBodyFor(blocks, groups, 'uuid:d'), { uuid: 'd' });
  assert.equal(deleteBodyFor(blocks, groups, 'nope'), null);
});

test('deleteErrorKey maps busy, removed_unreadable, not_found and anything else to their own keys', () => {
  assert.equal(deleteErrorKey({ code: 'busy' }), 'reply.err.busy');
  assert.equal(deleteErrorKey({ code: 'removed_unreadable' }), 'picture.removed');
  assert.equal(deleteErrorKey({ code: 'not_found' }), 'reply.err.gone');
  assert.equal(deleteErrorKey({ code: 'x' }), 'err.generic');
  assert.equal(deleteErrorKey(null), 'err.generic');
});
