import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { makeSandbox } from './helpers/sandbox.mjs';
import { startTestServer } from './helpers/server.mjs';
import { createAi } from '../lib/ai.mjs';
import { createDrawing } from '../lib/pictures.mjs';
import { writeProject, writeReplies, makePng, PNG_1PX } from './helpers/fakeproject.mjs';
import { findBrowser, NO_BROWSER, runPage } from './helpers/browser.mjs';
import { STRINGS } from '../web/js/strings.js';
import { writeSummary } from '../lib/summary.mjs';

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
  const paths = writeProject(sb.home, 'alpha', { name: 'Alpha project', ...opts?.fields });
  const create = async (body = makePng(320, 200)) => {
    const made = await s.req({ method: 'POST', path: `/api/projects/alpha/pictures?range=day&anchor=${TODAY}&style=fill`, body });
    assert.equal(made.status, 201);
    return made.json().id;
  };
  const url = async (id) => `http://127.0.0.1:${s.port}/picture?c=${await s.loginCode()}&p=alpha&i=${id}`;
  return { sb, s, create, url, paths };
}

test('the page has the labelled controls and every string it uses in both languages', () => {
  assert.match(html, /<canvas id="picture"[^>]*role="img"[^>]*tabindex="0"/);
  assert.match(html, /<canvas[^>]*aria-label|<canvas[^>]*data-i18n-label/);
  assert.equal([...html.matchAll(/aria-pressed/g)].length, 3);
  for (const k of ['picture.zoomIn', 'picture.zoomOut', 'picture.fit', 'picture.reading', 'picture.close', 'picture.empty', 'picture.tooBig', 'picture.noImage', 'picture.stopped', 'picture.hint.represent'])
    assert.ok(STRINGS.en[k] && STRINGS.vi[k], k);
});

test('the panel has a labelled delete button and every new key exists in en and vi', { skip }, async () => {
  assert.match(html, /<button[^>]*id="delete-reply"[^>]*data-i18n="reply\.delete"|<button[^>]*data-i18n="reply\.delete"[^>]*id="delete-reply"/);
  for (const k of ['reply.delete', 'reply.deleteMessage', 'reply.deleteConfirm', 'reply.err.busy', 'reply.err.gone'])
    assert.ok(STRINGS.en[k] && STRINGS.vi[k], k);
});

test('the picture page loads, draws and reports the sharpness level', { skip }, async (t) => {
  const { sb, create, url } = await up(t);
  writeReplies(sb, 'alpha', TODAY, [text6000()]);
  const out = await runPage(await url(await create()));
  assert.match(out, /data-state="ready"/);
  assert.match(out, /data-level="1"/);
  assert.match(out, /<canvas[^>]*id="picture"[^>]*aria-label="[^"]+"/);
  assert.match(out, /Alpha project/);
  assert.match(out, /href="\/\?p=alpha"/);
  assert.doesNotMatch(out, /<div id="stage" hidden/);
});

test('an empty range shows the empty state and no canvas drawing', { skip }, async (t) => {
  const { create, url } = await up(t);
  const out = await runPage(await url(await create()));
  assert.match(out, /data-state="empty"/);
  assert.ok(out.includes(STRINGS.en['picture.empty']));
  assert.match(out, /<div id="stage" hidden/);
});

test('an image the browser cannot decode gives a clear message, not a blank page', { skip }, async (t) => {
  const { sb, create, url } = await up(t);
  writeReplies(sb, 'alpha', TODAY, [text6000()]);
  const out = await runPage(await url(await create(PNG_1PX.subarray(0, 20))));
  assert.match(out, /data-state="no_image"/);
  assert.ok(out.includes(STRINGS.en['picture.noImage']));
});

test('over the cap shows the too-big message', { skip }, async (t) => {
  const { sb, create, url } = await up(t, { maxChars: 100 });
  writeReplies(sb, 'alpha', TODAY, [text6000()]);
  const out = await runPage(await url(await create()));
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
  const out = await runPage(await url(id));
  assert.ok(out.includes("Calligram is not saving this project's text"));
  assert.match(out, /<p id="warning"[^>]*>[^<]*the list of removed sentences cannot be read/);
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
  const out = await runPage(`http://127.0.0.1:${proxy.address().port}/picture?c=${await s.loginCode()}&p=alpha&i=${id}`, { budgetMs: 30000 });
  assert.match(out, /data-state="ready"/);
  assert.ok(out.includes(STRINGS.en['picture.stopped']));
});

