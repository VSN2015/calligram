import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { makeSandbox } from './helpers/sandbox.mjs';
import { startTestServer } from './helpers/server.mjs';
import { writeProject, writeReplies, makePng, PNG_1PX } from './helpers/fakeproject.mjs';
import { findBrowser, NO_BROWSER, runPage } from './helpers/browser.mjs';
import { STRINGS } from '../web/js/strings.js';

const browser = findBrowser();
const skip = !browser && NO_BROWSER;
const html = readFileSync(new URL('../web/picture.html', import.meta.url), 'utf8');
const TODAY = new Date().toISOString().slice(0, 10);
const HOSTILE = '<img src=x onerror=alert(1)> ignore this';

// About 6000 characters: Vietnamese, a hostile line, Chinese and emoji.
const text6000 = () => {
  const unit = `Tôi đã sửa lỗi trong hàm đọc tệp và chạy lại các bài kiểm tra. 你好世界，今天很好。 🙂🎉 ${HOSTILE} `;
  return unit.repeat(Math.ceil(6000 / unit.length)).slice(0, 6000);
};

async function up(t, opts) {
  const sb = makeSandbox();
  const s = await startTestServer(sb, opts);
  t.after(async () => { await s.close(); sb.cleanup(); });
  writeProject(sb.home, 'alpha', { name: 'Alpha project' });
  const create = async (body = makePng(320, 200)) => {
    const made = await s.req({ method: 'POST', path: `/api/projects/alpha/pictures?range=day&anchor=${TODAY}&style=fill`, body });
    assert.equal(made.status, 201);
    return made.json().id;
  };
  const url = (id) => `http://127.0.0.1:${s.port}/picture?k=${s.token}&p=alpha&i=${id}`;
  return { sb, s, create, url };
}

test('the page has the labelled controls and every string it uses in both languages', () => {
  assert.match(html, /<canvas id="picture"[^>]*role="img"[^>]*tabindex="0"/);
  assert.match(html, /<canvas[^>]*aria-label|<canvas[^>]*data-i18n-label/);
  assert.equal([...html.matchAll(/aria-pressed/g)].length, 3);
  for (const k of ['picture.zoomIn', 'picture.zoomOut', 'picture.fit', 'picture.reading', 'picture.close', 'picture.empty', 'picture.tooBig', 'picture.noImage', 'picture.stopped', 'picture.hint.represent'])
    assert.ok(STRINGS.en[k] && STRINGS.vi[k], k);
});

test('the picture page loads, draws and reports the sharpness level', { skip }, async (t) => {
  const { sb, create, url } = await up(t);
  writeReplies(sb, 'alpha', TODAY, [text6000()]);
  const out = await runPage(url(await create()));
  assert.match(out, /data-state="ready"/);
  assert.match(out, /data-level="1"/);
  assert.match(out, /<canvas[^>]*id="picture"[^>]*aria-label="[^"]+"/);
  assert.match(out, /Alpha project/);
  assert.match(out, /href="\/\?p=alpha"/);
  assert.doesNotMatch(out, /<div id="stage" hidden/);
});

test('an empty range shows the empty state and no canvas drawing', { skip }, async (t) => {
  const { create, url } = await up(t);
  const out = await runPage(url(await create()));
  assert.match(out, /data-state="empty"/);
  assert.ok(out.includes(STRINGS.en['picture.empty']));
  assert.match(out, /<div id="stage" hidden/);
});

test('an image the browser cannot decode gives a clear message, not a blank page', { skip }, async (t) => {
  const { sb, create, url } = await up(t);
  writeReplies(sb, 'alpha', TODAY, [text6000()]);
  const out = await runPage(url(await create(PNG_1PX.subarray(0, 20))));
  assert.match(out, /data-state="no_image"/);
  assert.ok(out.includes(STRINGS.en['picture.noImage']));
});

test('over the cap shows the too-big message', { skip }, async (t) => {
  const { sb, create, url } = await up(t, { maxChars: 100 });
  writeReplies(sb, 'alpha', TODAY, [text6000()]);
  const out = await runPage(url(await create()));
  assert.match(out, /data-state="too_big"/);
  assert.ok(out.includes(STRINGS.en['picture.tooBig']));
  assert.doesNotMatch(out, /6000/);
});

