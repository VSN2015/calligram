import { getJson } from './api.js';
import { buildTextIndex } from './text.js';
import { renderThumb } from './renderer.js';
import { STYLES } from './paint.js';
import { sharpnessInfo } from './sharpness.js';
import { sharpnessLine } from './ladder.js';
import { loadImage, makeScene } from './scene.js';

export const THUMB_W = 160;

export function thumbSize(aspect) {
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1.6;
  return { w: THUMB_W, h: Math.min(240, Math.max(60, Math.round(THUMB_W / a))) };
}

export function createSerialQueue() {
  let tail = Promise.resolve();
  return { add(fn) { const run = tail.then(fn); tail = run.catch(() => {}); return run; } };
}

function size(canvas, aspect, dpr) {
  const { w, h } = thumbSize(aspect);
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
}

export async function drawThumb(canvas, { base, record, dpr = 1, t, locale }) {
  const style = record.style;
  let data;
  try { data = await getJson(`${base}/data`); } catch (e) {
    return { state: e.status === 413 ? 'too_big' : e.status === 503 ? 'removed_unreadable' : 'error' };
  }
  let index = buildTextIndex(data.blocks);
  data = null;
  if (index.n === 0) {
    size(canvas, NaN, dpr);
    const g = canvas.getContext('2d');
    g.fillStyle = STYLES[style].background; g.fillRect(0, 0, canvas.width, canvas.height);
    return { state: 'empty' };
  }
  const img = await loadImage(`${base}/subject`);
  if (!img) return { state: 'no_image' };
  let scene;
  try { scene = makeScene(index, img); } catch (e) { return { state: e.message === 'canvas_blocked' ? 'canvas_blocked' : 'error' }; }
  size(canvas, scene.sampler.aspect, dpr);
  renderThumb(canvas, { source: scene.layout, sampler: scene.sampler, style });
  const info = sharpnessInfo(index.n, { ongoing: false, sessionMedian: null });
  index = null;
  return { state: 'drawn', level: info.level, text: sharpnessLine(info, t, locale) };
}
