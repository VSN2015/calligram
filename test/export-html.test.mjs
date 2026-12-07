import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bundleModules, buildExportHtml, MAX_EXPORT_CHARS } from '../lib/export-html.mjs';
import { createDrawing } from '../lib/pictures.mjs';
import { MAX_CHARS } from '../lib/corpus.mjs';
import { makeSandbox } from './helpers/sandbox.mjs';
import { startTestServer } from './helpers/server.mjs';
import { writeProject, writeReplies, PNG_1PX } from './helpers/fakeproject.mjs';
import { fileURLToPath } from 'node:url';

const WEB = fileURLToPath(new URL('../web', import.meta.url));
const picture = { id: 'p-1', range: { kind: 'day', anchor: '2026-12-03' }, style: 'glow', subject: { kind: 'image', file: 'subjects/SECRETFILE.png' }, created: '2026-12-03T00:00:00Z' };
const mkData = (texts) => ({ v: 1, project: { slug: 'SECRETSLUG', name: 'Alpha' }, picture, ongoing: true, sessionMedian: 4, chars: 10, blocks: texts.map((text, i) => ({ text, msg: `m${i}` })) });
const build = (texts = ['hello']) => buildExportHtml({ webDir: WEB, version: '1.2.3', exportedAt: new Date('2026-12-06T10:00:00Z'), data: mkData(texts), subject: { ext: 'png', bytes: PNG_1PX } });
const blocks = (html) => ({
  data: /<script type="application\/json" id="calligram-data">([\s\S]*?)<\/script>/.exec(html)[1],
  code: /<script>([\s\S]*?)<\/script>/.exec(html)[1],
  css: /<style>([\s\S]*?)<\/style>/.exec(html)[1],
  csp: /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)[1],
});
const sha = (s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;

function tmpWeb(files) {
  const dir = mkdtempSync(join(tmpdir(), 'bundle-'));
  mkdirSync(join(dir, 'js'));
  for (const [n, s] of Object.entries(files)) writeFileSync(join(dir, 'js', n), s);
  return dir;
}

test('bundleModules turns web/js into one classic script: it parses with vm.Script, has no import or export statement left, and running the text.js entry in a vm context exposes working exports', () => {
  const code = bundleModules(WEB, 'picture-page.js');
  new vm.Script(code);
  assert.doesNotMatch(code, /^\s*(import|export)\b/m);
  const text = bundleModules(WEB, 'text.js');
  const ctx = vm.createContext({});
  vm.runInContext(`${text.replace(/\n$/, '')}\nglobalThis.mods = __m;`, ctx);
  const idx = vm.runInContext('mods["text.js"].buildTextIndex([{ text: "ab" }])', ctx);
  assert.ok(idx);
  assert.equal(vm.runInContext('mods["text.js"].cellWidth("a")', ctx), 1);
});

test('bundleModules refuses export default, export *, export { }, import x from, dynamic import, import.meta, export let and a dependency cycle, naming the module', () => {
  const bad = {
    'export default 1;': /bad\.js:1/, "export * from './x.js';": /bad\.js:1/, 'const a = 1;\nexport { a };': /bad\.js:2/,
    "import x from './x.js';": /bad\.js:1/, 'const a = import("./x.js");': /bad\.js:1/, 'const a = import.meta.url;': /bad\.js:1/, 'export let a = 1;': /bad\.js:1/, 'export const a = 1, b = 2;': /bad\.js:1/, 'export const a = 1,\n  b = 2;': /bad\.js:1/,
  };
  for (const [src, re] of Object.entries(bad)) {
    const dir = tmpWeb({ 'bad.js': src });
    try { assert.throws(() => bundleModules(dir, 'bad.js'), re, src); } finally { rmSync(dir, { recursive: true }); }
  }
  const dir = tmpWeb({ 'a.js': "import { b } from './b.js';\nexport const a = 1;", 'b.js': "import { a } from './a.js';\nexport const b = 1;" });
  try { assert.throws(() => bundleModules(dir, 'a.js'), /cycle.*a\.js.*b\.js/); } finally { rmSync(dir, { recursive: true }); }
});

test('the export holds every character: parsing the data block gives back the blocks byte for byte, including Vietnamese, CJK, emoji and a lone surrogate', () => {
  const texts = ['Tiếng Việt: Đà Nẵng ơ', '漢字かな', 'emoji 👩‍👩‍👧 🎨', 'lone \ud800 and \udfff', 'nul \u0000 tab \t'];
  const parsed = JSON.parse(blocks(build(texts)).data);
  assert.deepEqual(parsed.data.blocks.map((b) => b.text), texts);
  assert.equal(parsed.v, 1); assert.equal(parsed.exportedAt, '2026-12-06T10:00:00.000Z'); assert.equal(parsed.version, '1.2.3');
});

test('hostile text ("</script><script>window.pwned=1</script>", "<!--", U+2028) cannot leave the data block: the file has exactly two "</script" (data block, bundle), and no "<" survives inside the data block', () => {
  const texts = ['</script><script>window.pwned=1</script>', '<!-- x', 'a b c'];
  const html = build(texts);
  assert.equal(html.split('</script').length - 1, 2);
  assert.doesNotMatch(html, /<!--/);
  const { data } = blocks(html);
  assert.ok(!data.includes('<') && !data.includes(' ') && !data.includes(' '));
  assert.deepEqual(JSON.parse(data).data.blocks.map((b) => b.text), texts);
});

test('the policy is exactly default-src none, script-src and style-src by the sha256 of the real inline blocks, img-src data:, base-uri none, form-action none, with no connect-src, and the hashes match an independent computation', () => {
  const html = build();
  const { csp, code, css } = blocks(html);
  assert.equal(csp, `default-src 'none'; script-src ${sha(code)}; style-src ${sha(css)}; img-src data:; base-uri 'none'; form-action 'none'`);
  assert.doesNotMatch(csp, /connect-src/);
  assert.ok(html.indexOf('<meta http-equiv="Content-Security-Policy"') < html.indexOf('<style>'));
  assert.equal(css, readFileSync(join(WEB, 'app.css'), 'utf8'));
});

test('the file carries no token, no slug, no project path, no subject file path, no http(s) URL, and states the export date and the plugin version', () => {
  const html = build();
  for (const bad of ['SECRETSLUG', 'SECRETFILE', 'subjects/', '/tmp/']) assert.ok(!html.includes(bad), bad);
  assert.doesNotMatch(html, /https?:\/\//);
  const d = JSON.parse(blocks(html).data);
  assert.deepEqual(d.data.project, { name: 'Alpha' });
  assert.deepEqual(d.record, { id: 'p-1', range: picture.range, style: 'glow', subject: { kind: 'image' } });
  assert.deepEqual(d.data.picture, d.record);
  assert.equal(d.data.ongoing, false); assert.equal(d.data.sessionMedian, null);
  assert.match(d.imageUrl, /^data:image\/png;base64,/);
  assert.equal(d.exportedAt, '2026-12-06T10:00:00.000Z'); assert.equal(d.version, '1.2.3');
});

test('buildExportHtml throws when picture.html no longer contains the two tags it replaces', () => {
  const dir = mkdtempSync(join(tmpdir(), 'web-'));
  try {
    cpSync(WEB, dir, { recursive: true });
    const p = join(dir, 'picture.html');
    const html = readFileSync(p, 'utf8');
    const args = { webDir: dir, version: '1', exportedAt: new Date(), data: mkData(['x']), subject: { ext: 'png', bytes: PNG_1PX } };
    writeFileSync(p, html.replace('<link rel="stylesheet" href="/app/app.css">', ''));
    assert.throws(() => buildExportHtml(args), /app\.css/);
    writeFileSync(p, html.replace('<script type="module" src="/app/js/picture-page.js"></script>', ''));
    assert.throws(() => buildExportHtml(args), /picture-page\.js/);
    writeFileSync(p, html.replace('</head>', '<link rel="stylesheet" href="/app/app.css"></head>'));
    assert.throws(() => buildExportHtml(args), /app\.css/);
  } finally { rmSync(dir, { recursive: true }); }
});

test('the route sends an attachment with a safe filename, refuses a picture that is not ready (409), a corrupt removed.json (503), a range over the character cap (413 too_big), and never includes a removed reply', async (t) => {
  const sb = makeSandbox();
  const paths = writeProject(sb.home, 'a', { name: 'Alpha' });
  const s = await startTestServer(sb, { maxChars: 100 });
  t.after(async () => { await s.close(); sb.cleanup(); });
  assert.equal(MAX_EXPORT_CHARS, MAX_CHARS);
  writeReplies(sb, 'a', '2026-12-03', [{ text: 'keep this', uuid: 'k' }, { text: 'REMOVEDTEXT', uuid: 'g' }]);
  writeFileSync(paths.removed, JSON.stringify({ v: 1, items: [{ uuid: 'g' }] }));
  const pic = (await s.req({ method: 'POST', path: '/api/projects/a/pictures?range=day&anchor=2026-12-03', body: PNG_1PX })).json();
  const url = `/api/projects/a/pictures/${pic.id}/export.html`;
  const r = await s.req({ path: url });
  assert.equal(r.status, 200);
  assert.equal(r.headers['content-type'], 'text/html; charset=utf-8');
  assert.equal(r.headers['content-disposition'], 'attachment; filename="calligram-day-2026-12-03.html"');
  assert.equal(r.headers['x-content-type-options'], 'nosniff');
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.ok(r.text.includes('keep this') && !r.text.includes('REMOVEDTEXT'));
  assert.ok(!r.text.includes(s.token) && !r.text.includes(sb.home));
  assert.equal(JSON.parse(blocks(r.text).data).version, '9.9.9');
  // a phrase picture still drawing is not ready
  const ph = createDrawing(paths, { range: { kind: 'all' }, style: 'fill', phrase: 'a cat' });
  const nr = await s.req({ path: `/api/projects/a/pictures/${ph.id}/export.html` });
  assert.equal(nr.status, 409); assert.equal(nr.json().error, 'not_ready');
  writeFileSync(paths.removed, '{oops');
  assert.equal((await s.req({ path: url })).status, 503);
  writeFileSync(paths.removed, JSON.stringify({ v: 1, items: [] }));
  writeReplies(sb, 'a', '2026-12-04', ['secret-word '.repeat(13)]);
  const big = (await s.req({ method: 'POST', path: '/api/projects/a/pictures?range=day&anchor=2026-12-04', body: PNG_1PX })).json();
  const b = await s.req({ path: `/api/projects/a/pictures/${big.id}/export.html` });
  assert.equal(b.status, 413); assert.equal(b.json().error, 'too_big');
  writeFileSync(paths.projectJson, '{"v":1}'); // readable but nameless: diagnose would fall back to the slug
  const ok2 = await s.req({ path: url });
  assert.equal(ok2.status, 200);
  assert.ok(!ok2.text.includes('"slug"'));
  assert.equal(JSON.parse(blocks(ok2.text).data).data.project.name, '');
  assert.equal((await s.req({ path: '/api/projects/a/pictures/p-20261203-000000-abcd/export.html' })).status, 404);
});

test('the route embeds the subject without its metadata, and answers 422 image_unreadable for a photo it cannot parse', async (t) => {
  const sb = makeSandbox();
  writeProject(sb.home, 'a', { name: 'Alpha' });
  const s = await startTestServer(sb);
  t.after(async () => { await s.close(); sb.cleanup(); });
  writeReplies(sb, 'a', '2026-12-03', [{ text: 'hello', uuid: 'k' }]);
  const seg = (m, d) => Buffer.concat([Buffer.from([0xff, m, (d.length + 2) >> 8, (d.length + 2) & 255]), d]);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe1, Buffer.from('Exif\0\0GPS-MARKER')), seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.from([0x12, 0xff, 0xd9])]);
  const exp = async (body) => {
    const pic = (await s.req({ method: 'POST', path: '/api/projects/a/pictures?range=day&anchor=2026-12-03', body })).json();
    return s.req({ path: `/api/projects/a/pictures/${pic.id}/export.html` });
  };
  const r = await exp(jpeg);
  assert.equal(r.status, 200);
  const url = JSON.parse(blocks(r.text).data).imageUrl;
  const decoded = Buffer.from(url.split(',')[1], 'base64');
  assert.ok(!decoded.includes('Exif') && !decoded.includes('MARKER'));
  assert.deepEqual([...decoded.subarray(0, 2)], [0xff, 0xd8]);
  const bad = await exp(Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe1, Buffer.from('Exif\0\0GPS-MARKER'))]));
  assert.equal(bad.status, 422); assert.equal(bad.json().error, 'image_unreadable');
});
