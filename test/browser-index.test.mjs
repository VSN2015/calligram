import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import { makeSandbox } from './helpers/sandbox.mjs';
import { startTestServer } from './helpers/server.mjs';
import { writeProject, writeReplies, PNG_1PX } from './helpers/fakeproject.mjs';
import { findBrowser, NO_BROWSER, runPage, staticServer, extractResult } from './helpers/browser.mjs';
import { STYLES, createDrawing } from '../lib/pictures.mjs';
import { createAi } from '../lib/ai.mjs';
import { STRINGS } from '../web/js/strings.js';
import { fileURLToPath } from 'node:url';

const browser = findBrowser();
const skip = !browser && NO_BROWSER;
// Tall window: the cards load lazily when near the viewport, and the library sits below the new-picture form.
const TALL = { windowSize: '1000,3000' };
const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');

async function up(t) {
  const sb = makeSandbox();
  const s = await startTestServer(sb);
  t.after(async () => { await s.close(); sb.cleanup(); });
  return { sb, s, page: async (qs = '') => runPage(`http://127.0.0.1:${s.port}/?c=${await s.loginCode()}${qs}`, TALL) };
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

// ---- library page (task 6) ----
const NEW_KEYS = ['library.live', 'library.delete', 'library.deleteMessage', 'library.deleteConfirm', 'library.cancel', 'library.drawing', 'library.failed',
  'thumb.too_big', 'thumb.removed_unreadable', 'thumb.empty', 'thumb.no_image', 'thumb.canvas_blocked', 'thumb.error', 'imported.line',
  'danger.title', 'danger.what', 'danger.keeps', 'danger.reenabled', 'danger.typeName', 'danger.confirm', 'danger.done', 'danger.mismatch', 'danger.busy'];
const utcToday = () => new Date().toISOString().slice(0, 10);
const cards = (out) => [...out.matchAll(/<li[^>]*data-thumb="([^"]*)"/g)].map((m) => m[1]);

test('every new string key exists in en and vi', () => {
  for (const k of NEW_KEYS) assert.ok(STRINGS.en[k]?.trim() && STRINGS.vi[k]?.trim(), k);
  assert.equal(STRINGS.en['danger.mismatch'], 'That is not the project name');
  assert.ok(STRINGS.en['danger.keeps'].includes("name and folder path, settings, the memory switch and today's AI call counters stay"));
  assert.match(STRINGS.vi['danger.keeps'], /Tên và đường dẫn thư mục/);
});

test('the library shows one card per picture with a drawn thumbnail (data-thumb="drawn"), the ● only on an ongoing picture, and "Sharpness" text', { skip }, async (t) => {
  const { sb, s, page } = await up(t);
  writeProject(sb.home, 'alpha', { name: 'Alpha' });
  writeReplies(sb, 'alpha', utcToday(), ['today text here and more words']);
  writeReplies(sb, 'alpha', '2026-12-03', ['older text here and more words '.repeat(80)]);
  for (const anchor of [utcToday(), '2026-12-03']) {
    const r = await s.req({ method: 'POST', path: `/api/projects/alpha/pictures?range=day&anchor=${anchor}&style=fill`, body: PNG_1PX });
    assert.equal(r.status, 201);
  }
  const out = await page('&p=alpha');
  assert.match(out, /data-state="ready"/);
  assert.deepEqual(cards(out), ['drawn', 'drawn']);
  assert.equal(out.match(/role="img"[^>]*aria-label="Still being written"|aria-label="Still being written"[^>]*role="img"/g).length, 1);
  assert.equal(out.match(/●/g).length, 1);
  assert.match(out, /Sharpness \d/);
  assert.match(out, /<button[^>]*>Delete<\/button>/);
});

test('a picture with no text, a range over the cap, a missing subject file and a drawing in progress each get their own state text and never throw', { skip }, async (t) => {
  const sb = makeSandbox();
  let release;
  const hang = new Promise((r) => { release = r; });
  const ai = createAi({ home: sb.home, env: sb.env, resolve: () => ({ file: '/fake/claude', prefix: [] }), run: () => hang });
  const s = await startTestServer(sb, { maxChars: 40, ai });
  t.after(async () => { release({ ok: false, code: 'timeout' }); await s.close(); sb.cleanup(); });
  const paths = writeProject(sb.home, 'alpha', { name: 'Alpha' });
  writeReplies(sb, 'alpha', '2026-12-01', ['x'.repeat(100)]); // over the cap
  writeReplies(sb, 'alpha', '2026-12-02', ['short text']);
  const mk = async (anchor) => (await s.req({ method: 'POST', path: `/api/projects/alpha/pictures?range=day&anchor=${anchor}`, body: PNG_1PX })).json().id;
  await mk('2026-12-01'); // too_big
  await mk('2026-12-05'); // empty
  const gone = await mk('2026-12-02'); // no_image
  rmSync(`${paths.subjects}/${gone}.png`);
  const d = await s.req({ method: 'POST', path: '/api/projects/alpha/drawings?range=day&anchor=2026-12-02', body: JSON.stringify({ phrase: 'a cat' }), headers: { 'content-type': 'application/json' } });
  assert.equal(d.status, 202, d.text);
  const out = await runPage(`http://127.0.0.1:${s.port}/?c=${await s.loginCode()}&p=alpha`, TALL);
  assert.match(out, /data-state="ready"/);
  assert.deepEqual(cards(out).sort(), ['drawing', 'empty', 'no_image', 'too_big']);
  for (const k of ['thumb.too_big', 'thumb.empty', 'thumb.no_image', 'library.drawing']) assert.ok(out.includes(STRINGS.en[k]), k);
});

test('hostile subject phrase and project name appear as text, never as markup', { skip }, async (t) => {
  const { sb, page } = await upAi(t, () => ({ file: '/fake/claude', prefix: [] }));
  const paths = writeProject(sb.home, 'evil', { name: '<img src=x onerror=alert(1)>' });
  createDrawing(paths, { range: { kind: 'day', anchor: '2026-12-03' }, style: 'fill', phrase: 'img src=y onerror="alert(2)" & more' });
  const out = await page('&p=evil');
  assert.match(out, /data-state="ready"/);
  assert.ok(out.includes('onerror="alert(2)" &amp; more'));
  assert.ok(out.includes('&lt;img src=x'));
  assert.doesNotMatch(out, /<img/);
});

test('the wipe confirm button exists disabled and the section states what stays and that saving resumes while the plugin is on', { skip }, async (t) => {
  const { sb, page } = await up(t);
  writeProject(sb.home, 'alpha', { name: 'Alpha' });
  const out = await page('&p=alpha');
  assert.match(out, /<section id="danger">/);
  assert.match(out, /<button[^>]*disabled[^>]*>Delete everything<\/button>/);
  assert.ok(out.includes("name and folder path, settings, the memory switch and today's AI call counters stay".replace("'", '&#39;')) || out.includes("name and folder path, settings, the memory switch and today's AI call counters stay"));
  assert.ok(out.includes('is still turned on for this project, text Claude writes from now on is saved again'));
  assert.ok(out.includes('/plugin'));
  assert.match(out, /<div id="wipe"(?![^>]*hidden)[\s\S]*?<p role="alert"><\/p>/); // alert carries errors only
});

test('the imported line shows the reply count and earliest day once per project', { skip }, async (t) => {
  const { sb, page } = await up(t);
  writeProject(sb.home, 'alpha', { name: 'Alpha' });
  writeReplies(sb, 'alpha', '2026-12-03', ['one', 'two', 'three']);
  const out = await page('&p=alpha');
  assert.match(out, /<p id="imported"(?![^>]*hidden)[^>]*>Calligram imported 3 replies, the oldest from [^<]*2026[^<]*\.<\/p>/);
  writeProject(sb.home, 'quiet', { name: 'Quiet' });
  assert.match(await page('&p=quiet'), /<p id="imported"[^>]*hidden/);
});

// Source checks: Chrome cannot show the Safari 16 gap (URLSearchParams.size) or a failed switch in a dumped DOM.
const pageSource = readFileSync(new URL('../web/js/index-page.js', import.meta.url), 'utf8');
test('dropping ?wiped= keeps the rest of the query on Safari 16: no URLSearchParams.size', () => {
  assert.doesNotMatch(pageSource, /\bq\.size\b/);
  assert.match(pageSource, /q\.toString\(\)/);
});
test('switching project hides the previous project\'s imported line and empty-state text before loading', () => {
  const head = pageSource.slice(pageSource.indexOf('async function loadProject'), pageSource.indexOf('await getJson', pageSource.indexOf('async function loadProject')));
  assert.match(head, /\$\('imported'\)\.hidden = true/);
  assert.match(head, /\$\('none'\)\.hidden = true/);
});

// The memory section on a fixture page whose fetch is stubbed (a dumped DOM cannot click): see test/browser/memory.js.
const REPO = fileURLToPath(new URL('..', import.meta.url));
async function memoryPage(t, scenario) {
  const srv = await staticServer(REPO);
  t.after(srv.close);
  return JSON.parse(extractResult(await runPage(`${srv.origin}/test/browser/memory.html?s=${scenario}`)));
}

test('the section shows three labelled mode radios with the stored one checked, and changing it posts and redraws', { skip }, async (t) => {
  const out = await memoryPage(t, 'switch');
  assert.deepEqual(out.radios.map((r) => r[2]), ['AI summaries (default)', 'Closing replies only', 'Off']);
  assert.deepEqual(out.posts, [{ mode: 'closing' }]);
  assert.equal(out.busyDuring, true);
  assert.equal(out.checkedAfter, 'closing');
  assert.equal(out.enabled, true);
  assert.ok(out.text.includes('AI calls today: 3 of 20 for this project, 4 of 50 on this computer.') === false, 'redrawn for closing: no AI count');
  assert.ok(out.text.includes(STRINGS.en['memory.calls.none']));
  const first = await memoryPage(t, 'plain');
  assert.deepEqual(first.radios.map((r) => r[1]), [true, false, false]);
  assert.ok(first.text.includes('AI calls today: 3 of 20 for this project, 4 of 50 on this computer.'));
  assert.ok(first.text.includes('Leave out of memory'));
  assert.ok((await memoryPage(t, 'untrusted')).text.includes('memory-calls.json'));
});

test('in mode closing the old summary titles are not shown as in use; hostile titles and session ids appear as text only', { skip }, async (t) => {
  const c = await memoryPage(t, 'closing');
  assert.ok(!c.text.includes('OLD SUMMARY TITLE'));
  assert.ok(c.text.includes(STRINGS.en['memory.list.unused']));
  assert.ok(c.text.includes('closing reply'));
  const h = await memoryPage(t, 'hostile');
  assert.equal(h.imgs, 0);
  assert.ok(h.text.includes('<img src=x'));
});

test('a busy answer shows the "try again" text and a 200-session limit shows the server number, with the buttons enabled again', { skip }, async (t) => {
  const b = await memoryPage(t, 'busy');
  assert.equal(b.alert, 'Calligram is busy saving this project. Try again in a moment.');
  assert.equal(b.enabled, true);
  const m = await memoryPage(t, 'many');
  assert.equal(m.alert, 'You can leave out at most 200 sessions. Put some back first.');
  assert.equal(m.enabled, true);
});

test('the claude-mem line shows only when the server says it is installed; the paused and no-claude lines say why', { skip }, async (t) => {
  const x = await memoryPage(t, 'extras');
  for (const k of ['memory.claudeMem', 'memory.pause.rate_limited', 'memory.noClaude']) assert.ok(x.text.includes(STRINGS.en[k]), k);
  assert.ok(!(await memoryPage(t, 'plain')).text.includes('claude-mem'));
});

test('the pause and no-claude lines show only in mode ai; an empty list says "None yet" without a bare list; the off sentence is a paragraph; a failed load does not claim a change; hints are tied to their radios', { skip }, async (t) => {
  const c = await memoryPage(t, 'extrasClosing');
  for (const k of ['memory.pause.rate_limited', 'memory.noClaude']) assert.ok(!c.text.includes(STRINGS.en[k]), k);
  const e = await memoryPage(t, 'emptyAi');
  assert.equal(e.uls, 0);
  assert.ok(e.text.includes(STRINGS.en['memory.list.empty']));
  const o = await memoryPage(t, 'off');
  assert.deepEqual(o.h3, []);
  assert.ok(o.text.includes(STRINGS.en['memory.list.none']));
  const f = await memoryPage(t, 'loadFail');
  assert.equal(f.alert, STRINGS.en['memory.err.load']);
  assert.ok(!f.alert.includes('nothing was changed'));
  const p = await memoryPage(t, 'plain');
  assert.deepEqual(p.hints, ['ai', 'closing', 'off'].map((m) => STRINGS.en[`memory.mode.${m}.desc`]));
});

test('GET and POST memory carry reminders; the section has a labelled checkbox that posts the change', { skip }, async (t) => {
  const label = STRINGS.en['memory.reminders'];
  assert.equal(label, 'Show reminders in Claude Code (one line about your current picture; never sent to Claude)');
  assert.deepEqual((await memoryPage(t, 'plain')).boxes, [[true, label]]);
  assert.deepEqual((await memoryPage(t, 'remindersOff')).boxes, [[false, label]]);
  const on = await memoryPage(t, 'reminders');
  assert.deepEqual(on.posts, [{ reminders: false }]);
  assert.equal(on.busyDuring, true);
  assert.equal(on.checkedAfter, false);
  assert.equal(on.enabled, true);
  const busy = await memoryPage(t, 'remindersBusy');
  assert.equal(busy.alert, STRINGS.en['memory.err.busy']);
  assert.equal(busy.checkedAfter, true); // a refused change snaps back
});

test('the real library page carries the memory section with its mode radios for the stored project', { skip }, async (t) => {
  const { sb, page } = await up(t);
  writeProject(sb.home, 'alpha', { name: 'Alpha', memory: 'closing' });
  const out = await page('&p=alpha');
  assert.match(out, /data-state="ready"/);
  assert.match(out, /<section id="memory">/);
  assert.match(out, /<input[^>]*type="radio"[^>]*name="memory-mode"[^>]*value="closing"[^>]*>/);
  assert.ok(out.includes(STRINGS.en['memory.mode.closing.desc']));
});

test('the index page mounts the memory section through stale()', () => {
  assert.match(pageSource, /mountMemory\(\$\('memory'\), \{[^}]*stale/);
});
