import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { writeProject, PNG_1PX } from './helpers/fakeproject.mjs';
import { rangeDays, isOngoing, newPictureId, PICTURE_ID, createPicture, readPicture, listPictures, STYLES, DEFAULT_STYLE } from '../lib/pictures.mjs';

const ls = (d) => { try { return readdirSync(d); } catch (e) { if (e.code === 'ENOENT') return []; throw e; } };
const setup = (t) => { const sb = makeSandbox(); t.after(sb.cleanup); return writeProject(sb.home, 'a'); };
const image = { ext: 'png', bytes: PNG_1PX };

test('rangeDays: day, week (Monday to Sunday), month, all', () => {
  assert.deepEqual(rangeDays({ kind: 'day', anchor: '2026-12-03' }), { from: '2026-12-03', to: '2026-12-03' });
  assert.deepEqual(rangeDays({ kind: 'week', anchor: '2026-12-06' }), { from: '2026-11-30', to: '2026-12-06' });
  assert.deepEqual(rangeDays({ kind: 'week', anchor: '2026-11-30' }), { from: '2026-11-30', to: '2026-12-06' });
  assert.deepEqual(rangeDays({ kind: 'week', anchor: '2027-01-01' }), { from: '2026-12-28', to: '2027-01-03' });
  assert.deepEqual(rangeDays({ kind: 'month', anchor: '2026-02-10' }), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(rangeDays({ kind: 'month', anchor: '2028-02-15' }), { from: '2028-02-01', to: '2028-02-29' });
  assert.deepEqual(rangeDays({ kind: 'all' }), { from: null, to: null });
});
test('rangeDays rejects what is not a real calendar day or a known kind', () => {
  for (const r of [{ kind: 'day', anchor: '2026-02-30' }, { kind: 'day', anchor: '2026-13-01' }, { kind: 'day', anchor: 'x' }, { kind: 'day' }, { kind: 'year', anchor: '2026-01-01' }, null]) assert.equal(rangeDays(r), null);
});
test('isOngoing: a range that holds today, and always for all', () => {
  assert.equal(isOngoing({ kind: 'day', anchor: '2026-12-03' }, '2026-12-03'), true);
  assert.equal(isOngoing({ kind: 'day', anchor: '2026-12-03' }, '2026-12-04'), false);
  assert.equal(isOngoing({ kind: 'week', anchor: '2026-12-03' }, '2026-12-04'), true);
  assert.equal(isOngoing({ kind: 'all' }, '2030-01-01'), true);
});
test('newPictureId uses local time and matches PICTURE_ID', () => {
  const id = newPictureId(new Date(2026, 11, 3, 14, 5, 0));
  assert.match(id, PICTURE_ID); assert.ok(id.startsWith('p-20261203-140500-'));
});
test('createPicture writes the image then the record; a record with a tampered subject.file reads as null', (t) => {
  const paths = setup(t);
  const rec = createPicture(paths, { range: { kind: 'day', anchor: '2026-12-03' }, style: 'glow', image, now: new Date(2026, 11, 3, 14, 5, 0) });
  assert.deepEqual(Object.keys(rec), ['v', 'id', 'range', 'style', 'subject', 'created']);
  assert.deepEqual(rec.range, { kind: 'day', anchor: '2026-12-03' });
  assert.equal(rec.subject.file, `subjects/${rec.id}.png`);
  assert.deepEqual(readFileSync(join(paths.dir, rec.subject.file)), PNG_1PX);
  if (process.platform !== 'win32') assert.equal(statSync(join(paths.dir, rec.subject.file)).mode & 0o777, 0o600);
  assert.deepEqual(readPicture(paths, rec.id), rec);
  assert.deepEqual(createPicture(paths, { range: { kind: 'all', anchor: 'ignored' }, style: 'fill', image }).range, { kind: 'all' });
  const f = join(paths.pictures, `${rec.id}.json`);
  for (const bad of ['../../token', `subjects/${rec.id}.svg`, 'subjects/p-20200101-000000-aaaa.png']) {
    writeFileSync(f, JSON.stringify({ ...rec, subject: { file: bad } }));
    assert.equal(readPicture(paths, rec.id), null);
  }
  writeFileSync(f, JSON.stringify({ ...rec, v: 2 })); assert.equal(readPicture(paths, rec.id), null);
  writeFileSync(f, '{oops'); assert.equal(readPicture(paths, rec.id), null);
  assert.equal(readPicture(paths, '../x'), null);
});
test('createPicture with a bad range or style throws a coded error and writes nothing', (t) => {
  const paths = setup(t);
  assert.throws(() => createPicture(paths, { range: { kind: 'day', anchor: '2026-02-30' }, style: 'glow', image }), { code: 'bad_range' });
  assert.throws(() => createPicture(paths, { range: { kind: 'all' }, style: 'A', image }), { code: 'bad_style' });
  assert.deepEqual(ls(paths.subjects), []); assert.deepEqual(ls(paths.pictures), []);
});
test('styles list and default', () => { assert.deepEqual(STYLES, ['glow', 'fill', 'paper']); assert.ok(STYLES.includes(DEFAULT_STYLE)); });
test('listPictures is newest first and skips a corrupt record', (t) => {
  const paths = setup(t);
  const a = createPicture(paths, { range: { kind: 'all' }, style: 'glow', image, now: new Date(2026, 11, 1, 9, 0, 0) });
  const b = createPicture(paths, { range: { kind: 'all' }, style: 'glow', image, now: new Date(2026, 11, 2, 9, 0, 0) });
  writeFileSync(join(paths.pictures, 'p-20261203-000000-zzzz.json'), 'nope');
  assert.deepEqual(listPictures(paths).map((r) => r.id), [b.id, a.id]);
  assert.deepEqual(listPictures({ pictures: join(paths.dir, 'none') }), []);
});
