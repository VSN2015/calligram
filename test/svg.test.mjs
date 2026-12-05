import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSvg, extractSvg, ALLOWED, MAX_SVG_BYTES, MAX_ELEMENTS, MAX_DEPTH } from '../lib/svg.mjs';

const GOOD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient></defs><rect width="1600" height="1000" fill="url(#g)"/><circle cx="800" cy="500" r="300" fill="#fff" opacity="0.8"/><path d="M0 0L10 10Z" transform="translate(5,5)"/></svg>';
const HOSTILE = [
  '<svg viewBox="0 0 10 10"><script>alert(1)</script><rect width="5" height="5"/></svg>',
  '<svg viewBox="0 0 10 10" onload="x()"><rect width="5" height="5" onclick="x()"/></svg>',
  '<svg viewBox="0 0 10 10"><rect width="5" height="5" fill="url(http://evil.example/a#b)"/></svg>',
  '<svg viewBox="0 0 10 10"><image href="http://evil.example/x.png"/><rect width="5" height="5"/></svg>',
  '<svg viewBox="0 0 10 10"><foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject><rect width="5" height="5"/></svg>',
  '<svg viewBox="0 0 10 10"><a href="javascript:alert(1)"><rect width="5" height="5"/></a></svg>',
  '<svg viewBox="0 0 10 10"><use href="data:image/svg+xml,x"/><rect width="5" height="5"/></svg>',
  '<svg viewBox="0 0 10 10"><style>@import url(http://evil.example/a.css);</style><rect width="5" height="5"/></svg>',
  '<svg viewBox="0 0 10 10"><rect width="5" height="5" style="fill:url(//evil.example)"/></svg>',
  '<svg viewBox="0 0 10 10"><text>Hello</text><rect width="5" height="5"/></svg>',
  '<svg viewBox="0 0 10 10"><rect width="5" height="5" xlink:href="x" xmlns:xlink="http://www.w3.org/1999/xlink"/></svg>',
  '<svg viewBox="0 0 10 10"><SCRIPT>x()</SCRIPT><rect width="5" height="5"/></svg>',
  '<svg viewBox="0 0 10 10"><rect width="5" height="5" fill="red" fill="javascript:x"/></svg>',
  '<svg viewBox="0 0 10 10"><rect width="5" height="5"><set attributeName="href" to="javascript:x"/></rect></svg>',
  '<svg viewBox="0 0 10 10"><![CDATA[<script>x()</script>]]><rect width="5" height="5"/></svg>',
  '<svg viewBox="0 0 10 10"><!-- <script>x()</script> --><rect width="5" height="5"/></svg>',
  '<svg viewBox="0 0 10 10"><rect width="5" height="5" fill="re&#100;"/></svg>',
];
const NOISE = /script|\son\w+\s*=|javascript:|https?:|\/\/|foreignObject|<!|<\?|data:|@import|style|<text|<image|<use|<a[\s>]|href="(?!#)|&|xlink/i;
const scan = (svg) => svg.replace(' xmlns="http://www.w3.org/2000/svg"', '');   // the one namespace URL a root must carry
const shape = (n) => `<svg viewBox="0 0 10 10">${'<rect width="1" height="1"/>'.repeat(n)}</svg>`;
const nest = (n) => `<svg viewBox="0 0 10 10">${'<g>'.repeat(n - 2)}<rect width="1" height="1"/>${'</g>'.repeat(n - 2)}</svg>`;
const code = (s) => { const r = sanitizeSvg(s); return r.ok ? 'ok' : r.code; };

