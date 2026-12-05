import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { writeProject, writeReplies } from './helpers/fakeproject.mjs';
import { searchReplies, readReply, formatSearch, formatRead, formatStamp, READ_MAX_CHARS } from '../lib/recall.mjs';
import { findMatches, buildSearchIndex } from '../web/js/search.js';
import { buildTextIndex } from '../web/js/text.js';

const none = () => ({ uuids: new Set(), msgs: new Set() });
const setup = (t) => { const sb = makeSandbox(); t.after(() => sb.cleanup()); return { sb, p: writeProject(sb.home, 'a') }; };
const search = (p, o) => searchReplies(p, { removed: none(), ...o });

test('"sua loi" finds "Sửa lỗi" in any case and NFD; the hit has stamp fields, a short id and an excerpt centred on the match', (t) => {
  const { sb, p } = setup(t);
  writeReplies(sb, 'a', '2026-12-03', ['hello', 'xin SỬA LỖI nhé'.normalize('NFD')]);
  const r = search(p, { query: 'sua loi' });
  assert.equal(r.hits.length, 1);
  assert.ok(r.hits[0].excerpt.normalize('NFC').includes('SỬA LỖI'));
  assert.match(r.hits[0].id, /^2026-12-03:[\w-]{8,}$/);
  assert.equal(r.hits[0].session, 's1');
  assert.equal(r.hits[0].ts, '2026-12-03T07:01:00.000Z');
  writeReplies(sb, 'a', '2026-12-04', ['x'.repeat(200) + ' Sửa lỗi ' + 'y'.repeat(200)]);
  const e = search(p, { query: 'sua loi' }).hits[0].excerpt;
  assert.ok(e.startsWith('…') && e.endsWith('…') && e.includes('Sửa lỗi'));
  assert.ok(e.length < 200);
});
test('matching is the page search: the same query gives the same yes or no over the same text', (t) => {
  const TEXTS = ['xin Sửa lỗi nhé', 'xin Sủa lõi nhé'.normalize('NFD'), 'Đường  đi\nmới', '😀 loi 😀', 'ΟΔΟΣ ὁδός', 'a.b (x) *', 'lỗi    nặng'];
  const QUERIES = ['sua loi', 'SỬA LỖI', 'duong di', 'loi', 'οδοσ', 'a.b', '(x)', '*', 'loi nang', '\\', 'zzz'];
  const { sb, p } = setup(t);
  for (const text of TEXTS) {
    writeReplies(sb, 'a', '2026-12-03', [text]);
    for (const query of QUERIES) {
      const page = findMatches(buildSearchIndex(buildTextIndex([{ text }])), query).ranges.length > 0;
      assert.equal(search(p, { query }).hits.length > 0, page, `${JSON.stringify(text)} / ${query}`);
    }
  }
});
test('a query that is blank, longer than 200 characters or only whitespace is bad_query; regex characters are literal', (t) => {
  const { sb, p } = setup(t);
  writeReplies(sb, 'a', '2026-12-03', ['aab', 'a+b']);
  for (const query of ['', '   ', '\n', 'x'.repeat(201)]) assert.equal(search(p, { query }).code, 'bad_query');
  assert.deepEqual(search(p, { query: 'a+b' }).hits.map((h) => h.excerpt), ['a+b']);
});
test('results come newest first across files, one line per block, and stop at the limit with truncated set', (t) => {
  const { sb, p } = setup(t);
  for (const d of ['2026-12-01', '2026-12-02', '2026-12-03']) writeReplies(sb, 'a', d, ['kw one kw', 'kw two']);
  const r = search(p, { query: 'kw', limit: 4 });
  assert.deepEqual(r.hits.map((h) => h.ts), ['2026-12-03T07:01:00.000Z', '2026-12-03T07:00:00.000Z', '2026-12-02T07:01:00.000Z', '2026-12-02T07:00:00.000Z']);
  assert.equal(r.truncated, true);
  assert.equal(search(p, { query: 'kw', limit: 6 }).truncated, false);
});
test('--from and --to bound the files that are read and are validated', (t) => {
  const { sb, p } = setup(t);
  for (const d of ['2026-12-01', '2026-12-02', '2026-12-03']) writeReplies(sb, 'a', d, ['kw']);
  assert.deepEqual(search(p, { query: 'kw', from: '2026-12-02', to: '2026-12-02' }).hits.map((h) => h.day), ['2026-12-02']);
  assert.deepEqual(search(p, { query: 'kw', from: '2026-12-02' }).hits.map((h) => h.day), ['2026-12-03', '2026-12-02']);
  for (const o of [{ from: '2026-02-30' }, { to: 'x' }, { from: '2026-12-03', to: '2026-12-02' }]) assert.equal(search(p, { query: 'kw', ...o }).code, 'bad_range');
  for (const limit of [0, -1, 51, 1.5, 'abc']) assert.equal(search(p, { query: 'kw', limit }).code, 'bad_limit');
  assert.equal(search(p, { query: 'kw' }).ok, true);
  writeReplies(sb, 'a', '2026-12-04', Array.from({ length: 25 }, () => 'kw'));
  assert.equal(search(p, { query: 'kw' }).hits.length, 20);
});
test('removed blocks never appear in a search, by uuid or by msg', (t) => {
  const { sb, p } = setup(t);
  writeReplies(sb, 'a', '2026-12-03', [{ text: 'kw a', uuid: 'ua', msg: 'ma' }, { text: 'kw b', uuid: 'ub', msg: 'mb' }, { text: 'kw c', uuid: 'uc', msg: 'mc' }]);
  const r = searchReplies(p, { query: 'kw', removed: { uuids: new Set(['ua']), msgs: new Set(['mb']) } });
  assert.deepEqual(r.hits.map((h) => h.excerpt), ['kw c']);
});
test('a torn last line, junk lines and a missing replies folder give no hits and no throw', (t) => {
  const { p } = setup(t);
  assert.deepEqual(search(p, { query: 'kw' }), { ok: true, hits: [], truncated: false });
  mkdirSync(p.replies, { recursive: true });
  writeFileSync(join(p.replies, '2026-12-03.jsonl'), 'junk\n{"v":1,"uuid":"x","ts":"2026-12-03T07:00:00.000Z","text":"kw');
  assert.deepEqual(search(p, { query: 'kw' }).hits, []);
});
test('ids extend until unique within the day, and every returned id reads back to exactly its own block', (t) => {
  const { sb, p } = setup(t);
  writeReplies(sb, 'a', '2026-12-03', [{ text: 'kw first', uuid: 'abcdefgh-1' }, { text: 'kw second', uuid: 'abcdefgh-2' }, { text: 'kw third', uuid: 'zzzzzzzz-3' }]);
  const { hits } = search(p, { query: 'kw' });
  assert.equal(hits.length, 3);
  for (const h of hits) {
    assert.ok(h.id.length > '2026-12-03:'.length + 8 || h.id.endsWith('zzzzzzzz'), h.id);
    assert.equal(readReply(p, { id: h.id, removed: none() }).blocks[0].text, h.excerpt);
  }
});
test('the summaries folder is never searched', (t) => {
  const { sb, p } = setup(t);
  writeReplies(sb, 'a', '2026-12-03', ['plain']);
  mkdirSync(join(p.dir, 'summaries'), { recursive: true });
  writeFileSync(join(p.dir, 'summaries', 's.json'), '{"text":"CANARY"}');
  assert.deepEqual(search(p, { query: 'canary' }).hits, []);
});
test('readReply returns the verbatim text, and around gives the neighbours of the same session in time order', (t) => {
  const { sb, p } = setup(t);
  const items = ['A0', 'A1', 'A2', 'A3', 'A4'].map((text, i) => ({ text, uuid: `uuid-a${i}000`, session: 'A' }));
  items.splice(2, 0, { text: 'B', uuid: 'uuid-b0000', session: 'B' });
  writeReplies(sb, 'a', '2026-12-03', items);
  const removed = { uuids: new Set(['uuid-a1000']), msgs: new Set() };
  const r1 = readReply(p, { id: '2026-12-03:uuid-a2000', around: 1, removed });
  assert.deepEqual(r1.blocks.map((b) => [b.text, b.focus]), [['A0', false], ['A2', true], ['A3', false]]);
  const r3 = readReply(p, { id: '2026-12-03:uuid-a2000', around: 3, removed });
  assert.deepEqual(r3.blocks.map((b) => b.text), ['A0', 'A2', 'A3', 'A4']);
  assert.equal(readReply(p, { id: '2026-12-03:uuid-a2000', removed }).blocks.length, 1);
});
test('a block over READ_MAX_CHARS is cut with rest set, and --offset continues exactly where it stopped', (t) => {
  const { sb, p } = setup(t);
  const big = Array.from({ length: 45_000 }, (_, i) => String.fromCharCode(97 + (i % 26))).join('');
  writeReplies(sb, 'a', '2026-12-03', [{ text: big, uuid: 'bigbig-uuid' }]);
  let got = '', offset = 0, rests = [];
  for (let i = 0; i < 3; i++) {
    const r = readReply(p, { id: '2026-12-03:bigbig-uuid', offset, removed: none() });
    got += r.blocks[0].text; rests.push(r.blocks[0].rest); offset += READ_MAX_CHARS;
  }
  assert.equal(got, big);
  assert.deepEqual(rests, [25_000, 5_000, 0]);
});
test('bad ids are refused before any file is touched', (t) => {
  const { p } = setup(t);
  for (const id of ['../../x', '2026-12-03:', '2026-12-03:abc', '2026-13-40:abcdef12', 'x', '', '2026-12-03:ab/../cd12', '2026-12-03:abcdef12\u0000']) assert.equal(readReply(p, { id, removed: none() }).code, 'bad_id', id);
});
test('not_found for an unknown or removed id or another day; ambiguous for a prefix that fits two blocks; bad_around and bad_offset', (t) => {
  const { sb, p } = setup(t);
  writeReplies(sb, 'a', '2026-12-03', [{ text: 'x', uuid: 'abcdef-1' }, { text: 'y', uuid: 'abcdef-2' }, { text: 'z', uuid: 'zzzzzz-3' }]);
  const code = (o) => readReply(p, { removed: none(), ...o }).code;
  assert.equal(code({ id: '2026-12-03:nopenope' }), 'not_found');
  assert.equal(code({ id: '2026-12-04:zzzzzz-3' }), 'not_found');
  assert.equal(readReply(p, { id: '2026-12-03:zzzzzz-3', removed: { uuids: new Set(['zzzzzz-3']), msgs: new Set() } }).code, 'not_found');
  assert.equal(code({ id: '2026-12-03:abcdef' }), 'ambiguous');
  for (const around of [-1, 4, 1.5, 'a']) assert.equal(code({ id: '2026-12-03:zzzzzz-3', around }), 'bad_around');
  for (const offset of [-1, 1.5, 'a']) assert.equal(code({ id: '2026-12-03:zzzzzz-3', offset }), 'bad_offset');
});
test('formatSearch and formatRead print the documented lines, and the no-match line', () => {
  const ts = '2026-12-03T07:05:00.000Z';
  assert.equal(formatStamp(ts, 'UTC'), '2026-12-03 07:05');
  assert.equal(formatStamp(ts, 'Asia/Ho_Chi_Minh'), '2026-12-03 14:05');
  const hit = { id: '2026-12-03:abcdefgh', day: '2026-12-03', ts, session: 'sess1234-xyz', excerpt: 'e' };
  assert.equal(formatSearch({ ok: true, hits: [hit], truncated: true }, 'UTC'),
    '1 match(es), newest first.\n2026-12-03 07:05 | session sess1234 | id 2026-12-03:abcdefgh | e\nMore matches exist: narrow with --from/--to or more specific words.');
  assert.equal(formatSearch({ ok: true, hits: [], truncated: false }), 'No matches. The search is by keyword, ignoring case and accents: try other words or widen --from/--to.');
  const b = { id: hit.id, day: hit.day, ts, session: hit.session, text: 'body', focus: true, rest: 7 };
  assert.equal(formatRead({ ok: true, offset: 0, blocks: [{ ...b, focus: false, rest: 0 }, b] }, 'UTC'),
    `--- 2026-12-03 07:05 | session sess1234 | id ${hit.id} | neighbour\nbody\n--- 2026-12-03 07:05 | session sess1234 | id ${hit.id}\nbody\n[7 more characters: continue with --offset ${READ_MAX_CHARS}]`);
});
