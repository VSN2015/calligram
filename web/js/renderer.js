// Canvas renderer: one way of drawing at every zoom (letters only; at small sizes one letter stands for a k x k block).
// Importable in Node: nothing here touches document or window until a function is called.
import { CW, gridFor } from './grid.js';
import { fitView, clampView, zoomView, readingView, blockPlan, blockCell, cellAt, hintFor } from './view.js';
import { makeRangeSet } from './search.js';
import { STYLES } from './paint.js';

const IDLE_MS = 140;
const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

// Pan so the middle of the cell range [a, b) is mid-frame, zooming to reading level if below it. Pure geometry.
export function centerView(view, range, lim) {
  const v = readingView(view, lim.cw / 2, lim.ch / 2, lim);
  const mid = (range[0] + range[1]) / 2, row = Math.floor(mid / lim.cols);
  return clampView({ s: v.s, ox: lim.cw / 2 - (mid - row * lim.cols) * CW * v.s, oy: lim.ch / 2 - (row + 0.5) * v.s }, lim.cw, lim.ch, lim.cols, lim.rows);
}

const NONE = { reply: null, matches: null, current: null };
export function litFn(h, cols, rows, k) {
  const sets = [h.reply, h.matches, h.current ? [h.current] : null].map((r) => (r && r.length ? makeRangeSet(r) : null));
  if (!sets.some(Boolean)) return () => 0;
  return (bc, br) => {
    let lit = 0;
    for (let t = 0; t < k && br * k + t < rows; t++) {
      const row = br * k + t, a = row * cols + bc * k, b = row * cols + Math.min(bc * k + k, cols);
      for (let i = 0; i < 3; i++) if (sets[i] && i + 1 > lit && sets[i].intersects(a, b)) lit = i + 1;
    }
    return lit;
  };
}

// Draw the visible part of the picture. Every cell index is bounds-checked: the last row may be partly empty.
function drawFrame(g, view, o) {
  const { source, sampler, style, px, highlights } = o;
  const { cols, rows } = source, w = g.canvas.width, h = g.canvas.height;
  const plan = blockPlan(view, { cw: w, ch: h, px, cols, rows });
  const nc = plan.c1 - plan.c0, nr = plan.r1 - plan.r0, ok = nc > 0 && nr > 0;
  const k = plan.k, total = cols * rows;
  const colors = ok
    ? sampler.region(plan.c0 * k / cols, plan.r0 * k / rows, Math.min(1, plan.c1 * k / cols), Math.min(1, plan.r1 * k / rows), nc, nr)
    : { data: new Uint8ClampedArray(0) };
  const env = {
    g, w, h, bw: plan.bw, bh: plan.bh, ox: view.ox, oy: view.oy, k, c0: plan.c0, r0: plan.r0, nc: ok ? nc : 0, nr: ok ? nr : 0, colors, makeCanvas,
    charAt: (bc, br) => { const c = blockCell(cols, k, bc, br); return c >= 0 && c < total ? source.charAt(c, k === 1) : ''; },
    litAt: litFn(highlights ?? NONE, cols, rows, k),
  };
  const drawn = STYLES[style].paint(env);
  return { plan, drawn, visibleCells: Math.min(total, nc * nr * k * k) };
}

export function renderThumb(canvas, { source, sampler, style }) {
  const w = canvas.width, h = canvas.height;
  if (!w || !h) return;
  const { view } = fitView(w, h, source.cols, source.rows);
  drawFrame(canvas.getContext('2d'), view, { source, sampler, style, px: 1 });
}

export function createRenderer({ canvas, source, sampler, style, px }) {
  px ??= globalThis.devicePixelRatio || 1;
  const g = canvas.getContext('2d');
  const { cols, rows } = source;
  const cache = makeCanvas(1, 1);
  let view = null, s0 = 0, cached = null, timer = 0, last = null, highlights = NONE;
  const lim = () => ({ cw: canvas.width, ch: canvas.height, cols, rows, s0, px });
  const r = { onChange: null };
  const changed = () => r.onChange?.();

  function crisp() {
    clearTimeout(timer);
    if (!view || !canvas.width || !canvas.height) return;
    last = drawFrame(g, view, { source, sampler, style, px, highlights });
    cache.width = canvas.width; cache.height = canvas.height; cache.getContext('2d').drawImage(canvas, 0, 0);
    cached = { s: view.s, ox: view.ox, oy: view.oy };
    changed();
  }
  // While dragging or zooming reuse the last crisp frame, redraw crisp after a pause. The gap is the style's flat background.
  function draw() {
    if (!cached) return crisp();
    const f = view.s / cached.s;
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    g.fillStyle = STYLES[style].background; g.fillRect(0, 0, canvas.width, canvas.height);
    g.imageSmoothingEnabled = true;
    g.drawImage(cache, view.ox - cached.ox * f, view.oy - cached.oy * f, canvas.width * f, canvas.height * f);
    clearTimeout(timer); timer = setTimeout(crisp, IDLE_MS);
    changed();
  }
  const set = (v) => { view = v; draw(); };
  
  Object.assign(r, {
    resize() {
      const w = Math.round(canvas.clientWidth * px), h = Math.round(canvas.clientHeight * px);
      if (!w || !h) return; // a zero-size canvas has no geometry
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      const fitted = fitView(w, h, cols, rows);
      s0 = fitted.s0; cached = null;
      view = view ? clampView({ ...view, s: Math.max(view.s, s0) }, w, h, cols, rows) : fitted.view;
      draw();
    },
    fit() { if (!canvas.width || !canvas.height) return; const f = fitView(canvas.width, canvas.height, cols, rows); s0 = f.s0; cached = null; set(f.view); },
    // Positions and distances are CSS pixels; the renderer owns px and scales them to canvas pixels.
    zoomBy(x, y, factor) { if (view) set(zoomView(view, x * px, y * px, factor, lim())); },
    panBy(dx, dy) { if (view) set(clampView({ ...view, ox: view.ox + dx * px, oy: view.oy + dy * px }, canvas.width, canvas.height, cols, rows)); },
    zoomToReading(x, y) { if (view) set(readingView(view, x === undefined ? canvas.width / 2 : x * px, y === undefined ? canvas.height / 2 : y * px, lim())); },
    centerOn(range) { if (view && range) set(centerView(view, range, lim())); },
    setStyle(name) { style = name; cached = null; crisp(); },
    setHighlights(h) { highlights = h ?? NONE; cached = null; crisp(); },
    cellAt: (x, y) => (view ? cellAt(view, x * px, y * px, { cols, rows }) : -1),
    info() {
      const plan = last?.plan;
      return {
        px, k: plan?.k ?? 1, scale: view && s0 ? view.s / s0 : 1, drawn: last?.drawn ?? 0,
        visibleCells: last?.visibleCells ?? 0, totalCells: cols * rows, hint: plan ? hintFor(plan, view.s, px) : null,
      };
    },
    crisp,
  });
  return r;
}

// A grid of `cells` cells holding the picture's own graphemes in turn (all treated as one cell wide); cells past `cells` stay empty.
export function cycleSource(index, cells, aspect) {
  const { cols, rows } = gridFor(cells, aspect), n = index.n;
  return { cols, rows, charAt: (i) => (n > 0 && i >= 0 && i < cells ? index.graphemeAt(i % n) : '') };
}
