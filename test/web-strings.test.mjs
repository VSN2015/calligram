import test from 'node:test';
import assert from 'node:assert/strict';
import { STRINGS, pickLocale, makeT, applyStrings } from '../web/js/strings.js';

test('pickLocale: Vietnamese when the first matching language is vi, English otherwise or when unknown', () => {
  assert.equal(pickLocale(['vi-VN', 'en']), 'vi'); assert.equal(pickLocale(['en-US', 'vi']), 'vi');
  for (const l of [undefined, [], ['fr'], ['en']]) assert.equal(pickLocale(l), 'en');
});

test('both languages have the same keys and the same {placeholders}, and no value is empty', () => {
  const ph = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
  assert.deepEqual(Object.keys(STRINGS.vi).sort(), Object.keys(STRINGS.en).sort());
  for (const k of Object.keys(STRINGS.en)) {
    assert.ok(STRINGS.en[k].trim() && STRINGS.vi[k].trim(), k);
    assert.equal(ph(STRINGS.vi[k]), ph(STRINGS.en[k]), k);
  }
});

test('makeT substitutes parameters and returns the key itself when it is unknown', () => {
  assert.equal(makeT('en')('sharpness.missing', { n: 5, level: 3 }), '5 more characters to sharpness 3');
  assert.equal(makeT('vi')('sharpness.missing', { n: 5, level: 3 }), 'còn 5 chữ nữa tới độ nét 3');
  assert.equal(makeT('en')('no.such.key'), 'no.such.key');
  assert.equal(makeT('en')('constructor'), 'constructor');
  STRINGS.en['t.proto'] = 'x{constructor}';
  try { assert.equal(makeT('en')('t.proto'), 'x{constructor}'); } finally { delete STRINGS.en['t.proto']; }
  assert.equal(makeT('en')('sharpness.missing', { n: 1 }), '1 more characters to sharpness {level}');
  assert.equal(makeT('en')('sharpness.missing', { n: 1, level: 'constructor' }), '1 more characters to sharpness constructor');
});

test('applyStrings sets text, aria-label, placeholder and title from the data attributes', () => {
  const mk = (attrs) => ({ attrs, set: {}, getAttribute(n) { return attrs[n]; }, setAttribute(n, v) { this.set[n] = v; } });
  const a = mk({ 'data-i18n': 'app.name' });
  const b = mk({ 'data-i18n-label': 'nav.library', 'data-i18n-placeholder': 'app.name', 'data-i18n-title': 'nav.library' });
  const root = { querySelectorAll: (sel) => [a, b].filter((el) => sel.slice(1, -1) in el.attrs) };
  applyStrings(root, makeT('vi'));
  assert.equal(a.textContent, 'Calligram');
  assert.deepEqual(b.set, { 'aria-label': 'Thư viện', placeholder: 'Calligram', title: 'Thư viện' });
});
