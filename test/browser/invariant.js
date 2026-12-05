import { buildTextIndex, layoutText } from '/web/js/text.js';
import { gridFor } from '/web/js/grid.js';
import { fitView, blockPlan, blockCell } from '/web/js/view.js';
import { createSampler } from '/web/js/sampler.js';
import { createRenderer, renderThumb } from '/web/js/renderer.js';
import { STYLES } from '/web/js/paint.js';
import { drawThumb } from '/web/js/thumb.js';
import { exportPng, exportSize } from '/web/js/export.js';

const errors = [];
window.addEventListener('error', (e) => errors.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));

// The subject: red -> blue -> dark yellow gradient with a white disc. No pixel equals any style background.
function subject(transparent) {
  const c = document.createElement('canvas'); c.width = 800; c.height = 500;
  if (transparent) return c;
  const g = c.getContext('2d'), grad = g.createLinearGradient(0, 0, 800, 500);
  grad.addColorStop(0, '#e03030'); grad.addColorStop(0.5, '#3050e0'); grad.addColorStop(1, '#a08a10');
  g.fillStyle = grad; g.fillRect(0, 0, 800, 500);
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(400, 250, 140, 0, 7); g.fill();
  return c;
}

const VI = 'Mình đã đọc xong cấu trúc dự án, lỗi xảy ra khi ảnh có chiều rộng lẻ. ';
const index = buildTextIndex([{ text: VI.repeat(50) }, { text: '你好，世界！日本語のテキスト。😀🎉 ' + '漢字'.repeat(40) }]);
const aspect = 1.6, cols = gridFor(index.cellsNeeded, aspect).cols;
const layout = layoutText(index, cols);
const noText = { cols: layout.cols, rows: layout.rows, charAt: () => ' ' };   // same cells, every character a space
const sampler = createSampler(subject(false), 800, 500);

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function differing(canvas, bg) {
  const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] !== bg[0] || d[i + 1] !== bg[1] || d[i + 2] !== bg[2] || d[i + 3] !== 255) n++;   // an unpainted (transparent) pixel is a violation too
  return n;
}
function makeCanvas(w, h, attach) {
  const c = document.createElement('canvas');
  if (attach) { c.style.display = 'block'; c.style.width = w + 'px'; c.style.height = h + 'px'; document.body.append(c); } else { c.width = w; c.height = h; }
  return c;
}
// Decodes through an <img> on a blob: URL, not createImageBitmap: the browser counts a pending resource load as work in progress, but not a decode on
// another thread, so under --virtual-time-budget the budget ran out during createImageBitmap and the page was dumped still "pending".
function decodePng(blob) {
  const url = URL.createObjectURL(blob), img = new Image();
  return new Promise((resolve, reject) => { img.onload = () => { URL.revokeObjectURL(url); resolve(img); }; img.onerror = () => reject(new Error('png_decode_failed')); img.src = url; });
}
// Returns the canvas after drawing `source` in `style` at the given view.
function render(source, style, view, highlights) {
  if (view === 'thumb') { const c = makeCanvas(200, 125); renderThumb(c, { source, sampler, style }); return c; }
  const c = makeCanvas(800, 500, true), r = createRenderer({ canvas: c, source, sampler, style, px: 1 });
  r.resize();
  if (view === 'close') { r.zoomBy(400, 250, 4); r.crisp(); }
  if (highlights) r.setHighlights(highlights);
  return c;
}

