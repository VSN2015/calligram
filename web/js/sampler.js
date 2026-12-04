// Image colour sampler: one pixel per block, taken from a halving pyramid so a coarse sample is close to the mean of fine ones.
// Pure at import time (canvases are made only when a sampler is created).

export const pyramidLevel = (srcW, srcH, needW, needH) => Math.max(0, Math.floor(Math.log2(Math.min(srcW / needW, srcH / needH))));

const canvasOf = (w, h) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
};

export function createSampler(source, srcW, srcH) {
  const base = canvasOf(srcW, srcH), bg = base.getContext('2d', { willReadFrequently: true });
  bg.fillStyle = '#fff'; bg.fillRect(0, 0, base.width, base.height); // a transparent subject counts as on white paper
  bg.drawImage(source, 0, 0, base.width, base.height);
  const levels = [base];
  const level = (i) => {
    while (levels.length <= i) {
      const p = levels[levels.length - 1], c = canvasOf(p.width / 2, p.height / 2), g = c.getContext('2d', { willReadFrequently: true });
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'low'; // bilinear at a 2x step is a box average
      g.drawImage(p, 0, 0, c.width, c.height);
      levels.push(c);
    }
    return levels[i];
  };
  return {
    aspect: srcW / srcH,
    // (u0..u1, v0..v1) in 0..1 of the picture, as w x h pixels. Each pixel is the area-weighted mean of the level's pixels
    // under it, computed here rather than by drawImage, so the result does not depend on the browser's smoothing.
    region(u0, v0, u1, v1, w, h) {
      u0 = Math.min(1, Math.max(0, u0)); v0 = Math.min(1, Math.max(0, v0)); u1 = Math.min(1, Math.max(u0, u1)); v1 = Math.min(1, Math.max(v0, v1));
      const L = level(pyramidLevel(srcW, srcH, 2 * w / Math.max(1e-9, u1 - u0), 2 * h / Math.max(1e-9, v1 - v0)));
      const x0 = u0 * L.width, y0 = v0 * L.height, sw = (u1 - u0) * L.width / w, sh = (v1 - v0) * L.height / h;
      const ix = Math.min(L.width - 1, Math.floor(x0)), iy = Math.min(L.height - 1, Math.floor(y0));
      const rw = Math.max(1, Math.min(L.width - ix, Math.ceil(x0 + sw * w) - ix)), rh = Math.max(1, Math.min(L.height - iy, Math.ceil(y0 + sh * h) - iy));
      const src = L.getContext('2d').getImageData(ix, iy, rw, rh).data, out = new Uint8ClampedArray(w * h * 4);
      const acc = [0, 0, 0, 0];
      for (let y = 0; y < h; y++) {
        const ya = y0 + y * sh - iy, yb = ya + sh;
        for (let x = 0; x < w; x++) {
          const xa = x0 + x * sw - ix, xb = xa + sw;
          acc[0] = acc[1] = acc[2] = acc[3] = 0;
          let wt = 0;
          for (let j = Math.max(0, Math.floor(ya)); j < rh && j < yb; j++) {
            const wy = Math.min(yb, j + 1) - Math.max(ya, j);
            for (let i = Math.max(0, Math.floor(xa)); i < rw && i < xb; i++) {
              const q = wy * (Math.min(xb, i + 1) - Math.max(xa, i)), p = (j * rw + i) * 4;
              acc[0] += src[p] * q; acc[1] += src[p + 1] * q; acc[2] += src[p + 2] * q; acc[3] += src[p + 3] * q; wt += q;
            }
          }
          const o = (y * w + x) * 4;
          for (let c = 0; c < 4; c++) out[o + c] = wt > 0 ? Math.round(acc[c] / wt) : 255;
        }
      }
      return new ImageData(out, w, h);
    },
  };
}
