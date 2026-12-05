import { createSampler } from '/web/js/sampler.js';

const errors = [];
window.addEventListener('error', (e) => errors.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));

const load = (src) => new Promise((resolve) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => resolve(null);
  img.src = src;
});

const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 6);
const out = { errors, readable: false, size: [0, 0], left: [], right: [], ramp: [], hostileLoaded: false, hostileRan: false };

try {
  const img = await load('/fixture.svg');
  if (!img) throw new Error('fixture.svg did not load');
  out.size = [img.naturalWidth, img.naturalHeight];
  const s = createSampler(img, img.naturalWidth, img.naturalHeight);
  const px = (u, v) => { const d = s.region(u - 0.01, v - 0.01, u + 0.01, v + 0.01, 1, 1).data; return [d[0], d[1], d[2]]; };
  try { out.left = px(0.25, 0.4); out.readable = true; } catch (e) { errors.push(`${e.name}: ${e.message}`); }
  if (out.readable) {
    out.right = px(0.75, 0.4);
    out.ramp = [0.1, 0.5, 0.9].map((u) => { const c = px(u, 0.9); return (c[0] + c[1] + c[2]) / 3; });
  }
} catch (e) { errors.push(String(e.message ?? e)); }

const hostile = await load('/hostile.svg');
out.hostileLoaded = !!hostile && hostile.naturalWidth > 0;
await new Promise((r) => setTimeout(r, 300)); // give a would-be script or beacon time to fire
out.hostileRan = window.__pwned === 1;

const bad = [];
if (errors.length) bad.push(errors[0]);
if (!out.readable) bad.push('canvas not readable');
if (!(out.size[0] > 0)) bad.push('fixture size 0');
if (out.readable && !(near(out.left, [255, 0, 0]) && near(out.right, [0, 0, 255]))) bad.push('wrong colours');
if (out.readable && !(out.ramp[0] < out.ramp[1] && out.ramp[1] < out.ramp[2])) bad.push('gradient not monotonic');
if (out.hostileRan) bad.push('hostile script ran');
document.getElementById('verdict').textContent = bad.length ? `FAIL: ${bad.join('; ')}` : 'PASS';
document.getElementById('result').textContent = JSON.stringify(out);