const result = { cases: [], controls: [], lit: [], litControls: [], colour: { maxDelta: -1 }, transparent: null, repChar: false, tileDetected: false, unpaintedDetected: false, errors };
try {
  for (const style of Object.keys(STYLES)) for (const view of ['fit', 'close', 'thumb']) {
    const bg = hex(STYLES[style].background);
    const cv = render(noText, style, view);
    const flat = differing(cv, bg);
    result.cases.push({ style, view, flat: flat === 0, differing: flat, width: cv.width, height: cv.height });
    const c = render(layout, style, view);
    result.controls.push({ style, view, differing: differing(c, bg), pixels: c.width * c.height });
  }

  // Export: the PNG blob of a text-free picture, decoded back, is one flat colour at the fixed size.
  for (const style of Object.keys(STYLES)) {
    const blob = await exportPng({ layout: noText, sampler, style }), bmp = await decodePng(blob);
    const cv = makeCanvas(bmp.width, bmp.height); cv.getContext('2d').drawImage(bmp, 0, 0);
    const flat = differing(cv, hex(STYLES[style].background)), want = exportSize(1.6);
    result.cases.push({ style, view: 'export', flat: flat === 0, differing: flat, width: cv.width, height: cv.height, type: blob.type, wantW: want.w, wantH: want.h });
  }

  // A picture with no text: the thumbnail is drawn through drawThumb (fetch faked) and is one flat colour.
  const realFetch = window.fetch;
  window.fetch = async () => new Response(JSON.stringify({ blocks: [{ text: ' \n\t ' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  try {
    for (const style of Object.keys(STYLES)) {
      const cv = makeCanvas(1, 1), out = await drawThumb(cv, { base: '/api/x', record: { style }, dpr: 1, t: (k) => k, locale: 'en' });
      const flat = differing(cv, hex(STYLES[style].background));
      result.cases.push({ style, view: 'thumb-empty', flat: flat === 0, differing: flat, width: cv.width, height: cv.height, state: out.state });
    }
  } finally { window.fetch = realFetch; }

  // Reply, match and current highlights on a text-free picture: still one flat colour, fully opaque (differing() counts alpha < 255).
  const all = [[0, layout.cols * layout.rows]], hl = { reply: all, matches: all, current: all[0] };
  for (const style of Object.keys(STYLES)) for (const view of ['fit', 'close']) {
    const bg = hex(STYLES[style].background), cv = render(noText, style, view, hl);
    result.lit.push({ style, view, differing: differing(cv, bg) });
    const c = render(layout, style, view, hl);
    result.litControls.push({ style, view, differing: differing(c, bg), pixels: c.width * c.height });
  }

  // The flat check must see a violation: a background tile under the (absent) text.
  const bad = makeCanvas(200, 125), bg0 = hex(STYLES.fill.background), bgc = bad.getContext('2d');
  bgc.fillStyle = STYLES.fill.background; bgc.fillRect(0, 0, 200, 125); bgc.fillStyle = '#123456'; bgc.fillRect(10, 10, 20, 20);
  result.tileDetected = differing(bad, bg0) === 400;

  // A canvas nothing was painted on (transparent black) must not pass as glow's black background.
  const blank = makeCanvas(50, 40);
  result.unpaintedDetected = differing(blank, hex(STYLES.glow.background)) === 2000;

  // Colour of a region barely changes with zoom: one coarse sample against the mean of fine ones.
  for (const [u0, v0, u1, v1] of [[0, 0, 1, 1], [0.25, 0.25, 0.75, 0.75], [0.6, 0.1, 0.9, 0.5]]) {
    const coarse = sampler.region(u0, v0, u1, v1, 1, 1).data.slice(0, 3);
    const fine = sampler.region(u0, v0, u1, v1, 40, 25).data, mean = [0, 0, 0];
    for (let i = 0; i < fine.length; i += 4) for (let k = 0; k < 3; k++) mean[k] += fine[i + k] / 1000;
    for (let k = 0; k < 3; k++) result.colour.maxDelta = Math.max(result.colour.maxDelta, Math.abs(coarse[k] - mean[k]));
  }

  const clear = createSampler(subject(true), 800, 500).region(0, 0, 1, 1, 1, 1).data;
  result.transparent = { r: clear[0], g: clear[1], b: clear[2] };

  // With k > 1 the letter drawn for block (bc, br) is the one at the block's first cell.
  const proto = CanvasRenderingContext2D.prototype, orig = proto.fillText, calls = [];
  proto.fillText = function (ch, x, y) { calls.push([ch, x, y]); return orig.call(this, ch, x, y); };
  const c = makeCanvas(120, 70, true);
  createRenderer({ canvas: c, source: layout, sampler, style: 'fill', px: 1 }).resize();
  proto.fillText = orig;
  const { view } = fitView(120, 70, layout.cols, layout.rows), plan = blockPlan(view, { cw: 120, ch: 70, px: 1, cols: layout.cols, rows: layout.rows });
  result.repChar = plan.k > 1 && calls.length > 0 && calls.every(([ch, x, y]) => {
    const bc = Math.floor((x - view.ox) / plan.bw), br = Math.floor((y - view.oy) / plan.bh);
    return ch === layout.charAt(blockCell(layout.cols, plan.k, bc, br), false);
  });
} catch (e) { errors.push(String(e && e.stack || e)); }
document.getElementById('result').textContent = JSON.stringify(result);
