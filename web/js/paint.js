// The three paint styles. Every style first fills the WHOLE canvas with its own flat background, then draws glyphs only:
// no tile, ink block or blurred picture behind. The glow is derived from the glyphs already drawn. Pure at import time.

const FONT = 'Menlo,Consolas,"DejaVu Sans Mono",monospace';
const boost = (c) => Math.round(255 * Math.pow(c / 255, 0.62));
const blank = (ch) => ch === '' || ch === ' ';

function begin(env, bg) {
  const { g, w, h } = env;
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.textAlign = 'center'; g.textBaseline = 'middle';
}

// Calls draw(ch, bc, br, data, p) for every visible block that has a letter; lit blocks are collected and drawn last.
function eachGlyph(env, draw) {
  const { colors: { data }, nc, nr, c0, r0, charAt, litAt } = env;
  const lit = [];
  let n = 0;
  for (let y = 0; y < nr; y++) for (let x = 0; x < nc; x++) {
    const bc = c0 + x, br = r0 + y, ch = charAt(bc, br);
    if (blank(ch)) continue;
    n++;
    const l = litAt(bc, br);
    if (l) lit.push(ch, bc, br, l); else draw(ch, bc, br, data, (y * nc + x) * 4);
  }
  return { n, lit };
}

// Highlighting only recolours glyphs that are already drawn; nothing else is painted.
function drawLit(env, lit, colours) {
  const { g, bw, bh, ox, oy } = env;
  g.font = 'bold ' + bh * 0.92 + 'px ' + FONT;
  for (let i = 0; i < lit.length; i += 4) {
    g.fillStyle = colours[lit[i + 3] - 1];
    g.fillText(lit[i], ox + (lit[i + 1] + 0.5) * bw, oy + (lit[i + 2] + 0.54) * bh);
  }
}

const rgb = (r, g, b) => 'rgb(' + r + ',' + g + ',' + b + ')';

function paintGlow(env) {
  const { g, w, h, bw, bh, ox, oy, makeCanvas } = env;
  begin(env, '#000000');
  g.font = 'bold ' + bh * 0.92 + 'px ' + FONT;
  let cur = '';
  const { n, lit } = eachGlyph(env, (ch, bc, br, d, p) => {
    const s = rgb(Math.max(boost(d[p]), 16), Math.max(boost(d[p + 1]), 15), Math.max(boost(d[p + 2]), 30));
    if (s !== cur) g.fillStyle = cur = s;
    g.fillText(ch, ox + (bc + 0.5) * bw, oy + (br + 0.54) * bh);
  });
  // Halo built from the glyphs just drawn: halve the canvas three times, add the last two back.
  const pyr = [];
  let from = g.canvas;
  for (let i = 0; i < 3; i++) {
    const t = makeCanvas(Math.max(1, Math.ceil(from.width / 2)), Math.max(1, Math.ceil(from.height / 2)));
    t.getContext('2d').drawImage(from, 0, 0, t.width, t.height);
    pyr.push(from = t);
  }
  g.globalCompositeOperation = 'lighter'; g.imageSmoothingEnabled = true;
  g.globalAlpha = 0.9; g.drawImage(pyr[1], 0, 0, w, h);
  g.globalAlpha = 0.7; g.drawImage(pyr[2], 0, 0, w, h);
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  drawLit(env, lit, ['#ffd24a', '#4fd8ff', '#ffffff']);
  return n;
}

function paintFill(env) {
  const { g, bw, bh, ox, oy } = env;
  begin(env, '#07060b');
  g.font = 'bold ' + bh * 1.12 + 'px ' + FONT;
  g.lineWidth = bh * 0.09; g.lineJoin = 'round';
  let cur = '';
  const { n, lit } = eachGlyph(env, (ch, bc, br, d, p) => {
    const s = rgb(Math.max(boost(d[p]), 30), Math.max(boost(d[p + 1]), 28), Math.max(boost(d[p + 2]), 54));
    if (s !== cur) g.fillStyle = g.strokeStyle = cur = s;
    const X = ox + (bc + 0.5) * bw, Y = oy + (br + 0.54) * bh;
    g.fillText(ch, X, Y); g.strokeText(ch, X, Y);
  });
  drawLit(env, lit, ['#ffd24a', '#4fd8ff', '#ffffff']);
  return n;
}

const K = 6;
function paintPaper(env) {
  const { g, bw, bh, ox, oy } = env;
  begin(env, '#f2eadb');
  const lv = Array.from({ length: K }, () => []);
  const { n, lit } = eachGlyph(env, (ch, bc, br, d, p) => {
    const dark = 1 - Math.pow((0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2]) / 255, 0.7);
    lv[Math.min(K - 1, Math.floor(dark * K))].push(ch, bc, br);
  });
  g.fillStyle = g.strokeStyle = '#16122a'; g.lineJoin = 'round';
  for (let i = 0; i < K; i++) {
    const t = i / (K - 1), b = lv[i];
    if (!b.length) continue;
    g.font = (t > 0.3 ? 'bold ' : '') + bh * (0.45 + 0.75 * t) + 'px ' + FONT;
    g.lineWidth = bh * 0.1 * Math.max(0, t - 0.5) * 2;
    for (let j = 0; j < b.length; j += 3) {
      const X = ox + (b[j + 1] + 0.5) * bw, Y = oy + (b[j + 2] + 0.54) * bh;
      g.fillText(b[j], X, Y); if (g.lineWidth) g.strokeText(b[j], X, Y);
    }
  }
  drawLit(env, lit, ['#b4540a', '#0b5fc4', '#d00030']);
  return n;
}

export const STYLES = {
  glow: { background: '#000000', paint: paintGlow },
  fill: { background: '#07060b', paint: paintFill },
  paper: { background: '#f2eadb', paint: paintPaper },
};
