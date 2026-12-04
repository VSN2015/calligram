import test from 'node:test';
import assert from 'node:assert/strict';
import { splitGraphemes, cellWidth, buildTextIndex, layoutText, groupReplies } from '../web/js/text.js';
import { foldText, foldGrapheme } from '../web/js/fold.js';

const REF = (s) => Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s), (x) => x.segment);

test('splitGraphemes equals Intl.Segmenter on Vietnamese (NFC and NFD), emoji, flags, Hangul, CJK, controls and lone surrogates', () => {
  for (const s of ['Việt Nam', 'Việt', '👨‍👩‍👧x', '🇻🇳🇯🇵', 'é', '한국어', '日本語テスト', 'a​b', '\ud83dx', 'tab\there', 'ａｂｃ', '', 'a\r\nb', 'Việt Nam'.normalize('NFD')]) assert.deepEqual(splitGraphemes(s), REF(s), JSON.stringify(s));
  assert.equal(splitGraphemes('Việt').length, 4);
  assert.equal(splitGraphemes('👨‍👩‍👧x').length, 2);
  const long = 'Mình đã đọc ếẾ ạ, ờ.'.repeat(100);
  assert.deepEqual(splitGraphemes(long), REF(long));
});
test('cellWidth: Vietnamese and combining marks are 1; CJK, Hangul, emoji, ZWJ emoji, flags and fullwidth are 2', () => {
  for (const g of ['a', 'ế', 'é', 'ｱ', '​', '́']) assert.equal(cellWidth(g), 1, g);
  for (const g of ['中', '한', '😀', '👨‍👩‍👧', '🇻🇳', 'Ａ']) assert.equal(cellWidth(g), 2, g);
});
test('buildTextIndex collapses whitespace, joins blocks with one space, skips empty blocks and keeps the text verbatim', () => {
  const ix = buildTextIndex([{ text: 'Hello  \n world' }, { text: '  \t ' }, { text: 'Xin chào' }, { text: 'é' }]);
  assert.equal(ix.text, 'Hello world Xin chào é');
  assert.equal(ix.n, 22);
  assert.deepEqual([ix.blockOf(0), ix.blockOf(10), ix.blockOf(11), ix.blockOf(12), ix.blockOf(21)], [0, 0, 0, 2, 3]);
  assert.deepEqual([ix.blockRange(0), ix.blockRange(1), ix.blockRange(2)], [[0, 11], null, [12, 20]]);
  assert.equal(ix.graphemeAt(21), 'é');
  assert.equal(ix.blockOf(-1), -1); assert.equal(ix.blockOf(22), -1);
  assert.equal(ix.unitOf[22], ix.text.length);
});
test('buildTextIndex of nothing is empty', () => {
  const ix = buildTextIndex([{ text: ' ' }]);
  assert.deepEqual([ix.n, ix.cellsNeeded, ix.blockOf(0)], [0, 0, -1]);
  const lay = layoutText(ix, 4);
  assert.deepEqual([lay.rows, lay.total], [1, 0]);
});
test('layoutText: one cell per narrow grapheme, rows round up so no character is dropped', () => {
  const lay = layoutText(buildTextIndex([{ text: 'abcdefg' }]), 3);
  assert.deepEqual([lay.cols, lay.rows, lay.total], [3, 3, 7]);
  assert.equal(lay.charAt(6, true), 'g'); assert.equal(lay.charAt(7, true), ''); assert.equal(lay.graphemeAtCell(8), -1);
});
test('a wide character at the last column moves to the next row and leaves a spare cell', () => {
  const lay = layoutText(buildTextIndex([{ text: 'ab中c' }]), 3);
  assert.deepEqual(Array.from(lay.cellOf), [0, 1, 3, 5]);
  assert.equal(lay.total, 6);
  assert.equal(lay.graphemeAtCell(2), -1);                              // the spare cell
  assert.equal(lay.graphemeAtCell(4), 2);                               // second half of 中
  assert.equal(lay.charAt(4, true), ''); assert.equal(lay.charAt(4, false), '中');
});
test('cols = 1 treats wide characters as one cell; every grapheme gets a distinct, increasing cell', () => {
  const ix = buildTextIndex([{ text: '中a😀b' }]);
  const one = layoutText(ix, 1);
  assert.deepEqual(Array.from(one.cellOf), [0, 1, 2, 3]);
  assert.equal(one.charAt(0, false), '中'); assert.equal(one.graphemeAtCell(1), 1);
  const lay = layoutText(buildTextIndex([{ text: 'Mình 中文 😀 đã đọc'.repeat(50) }]), 7);
  for (let g = 1; g < lay.index.n; g++) assert.ok(lay.cellOf[g] > lay.cellOf[g - 1]);
  assert.ok(lay.cellOf[lay.index.n - 1] < lay.rows * lay.cols);
});
test('the cell count of mixed text is the sum of widths', () => {
  const ix = buildTextIndex([{ text: 'Việt 中文 😀' }]);
  assert.equal(ix.cellsNeeded, 5 + 4 + 1 + 2);                           // "Việt " + "中文" + " " + emoji
});
test('groupReplies groups by msg, falls back to uuid, and survives prototype-like ids', () => {
  const g = groupReplies([{ uuid: 'u1', msg: 'm1' }, { uuid: 'u2', msg: 'm1' }, { uuid: 'u3', msg: null }, { uuid: 'u4', msg: '__proto__' }, { uuid: 'u5', msg: 'constructor' }]);
  assert.deepEqual(g.blocksOf(g.keyOf(1)), [0, 1]); assert.deepEqual(g.blocksOf(g.keyOf(2)), [2]);
  assert.deepEqual(g.blocksOf('__proto__'), [3]); assert.deepEqual(g.blocksOf('constructor'), [4]);
});
test('fold: case, accents and đ go away, in NFC and NFD alike', () => {
  assert.equal(foldText('Sửa lỗi Đà Nẵng'), 'sua loi da nang');
  assert.equal(foldText('Sủa lõi'), 'sua loi');
  assert.equal(foldGrapheme('ế'), 'e');
});
test('fold: final sigma folds the same per grapheme and per text', () => {
  assert.equal(foldText('ΟΔΟΣ'), Array.from('ΟΔΟΣ', foldGrapheme).join(''));
  assert.equal(foldText('ΟΔΟΣ'), 'οδοσ');
});
test('blockRange and layoutText cope with odd input', () => {
  const ix = buildTextIndex([{ text: 'a' }, { text: '' }, { text: 'b' }]);
  assert.deepEqual([ix.blockRange(2), ix.blockRange(1), ix.blockRange(9)], [[2, 3], null, null]);
  assert.equal(layoutText(ix, NaN).cols, 1);
});
test('splitGraphemes: mixed long text equals Intl.Segmenter; clusters across run edges stay whole', () => {
  const bits = ['Việt', ' — ', '’x“', 'é', '😀', '👨‍👩‍👧', '🇻🇳🇯🇵', '한', 'a\r\nb', '؀a', 'á́', '→…', 'ế'];
  let s = '', seed = 7;
  for (let i = 0; i < 3000; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; s += bits[seed % bits.length]; }
  assert.deepEqual(splitGraphemes(s), REF(s));
  const ix = buildTextIndex([{ text: s }]);
  const g = REF(ix.text);
  assert.equal(ix.n, g.length);
  assert.equal(ix.graphemeAt(5), g[5]); assert.equal(ix.graphemeAt(ix.n - 1), g[g.length - 1]);
});