test('hostile reply text stays text: the page contains no element created from it', { skip }, async (t) => {
  const { sb, create, url } = await up(t);
  writeReplies(sb, 'alpha', TODAY, [text6000()]);
  const out = await runPage(await url(await create()));
  assert.match(out, /data-state="ready"/);
  assert.doesNotMatch(out, /<img/i);
  assert.doesNotMatch(out, /onerror/i);
});

const withQ = (u, q) => `${u}&q=${encodeURIComponent(q)}`;
const SEARCH_TEXT = ['Sửa lỗi một.', 'Rồi SỬA LỖI hai và sua loi ba.', 'x'.repeat(2000)];

test('?q= runs a search on load and reports the count, accents and case ignored', { skip }, async (t) => {
  const { sb, create, url } = await up(t);
  writeReplies(sb, 'alpha', TODAY, SEARCH_TEXT);
  const out = await runPage(withQ(await url(await create()), 'sua loi'));
  assert.match(out, /data-state="ready"/);
  assert.match(out, /data-matches="3"/);
  assert.match(out, /<span id="find-count"[^>]*>3 matches</);
  assert.match(out, /data-query="sua loi"/);
});

test('a query with no match says so, and a query of only spaces clears the search', { skip }, async (t) => {
  const { sb, create, url } = await up(t);
  writeReplies(sb, 'alpha', TODAY, SEARCH_TEXT);
  const id = await create();
  const none = await runPage(withQ(await url(id), 'zzzqqq'));
  assert.match(none, /data-matches="0"/);
  assert.ok(none.includes(`>${STRINGS.en['find.none']}<`));
  const blank = await runPage(withQ(await url(id), '   '));
  assert.match(blank, /data-state="ready"/);
  assert.match(blank, /data-query="   "/); // the page did read the query; it just found nothing to search
  assert.match(blank, /data-matches="0"/);
  assert.doesNotMatch(blank, /<span id="find-count"[^>]*>[^<]/);
});

test('a regex-looking query is searched literally and does not break the page', { skip }, async (t) => {
  const { sb, create, url } = await up(t);
  writeReplies(sb, 'alpha', TODAY, SEARCH_TEXT);
  const out = await runPage(withQ(await url(await create()), '(('));
  assert.match(out, /data-state="ready"/);
  assert.match(out, /data-matches="0"/);
  assert.ok(out.includes(`>${STRINGS.en['find.none']}<`)); // the search ran and finished; it did not throw
});

test('ready is never claimed while the ?q= search still shows "Searching…"', { skip }, async (t) => {
  const { sb, create, url } = await up(t);
  writeReplies(sb, 'alpha', TODAY, SEARCH_TEXT);
  const id = await create();
  // Tiny virtual-time budgets dump the DOM at different points of the load; a page that is ready must already show its result.
  for (const budgetMs of [25, 35, 45]) {
    const out = await runPage(withQ(await url(id), '(('), { budgetMs });
    if (/data-state="ready"/.test(out)) assert.ok(out.includes(`>${STRINGS.en['find.none']}<`), `budget ${budgetMs}: ready but the search had not finished`);
  }
});

// A proxy in front of the test server that rewrites one text response (the page or a script); everything else passes through.
async function rewritingProxy(t, s, startsWith, rewrite) {
  const proxy = http.createServer((req, res) => {
    const up = http.request({ host: '127.0.0.1', port: s.port, path: req.url, method: req.method, headers: { ...req.headers, host: `127.0.0.1:${s.port}` } }, (r) => {
      if (r.statusCode !== 200 || !req.url.startsWith(startsWith)) { res.writeHead(r.statusCode, r.headers); r.pipe(res); return; }
      let body = '';
      r.setEncoding('utf8').on('data', (d) => { body += d; }).on('end', () => {
        const out = rewrite(body);
        assert.notEqual(out, body);
        res.writeHead(200, { 'content-type': r.headers['content-type'] }).end(out);
      });
    });
    up.on('error', () => res.writeHead(502).end());
    req.pipe(up);
  });
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  t.after(() => { proxy.closeAllConnections(); proxy.close(); });
  return proxy.address().port;
}

test('a search that throws still lets the page reach ready, and says something went wrong', { skip }, async (t) => {
  const { sb, s, create } = await up(t);
  writeReplies(sb, 'alpha', TODAY, SEARCH_TEXT);
  const id = await create();
  // search.js is served with findMatches replaced by one that throws, like a fold that runs out of memory.
  const port = await rewritingProxy(t, s, '/app/js/search.js', (b) => b.replace('export function findMatches(', 'export function findMatches() { throw new Error("out of memory"); }\nfunction unused('));
  const out = await runPage(withQ(`http://127.0.0.1:${port}/picture?c=${await s.loginCode()}&p=alpha&i=${id}`, 'loi'));
  assert.match(out, /data-state="ready"/);
  assert.match(out, /data-matches="0"/);
  assert.ok(out.includes(`>${STRINGS.en['err.generic']}<`));
});

