import { foldGrapheme, foldText } from './fold.js';

const ASCII = Array.from({ length: 128 }, (_, c) => String.fromCharCode(c).toLowerCase());
const CHUNK = 8192;

// Lazy: the folded text is built on the first search (it costs memory at 10M graphemes).
// No per-grapheme string is kept; only ones outside ASCII are created briefly to fold.
export function buildSearchIndex(index) {
  let built = null;
  return {
    get built() {
      return built ??= fold(index);
    },
  };
}

function fold(index) {
  const { text, n, unitOf } = index;
  const foldOff = new Uint32Array(n + 1);
  const chunks = [], pieces = []; // joined per CHUNK pieces: a growing `cur +=` rope keeps ~10M cons nodes alive until the final join
  let len = 0;
  for (let g = 0; g < n; g++) {
    foldOff[g] = len;
    const a = unitOf[g], b = unitOf[g + 1];
    const c = text.charCodeAt(a);
    const piece = b - a === 1 && c < 128 ? ASCII[c] : foldGrapheme(text.slice(a, b));
    pieces.push(piece); len += piece.length;
    if (pieces.length >= CHUNK) { chunks.push(pieces.join('')); pieces.length = 0; }
  }
  foldOff[n] = len;
  chunks.push(pieces.join(''));
  return { folded: chunks.join(''), foldOff, n };
}

// largest g in [0, n] with foldOff[g] <= x
function floorG(foldOff, n, x) {
  let lo = 0, hi = n;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (foldOff[m] <= x) lo = m; else hi = m - 1; }
  return lo;
}
// smallest g in [0, n] with foldOff[g] >= x
function ceilG(foldOff, n, x) {
  let lo = 0, hi = n;
  while (lo < hi) { const m = (lo + hi) >> 1; if (foldOff[m] >= x) hi = m; else lo = m + 1; }
  return lo;
}

export function findMatches(si, query, { limit = 100000 } = {}) {
  const q = foldText(String(query)).replace(/\s+/g, ' ').trim();
  const ranges = [];
  if (!q) return { ranges, truncated: false };
  const { folded, foldOff, n } = si.built;
  let from = 0;
  for (;;) {
    const a = folded.indexOf(q, from);
    if (a < 0) return { ranges, truncated: false };
    if (ranges.length >= limit) return { ranges, truncated: true };
    const g0 = floorG(foldOff, n, a), g1 = ceilG(foldOff, n, a + q.length);
    ranges.push([g0, g1]);
    from = Math.max(foldOff[g1], a + 1); // resume after the whole last grapheme so ranges never overlap
  }
}

export function makeRangeSet(ranges) {
  return {
    count: ranges.length,
    intersects(a, b) {
      // first range whose end is > a; it intersects iff it starts before b
      let lo = 0, hi = ranges.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (ranges[m][1] > a) hi = m; else lo = m + 1; }
      return lo < ranges.length && ranges[lo][0] < b;
    },
  };
}

export function toCellRanges(layout, ranges) {
  const { cellOf, cols, index } = layout;
  const w = (g) => (cols < 2 ? 1 : index.wide[g] + 1); // same rule as layoutText
  return ranges.map(([g0, g1]) => [cellOf[g0], cellOf[g1 - 1] + w(g1 - 1)]);
}
