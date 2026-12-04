// Image colour sampler: one pixel per block, taken from a halving pyramid so a coarse sample is close to the mean of fine ones.
// Pure at import time (canvases are made only when a sampler is created).

export const pyramidLevel = (srcW, srcH, needW, needH) => Math.max(0, Math.floor(Math.log2(Math.min(srcW / needW, srcH / needH))));

const canvasOf = (w, h) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
};

export function createSampler(source, srcW, srcH) {
  const base = canvasOf(srcW, srcH), bg = base.getContext('2d');
  bg.fillStyle = '#fff'; bg.fillRect(0, 0, base.width, base.height); // a transparent subject counts as on white paper
  bg.drawImage(source, 0, 0, base.width, base.height);
  const levels = [base];
  const level = (i) => {
    while (levels.length <= i) {
      const p = levels[levels.length - 1], c = canvasOf(p.width / 2, p.height / 2), g = c.getContext('2d');
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'low'; // an exact 2x step: bilinear is then a box average
      g.drawImage(p, 0, 0, c.width, c.height);
      levels.push(c);
    }
    return levels[i];
  };
  let out = null, og = null;
  return {
    aspect: srcW / srcH,
    // (u0..u1, v0..v1) in 0..1 of the picture, drawn into w x h pixels; returns those pixels.
    region(u0, v0, u1, v1, w, h) {
      if (!out) { out = canvasOf(1, 1); og = out.getContext('2d', { willReadFrequently: true }); }
      out.width = w; out.height = h; // also clears
      // 3.5x oversampling: a level with barely one pixel per sample averages the edges of the region badly.
      const L = level(pyramidLevel(srcW, srcH, 3.5 * w / Math.max(1e-9, u1 - u0), 3.5 * h / Math.max(1e-9, v1 - v0)));
      // Smoothing averages well only for small ratios: halve down to 2w x 2h, then take an exact 2x step to w x h.
      let src = L, sx = u0 * L.width, sy = v0 * L.height, sw = (u1 - u0) * L.width, sh = (v1 - v0) * L.height;
      const step = (tw, th) => {
        const t = canvasOf(tw, th), tg = t.getContext('2d');
        tg.imageSmoothingEnabled = true; tg.imageSmoothingQuality = 'high';
        tg.drawImage(src, sx, sy, sw, sh, 0, 0, t.width, t.height);
        src = t; sx = 0; sy = 0; sw = t.width; sh = t.height;
      };
      while (sw > 4 * w || sh > 4 * h) step(Math.max(2 * w, Math.ceil(sw / 2)), Math.max(2 * h, Math.ceil(sh / 2)));
      step(2 * w, 2 * h);
      og.imageSmoothingEnabled = true; og.imageSmoothingQuality = 'high';
      og.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
      return og.getImageData(0, 0, w, h);
    },
  };
}
