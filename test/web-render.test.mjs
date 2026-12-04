import test from 'node:test';
import assert from 'node:assert/strict';
import { STYLES } from '../web/js/paint.js';
import * as R from '../web/js/renderer.js';

// A recording stand-in for a 2D context. Like a real one, assigning a lineWidth <= 0 is ignored.
function fakeG() {
  const log = [];
  let lineWidth = 1;
  const g = {
    log, font: '', fillStyle: '', strokeStyle: '',
    get lineWidth() { return lineWidth; }, set lineWidth(v) { if (v > 0) lineWidth = v; },
    canvas: { width: 100, height: 100 },
    fillText(ch) { log.push({ op: 'fill', ch, font: g.font, style: g.fillStyle }); },
    strokeText(ch) { log.push({ op: 'stroke', ch, font: g.font, style: g.strokeStyle, lw: lineWidth }); },
  };
  return new Proxy(g, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
}
const envOf = (g, pixels, lit = () => 0) => ({
  g, w: 100, h: 100, bw: 10, bh: 20, ox: 0, oy: 0, k: 1, c0: 0, r0: 0, nc: pixels.length, nr: 1,
  colors: { data: Uint8ClampedArray.from(pixels.flatMap((p) => [p, p, p, 255])) },
  charAt: () => 'a', litAt: lit, makeCanvas: () => ({ width: 1, height: 1, getContext: () => fakeG() }),
});

test('litFn lights a block when the pair, or any of its k row segments, meets a range; current beats match beats reply', () => {
  assert.equal(R.litFn({ reply: null, matches: null, current: null }, 10, 10, 1)(0, 0), 0);
  const h = { reply: [[0, 100]], matches: [[5, 8]], current: [6, 7] };            // current is ONE pair
  const lit = R.litFn(h, 10, 10, 1);
  assert.deepEqual([4, 5, 6, 7].map((c) => lit(c, 0)), [1, 2, 3, 2]);
  assert.equal(R.litFn({ reply: null, matches: null, current: [6, 7] }, 10, 10, 1)(6, 0), 3);
  // k = 3 on 10 columns: block (1, 0) covers cells 3..5 of rows 0, 1, 2. A range on row 2 only, column 5, still lights it.
  const only = R.litFn({ reply: null, matches: [[25, 26]], current: null }, 10, 10, 3);
  assert.equal(only(1, 0), 2); assert.equal(only(0, 0), 0); assert.equal(only(2, 0), 0);
  assert.equal(R.litFn({ reply: null, matches: [[39, 40]], current: null }, 10, 10, 3)(3, 1), 2);   // last block of a short row
});

test('paper strokes only its darkest letters; width 0 is not left at the previous width', () => {
  const g = fakeG();
  STYLES.paper.paint(envOf(g, [255, 128, 0]));                                    // light, middle, black -> levels 0, 2/3, 5
  const strokes = g.log.filter((e) => e.op === 'stroke');
  assert.equal(strokes.length, 1);
  assert.ok(Math.abs(strokes[0].lw - 20 * 0.1) < 1e-9);
});

test('highlighting changes only the colour: fill keeps its size and stroke, paper keeps each letter’s level', () => {
  for (const name of ['fill', 'paper', 'glow']) {
    const plain = fakeG(); STYLES[name].paint(envOf(plain, [0, 255]));
    const lit = fakeG(); STYLES[name].paint(envOf(lit, [0, 255], (bc) => (bc === 0 ? 3 : 0)));
    // every draw with the highlight colour uses a font and operation the plain render also used
    const fontsPlain = new Set(plain.log.map((e) => `${e.op} ${e.font}`));
    const litLast = lit.log.filter((e) => /^(#|rgb\(2)/.test(e.style) && e.style !== plain.log[0]?.style);
    assert.ok(litLast.length > 0, name);
    for (const e of litLast) assert.ok(fontsPlain.has(`${e.op} ${e.font}`), `${name}: ${e.op} ${e.font}`);
  }
  const g = fakeG(); STYLES.fill.paint(envOf(g, [0], () => 2));
  assert.deepEqual(g.log.map((e) => e.op), ['fill', 'stroke']);                  // the lit letter is still stroked
  assert.ok(g.log[0].font.includes(String(20 * 1.12)));
});

test('the renderer takes CSS pixels and scales them by px itself; info exposes px', () => {
  const kids = () => new Proxy({ width: 1, height: 1 }, { get: (t, k) => (k in t ? t[k] : k === 'getContext' ? () => fakeG() : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: kids };
  try {
    const canvas = { width: 0, height: 0, clientWidth: 200, clientHeight: 150, getContext: () => fakeG() };
    const sampler = { region: (u0, v0, u1, v1, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(128) }) };
    const r = R.createRenderer({ canvas, source: { cols: 400, rows: 200, charAt: () => 'a' }, sampler, style: 'fill', px: 2 });
    r.resize();
    assert.deepEqual([canvas.width, canvas.height, r.info().px], [400, 300, 2]);
    const before = r.cellAt(100, 75);                                             // CSS pixels: the middle of the frame
    r.zoomBy(100, 75, 3);
    assert.ok(r.info().scale > 2.9);
    assert.equal(r.cellAt(100, 75), before);                                      // the point under the cursor stayed put
    r.panBy(-10, 0); r.zoomToReading(100, 75);
  } finally { delete globalThis.document; }
});