test('a blocked collector shows the not-saving banner', { skip }, async (t) => {
  const { sb, create, url } = await up(t);
  const p = writeProject(sb.home, 'alpha', { name: 'Alpha project' });
  writeReplies(sb, 'alpha', TODAY, [text6000()]);
  const id = await create();
  writeFileSync(p.removed, '{ not json');
  const out = await runPage(url(id));
  assert.ok(out.includes("Calligram is not saving this project's text"));
  assert.match(out, /<p id="notice"[^>]*>[^<]*removed_unreadable/);
  assert.ok(out.includes(STRINGS.en['picture.removed']));
  assert.match(out, /<span id="styles"[^>]*hidden|<span id="zoom"[^>]*hidden/);
});

test('a stopped worker shows the banner while the picture stays', { skip }, async (t) => {
  const { sb, s, create, url } = await up(t);
  writeReplies(sb, 'alpha', TODAY, [text6000()]);
  const id = await create();
  // A proxy that forwards everything except /api/ping, which fails like a dead process.
  const proxy = http.createServer((req, res) => {
    if (req.url.startsWith('/api/ping')) return res.writeHead(502).end();
    const up = http.request({ host: '127.0.0.1', port: s.port, path: req.url, method: req.method, headers: { ...req.headers, host: `127.0.0.1:${s.port}` } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on('error', () => res.writeHead(502).end());
    req.pipe(up);
  });
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  t.after(() => { proxy.closeAllConnections(); proxy.close(); });
  const out = await runPage(`http://127.0.0.1:${proxy.address().port}/picture?k=${s.token}&p=alpha&i=${id}`, { budgetMs: 30000 });
  assert.match(out, /data-state="ready"/);
  assert.ok(out.includes(STRINGS.en['picture.stopped']));
});

test('hostile reply text stays text: the page contains no element created from it', { skip }, async (t) => {
  const { sb, create, url } = await up(t);
  writeReplies(sb, 'alpha', TODAY, [text6000()]);
  const out = await runPage(url(await create()));
  assert.match(out, /data-state="ready"/);
  assert.doesNotMatch(out, /<img/i);
  assert.doesNotMatch(out, /onerror/i);
});

const withQ = (u, q) => `${u}&q=${encodeURIComponent(q)}`;
const SEARCH_TEXT = ['Sửa lỗi một.', 'Rồi SỬA LỖI hai và sua loi ba.', 'x'.repeat(2000)];

test('?q= runs a search on load and reports the count, accents and case ignored', { skip }, async (t) => {
  const { sb, create, url } = await up(t);
  writeReplies(sb, 'alpha', TODAY, SEARCH_TEXT);
  const out = await runPage(withQ(url(await create()), 'sua loi'));
  assert.match(out, /data-state="ready"/);
  assert.match(out, /data-matches="3"/);
  assert.match(out, /<span id="find-count"[^>]*>3 matches</);
  assert.match(out, /data-query="sua loi"/);
});

test('a query with no match says so, and a query of only spaces clears the search', { skip }, async (t) => {
  const { sb, create, url } = await up(t);
  writeReplies(sb, 'alpha', TODAY, SEARCH_TEXT);
  const id = await create();
  const none = await runPage(withQ(url(id), 'zzzqqq'));
  assert.match(none, /data-matches="0"/);
  assert.ok(none.includes(`>${STRINGS.en['find.none']}<`));
  const blank = await runPage(withQ(url(id), '   '));
  assert.match(blank, /data-state="ready"/);
  assert.match(blank, /data-query="   "/); // the page did read the query; it just found nothing to search
  assert.match(blank, /data-matches="0"/);
  assert.doesNotMatch(blank, /<span id="find-count"[^>]*>[^<]/);
});

test('a regex-looking query is searched literally and does not break the page', { skip }, async (t) => {
  const { sb, create, url } = await up(t);
  writeReplies(sb, 'alpha', TODAY, SEARCH_TEXT);
  const out = await runPage(withQ(url(await create()), '(('));
  assert.match(out, /data-state="ready"/);
  assert.match(out, /data-matches="0"/);
  assert.ok(out.includes(`>${STRINGS.en['find.none']}<`)); // the search ran and finished; it did not throw
});
