import { layoutText } from './text.js';
import { gridFor } from './grid.js';
import { createSampler } from './sampler.js';

export const loadImage = (src) => new Promise((resolve) => {
  const img = new Image();
  img.onload = () => resolve(img.naturalWidth > 0 && img.naturalHeight > 0 ? img : null);
  img.onerror = () => resolve(null);
  img.src = src;
});

// Throws Error('canvas_blocked') when the browser marked the image canvas unreadable.
export function makeScene(index, img) {
  let sampler;
  try {
    sampler = createSampler(img, img.naturalWidth, img.naturalHeight);
    sampler.region(0, 0, 1, 1, 1, 1); // a canvas the browser marked unreadable only throws on the first read
  } catch { throw new Error('canvas_blocked'); }
  return { sampler, layout: layoutText(index, gridFor(index.cellsNeeded, sampler.aspect).cols) };
}
