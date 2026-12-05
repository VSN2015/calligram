import test from 'node:test';
import assert from 'node:assert/strict';
import { findBrowser, NO_BROWSER, runPage, extractResult } from './helpers/browser.mjs';
import { fixtureServer } from './tools/svg-canvas-check.mjs';

const skip = !findBrowser() && NO_BROWSER;
const near = (got, want, tol) => got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) <= tol, `${got} vs ${want}`));

// Returns the page's JSON, the verdict line, and the number of requests the hostile SVG made to /beacon.
async function runFixturePage(t) {
  const srv = await fixtureServer();
  t.after(srv.close);
  const html = await runPage(`${srv.origin}/test/browser/svg-canvas.html`);
  const hostileHits = srv.hits.beacon;
  await fetch(`${srv.origin}/beacon`);
  assert.equal(srv.hits.beacon, hostileHits + 1);   // control: the counter does see a request
  return { out: JSON.parse(extractResult(html)), verdict: /<h1 id="verdict">([^<]*)<\/h1>/.exec(html)?.[1], hostileHits };
}

test('a sanitised SVG drawn on a canvas is readable, with the right colours and a working gradient', { skip }, async (t) => {
  const { out } = await runFixturePage(t);
  assert.deepEqual(out.errors, []);
  assert.equal(out.readable, true);
  assert.deepEqual(out.size, [1024, 640]);
  near(out.left, [255, 0, 0], 6); near(out.right, [0, 0, 255], 6);
  assert.ok(out.ramp[0] < out.ramp[1] && out.ramp[1] < out.ramp[2] && out.ramp[2] - out.ramp[0] > 120, `ramp ${out.ramp}`);
});
test('even an unfiltered hostile SVG loaded through img runs no script and fetches nothing', { skip }, async (t) => {
  const { out, hostileHits } = await runFixturePage(t);
  assert.equal(out.hostileLoaded, true);              // it did load, so "did not run" is not vacuous
  assert.equal(out.controlDetected, true);            // the same check does fire on a rect turned red
  assert.equal(out.hostileRan, false);
  assert.equal(hostileHits, 0);
});
test('the verdict line says PASS when all of this holds', { skip }, async (t) => {
  const { verdict } = await runFixturePage(t);
  assert.equal(verdict, 'PASS');
});
