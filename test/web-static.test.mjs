import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STRINGS } from '../web/js/strings.js';

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const walk = (dir, exts) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  return e.isDirectory() ? walk(p, exts) : exts.includes(path.extname(e.name)) ? [p] : [];
});
const read = (f) => readFileSync(f, 'utf8');
const rel = (f) => path.relative(WEB, f);

// Pure modules that must load in Node without a DOM. Later tasks add theirs here.
const PURE = ['fold', 'text', 'grid', 'view', 'search', 'sharpness', 'strings', 'sampler', 'paint', 'renderer', 'api', 'reply', 'find', 'ladder', 'warn', 'phrase', 'scene', 'thumb', 'confirm', 'export', 'source', 'live', 'memory', 'steps'];

// Each rule is a function so the same code runs on web/ and on in-memory samples.
const markupViolations = (js) => [
  ...js.matchAll(/\.innerHTML|\.outerHTML|\[\s*['"](?:inner|outer)HTML|insertAdjacentHTML|setHTMLUnsafe|createContextualFragment|srcdoc|document\.write|\beval\s*\(|new Function\s*\(|\b(?:setTimeout|setInterval)\s*\(\s*['"`]/g),
].map((m) => m[0]);

const htmlViolations = (h) => [
  ...h.matchAll(/<script\b(?![^>]*(?<![\w-])src\s*=)[^>]*>|<style\b|\sstyle\s*=|\son[a-z]+\s*=|(?<![\w-])(?:src|href)\s*=\s*["']?\s*(?:(?:https?:)?\/\/|javascript:)/gi),
].map((m) => m[0]);

const cssViolations = (css) => [...css.matchAll(/url\(\s*["']?\s*(?:https?:)?\/\/|@import\s+(?:url\(\s*)?["']?\s*(?:https?:)?\/\//gi)].map((m) => m[0]);

const i18nKeys = (src) => [
  ...[...src.matchAll(/data-i18n(?:-label|-placeholder|-title)?\s*=\s*["']([\w.-]+)["']/g)].map((m) => m[1]),
  ...[...src.matchAll(/(?<![\w.])t\(\s*['"`]([\w.-]+)['"`]/g)].map((m) => m[1]),
];
const missingKeys = (src) => i18nKeys(src).flatMap((k) => ['en', 'vi'].filter((l) => !Object.hasOwn(STRINGS[l], k)).map((l) => `${k}/${l}`));

const NAMED = /(?<![\w-])(?:aria-label|data-i18n-label|aria-labelledby)\s*=/;
const unlabelled = (h) => {
  const forIds = new Set([...h.matchAll(/<label\b[^>]*(?<![\w-])for\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]));
  const out = [];
  for (const m of h.matchAll(/<(input|select|textarea)\b([^>]*)>/gi)) {
    const id = /(?<![\w-])id\s*=\s*["']([^"']+)["']/.exec(m[2])?.[1];
    const before = h.slice(0, m.index);
    const wrapped = before.lastIndexOf('<label') > before.lastIndexOf('</label>');
    if (!(NAMED.test(m[2]) || /type\s*=\s*["']hidden["']/i.test(m[2]) || (id && forIds.has(id)) || wrapped)) out.push(m[0]);
  }
  for (const m of h.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) {
    if (!(NAMED.test(m[1]) || /(?<![\w-])data-i18n\s*=/.test(m[1] + m[2]))) out.push(m[0]);
  }
  return out;
};

test('web code never builds markup from text and never evaluates strings', () => {
  for (const f of walk(WEB, ['.js', '.html'])) assert.deepEqual(markupViolations(read(f)), [], rel(f));
  for (const bad of ['a.innerHTML = x', "el['innerHTML']=1", 'el.setHTMLUnsafe(x)', 'r.createContextualFragment(x)', 'f.srcdoc = x', 'eval (x)', 'new Function ("x")', "setTimeout('go()', 1)", 'document.write(x)'])
    assert.ok(markupViolations(bad).length, bad);
  assert.deepEqual(markupViolations('el.textContent = x; setTimeout(() => go(), 1); const evaluate = 1'), []);
});

test('HTML pages have no inline script, style, event handler or external load; CSS loads nothing external', () => {
  for (const f of walk(WEB, ['.html'])) assert.deepEqual(htmlViolations(read(f)), [], rel(f));
  for (const f of walk(WEB, ['.css'])) assert.deepEqual(cssViolations(read(f)), [], rel(f));
  for (const bad of ['<script>x()</script>', '<script data-src="x">x</script>', '<p style="a:b">', '<style>p{}</style>', '<a onclick="x()">', '<a href="javascript:x()">', '<img src=https://e.com/a.png>', '<script src="//e.com/a.js"></script>'])
    assert.ok(htmlViolations(bad).length, bad);
  for (const good of ['<script src="./a.js"></script>', '<script src = "./a.js"></script>', '<a href="/x" data-style="y">'])
    assert.deepEqual(htmlViolations(good), [], good);
  assert.ok(cssViolations('a{background:url(https://e.com/x.png)}').length); assert.ok(cssViolations('@import "//e.com/a.css";').length);
  assert.deepEqual(cssViolations('a{background:url(./x.png)}'), []);
});

test('web/js files import only sibling modules in web/js', () => {
  for (const f of walk(WEB, ['.js'])) {
    const s = read(f);
    for (const m of s.matchAll(/(?:^|[\s;}])(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(?\s*['"]([^'"]+)['"]/g)) {
      assert.match(m[1] ?? m[2], /^\.\/[\w-]+\.js$/, `${rel(f)}: ${m[0].trim()}`);
    }
  }
});

test('every data-i18n key and every t("key") in web/ exists in both languages', () => {
  for (const f of walk(WEB, ['.html', '.js'])) assert.deepEqual(missingKeys(read(f)), [], rel(f));
  assert.deepEqual(i18nKeys('<b data-i18n="a-b.c"></b> t(`x.y`) t(`x.${n}`)'), ['a-b.c', 'x.y']);
  assert.deepEqual(missingKeys('<b data-i18n="nav.library"></b> t("app.name")'), []);
  assert.deepEqual(missingKeys('<b data-i18n="no.such"></b>'), ['no.such/en', 'no.such/vi']);
  assert.equal(missingKeys('<b data-i18n="toString"></b>').length, 2);
});

test('every button, input, select and textarea is labelled', () => {
  for (const f of walk(WEB, ['.html'])) assert.deepEqual(unlabelled(read(f)), [], rel(f));
  for (const bad of ['<input type="text">', '<button>Save</button>', '<button>×</button>', '<select id="a(b"></select>', '<input id="a"><label for="b">x</label>', '<input data-id="a"><label for="a">x</label>', '<textarea></textarea>'])
    assert.ok(unlabelled(bad).length, bad);
  for (const good of ['<button data-i18n="nav.library"></button>', '<button aria-label="x">×</button>', '<button><span data-i18n="nav.library"></span></button>',
    '<input aria-label="x">', '<input data-i18n-label="nav.library">', '<input aria-labelledby="h">', '<input type="hidden">',
    '<input id="a(b"><label for="a(b">x</label>', '<label>Name <input></label>', '<label for="f">x</label><input type="file" id="f">'])
    assert.deepEqual(unlabelled(good), [], good);
});

test('web/js modules that are meant to be pure do not touch the DOM when imported', async () => {
  for (const f of PURE) await import(`../web/js/${f}.js`);
});

test('the picture page has a labelled retry button and replacement upload, hidden by default', () => {
  const h = read(path.join(WEB, 'picture.html'));
  assert.match(h, /<button(?=[^>]*id="retry")(?=[^>]*data-i18n="picture\.retry")(?=[^>]*hidden)/);
  assert.match(h, /<input[^>]*type="file"[^>]*id="alt"[^>]*accept="image\/png,image\/jpeg,image\/webp,image\/gif"/);
  assert.match(h, /<label for="alt" data-i18n="picture\.alt"/);
  assert.match(h, /id="alt-row"[^>]*hidden/);
  const i = read(path.join(WEB, 'index.html'));
  assert.match(i, /id="phrase"[^>]*aria-describedby="phrase-hint ai-off"/);
  assert.match(i, /id="phrase-hint"/);
});
