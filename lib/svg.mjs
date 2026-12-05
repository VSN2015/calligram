// Allow-list SVG rebuilder. The input is untrusted Claude output: it is tokenised, every
// element and attribute is checked against ALLOWED and a value grammar, and the result is
// rebuilt as a fresh string. Nothing is "stripped and kept". Pure: no fs, no network.
export const MAX_SVG_BYTES = 524288;
export const MAX_ELEMENTS = 4000;
export const MAX_DEPTH = 24;
export const RASTER_SIDE = 1024;
export const ASPECT_MIN = 0.2;
export const ASPECT_MAX = 5;

const PAINT = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'fill-rule', 'clip-rule', 'opacity', 'fill-opacity', 'stroke-opacity', 'transform', 'id', 'clip-path'];
const shapeOf = (...geometry) => [...geometry, ...PAINT];
const GRADIENT = ['id', 'gradientUnits', 'gradientTransform', 'spreadMethod', 'href'];
export const ALLOWED = {
  svg: ['viewBox', 'xmlns', 'width', 'height'],
  g: [...PAINT], defs: ['id'], clipPath: ['id', 'transform', 'clip-path'],
  path: shapeOf('d'), rect: shapeOf('x', 'y', 'width', 'height', 'rx', 'ry'), circle: shapeOf('cx', 'cy', 'r'),
  ellipse: shapeOf('cx', 'cy', 'rx', 'ry'), line: shapeOf('x1', 'y1', 'x2', 'y2'),
  polyline: shapeOf('points'), polygon: shapeOf('points'),
  linearGradient: [...GRADIENT, 'x1', 'y1', 'x2', 'y2'], radialGradient: [...GRADIENT, 'cx', 'cy', 'r', 'fx', 'fy'],
  stop: ['id', 'offset', 'stop-color', 'stop-opacity'],
};
// A drawing element only counts (and is only kept) when these attributes survived the grammar.
const GEOM = { path: ['d'], rect: ['width', 'height'], circle: ['r'], ellipse: ['rx', 'ry'], line: ['x2', 'y2'], polyline: ['points'], polygon: ['points'] };