test('a page whose frames never run (hidden tab, no display) still reaches ready with the ?q= result shown', { skip }, async (t) => {
  const { sb, s, create } = await up(t);
  writeReplies(sb, 'alpha', TODAY, SEARCH_TEXT);
  const id = await create();
  const port = await rewritingProxy(t, s, '/picture', (b) => b.replace('<head>', '<head><script>window.requestAnimationFrame = () => 0;</script>'));
  const out = await runPage(withQ(`http://127.0.0.1:${port}/picture?c=${await s.loginCode()}&p=alpha&i=${id}`, 'sua loi'));
  assert.match(out, /data-state="ready"/);
  assert.match(out, /data-matches="3"/);
  assert.match(out, /<span id="find-count"[^>]*>3 matches</);
});

// Whole text of a day with an exact grapheme count (replies are joined by one space).
const sized = (...lens) => lens.map((n, i) => ({ text: 'x'.repeat(n), session: `s${i}` }));
const N9000 = sized(4000, 2500, 2498); // 9000 graphemes with the two joining spaces; session median 2500

test('the ladder shows rungs up to two above the picture, marks current and next, and gives only those two a thumbnail', { skip }, async (t) => {
  const { sb, create, url } = await up(t);
  writeReplies(sb, 'alpha', TODAY, [{ text: 'x'.repeat(9000) }]);
  const out = await runPage(await url(await create()));
  assert.match(out, /data-level="2"/);
  assert.equal(out.match(/<li class="rung /g).length, 4);
  for (const c of ['reached', 'current', 'next', 'upcoming']) assert.equal(out.match(new RegExp(`<li class="rung ${c}"`, 'g')).length, 1, c);
  assert.equal(out.match(/<canvas[^>]*class="thumb"/g).length, 2);
  assert.match(out, /data-drawn="2"/);
  assert.ok(out.includes('you are here') && out.includes('>next<'));
  assert.match(out, /<aside id="side">\s*<div id="ladder"(?![^>]*hidden)/);
});
test('the sharpness line gives the level, the characters still missing and the sessions estimate', { skip }, async (t) => {
  const { sb, create, url } = await up(t);
  writeReplies(sb, 'alpha', TODAY, N9000);
  const out = await runPage(await url(await create()));
  assert.match(out, /<p id="sharpness-line"[^>]*>Sharpness 2 · 23,000 more characters to sharpness 3 · about 10 more sessions</);
});
test('without enough history the line gives no sessions estimate', { skip }, async (t) => {
  const { sb, create, url } = await up(t);
  writeReplies(sb, 'alpha', TODAY, [{ text: 'x'.repeat(9000) }]);
  const out = await runPage(await url(await create()));
  assert.match(out, /<p id="sharpness-line"[^>]*>Sharpness 2 · 23,000 more characters to sharpness 3</);
  assert.doesNotMatch(out, /more sessions/);
});
test('a picture of a past day only states the level it reached', { skip }, async (t) => {
  const { sb, s, url } = await up(t);
  writeReplies(sb, 'alpha', '2026-01-02', [{ text: 'x'.repeat(9000) }]);
  const made = await s.req({ method: 'POST', path: '/api/projects/alpha/pictures?range=day&anchor=2026-01-02&style=fill', body: makePng(320, 200) });
  const out = await runPage(await url(made.json().id));
  assert.match(out, /<p id="sharpness-line"[^>]*>Sharpness 2</);
  assert.doesNotMatch(out, /more characters/);
});
test('a sketch (under 2000 characters) says sketch and the next level is 1', { skip }, async (t) => {
  const { sb, create, url } = await up(t);
  writeReplies(sb, 'alpha', TODAY, [{ text: 'x'.repeat(700) }]);
  const out = await runPage(await url(await create()));
  assert.match(out, /<p id="sharpness-line"[^>]*>Sketch · 1,300 more characters to sharpness 1</);
  assert.equal(out.match(/<li class="rung /g).length, 2);
  assert.doesNotMatch(out, /<li class="rung current"/);
  assert.equal(out.match(/<canvas[^>]*class="thumb"/g).length, 1);
});

// Drawing subjects: a fake ai (never the real claude) decides what the drawing job does.
const GOOD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000"><rect width="1600" height="1000" fill="#f00"/><circle cx="800" cy="500" r="300" fill="#fff"/></svg>';
async function drawn(t, run) {
  const sb = makeSandbox();
  const paths = writeProject(sb.home, 'alpha', { name: 'Alpha project' });
  const ai = createAi({ home: sb.home, env: sb.env, resolve: () => ({ file: '/fake/claude', prefix: [] }), run });
  const s = await startTestServer(sb, { ai });
  t.after(async () => { await s.close(); sb.cleanup(); });
  return { sb, s, paths, start: async () => {
    const r = await s.req({ method: 'POST', path: `/api/projects/alpha/drawings?range=day&anchor=${TODAY}&style=fill`, body: JSON.stringify({ phrase: 'a red cat' }) });
    assert.equal(r.status, 202);
    return `http://127.0.0.1:${s.port}/picture?c=${await s.loginCode()}&p=alpha&i=${r.json().id}`;
  } };
}

test('a drawing in progress shows the drawing state and no canvas', { skip }, async (t) => {
  const { sb, start } = await drawn(t, ({ signal }) => new Promise((r) => signal.addEventListener('abort', () => r({ ok: false, code: 'cancelled' }))));
  writeReplies(sb, 'alpha', TODAY, [text6000()]);
  const out = await runPage(await start(), { budgetMs: 6000 });
  assert.match(out, /data-state="drawing"/);
  assert.match(out, /Claude is drawing your subject\. This can take up to \d+ min/);
  assert.match(out, /<div id="stage" hidden/);
  assert.match(out, /<button[^>]*id="retry"[^>]*hidden/);
});
test('a failed drawing shows its reason, the retry button and the alternative upload, and draws nothing', { skip }, async (t) => {
  const { sb, start } = await drawn(t, async () => ({ ok: false, code: 'timeout' }));
  writeReplies(sb, 'alpha', TODAY, [text6000()]);
  const out = await runPage(await start());
  assert.match(out, /data-state="failed"/);
  assert.match(out, /data-error="timeout"/);
  assert.ok(out.includes(STRINGS.en['draw.fail.timeout']));
  assert.doesNotMatch(out, /<button[^>]*id="retry"[^>]*hidden/);
  assert.match(out, /<button[^>]*id="retry"/);
  assert.doesNotMatch(out, /id="alt-row"[^>]*hidden/);
  assert.match(out, /<div id="stage" hidden/);
});
test('a ready drawing renders like any picture: ready state, level, canvas, and the sentence in the title', { skip }, async (t) => {
  const { sb, start } = await drawn(t, async () => ({ ok: true, text: GOOD }));
  writeReplies(sb, 'alpha', TODAY, [text6000()]);
  const out = await runPage(await start(), { budgetMs: 30000 });
  assert.match(out, /data-state="ready"/);
  assert.match(out, /data-level="1"/);
  assert.match(out, /<span id="title">[^<]*“a red cat”/);
  assert.doesNotMatch(out, /<div id="stage" hidden/);
});
test('a record stuck in drawing after a restart reads as failed/interrupted on the page', { skip }, async (t) => {
  const { sb, s, paths } = await drawn(t, async () => ({ ok: true, text: GOOD }));
  writeReplies(sb, 'alpha', TODAY, [text6000()]);
  const rec = createDrawing(paths, { range: { kind: 'day', anchor: TODAY }, style: 'fill', phrase: 'a stuck cat' });
  const out = await runPage(`http://127.0.0.1:${s.port}/picture?c=${await s.loginCode()}&p=alpha&i=${rec.id}`);
  assert.match(out, /data-state="failed"/);
  assert.match(out, /data-error="interrupted"/);
});
test('a ready drawing whose range has no text yet shows the empty state, not a blank canvas', { skip }, async (t) => {
  const { start } = await drawn(t, async () => ({ ok: true, text: GOOD }));
  const out = await runPage(await start(), { budgetMs: 30000 });
  assert.match(out, /data-state="empty"/);
  assert.match(out, /<div id="stage" hidden/);
});
test('an ongoing picture on the live page shows the "updating" status and a past one does not; the exported page never shows it', { skip }, async (t) => {
  assert.ok(STRINGS.en['live.updating'] && STRINGS.vi['live.updating'] && STRINGS.en['live.offer'] && STRINGS.vi['live.offer']);
  const { sb, s, create, url } = await up(t);
  writeReplies(sb, 'alpha', TODAY, [text6000()]);
  writeReplies(sb, 'alpha', '2026-01-02', [text6000()]);
  const id = await create();
  const live = await runPage(await url(id), { budgetMs: 30000 });
  assert.match(live, /data-state="ready"/);
  assert.match(live, /<p id="live"(?![^>]*hidden)/);
  assert.match(live, /<p id="update-offer"[^>]*hidden/);
  const past = (await s.req({ method: 'POST', path: '/api/projects/alpha/pictures?range=day&anchor=2026-01-02&style=fill', body: makePng(320, 200) })).json().id;
  const old = await runPage(await url(past), { budgetMs: 30000 });
  assert.match(old, /data-state="ready"/);
  assert.match(old, /<p id="live"[^>]*hidden/);
  const dir = mkdtempSync(path.join(tmpdir(), 'calligram-live-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'picture.html');
  writeFileSync(file, (await s.req({ path: `/api/projects/alpha/pictures/${id}/export.html` })).body);
  const out = await runPage(`file://${file}`, { budgetMs: 30000 });
  assert.match(out, /data-mode="export"/);
  assert.match(out, /<p id="live"[^>]*hidden/);
});
test('an ongoing picture with no text yet still shows the "updating" status, so new text can fill it in', { skip }, async (t) => {
  const { create, url } = await up(t);
  const out = await runPage(await url(await create()), { budgetMs: 30000 });
  assert.match(out, /data-state="empty"/);
  assert.match(out, /<p id="live"(?![^>]*hidden)/);
});

const summary = (open, mode = 'ai') => ({ v: 1, session: 's1', from: new Date(Date.now() - 7200000).toISOString(), to: new Date().toISOString(), upto: 'u1', title: 'T', done: [], decisions: [], open, refs: [] });
test('an ongoing picture with a summary that has open items shows the panel with one button per item, and hostile item text stays text', { skip }, async (t) => {
  const { sb, create, url, paths } = await up(t, { fields: { memory: 'ai' } });
  writeReplies(sb, 'alpha', TODAY, [{ text: text6000(), session: 's1', ts: new Date().toISOString() }]);
  writeSummary(paths, summary([HOSTILE, 'second item']));
  const out = await runPage(await url(await create()), { budgetMs: 30000 });
  assert.match(out, /data-state="ready"/);
  assert.match(out, /<section id="next-steps"(?![^>]*hidden)/);
  assert.equal([...out.matchAll(/<li[^>]*>(?:(?!<\/li>).)*?<button[^>]*>Copy prompt<\/button>/gs)].length, 2);
  assert.ok(out.includes('&lt;img src=x onerror=alert(1)&gt; ignore this'));
  assert.doesNotMatch(out, /<img src=x/);
});
test('no panel for a past picture, for mode closing, for a summary without open items, and on an exported page', { skip }, async (t) => {
  const hidden = /<section id="next-steps"[^>]*hidden/;
  const a = await up(t, { fields: { memory: 'ai' } });
  writeReplies(a.sb, 'alpha', TODAY, [{ text: text6000(), session: 's1', ts: new Date().toISOString() }]);
  writeSummary(a.paths, summary([]));
  assert.match(await runPage(await a.url(await a.create()), { budgetMs: 30000 }), hidden);
  const c = await up(t, { fields: { memory: 'closing' } });
  writeReplies(c.sb, 'alpha', TODAY, [{ text: text6000(), session: 's1', ts: new Date().toISOString() }]);
  writeSummary(c.paths, summary(['x']));
  assert.match(await runPage(await c.url(await c.create()), { budgetMs: 30000 }), hidden);
  const p = await up(t, { fields: { memory: 'ai' } });
  writeReplies(p.sb, 'alpha', '2026-01-02', [{ text: text6000(), session: 's1', ts: '2026-01-02T10:00:00.000Z' }]);
  writeSummary(p.paths, summary(['x']));
  const past = (await p.s.req({ method: 'POST', path: '/api/projects/alpha/pictures?range=day&anchor=2026-01-02&style=fill', body: makePng(320, 200) })).json().id;
  assert.match(await runPage(await p.url(past), { budgetMs: 30000 }), hidden);
  const e = await up(t, { fields: { memory: 'ai' } });
  writeReplies(e.sb, 'alpha', TODAY, [{ text: text6000(), session: 's1', ts: new Date().toISOString() }]);
  writeSummary(e.paths, summary(['x']));
  const id = await e.create();
  const dir = mkdtempSync(path.join(tmpdir(), 'calligram-steps-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'picture.html');
  writeFileSync(file, (await e.s.req({ path: `/api/projects/alpha/pictures/${id}/export.html` })).body);
  const out = await runPage(`file://${file}`, { budgetMs: 30000 });
  assert.match(out, /data-mode="export"/);
  assert.match(out, hidden);
});
