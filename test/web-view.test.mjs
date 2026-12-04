import test from 'node:test';
import assert from 'node:assert/strict';
import { CW, gridFor } from '../web/js/grid.js';
import { fitView, zoomView, readingView, blockPlan, blockCell, cellAt, hintFor } from '../web/js/view.js';

test('gridFor holds every cell and keeps the frame close to the image shape', () => {
  assert.deepEqual(gridFor(2000, 1.6), { cols: 73, rows: 28 });
  assert.deepEqual(gridFor(8000, 1.6), { cols: 146, rows: 55 });
  assert.deepEqual(gridFor(10_000_000, 1.6), { cols: 5164, rows: 1937 });
  assert.deepEqual(gridFor(1, 1.6), { cols: 1, rows: 1 });
  for (const n of [1, 2, 3, 7, 99, 2000, 12345]) for (const a of [0.2, 1, 1.6, 5, NaN, -1]) {
    const { cols, rows } = gridFor(n, a);
    assert.ok(cols >= 1 && rows >= 1 && cols * rows >= n && cols * rows - n < cols, `${n} ${a}`);   // no cell is lost; only the last row may be partial
  }
});
test('fitView puts the whole picture inside the frame, centred', () => {
  const { s0, view } = fitView(1000, 600, 73, 28);
  assert.ok(73 * CW * s0 <= 1000 + 1e-9 && 28 * s0 <= 600 + 1e-9);
  assert.ok(Math.abs(view.ox - (1000 - 73 * CW * s0) / 2) < 1e-9);
});
test('zoomView keeps the point under the cursor still and stays inside the limits', () => {
  const lim = { cw: 1000, ch: 600, cols: 5164, rows: 1937, px: 1 }; const { s0, view } = fitView(1000, 600, 5164, 1937); lim.s0 = s0;
  const z = zoomView(view, 400, 300, 8, lim);
  const unit = (v) => [(400 - v.ox) / v.s, (300 - v.oy) / v.s];
  assert.ok(Math.abs(unit(view)[0] - unit(z)[0]) < 1e-6 && Math.abs(unit(view)[1] - unit(z)[1]) < 1e-6);
  assert.equal(zoomView(view, 0, 0, 1e9, lim).s, 30);                       // MAX_CSS_PX * px
  assert.equal(zoomView(view, 0, 0, 1e-9, lim).s, s0);
});
test('a tiny picture whose fit is already bigger than the maximum can still be viewed', () => {
  const { s0, view } = fitView(1000, 600, 1, 1);
  assert.ok(s0 > 30);
  assert.equal(zoomView(view, 500, 300, 3, { cw: 1000, ch: 600, cols: 1, rows: 1, s0, px: 1 }).s, s0);
});
test('blockPlan: k grows as the picture shrinks; blocks are clipped to what is visible', () => {
  const g = { cw: 1000, ch: 600, px: 1, cols: 5164, rows: 1937 };
  const { view } = fitView(1000, 600, 5164, 1937);
  const p = blockPlan(view, g);
  assert.equal(p.k, Math.ceil(5 / view.s));
  assert.ok(p.k > 1 && p.c1 <= Math.ceil(5164 / p.k) && p.r1 <= Math.ceil(1937 / p.k) && p.c0 === 0 && p.r0 === 0);
  assert.equal(blockPlan({ s: 15, ox: 0, oy: 0 }, g).k, 1);
  assert.equal(blockPlan({ s: 3, ox: 0, oy: 0 }, g).k, 2);
  const q = blockPlan({ s: 15, ox: -150, oy: -45 }, g);                      // scrolled: only visible blocks
  assert.ok(q.c0 === Math.floor(150 / (CW * 15)) && q.r0 === 3 && q.c1 === Math.ceil(1150 / (CW * 15)) && q.r1 === Math.ceil(645 / 15));
});
test('the representative character of a block is its first cell', () => {
  assert.equal(blockCell(10, 3, 2, 1), 36);                                  // row 3, column 6
  assert.equal(blockCell(10, 1, 4, 2), 24);
});
test('cellAt maps a pixel to a cell and rejects points outside the picture', () => {
  const view = { s: 10, ox: 20, oy: 5 };                                     // cell width 6 px, height 10 px
  assert.equal(cellAt(view, 20 + 6 * 3 + 1, 5 + 10 * 2 + 1, { cols: 8, rows: 4 }), 2 * 8 + 3);
  for (const [x, y] of [[19, 10], [20, 4], [20 + 6 * 8, 10], [25, 5 + 10 * 4]]) assert.equal(cellAt(view, x, y, { cols: 8, rows: 4 }), -1);
});
test('one reading step takes any zoom level to readable text; an already readable view is not shrunk', () => {
  const lim = { cw: 1000, ch: 600, cols: 5164, rows: 1937, px: 2 }; const { s0, view } = fitView(1000 * 2, 600 * 2, 5164, 1937); lim.s0 = s0; lim.cw = 2000; lim.ch = 1200;
  const r = readingView(view, 800, 500, lim);
  assert.equal(r.s, 15 * 2);
  assert.equal(blockPlan(r, { cw: 2000, ch: 1200, px: 2, cols: 5164, rows: 1937 }).k, 1);
  assert.equal(readingView(r, 800, 500, lim).s, 30);                          // already there: unchanged
  assert.equal(readingView({ ...r, s: 45 }, 800, 500, lim).s, 45);            // already bigger: never shrunk
});
test('hintFor says how many characters each letter stands for, then nudges, then is silent', () => {
  assert.deepEqual(hintFor({ k: 4 }, 1.2, 1), { kind: 'represent', perBlock: 16, zoomMore: 12 }); // k=4 reaches 5 px letters; 15 px reading size is 3x further
  assert.deepEqual(hintFor({ k: 1 }, 7, 1), { kind: 'almost' });
  assert.equal(hintFor({ k: 1 }, 15, 1), null);
});
