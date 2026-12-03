import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { ensureDir } from '../lib/fsutil.mjs';
import { localDay, neighbourDays, createDedupe, appendRecords } from '../lib/archive.mjs';

const R = (uuid, ts, text = 't') => ({ uuid, msg: 'm', session: 's', ts, text });
const dir = (t) => { const sb = makeSandbox(); t.after(sb.cleanup); const d = path.join(sb.root, 'replies'); ensureDir(d); return d; };

test('localDay follows the time zone, not UTC', () => {
  assert.equal(localDay('2026-12-03T23:30:00.000Z', 'Asia/Ho_Chi_Minh'), '2026-12-04');
  assert.equal(localDay('2026-12-03T23:30:00.000Z', 'America/Los_Angeles'), '2026-12-03');
  assert.equal(localDay('2026-12-03T02:00:00.000Z', 'America/Los_Angeles'), '2026-12-02');
  assert.equal(localDay('2026-12-03T02:00:00.000Z', 'UTC'), '2026-12-03');
});
test('neighbourDays covers the UTC day before and after', () => {
  assert.deepEqual(neighbourDays('2026-12-03T07:02:11.123Z'), ['2026-12-02', '2026-12-03', '2026-12-04']);
});
test('appendRecords writes the spec record shape, sorted by time, one file per local day', (t) => {
  const d = dir(t);
  const n = appendRecords(d, [R('b', '2026-12-03T10:00:00.000Z', 'later'), R('a', '2026-12-03T09:00:00.000Z', 'early'), R('c', '2026-12-04T23:30:00.000Z')], 'Asia/Ho_Chi_Minh');
  assert.equal(n, 3);
  assert.deepEqual(readdirSync(d).sort(), ['2026-12-03.jsonl', '2026-12-05.jsonl']);
  const lines = readFileSync(path.join(d, '2026-12-03.jsonl'), 'utf8').trim().split('\n');
  assert.equal(lines[0], '{"v":1,"uuid":"a","msg":"m","session":"s","ts":"2026-12-03T09:00:00.000Z","text":"early"}');
  assert.equal(JSON.parse(lines[1]).uuid, 'b');
});
test('createDedupe sees uuids in existing day files and in this run, matching by uuid', (t) => {
  const d = dir(t);
  appendRecords(d, [R('old', '2026-12-03T22:00:00.000Z')], 'UTC');           // file 2026-12-03
  const dd = createDedupe(d);
  assert.equal(dd.has(R('old', '2026-12-03T22:00:00.000Z')), true);
  assert.equal(dd.has(R('old', '2026-12-04T01:00:00.000Z')), true);           // 12-03 is a neighbour day of 12-04
  assert.equal(dd.has(R('new', '2026-12-03T22:00:00.000Z')), false);
  dd.add(R('new', '2026-12-03T22:00:00.000Z'));
  assert.equal(dd.has(R('new', '2026-12-03T22:00:00.000Z')), true);
});
test('a record archived under one time zone is still found after the zone changes', (t) => {
  const d = dir(t);
  appendRecords(d, [R('u', '2026-12-03T23:30:00.000Z')], 'America/Los_Angeles');   // 2026-12-03.jsonl
  assert.equal(localDay('2026-12-03T23:30:00.000Z', 'Asia/Ho_Chi_Minh'), '2026-12-04');
  assert.equal(createDedupe(d).has(R('u', '2026-12-03T23:30:00.000Z')), true);
});
test('a torn last line never gets a record glued onto it', (t) => {
  const d = dir(t);
  writeFileSync(path.join(d, '2026-12-03.jsonl'), '{"v":1,"uuid":"torn"');
  appendRecords(d, [R('a', '2026-12-03T09:00:00.000Z')], 'UTC');
  const lines = readFileSync(path.join(d, '2026-12-03.jsonl'), 'utf8').split('\n');
  assert.equal(lines[0], '{"v":1,"uuid":"torn"');
  assert.equal(JSON.parse(lines[1]).uuid, 'a');
});
test('createDedupe throws when a neighbour day file cannot be read, instead of reporting a miss', (t) => {
  const d = dir(t);
  mkdirSync(path.join(d, '2026-12-03.jsonl'));   // reading a directory gives EISDIR
  assert.throws(() => createDedupe(d).has(R('u', '2026-12-04T01:00:00.000Z')), { code: 'EISDIR' });
});