test('a good drawing keeps its shapes, gradient and ids, and gets a normalised root', () => {
  const r = sanitizeSvg(GOOD);
  assert.equal(r.ok, true); assert.deepEqual([r.width, r.height], [1024, 640]);
  assert.match(r.svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 1600 1000" width="1024" height="640">/);
  assert.match(r.svg, /<linearGradient id="g"/); assert.match(r.svg, /fill="url\(#g\)"/); assert.match(r.svg, /<circle/);
});
test('hostile input gives a clean SVG with none of the dangerous parts, or an error code, never anything in between', () => {
  for (const h of HOSTILE) { const r = sanitizeSvg(h); if (r.ok) assert.doesNotMatch(scan(r.svg), NOISE, h); else assert.ok(['empty', 'unsupported', 'not_svg', 'bad_size'].includes(r.code), h); }
});
test('the hostile list is not vacuous: most entries survive as a drawing with the safe parts kept', () => {
  const kept = HOSTILE.filter((h) => { const r = sanitizeSvg(h); return r.ok && r.svg.includes('<rect'); });
  assert.ok(kept.length >= 12, `only ${kept.length} kept`);
  assert.equal(sanitizeSvg(HOSTILE[12]).svg.includes('fill="red"'), true);        // first duplicate wins
  assert.equal(sanitizeSvg(HOSTILE[5]).ok, false);                                  // the <a> branch took the rect with it
});
test('DOCTYPE with entities, a processing instruction and a second root are refused whole', () => {
  const body = '<svg viewBox="0 0 1 1"><rect width="1" height="1"/></svg>';
  assert.equal(code('<!DOCTYPE svg [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;">]>' + body), 'unsupported');
  assert.equal(code('<?xml version="1.0"?>' + body), 'unsupported');
  assert.equal(code('<svg viewBox="0 0 1 1"><?xml version="1.0"?><rect width="1" height="1"/></svg>'), 'unsupported');
  assert.ok(['unsupported', 'not_svg'].includes(code(body + body)));
  assert.equal(code(body + 'trailing'), 'unsupported');
  assert.equal(code(body + ' \n'), 'ok');
  assert.equal(code(extractSvg('<!DOCTYPE svg [<!ENTITY a "x">]>' + body)), 'unsupported');
  assert.equal(code(extractSvg('<?xml version="1.0"?>' + body)), 'unsupported');
});
test('sanitising is a fixed point: the output survives a second pass unchanged', () => {
  for (const s of [GOOD, ...HOSTILE]) { const a = sanitizeSvg(s); if (a.ok) assert.equal(sanitizeSvg(a.svg).svg, a.svg); }
});
test('every attribute and element in any output is in ALLOWED, and no ALLOWED element takes style, class, on*, or xlink', () => {
  for (const [el, attrs] of Object.entries(ALLOWED)) for (const a of attrs) assert.doesNotMatch(a, /^(style|class|on|xlink|.*:)/, `${el}.${a}`);
  for (const bad of ['text', 'tspan', 'image', 'use', 'style', 'a', 'filter', 'mask', 'pattern', 'symbol', 'marker', 'switch', 'set', 'animate', 'foreignObject', 'script', 'title', 'desc', 'metadata']) assert.ok(!(bad in ALLOWED), bad);
  assert.deepEqual(Object.keys(ALLOWED).sort(), ['circle', 'clipPath', 'defs', 'ellipse', 'g', 'line', 'linearGradient', 'path', 'polygon', 'polyline', 'radialGradient', 'rect', 'stop', 'svg']);
  for (const s of [GOOD, ...HOSTILE]) {
    const r = sanitizeSvg(s); if (!r.ok) continue;
    for (const [, name, attrs] of r.svg.matchAll(/<([A-Za-z]+)((?:\s[^\s=]+="[^"]*")*)\s*\/?>/g)) {
      assert.ok(ALLOWED[name], `element ${name}`);
      for (const [, a] of attrs.matchAll(/\s([^\s=]+)="/g)) assert.ok(ALLOWED[name].includes(a), `${name}@${a}`);
    }
  }
});
test('limits: over 512 KiB is too_big; 4001 elements is too_big; depth 25 is unsupported; a 400 KiB path d is accepted', () => {
  assert.equal(MAX_SVG_BYTES, 524288);
  assert.equal(code(GOOD + ' '.repeat(MAX_SVG_BYTES)), 'too_big');
  assert.equal(code('<svg viewBox="0 0 10 10"><!--' + 'é'.repeat(MAX_SVG_BYTES / 2) + '--><rect width="1" height="1"/></svg>'), 'too_big');   // bytes, not characters
  assert.equal(code(shape(MAX_ELEMENTS - 1)), 'ok');
  assert.equal(code(shape(MAX_ELEMENTS)), 'too_big');
  assert.equal(code(nest(MAX_DEPTH)), 'ok');
  assert.equal(code(nest(MAX_DEPTH + 1)), 'unsupported');
  const d = 'M0 0' + ' L1 1'.repeat(80000);
  assert.ok(d.length > 400000);
  const r = sanitizeSvg(`<svg viewBox="0 0 10 10"><path d="${d}"/></svg>`);
  assert.equal(r.ok, true); assert.ok(r.svg.includes(d));
});
test('size: a missing or zero or negative or NaN or 1e999 viewBox, a 1:100000 shape and a 100000:1 shape are bad_size; width and height alone are accepted; a portrait 1000x1600 gives 640x1024', () => {
  const R = '<rect width="1" height="1"/>';
  for (const vb of ['', 'viewBox="0 0 0 10"', 'viewBox="0 0 -5 10"', 'viewBox="0 0 NaN 10"', 'viewBox="0 0 1e999 10"', 'viewBox="0 0 1 100000"', 'viewBox="0 0 100000 1"', 'viewBox="0 0 10"'])
    assert.equal(code(`<svg ${vb}>${R}</svg>`), 'bad_size', vb);
  assert.equal(code(`<svg width="0" height="10">${R}</svg>`), 'bad_size');
  assert.equal(code(`<svg width="1e999" height="10">${R}</svg>`), 'bad_size');
  const wh = sanitizeSvg(`<svg width="200" height="100">${R}</svg>`);
  assert.equal(wh.ok, true); assert.deepEqual([wh.width, wh.height], [1024, 512]);
  assert.match(wh.svg, /viewBox="0 0 200 100"/);
  const p = sanitizeSvg(`<svg viewBox="0 0 1000 1600">${R}</svg>`);
  assert.deepEqual([p.width, p.height], [640, 1024]);
  assert.match(p.svg, /width="640" height="1024"/);
  assert.equal(code(`<svg viewBox="0 0 5 1">${R}</svg>`), 'ok');
  assert.equal(code(`<svg viewBox="0 0 1 5">${R}</svg>`), 'ok');
});
test('no drawing element left is empty; plain prose, "<svg" with no end, and "" are not_svg; extractSvg finds the svg inside a ```svg fence and prose', () => {
  assert.equal(code('<svg viewBox="0 0 10 10"><g/><defs/></svg>'), 'empty');
  assert.equal(code('<svg viewBox="0 0 10 10"><path d="M0 0 evil"/></svg>'), 'empty');       // rejected geometry does not count
  assert.equal(code('<svg viewBox="0 0 10 10"><path/></svg>'), 'empty');
  assert.equal(code('<svg viewBox="0 0 10 10"><defs><rect width="1" height="1"/></defs></svg>'), 'empty');
  for (const s of ['just some prose', '<svg viewBox="0 0 1 1"><rect width="1" height="1"/>', '', 'hello <svg viewBox="0 0 1 1"><rect width="1" height="1"/></svg>', '<svg viewBox="0 0 1 1"><g></svg>']) assert.equal(code(s), 'not_svg', s);
  const svg = '<svg viewBox="0 0 1 1"><rect width="1" height="1"/></svg>';
  assert.equal(extractSvg('Here you go:\n```svg\n' + svg + '\n```\nEnjoy.'), svg);
  assert.equal(extractSvg('a <svg x="1"></svg> b ' + svg), '<svg x="1"></svg> b ' + svg);
  assert.equal(extractSvg('no markup'), null);
  assert.equal(extractSvg('<svg viewBox="0 0 1 1">'), null);
  assert.equal(extractSvg('</svg> <svg'), null);
});
test('value grammars: exponents are kept, bad values are dropped, unquoted and single-quoted values behave', () => {
  const r = sanitizeSvg(`<svg viewBox="0 0 10 10"><path d="M1e2 -3.5e-1L.5 5Z" fill=red stroke='blue' stroke-width="2px" transform="rotate(45) translate(1e1,2)" opacity="x"/><polygon points="1,2 3e0,4 5 6"/><rect width="1" height="1" fill="rgb(1,2,3)" clip-path="url(#c)" stroke="url(http://x)"/></svg>`);
  assert.equal(r.ok, true);
  assert.match(r.svg, /<path d="M1e2 -3\.5e-1L\.5 5Z"/); assert.match(r.svg, /stroke="blue"/); assert.match(r.svg, /stroke-width="2px"/);
  assert.match(r.svg, /transform="rotate\(45\) translate\(1e1,2\)"/); assert.match(r.svg, /<polygon points="1,2 3e0,4 5 6"\/>/);
  assert.doesNotMatch(r.svg, /fill="red"|opacity|stroke="url/); assert.match(r.svg, /clip-path="url\(#c\)"/);
  for (const t of ['scale(a)', 'url(#x)', 'translate(1) foo(2)', 'translate(1' ]) assert.doesNotMatch(sanitizeSvg(`<svg viewBox="0 0 1 1"><rect width="1" height="1" transform="${t}"/></svg>`).svg, /transform/, t);
});

// Deterministic fuzz: mutate every fixture and hold the invariants.
test('fuzz: mutated hostile input never yields a dangerous output, and sanitising stays a fixed point', () => {
  let seed = 12345; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const snippets = ['<script>', '</script>', ' onload="x()"', ' href="javascript:x"', 'url(http://e/x)', '<foreignObject>', '<text>', '<!DOCTYPE x>', '<?xml?>', '<![CDATA[', '"', "'", '<', '>', '/', '=', '&amp;', ' xlink:href="x"', '<use href="#a"/>', ' style="x"'];
  for (const base of [GOOD, ...HOSTILE]) for (let k = 0; k < 300; k++) {
    let s = base;
    for (let m = 1 + rnd(4); m > 0; m--) {
      const at = rnd(s.length + 1), op = rnd(3);
      s = op === 0 ? s.slice(0, at) + snippets[rnd(snippets.length)] + s.slice(at) : op === 1 ? s.slice(0, at) + s.slice(at + 1 + rnd(8)) : s.slice(0, at) + s.slice(rnd(s.length)).slice(0, rnd(30)) + s.slice(at);
    }
    const r = sanitizeSvg(s); if (!r.ok) continue;
    const bare = r.svg.replace(/="[^"]*"/g, '="');
    assert.doesNotMatch(bare, /script|\son[a-z]+=|href|foreignObject|<text|<!|<\?|style|xlink|image|<use/i, s);
    for (const [, v] of r.svg.matchAll(/="([^"]*)"/g)) {
      assert.doesNotMatch(v, /javascript:|[<&']|url\((?!#)/i, s);
      if (v !== 'http://www.w3.org/2000/svg') assert.doesNotMatch(v, /https?:/, s);
    }
    assert.equal(sanitizeSvg(r.svg).svg, r.svg, s);
    for (const [, name, attrs] of r.svg.matchAll(/<([A-Za-z]+)((?: [^ =]+="[^"]*")*) ?\/?>/g)) {
      assert.ok(ALLOWED[name], `element ${name}`);
      for (const [, a] of attrs.matchAll(/ ([^ =]+)="/g)) assert.ok(ALLOWED[name].includes(a), `${name}@${a}`);
    }
    assert.equal((r.svg.match(/</g) ?? []).length, (r.svg.match(/<[A-Za-z/]/g) ?? []).length, s);
  }
});
test('only XML whitespace is accepted inside values: form feed, vertical tab, NBSP and BOM refuse the attribute and never reach the output', () => {
  const wrap = (el) => sanitizeSvg(`<svg viewBox="0 0 10 10">${el}<rect width="1" height="1"/></svg>`);
  for (const [el, bad] of [
    ['<path d="M0 0\fL1 1"/>', '\f'], ['<rect width="1" height="1" fill="re\vd"/>', '\v'], ['<rect width="1" height="1" fill="rgb(1,\v2,3)"/>', '\v'],
    ['<polyline points="0 0\u00a01 1"/>', '\u00a0'], ['<rect width="1" height="1" transform="translate(1)\ufeff"/>', '\ufeff'],
    ['<rect width="1" height="1" transform="\ufeffscale(2)"/>', '\ufeff'], ['<path d="\u00a0M0 0L1 1"/>', '\u00a0'],
  ]) {
    const r = wrap(el); assert.ok(r.ok, el);
    assert.ok(!r.svg.includes(bad), JSON.stringify(el));
  }
  assert.ok(wrap('<path d="M0\t0\nL1\r1 Z"/>').svg.includes('M0\t0\nL1\r1 Z'));
});
