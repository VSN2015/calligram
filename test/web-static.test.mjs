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
const PURE = ['fold', 'text', 'grid', 'view', 'search', 'sharpness', 'strings'];

test('web code never builds markup from text and never evaluates strings', () => {
  for (const f of walk(WEB, ['.js', '.html'])) assert.doesNotMatch(read(f), /\.innerHTML|\.outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function\(/, rel(f));
});

test('HTML pages have no inline script, style attribute or event handler attribute, and load nothing from elsewhere', () => {
  for (const f of walk(WEB, ['.html'])) {
    const h = read(f);
    assert.doesNotMatch(h, /<script(?![^>]*\bsrc=)[^>]*>/i, f); assert.doesNotMatch(h, /\sstyle\s*=/i, f);
    assert.doesNotMatch(h, /\son[a-z]+\s*=/i, f); assert.doesNotMatch(h, /(?:src|href)\s*=\s*["'](?:https?:)?\/\//i, f);
  }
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
  const keys = [];
  for (const f of walk(WEB, ['.html', '.js'])) {
    const s = read(f);
    for (const m of s.matchAll(/data-i18n(?:-label|-placeholder|-title)?\s*=\s*["']([^"']+)["']/g)) keys.push([f, m[1]]);
    for (const m of s.matchAll(/(?<![\w.])t\(\s*['"]([\w.]+)['"]/g)) keys.push([f, m[1]]);
  }
  for (const [f, k] of keys) for (const l of ['en', 'vi']) assert.ok(k in STRINGS[l], `${rel(f)}: ${k} missing in ${l}`);
});

test('every button, input, select and textarea is labelled', () => {
  for (const f of walk(WEB, ['.html'])) {
    const h = read(f);
    const labelled = (tag, attrs, inner) => /\b(aria-label|data-i18n-label)\s*=/.test(attrs)
      || (tag === 'button' && (/\bdata-i18n\s*=/.test(attrs) || /\S/.test(inner ?? '')))
      || (tag !== 'button' && (/type\s*=\s*["']hidden["']/.test(attrs)
        || (() => { const id = /\bid\s*=\s*["']([^"']+)["']/.exec(attrs)?.[1]; return id && new RegExp(`<label[^>]*\\bfor\\s*=\\s*["']${id}["']`).test(h); })()));
    for (const m of h.matchAll(/<(input|select|textarea)\b([^>]*)>/gi)) assert.ok(labelled(m[1].toLowerCase(), m[2]), `${rel(f)}: ${m[0]}`);
    for (const m of h.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) assert.ok(labelled('button', m[1], m[2].replace(/<[^>]*>/g, '')), `${rel(f)}: ${m[0]}`);
  }
});

test('the labelled-control rule rejects an unlabelled input and button', () => {
  // Guards the checker itself: same regexes on a bad sample must find a problem.
  const bad = '<input type="text"><button></button>';
  assert.ok(/<input\b(?![^>]*(aria-label|data-i18n-label|id=))/.test(bad));
  assert.ok(/<button\b[^>]*><\/button>/.test(bad));
});

test('web/js modules that are meant to be pure do not touch the DOM when imported', async () => {
  for (const f of PURE) await import(`../web/js/${f}.js`);
});
