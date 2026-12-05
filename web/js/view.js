import { CW } from './grid.js';

// s = canvas pixels per cell-height unit; px = devicePixelRatio.
export const REP_CSS_PX = 5;
export const READ_CSS_PX = 15;
export const MAX_CSS_PX = 30;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const maxS = (s0, px) => Math.max(s0, MAX_CSS_PX * px);

export function clampView(view, cw, ch, cols, rows) {
  const w = cols * CW * view.s, h = rows * view.s;
  return {
    s: view.s,
    ox: w <= cw ? (cw - w) / 2 : clamp(view.ox, cw - w, 0),
    oy: h <= ch ? (ch - h) / 2 : clamp(view.oy, ch - h, 0),
  };
}

export function fitView(cw, ch, cols, rows) {
  const s0 = Math.min(cw / (cols * CW), ch / rows);
  return { s0, view: clampView({ s: s0, ox: 0, oy: 0 }, cw, ch, cols, rows) };
}

// Set the scale to ns, keeping the point (x, y) fixed.
function scaleAt(view, x, y, ns, lim) {
  return clampView({ s: ns, ox: x - (x - view.ox) * ns / view.s, oy: y - (y - view.oy) * ns / view.s }, lim.cw, lim.ch, lim.cols, lim.rows);
}

export function zoomView(view, x, y, factor, lim) {
  return scaleAt(view, x, y, clamp(view.s * factor, lim.s0, maxS(lim.s0, lim.px)), lim);
}

// One step to readable text; never shrinks a view that is already readable.
export function readingView(view, x, y, lim) {
  const target = clamp(READ_CSS_PX * lim.px, lim.s0, maxS(lim.s0, lim.px));
  return scaleAt(view, x, y, Math.max(view.s, target), lim);
}

export function blockPlan(view, g) {
  const k = Math.max(1, Math.ceil(Math.max(5, REP_CSS_PX * g.px) / view.s));
  const bw = k * CW * view.s, bh = k * view.s;
  return {
    k, bw, bh,
    c0: Math.max(0, Math.floor(-view.ox / bw)), c1: Math.min(Math.ceil(g.cols / k), Math.ceil((g.cw - view.ox) / bw)),
    r0: Math.max(0, Math.floor(-view.oy / bh)), r1: Math.min(Math.ceil(g.rows / k), Math.ceil((g.ch - view.oy) / bh)),
  };
}

export const blockCell = (cols, k, bc, br) => br * k * cols + bc * k;

export function cellAt(view, x, y, g) {
  const c = Math.floor((x - view.ox) / (CW * view.s)), r = Math.floor((y - view.oy) / view.s);
  return c < 0 || r < 0 || c >= g.cols || r >= g.rows ? -1 : r * g.cols + c;
}

export function hintFor(plan, s, px) {
  if (plan.k > 1) return { kind: 'represent', perBlock: plan.k * plan.k, zoomMore: Math.ceil(plan.k * READ_CSS_PX / REP_CSS_PX) }; // k reaches the 5 px size; the hint promises the 15 px reading size
  return s / px < 10 ? { kind: 'almost' } : null;
}
