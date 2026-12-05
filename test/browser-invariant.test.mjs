import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBrowser, NO_BROWSER, runPage, staticServer, extractResult } from './helpers/browser.mjs';

const browser = findBrowser();
const skip = !browser && NO_BROWSER;

// Each test runs the page on its own server; nothing is shared between tests.
async function run(t) {
  const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const srv = await staticServer(repoRoot);
  t.after(srv.close);
  return JSON.parse(extractResult(await runPage(`${srv.origin}/test/browser/invariant.html`)));
}

test('with every character replaced by a space, every pixel is the style background: overview, close zoom and thumbnail', { skip }, async (t) => {
  const out = await run(t);
  assert.deepEqual(out.errors, []);
  assert.equal(out.cases.length, 15);                                      // 3 styles x (fit, close, thumb, thumb-empty, export)
  assert.deepEqual(out.cases.map((c) => `${c.style}/${c.view}`).sort(), ['fill', 'glow', 'paper'].flatMap((s) => ['close', 'export', 'fit', 'thumb', 'thumb-empty'].map((v) => `${s}/${v}`)).sort());
  for (const c of out.cases) { assert.equal(c.differing, 0, `${c.style} ${c.view}`); assert.equal(c.flat, true); }
  const size = { fit: [800, 500], close: [800, 500], thumb: [200, 125], 'thumb-empty': [160, 100], export: [2400, 1500] };                // a case that drew nothing would still be "flat"
  for (const c of out.cases) assert.deepEqual([c.width, c.height], size[c.view], `${c.style} ${c.view}`);
});
test('a picture with no text draws a thumbnail that is one flat colour, equal to the style background', { skip }, async (t) => {
  const out = await run(t);
  const cases = out.cases.filter((c) => c.view === 'thumb-empty');
  assert.equal(cases.length, 3);
  for (const c of cases) { assert.equal(c.state, 'empty'); assert.equal(c.differing, 0, c.style); assert.equal(c.flat, true); }
});
test('with reply, match and current highlights set and no letters, every pixel is still the one flat colour', { skip }, async (t) => {
  const out = await run(t);
  assert.deepEqual(out.errors, []);
  assert.equal(out.lit.length, 6);
  for (const c of out.lit) assert.equal(c.differing, 0, `${c.style} ${c.view}`);
  assert.equal(out.litControls.length, 6);                                 // with letters the highlighted render is not empty
  for (const c of out.litControls) assert.ok(c.differing > c.pixels / 100, `${c.style} ${c.view}`);
});
test('the same renders with text are not empty, so the check above is not vacuous', { skip }, async (t) => {
  const out = await run(t);
  assert.equal(out.controls.length, 9);
  for (const c of out.controls) assert.ok(c.differing > c.pixels / 100, `${c.style} ${c.view}`);
  assert.equal(out.unpaintedDetected, true);                               // an unpainted canvas is counted as a violation
  assert.equal(out.tileDetected, true);                                    // a background tile is counted as a violation
});
test('the colour of a region does not change with zoom: one coarse sample equals the mean of fine samples', { skip }, async (t) => {
  const out = await run(t);
  assert.ok(out.colour.maxDelta >= 0 && out.colour.maxDelta <= 3, `maxDelta ${out.colour.maxDelta}`);   // per channel, 0..255
});
test('a fully transparent subject samples as white paper', { skip }, async (t) => {
  const out = await run(t);
  assert.deepEqual(out.transparent, { r: 255, g: 255, b: 255 });
});
test('the representative letter of a block is the first letter of that block', { skip }, async (t) => {
  const out = await run(t);
  assert.equal(out.repChar, true);       // with k > 1, the character drawn for block (bc, br) is layout.charAt(blockCell(cols, k, bc, br))
});
test('exporting a picture with every letter replaced by a space gives one flat colour at 2400 pixels on the long side, for each style', { skip }, async (t) => {
  const out = await run(t), cases = out.cases.filter((c) => c.view === 'export');
  assert.equal(cases.length, 3);
  for (const c of cases) { assert.equal(c.type, 'image/png'); assert.equal(Math.max(c.width, c.height), 2400, c.style); assert.deepEqual([c.width, c.height], [c.wantW, c.wantH]); assert.equal(c.differing, 0, c.style); }
});
