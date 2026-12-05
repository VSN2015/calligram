import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { makeSandbox } from './helpers/sandbox.mjs';
import { startTestServer } from './helpers/server.mjs';
import { writeProject, writeReplies, PNG_1PX } from './helpers/fakeproject.mjs';
import { findBrowser, NO_BROWSER, runPage } from './helpers/browser.mjs';
import { STYLES, createDrawing } from '../lib/pictures.mjs';
import { createAi } from '../lib/ai.mjs';
import { STRINGS } from '../web/js/strings.js';

const browser = findBrowser();
const skip = !browser && NO_BROWSER;
const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');

async function up(t) {
  const sb = makeSandbox();
  const s = await startTestServer(sb);
  t.after(async () => { await s.close(); sb.cleanup(); });
  return { sb, s, page: async (qs = '') => runPage(`http://127.0.0.1:${s.port}/?c=${await s.loginCode()}${qs}`) };
}

test('the style radios are the default (no value) followed by exactly STYLES, and the range radios are the four kinds', () => {
  const values = (name) => [...html.matchAll(new RegExp(`<input\\b[^>]*type="radio"[^>]*name="${name}"[^>]*>`, 'g'))].map((m) => /value="([^"]*)"/.exec(m[0])?.[1]);
  assert.deepEqual(values('style'), ['', ...STYLES]);
  assert.deepEqual(values('range'), ['day', 'week', 'month', 'all']);
  for (const k of ['start.empty', 'warn.notSaving', 'err.big', 'err.type', 'err.range', 'err.generic', 'err.auth', 'err.empty', 'warn.degraded', 'range.day', 'range.week', 'range.month', 'range.all'])
    assert.ok(STRINGS.en[k] && STRINGS.vi[k], k);
});

test('the start page lists projects and pictures, and warns when the collector is blocked', { skip }, async (t) => {
  const { sb, s, page } = await up(t);
  writeProject(sb.home, 'alpha', { name: 'Alpha project' });
  const bad = writeProject(sb.home, 'beta', { name: 'Beta project' });
  writeReplies(sb, 'alpha', '2026-12-03', ['hello']);
  writeFileSync(bad.removed, '{ not json');
  const made = await s.req({ method: 'POST', path: '/api/projects/alpha/pictures?range=day&anchor=2026-12-03&style=fill', body: PNG_1PX });
  assert.equal(made.status, 201);
  const id = made.json().id;

  const a = await page('&p=alpha');
  assert.match(a, /data-state="ready"/);
  assert.match(a, /<option[^>]*>Alpha project<\/option>/);
  assert.match(a, /<option[^>]*>Beta project<\/option>/);
  assert.ok(a.includes(`href="/picture?p=alpha&amp;i=${id}"`), 'picture link');
  assert.match(a, /Day · 2026-12-03/);
  assert.doesNotMatch(a, /not saving/);

  const b = await page('&p=beta');
  assert.match(b, /data-state="ready"/);
  assert.match(b, /Calligram is not saving this project's text/);
  assert.ok(b.includes(STRINGS.en['blocked.removed_unreadable']));
});

test('a project name that looks like markup is shown as text', { skip }, async (t) => {
  const { sb, page } = await up(t);
  writeProject(sb.home, 'evil', { name: '<img src=x onerror=alert(1)>' });
  const out = await page();
  assert.match(out, /data-state="ready"/);
  assert.ok(out.includes('&lt;img'));
  assert.doesNotMatch(out, /<img/);
});

test('with no project at all the page explains how to start', { skip }, async (t) => {
  const { page } = await up(t);
  const out = await page();
  assert.match(out, /data-state="ready"/);
  assert.ok(out.includes(STRINGS.en['start.empty']));
});

test('a project whose project.json is unreadable still shows the not-saving warning', { skip }, async (t) => {
  const { sb, page } = await up(t);
  const p = writeProject(sb.home, 'broken', { name: 'Broken' });
  writeFileSync(p.projectJson, '{ not json');
  const out = await page('&p=broken');
  assert.match(out, /data-state="ready"/);
  assert.match(out, /Calligram is not saving this project's text/);
  assert.ok(out.includes(STRINGS.en['blocked.project_unreadable']));
  assert.doesNotMatch(out, /project_unreadable/);
  assert.match(out, /<p id="warning"(?![^>]*hidden)/);
});

test('when the API refuses the page (401) it says to open Calligram again', { skip }, async (t) => {
  const web = new URL('../web/', import.meta.url);
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x').pathname;
    if (u.startsWith('/api/')) return res.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"unauthorized"}');
    const file = u === '/' ? 'index.html' : u.replace('/app/', '');
    const type = file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html';
    let body;
    try { body = readFileSync(new URL(file, web)); } catch { return res.writeHead(404).end(); }
    res.writeHead(200, { 'content-type': type }).end(body);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => { srv.closeAllConnections(); srv.close(); });
  const out = await runPage(`http://127.0.0.1:${srv.address().port}/`);
  assert.match(out, /data-state="error:unauthorized"/);
  assert.ok(out.includes(STRINGS.en['err.auth']));
});

async function upAi(t, resolve) {
  const sb = makeSandbox();
  const s = await startTestServer(sb, { ai: createAi({ home: sb.home, env: sb.env, resolve, run: async () => ({ ok: false, code: 'timeout' }) }) });
  t.after(async () => { await s.close(); sb.cleanup(); });
  return { sb, s, page: async (qs = '') => runPage(`http://127.0.0.1:${s.port}/?c=${await s.loginCode()}${qs}`) };
}

test('with Claude available the sentence box is on and the cost note stands next to the button', { skip }, async (t) => {
  const { sb, page } = await upAi(t, () => ({ file: '/fake/claude', prefix: [] }));
  writeProject(sb.home, 'alpha', { name: 'Alpha' });
  const out = await page();
  assert.match(out, /data-state="ready"/);
  assert.match(out, /data-ai="on"/);
  assert.match(out, /<input[^>]*id="phrase"(?![^>]*disabled)/);
  assert.ok(out.includes(STRINGS.en['start.aiCost'].replace('{minutes}', '2')));
});

test('without Claude the sentence box is off with the reason, and uploading still works', { skip }, async (t) => {
  const { sb, page } = await upAi(t, () => null);
  writeProject(sb.home, 'alpha', { name: 'Alpha' });
  const out = await page();
  assert.match(out, /data-ai="off"/);
  assert.match(out, /<input[^>]*id="phrase"[^>]*disabled/);
  assert.match(out, /<p id="ai-off"(?![^>]*hidden)/);
  assert.ok(out.includes(STRINGS.en['ai.no_claude']));
  assert.match(out, /<input[^>]*id="file"(?![^>]*disabled)/);
});

test('a stored sentence with markup-like characters is shown as text in the list', { skip }, async (t) => {
  const { sb, page } = await upAi(t, () => ({ file: '/fake/claude', prefix: [] }));
  const paths = writeProject(sb.home, 'alpha', { name: 'Alpha' });
  createDrawing(paths, { range: { kind: 'day', anchor: '2026-12-03' }, style: 'fill', phrase: `a&b "q" 'x'` });
  const out = await page('&p=alpha');
  assert.ok(out.includes('a&amp;b'), 'escaped as text');
  assert.doesNotMatch(out, /<(?:b|q|x)\b/);
});
