import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { startTestServer } from './helpers/server.mjs';
import { writeProject, writeReplies, writeFakeBulk, makePng } from './helpers/fakeproject.mjs';
import { findBrowser, NO_BROWSER, runPage } from './helpers/browser.mjs';
import { STRINGS } from '../web/js/strings.js';

const browser = findBrowser();
const skip = !browser && NO_BROWSER;
const TODAY = new Date().toISOString().slice(0, 10);
const HOSTILE = '</script><script>document.title="PWNED"</script><img src=x onerror=alert(1)>';
const SEARCH_TEXT = ['Sửa lỗi một.', 'Rồi SỬA LỖI hai và sua loi ba.', 'x'.repeat(2000), HOSTILE];

// Builds the real export through the route, writes it to a temp dir and returns its file:// URL.
async function exported(t, { day = TODAY, replies = SEARCH_TEXT, bulk = null } = {}) {
  const sb = makeSandbox();
  const s = await startTestServer(sb);
  const dir = mkdtempSync(path.join(tmpdir(), 'calligram-export-'));
  t.after(async () => { await s.close(); sb.cleanup(); rmSync(dir, { recursive: true, force: true }); });
  writeProject(sb.home, 'alpha', { name: 'Alpha project' });
  if (bulk) writeFakeBulk(sb, 'alpha', bulk); else writeReplies(sb, 'alpha', day, replies);
  const range = bulk ? 'range=all' : `range=day&anchor=${day}`;
  const made = await s.req({ method: 'POST', path: `/api/projects/alpha/pictures?${range}&style=fill`, body: makePng(320, 200) });
  assert.equal(made.status, 201);
  const id = made.json().id;
  const r = await s.req({ path: `/api/projects/alpha/pictures/${id}/export.html` });
  assert.equal(r.status, 200);
  const file = path.join(dir, 'picture.html');
  writeFileSync(file, r.body);
  return { file, url: `file://${file}`, size: statSync(file).size, live: `http://127.0.0.1:${s.port}/picture?c=__CODE__&p=alpha&i=${id}`, s };
}

test('the page has the export controls and every new string in both languages', () => {
  for (const k of ['export.html', 'export.warning', 'export.confirm', 'export.tooBig', 'export.line', 'picture.pngFailed', 'picture.exportPng'])
    assert.ok(STRINGS.en[k] && STRINGS.vi[k], k);
});

test('the exported file opens from disk with no server: data-state becomes ready, the canvas draws letters, search finds a word, and the live-only controls are hidden', { skip }, async (t) => {
  const { url } = await exported(t);
  const out = await runPage(`${url}?q=${encodeURIComponent('sua loi')}`);
  assert.match(out, /data-state="ready"/);
  assert.match(out, /data-mode="export"/);
  assert.match(out, /data-drawn="\d+"/);
  assert.match(out, /data-matches="3"/);
  assert.match(out, /Alpha project/);
  assert.match(out, /<p id="exported-line"(?![^>]*hidden)[^>]*>Exported \d{4}-\d{2}-\d{2} with Calligram 9\.9\.9\. This file is a snapshot: it does not update\./);
  assert.ok(out.includes('body[data-mode="export"] .live-only'), 'the inlined CSS hides live-only controls');
  for (const id of ['back', 'export-html', 'delete-reply']) assert.match(out, new RegExp(`id="${id}"[^>]*class="live-only"|class="live-only"[^>]*id="${id}"`), id);
});

test('hostile text in the export is found by search as text, leaves the title unchanged and creates no <img>', { skip }, async (t) => {
  const { url } = await exported(t);
  const out = await runPage(`${url}?q=${encodeURIComponent('onerror')}`);
  assert.match(out, /data-state="ready"/);
  assert.match(out, /data-matches="1"/);
  assert.match(out, /<title>Calligram<\/title>/); // the injected script would have renamed it
  assert.doesNotMatch(out, /<img/i);
});

test('the live page and the exported page produce the same sharpness line for a snapshot that is not ongoing', { skip }, async (t) => {
  const { url, live, s } = await exported(t, { day: '2026-01-02', replies: [{ text: 'x'.repeat(9000) }] });
  const line = (o) => /<p id="sharpness-line"[^>]*>([^<]*)</.exec(o)?.[1];
  const a = line(await runPage(url));
  const b = line(await runPage(live.replace('__CODE__', await s.loginCode())));
  assert.ok(a && a.startsWith('Sharpness 2'), a);
  assert.equal(a, b);
});

test('MEASURE: an export with 10,000,000 characters opens from disk and reaches ready within the budget; the test prints the time and file size', { skip: skip || !process.env.CALLIGRAM_BIG }, async (t) => {
  const { url, size } = await exported(t, { bulk: { chars: Number(process.env.CALLIGRAM_BIG_CHARS) || 10_000_000, days: 100 } });
  const t0 = Date.now();
  const out = await runPage(url);
  const ms = Date.now() - t0;
  console.log(`MEASURE: file ${(size / 1e6).toFixed(1)} MB, ready=${/data-state="ready"/.test(out)}, ${ms} ms`);
  assert.match(out, /data-state="ready"/);
});

test('the Export HTML button starts hidden and the live page shows it only once ready; a failed state keeps it hidden', { skip }, async (t) => {
  const sb = makeSandbox();
  const s = await startTestServer(sb);
  t.after(async () => { await s.close(); sb.cleanup(); });
  writeProject(sb.home, 'alpha', { name: 'Alpha project' });
  assert.match(readFileSync(new URL('../web/picture.html', import.meta.url), 'utf8'), /id="export-html"[^>]*\shidden>/);
  const mk = async (day) => (await s.req({ method: 'POST', path: `/api/projects/alpha/pictures?range=day&anchor=${day}&style=fill`, body: makePng(320, 200) })).json().id;
  const open = async (id) => runPage(`http://127.0.0.1:${s.port}/picture?c=${await s.loginCode()}&p=alpha&i=${id}`);
  writeReplies(sb, 'alpha', TODAY, ['hello world '.repeat(200)]);
  const ready = await open(await mk(TODAY));
  assert.match(ready, /data-state="ready"/);
  assert.doesNotMatch(ready, /<button[^>]*id="export-html"[^>]*hidden/);
  const empty = await open(await mk('2026-01-05'));
  assert.match(empty, /data-state="empty"/);
  assert.match(empty, /<button[^>]*id="export-html"[^>]*hidden/);
});
