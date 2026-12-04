// Text model of a picture: graphemes, cell widths, the text index and the grid layout.
// Pure (no DOM), so Node can import it.

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
// Precomposed Latin only: no combining mark, ZWJ, variation selector, surrogate, CR or LF, so one code unit = one grapheme,
// and a break between two such characters is guaranteed.
// Also the common typographic punctuation (U+2010-2027, 2030-203A: dashes, quotes, ellipsis) and arrows (2190-21FF), which Claude's text is full of.
const isSimple = (c) => (c >= 0x20 && c <= 0x2FF) || (c >= 0x1E00 && c <= 0x1EFF) || (c >= 0x2010 && c <= 0x2027) || (c >= 0x2030 && c <= 0x203A) || (c >= 0x2190 && c <= 0x21FF);

// Calls emit(start, end) with the code-unit span of each grapheme, in order. Simple characters followed by a simple
// character are emitted directly; any other stretch goes to Intl.Segmenter up to the first simple character that is
// followed by another simple one (a sure break), so clusters stay intact and the result equals segmenting the whole.
function scan(text, emit) {
  const len = text.length;
  let pos = 0;
  while (pos < len) {
    if (isSimple(text.charCodeAt(pos)) && (pos + 1 >= len || isSimple(text.charCodeAt(pos + 1)))) { emit(pos, pos + 1); pos++; continue; }
    let end = pos;
    while (end < len) {
      const here = isSimple(text.charCodeAt(end));
      end++;
      if (here && (end >= len || isSimple(text.charCodeAt(end)))) break;
    }
    for (const x of segmenter.segment(text.slice(pos, end))) emit(pos + x.index, pos + x.index + x.segment.length);
    pos = end;
  }
}

export function splitGraphemes(s) {
  const out = [];
  scan(s, (a, b) => out.push(s.slice(a, b)));
  return out;
}

const WIDE = [[0x1100, 0x115F], [0x2E80, 0x303E], [0x3040, 0xA4CF], [0xAC00, 0xD7A3], [0xF900, 0xFAFF], [0xFE30, 0xFE6F], [0xFF00, 0xFF60], [0xFFE0, 0xFFE6], [0x20000, 0x3FFFD]];
const PICTO = /^[\p{Extended_Pictographic}\p{Emoji_Presentation}]/u; // regional indicators are Emoji_Presentation, so flags land here too

export function cellWidth(g) {
  const c = g.codePointAt(0);
  if (c < 0xA9) return 1; // first Extended_Pictographic is U+00A9
  for (const [a, b] of WIDE) if (c >= a && c <= b) return 2;
  return PICTO.test(g) ? 2 : 1;
}

// Last index i in [0, len) with get(i) <= x, or -1.
function floorSearch(get, len, x) {
  let lo = 0, hi = len - 1, r = -1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (get(m) <= x) { r = m; lo = m + 1; } else hi = m - 1;
  }
  return r;
}

// n counts graphemes of the collapsed text (whitespace runs become one space, replies joined by one space).
// It is NOT the server's raw character count; sharpness uses this n. The joining space belongs to the preceding
// block for blockOf, but blockRange leaves it out.
export function buildTextIndex(blocks) {
  const parts = [], origin = [];
  const kOf = new Int32Array(blocks.length).fill(-1);
  blocks.forEach((b, i) => {
    const t = b.text.replace(/\s+/g, ' ').trim();
    if (t) { kOf[i] = parts.length; parts.push(t); origin.push(i); }
  });
  const text = parts.join(' ');
  // Filled while segmenting; no per-grapheme strings are kept (10M graphemes must not become 10M objects).
  const unitBuf = new Uint32Array(text.length + 1), wideBuf = new Uint8Array(text.length);
  let n = 0, cellsNeeded = 0;
  scan(text, (a, b) => {
    unitBuf[n] = a;
    const c = text.charCodeAt(a);
    const w = b - a === 1 && (c < 0xA9 || c >= 0x1E00 && c <= 0x1EFF) ? 0 : cellWidth(text.slice(a, b)) - 1;
    wideBuf[n++] = w;
    cellsNeeded += w + 1;
  });
  unitBuf[n] = text.length;
  const unitOf = unitBuf.slice(0, n + 1), wide = wideBuf.slice(0, n); // slice copies, so the big buffers can go
  // first grapheme whose start unit is >= the unit
  const gAt = (unit) => floorSearch((g) => unitOf[g], n + 1, unit - 1) + 1;
  const starts = [], ends = [];
  let unit = 0;
  for (const t of parts) {
    starts.push(gAt(unit));
    ends.push(gAt(unit + t.length));
    unit += t.length + 1;
  }
  return {
    text, n, wide, unitOf, cellsNeeded,
    graphemeAt: (g) => text.slice(unitOf[g], unitOf[g + 1]),
    blockOf(g) {
      if (!(g >= 0 && g < n)) return -1;
      return origin[floorSearch((k) => starts[k], starts.length, g)];
    },
    blockRange(b) {
      const k = kOf[b] ?? -1;
      return k < 0 ? null : [starts[k], ends[k]];
    },
  };
}

export function layoutText(index, cols) {
  cols = Math.max(1, Math.floor(cols) || 1); // NaN and 0 fall back to one column
  const n = index.n;
  const w = (g) => (cols < 2 ? 1 : index.wide[g] + 1); // shortcut: one column cannot hold a wide char, so it counts as 1
  const cellOf = new Uint32Array(n);
  let cell = 0;
  for (let g = 0; g < n; g++) {
    const gw = w(g);
    if (gw === 2 && cell % cols === cols - 1) cell++; // spare cell: a wide char never straddles a row end
    cellOf[g] = cell;
    cell += gw;
  }
  const total = cell;
  const rows = Math.max(1, Math.ceil(total / cols));
  const graphemeAtCell = (c) => {
    if (!(c >= 0 && c < rows * cols)) return -1;
    const g = floorSearch((i) => cellOf[i], n, c);
    return g >= 0 && c < cellOf[g] + w(g) ? g : -1;
  };
  return {
    index, cols, rows, total, cellOf, graphemeAtCell,
    charAt(c, startOnly) {
      const g = graphemeAtCell(c);
      if (g < 0 || (startOnly && cellOf[g] !== c)) return '';
      return index.graphemeAt(g);
    },
  };
}

export function groupReplies(blocks) {
  const keys = blocks.map((b) => (typeof b.msg === 'string' ? b.msg : `uuid:${b.uuid}`));
  const groups = new Map();
  keys.forEach((k, i) => { if (groups.has(k)) groups.get(k).push(i); else groups.set(k, [i]); });
  return { keyOf: (b) => keys[b], blocksOf: (k) => groups.get(k) ?? [] };
}