const NUM = String.raw`[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?`;
const NUM_RE = new RegExp(`^${NUM}(?:px|%)?$`);
const ID = String.raw`[A-Za-z][\w-]{0,31}`;
const ID_RE = new RegExp(`^${ID}$`), URL_RE = new RegExp(`^url\\(#${ID}\\)$`), HREF_RE = new RegExp(`^#${ID}$`);
const COLOR_RE = /^(?:none|currentColor|#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|(?:rgb|rgba|hsl|hsla)\([\d \t\n\r,.%]+\)|[A-Za-z]{3,20})$/;
const WS = String.raw`[ \t\n\r]`; // XML whitespace only: JS \s also matches \f, \v, NBSP and the BOM
const TRANSFORM_RE = new RegExp(`${WS}*,?${WS}*(?:matrix|translate|scale|rotate|skewX|skewY)${WS}*\\(([\\d \\t\\n\\r,.eE+\\-]*)\\)`, 'y');

// Linear token walk (no backtracking on long input): only numbers, separators and `cmds` allowed.
function onlyTokens(s, cmds) {
  const re = new RegExp(`[ \\t\\n\\r,]+|${cmds ? `[${cmds}]|` : ''}${NUM}`, 'y');
  while (re.lastIndex < s.length) if (!re.exec(s)) return false;
  return /[^ \t\n\r]/.test(s);
}
const num = (v) => v.length <= 40 && NUM_RE.test(v);
const color = (v) => v.length <= 100 && COLOR_RE.test(v);
const enumOf = (...xs) => (v) => xs.includes(v);
const paint = (v) => color(v) || URL_RE.test(v);
function transform(v) {
  if (v.length > 2000) return false;
  const s = v.replace(/^[ \t\n\r]+|[ \t\n\r]+$/g, ''); let pos = 0;
  TRANSFORM_RE.lastIndex = 0;
  if (!s) return false;
  while (pos < s.length) {
    TRANSFORM_RE.lastIndex = pos;
    const m = TRANSFORM_RE.exec(s);
    if (!m || !onlyTokens(m[1], '')) return false;
    pos = TRANSFORM_RE.lastIndex;
  }
  return true;
}
const xmlSplit = (v) => v.replace(/^[ \t\n\r]+|[ \t\n\r]+$/g, '').split(/[ \t\n\r,]+/);
const VALID = {
  d: (v) => onlyTokens(v, 'MmLlHhVvCcSsQqTtAaZz'), points: (v) => onlyTokens(v, ''),
  fill: paint, stroke: paint, 'clip-path': (v) => URL_RE.test(v),
  transform, gradientTransform: transform, id: (v) => ID_RE.test(v), href: (v) => HREF_RE.test(v),
  'stop-color': color,
  'stroke-linecap': enumOf('butt', 'round', 'square'), 'stroke-linejoin': enumOf('miter', 'round', 'bevel'),
  'fill-rule': enumOf('nonzero', 'evenodd'), 'clip-rule': enumOf('nonzero', 'evenodd'),
  gradientUnits: enumOf('userSpaceOnUse', 'objectBoundingBox'), spreadMethod: enumOf('pad', 'reflect', 'repeat'),
  viewBox: (v) => v.length <= 200 && xmlSplit(v).length === 4 && xmlSplit(v).every((t) => NUM_RE.test(t) && !/[p%]/.test(t)),
  xmlns: (v) => v === 'http://www.w3.org/2000/svg',
};
const valid = (name, v) => v !== null && !/[&<>"']/.test(v) && (VALID[name] ?? num)(v);

const fail = (code) => ({ ok: false, code });

// One pass over the string. Returns { root, kept, drawn } or { code }.
function parse(raw) {
  let i = 0, count = 0, kept = 0, drawn = 0, root = null, done = false;
  const stack = [];
  const n = raw.length;
  while (i < n) {
    const lt = raw.indexOf('<', i);
    const text = raw.slice(i, lt < 0 ? n : lt);
    if (!stack.length && /\S/.test(text)) return { code: done ? 'unsupported' : 'not_svg' };
    if (lt < 0) break;
    if (raw.startsWith('<!--', lt)) {
      const e = raw.indexOf('-->', lt + 4); if (e < 0) return { code: 'not_svg' }; i = e + 3; continue;
    }
    if (raw.startsWith('<![CDATA[', lt)) {
      if (!stack.length) return { code: done ? 'unsupported' : 'not_svg' };
      const e = raw.indexOf(']]>', lt + 9); if (e < 0) return { code: 'not_svg' }; i = e + 3; continue;
    }
    if (raw.startsWith('<!', lt) || raw.startsWith('<?', lt)) return { code: 'unsupported' };
    if (raw.startsWith('</', lt)) {
      const gt = raw.indexOf('>', lt); if (gt < 0) return { code: 'not_svg' };
      const top = stack.pop();
      if (!top || top.name !== raw.slice(lt + 2, gt).trim()) return { code: 'not_svg' };
      if (!stack.length) done = true;
      i = gt + 1; continue;
    }
    // start tag
    const nm = /[^\s/>]+/y; nm.lastIndex = lt + 1;
    const m = nm.exec(raw); if (!m) return { code: 'not_svg' };
    const name = m[0]; let j = nm.lastIndex, selfClose = false;
    if (!stack.length) {
      if (done) return { code: 'unsupported' };
      if (name !== 'svg') return { code: 'not_svg' };
    }
    if (++count > MAX_ELEMENTS) return { code: 'too_big' };
    if (stack.length + 1 > MAX_DEPTH) return { code: 'unsupported' };
    const parent = stack[stack.length - 1];
    const dead = (parent && parent.dead) || !Object.hasOwn(ALLOWED, name);
    const seen = new Set(), attrs = [], rawAttrs = {};
    for (;;) {
      while (j < n && /\s/.test(raw[j])) j++;
      if (j >= n) return { code: 'not_svg' };
      if (raw[j] === '>') { j++; break; }
      if (raw[j] === '/' && raw[j + 1] === '>') { selfClose = true; j += 2; break; }
      const an = /[^\s=/>"']+/y; an.lastIndex = j;
      const a = an.exec(raw);
      if (!a) { j++; continue; }                         // stray slash or quote: skip one char
      j = an.lastIndex;
      let k = j; while (k < n && /\s/.test(raw[k])) k++;
      let value = null;
      if (raw[k] === '=') {
        k++; while (k < n && /\s/.test(raw[k])) k++;
        if (raw[k] === '"' || raw[k] === "'") {
          const e = raw.indexOf(raw[k], k + 1); if (e < 0) return { code: 'not_svg' };
          value = raw.slice(k + 1, e); j = e + 1;
        } else { const u = /[^\s>]*/y; u.lastIndex = k; u.exec(raw); j = u.lastIndex; }   // unquoted: consumed, never kept
      }
      if (dead || seen.has(a[0])) continue;              // duplicate names: the first one decides
      seen.add(a[0]);
      rawAttrs[a[0]] = value;
      if (ALLOWED[name].includes(a[0]) && !a[0].includes(':') && valid(a[0], value)) attrs.push([a[0], value]);
    }
    const has = (k) => attrs.some(([x]) => x === k);
    const node = { name, attrs, kids: [], rawAttrs, dead: dead || (Object.hasOwn(GEOM, name) && !GEOM[name].every(has)) };
    node.hidden = (parent && parent.hidden) || name === 'defs' || name === 'clipPath';
    if (!node.dead) {
      kept++;
      if (parent) parent.kids.push(node); else root = node;
      if (Object.hasOwn(GEOM, name) && !node.hidden) drawn++;
    }
    if (!selfClose) stack.push(node); else if (!stack.length) done = true;
    i = j;
  }
  if (!root || stack.length) return { code: 'not_svg' };
  return { root, kept, drawn };
}

const emit = (node) => {
  const a = node.attrs.map(([k, v]) => ` ${k}="${v}"`).join('');
  return node.kids.length ? `<${node.name}${a}>${node.kids.map(emit).join('')}</${node.name}>` : `<${node.name}${a}/>`;
};

function viewBoxOf(root) {
  const attr = (k) => root.attrs.find(([x]) => x === k)?.[1];
  let box;
  if ('viewBox' in root.rawAttrs) {
    const v = attr('viewBox'); if (v === undefined) return null;
    box = xmlSplit(v).map(Number);
  } else {
    const [w, h] = ['width', 'height'].map((k) => attr(k));
    if (w === undefined || h === undefined || /%/.test(w + h)) return null;
    box = [0, 0, parseFloat(w), parseFloat(h)];
  }
  const [, , w, h] = box;
  if (!box.every(Number.isFinite) || !(w > 0) || !(h > 0) || w / h < ASPECT_MIN || w / h > ASPECT_MAX) return null;
  return box;
}

export function sanitizeSvg(raw) {
  if (typeof raw !== 'string') return fail('not_svg');
  if (Buffer.byteLength(raw, 'utf8') > MAX_SVG_BYTES) return fail('too_big');
  const p = parse(raw);
  if (p.code) return fail(p.code);
  const box = viewBoxOf(p.root);
  if (!box) return fail('bad_size');
  if (!p.drawn) return fail('empty');
  const [, , bw, bh] = box;
  const width = bw >= bh ? RASTER_SIDE : Math.round((RASTER_SIDE * bw) / bh);
  const height = bw >= bh ? Math.round((RASTER_SIDE * bh) / bw) : RASTER_SIDE;
  const inner = p.root.kids.map(emit).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(' ')}" width="${width}" height="${height}">${inner}</svg>`;
  return { ok: true, svg, width, height, elements: p.kept };
}

// From the first prolog or <svg (so a DOCTYPE or <?xml reaches the sanitiser and is refused) to the last </svg>.
export function extractSvg(text) {
  const start = text.search(/<!doctype|<\?|<svg/i);
  const end = text.lastIndexOf('</svg>');
  return start < 0 || end < start ? null : text.slice(start, end + 6);
}
