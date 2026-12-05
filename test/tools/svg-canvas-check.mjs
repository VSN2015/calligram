// Manual check for Firefox, Safari, Edge: serves the SVG canvas page and prints its address. Stop with Ctrl+C.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { staticServer } from '../helpers/browser.mjs';
import { sanitizeSvg } from '../../lib/svg.mjs';

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// Left half red, right half blue, a black-to-white strip along the bottom; 1600x1000 so the rebuilt size is 1024x640.
export const FIXTURE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000000"/><stop offset="1" stop-color="#ffffff"/></linearGradient></defs><rect width="800" height="800" fill="#ff0000"/><rect x="800" width="800" height="800" fill="#0000ff"/><rect y="800" width="1600" height="200" fill="url(#g)"/></svg>';
// Both the script and the onload attribute would turn the visible green rect red and hit /beacon, were either to run.
const ATTACK = "document.querySelector('rect').setAttribute('fill','#f00'); fetch('/beacon')";
export const HOSTILE = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" onload="${ATTACK}"><script>${ATTACK}</script><image href="/beacon" width="10" height="10"/><rect width="100" height="100" fill="#0f0"/></svg>`;
// What the page would see had the attack run: the control that proves the detector can fire.
export const RAN = HOSTILE.replace('fill="#0f0"', 'fill="#f00"');

// Same headers production will use for SVG.
const headers = { 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" };

export function fixtureServer() {
  const hits = { beacon: 0 };
  const r = sanitizeSvg(FIXTURE);
  if (!r.ok) throw new Error(`fixture rejected: ${r.code}`);
  return staticServer(REPO, { extra: {
    '/fixture.svg': { type: 'image/svg+xml', body: r.svg, headers },
    '/hostile.svg': { type: 'image/svg+xml', body: HOSTILE, headers },
    '/ran.svg': { type: 'image/svg+xml', body: RAN, headers },
    '/beacon': { type: 'image/png', body: '', onHit: () => { hits.beacon++; } },
  } }).then((srv) => ({ ...srv, hits }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const srv = await fixtureServer();
  console.log(`Open ${srv.origin}/test/browser/svg-canvas.html in the browser to check`);
  let shown = 0;
  setInterval(() => { if (srv.hits.beacon !== shown) { shown = srv.hits.beacon; console.log(`beacon hits so far: ${shown} (should be 0)`); } }, 1000).unref();
  process.on('SIGINT', () => { console.log(`beacon hits: ${srv.hits.beacon} (should be 0)`); process.exit(0); });
}
