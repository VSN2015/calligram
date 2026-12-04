import test from 'node:test';
import assert from 'node:assert/strict';
import { STYLES } from '../web/js/paint.js';
import { STYLES as SAVED_STYLES } from '../lib/pictures.mjs';
import { pyramidLevel } from '../web/js/sampler.js';
import { cycleSource, centerView } from '../web/js/renderer.js';
import { buildTextIndex } from '../web/js/text.js';
import { fitView } from '../web/js/view.js';
import { CW } from '../web/js/grid.js';

test('the three styles have the flat backgrounds the spec chose', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(STYLES).map(([k, v]) => [k, v.background])), { glow: '#000000', fill: '#07060b', paper: '#f2eadb' });
});
test('the browser style names are exactly the ones the server accepts', () => {
  assert.deepEqual(Object.keys(STYLES).sort(), [...SAVED_STYLES].sort());
});
test('pyramidLevel picks the smallest picture that still has a pixel per sample', () => {
  assert.equal(pyramidLevel(4000, 2500, 100, 62), 5);     // 4000 / 2^5 = 125 >= 100
  assert.equal(pyramidLevel(4000, 2500, 4000, 2500), 0); assert.equal(pyramidLevel(4000, 2500, 9000, 9000), 0);
  assert.equal(pyramidLevel(1000, 1000, 3, 3), 8);        // 1000 / 256 = 3.9 >= 3
});
test('cycleSource fills a thumbnail grid with the picture’s own characters, wrapping round, and leaves the spare cell empty', () => {
  const s = cycleSource(buildTextIndex([{ text: 'abc' }]), 7, 1.6);
  assert.deepEqual([s.cols, s.rows], [4, 2]);
  assert.equal([0, 1, 2, 3, 4, 5, 6].map((i) => s.charAt(i, true)).join(''), 'abcabca');
  assert.equal(s.charAt(7, true), '');
  assert.equal(cycleSource(buildTextIndex([]), 7, 1.6).charAt(0, true), '');   // no text at all: nothing to repeat
});
test('centerOn puts the middle of the range mid-frame and reaches reading level, never shrinking a closer view', () => {
  const { s0, view } = fitView(1000, 600, 5000, 1900);
  const lim = { cw: 1000, ch: 600, cols: 5000, rows: 1900, s0, px: 1 };
  const range = [1900 * 5000 / 2 + 2000, 1900 * 5000 / 2 + 2100];            // row 950, columns 2000..2100
  const v = centerView(view, range, lim);
  assert.equal(v.s, 15);
  assert.ok(Math.abs(v.ox + 2050 * CW * v.s - 500) < 1e-6 && Math.abs(v.oy + 950.5 * v.s - 300) < 1e-6);
  assert.equal(centerView({ ...v, s: 25 }, range, lim).s, 25);
});
