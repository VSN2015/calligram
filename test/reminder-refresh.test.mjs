import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { makeSandbox } from './helpers/sandbox.mjs';
import { writeProject, writeReplies, PNG_1PX } from './helpers/fakeproject.mjs';
import { createPicture } from '../lib/pictures.mjs';
import { writeSummary } from '../lib/summary.mjs';
import { buildTextIndex } from '../web/js/text.js';
import { noteOpened, pickOpened, rangeName, refreshReminder } from '../lib/reminder-refresh.mjs';

const NOW = new Date('2026-12-06T12:00:00Z');
const OPT = { now: NOW, tz: 'UTC' };
const DAY = '2026-12-06';
const LONG = 'x'.repeat(1600);
const SUM = (session, open) => ({ v: 1, session, from: `${DAY}T00:00:00.000Z`, to: `${DAY}T09:00:00.000Z`, upto: 'u1', title: 't', done: [], decisions: [], open, refs: [] });
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
function setup(t, fields = { memory: 'ai', name: 'My App' }) {
  const sb = makeSandbox(); t.after(() => sb.cleanup());
  const paths = writeProject(sb.home, 'a', fields);
  const mk = (range, sec = 0) => createPicture(paths, { range, style: 'fill', image: { ext: 'png', bytes: PNG_1PX }, now: new Date(2026, 11, 6, 10, 0, sec) }).id;
  return { sb, paths, mk };
}

test('noteOpened keeps the 20 newest and ignores a bad id; pickOpened returns the most recently opened picture that still exists and is ongoing, skipping deleted and expired ones', (t) => {
  const { paths, mk } = setup(t);
  noteOpened(paths, 'nope', NOW);
  assert.equal(existsSync(paths.opened), false);
  const ids = Array.from({ length: 22 }, (_, i) => `p-20261206-1000${String(i).padStart(2, '0')}-aaaa`);
  ids.forEach((id, i) => noteOpened(paths, id, new Date(NOW.getTime() - 86400000 + i * 1000)));
  const d = read(paths.opened);
  assert.equal(d.v, 1);
  assert.deepEqual(Object.keys(d.items).sort(), ids.slice(2).sort());
  const ongoing = mk({ kind: 'day', anchor: DAY }, 1), all = mk({ kind: 'all' }, 2), past = mk({ kind: 'day', anchor: '2026-12-01' }, 3);
  noteOpened(paths, ongoing, new Date('2026-12-06T10:00:00Z'));
  noteOpened(paths, all, new Date('2026-12-06T10:05:00Z'));
  noteOpened(paths, past, new Date('2026-12-06T10:10:00Z'));
  assert.equal(pickOpened(paths, { today: DAY }), all); // past is newest but expired
  noteOpened(paths, 'p-20261206-100000-zzzz', new Date('2026-12-06T10:20:00Z')); // never existed
  assert.equal(pickOpened(paths, { today: DAY }), all);
  writeFileSync(paths.opened, '{bad');
  assert.equal(pickOpened(paths, { today: DAY }), null);
});

test('rangeName names the four kinds of range', () => {
  assert.equal(rangeName({ kind: 'day', anchor: '2026-12-05' }), 'your picture for 2026-12-05');
  assert.equal(rangeName({ kind: 'week', anchor: '2026-12-03' }), 'your picture for the week of 2026-11-30');
  assert.equal(rangeName({ kind: 'month', anchor: '2026-12-05' }), 'your picture for 2026-12');
  assert.equal(rangeName({ kind: 'all' }), 'your picture of the whole project');
});

test('refreshReminder writes name, level, n, missing, sessions and the first open item for the picked picture, and n equals the page\'s grapheme count', async (t) => {
  const { sb, paths, mk } = setup(t);
  writeReplies(sb, 'a', DAY, [{ session: 's1', text: LONG }, { session: 's2', text: LONG + 'héllo 👩‍👩‍👧 wörld' }]);
  writeSummary(paths, SUM('s2', ['first', 'second']));
  const id = mk({ kind: 'day', anchor: DAY });
  noteOpened(paths, id, NOW);
  assert.equal(await refreshReminder(paths, OPT), 'written');
  const r = read(paths.reminder);
  const n = buildTextIndex([{ text: LONG }, { text: LONG + 'héllo 👩‍👩‍👧 wörld' }]).n;
  assert.equal(r.v, 1); assert.equal(r.picture, id); assert.equal(r.name, 'your picture for ' + DAY);
  assert.equal(r.n, n); assert.equal(r.level, 1); assert.equal(r.missing, 8000 - n); assert.equal(r.sessions, null);
  assert.equal(r.open, 'first'); assert.equal(typeof r.at, 'string');
  assert.deepEqual(Object.keys(r).sort(), ['at', 'level', 'missing', 'n', 'name', 'open', 'picture', 'sessions', 'v']);
});

test('it clears the file with no ongoing opened picture, with reminders off, with an unreadable removed.json and with a range over the cap; and reports unchanged when nothing changed', async (t) => {
  const { sb, paths, mk } = setup(t);
  writeReplies(sb, 'a', DAY, ['hello there']);
  assert.equal(await refreshReminder(paths, OPT), 'unchanged'); // nothing opened, nothing to clear
  const id = mk({ kind: 'day', anchor: DAY });
  noteOpened(paths, id, NOW);
  assert.equal(await refreshReminder(paths, OPT), 'written');
  assert.equal(await refreshReminder(paths, { ...OPT, now: new Date('2026-12-06T13:00:00Z') }), 'unchanged'); // `at` alone is not a change
  writeFileSync(paths.removed, '{bad');
  assert.equal(await refreshReminder(paths, OPT), 'cleared'); assert.equal(existsSync(paths.reminder), false);
  writeFileSync(paths.removed, '{"v":1,"items":[]}');
  assert.equal(await refreshReminder(paths, OPT), 'written');
  writeProject(sb.home, 'a', { memory: 'ai', name: 'My App', reminders: false });
  assert.equal(await refreshReminder(paths, OPT), 'cleared'); assert.equal(existsSync(paths.reminder), false);
  writeProject(sb.home, 'a', { memory: 'ai', name: 'My App' });
  assert.equal(await refreshReminder(paths, OPT), 'written');
  assert.equal(await refreshReminder(paths, { ...OPT, maxChars: 3 }), 'cleared'); // over the cap
  assert.equal(await refreshReminder(paths, { ...OPT, now: new Date('2026-12-07T12:00:00Z') }), 'unchanged'); // expired, file already gone
});

test('the open item is null outside mode ai and after the newest session has no summary', async (t) => {
  const { sb, paths, mk } = setup(t);
  writeReplies(sb, 'a', DAY, [{ session: 's1', text: LONG }]);
  writeSummary(paths, SUM('s1', ['todo']));
  noteOpened(paths, mk({ kind: 'all' }), NOW);
  await refreshReminder(paths, OPT);
  assert.equal(read(paths.reminder).open, 'todo');
  writeReplies(sb, 'a', DAY, [{ session: 's1', text: LONG }, { session: 's2', text: LONG, ts: `${DAY}T09:30:00.000Z` }]);
  assert.equal(await refreshReminder(paths, OPT), 'written');
  assert.equal(read(paths.reminder).open, null);
  writeProject(sb.home, 'a', { memory: 'closing', name: 'My App' });
  writeReplies(sb, 'a', DAY, [{ session: 's1', text: LONG }]);
  await refreshReminder(paths, OPT);
  assert.equal(read(paths.reminder).open, null);
});

test('a picture that vanishes between pickOpened and the read clears the file instead of throwing', async (t) => {
  const { sb, paths, mk } = setup(t);
  writeReplies(sb, 'a', DAY, ['hello there']);
  const id = mk({ kind: 'day', anchor: DAY });
  noteOpened(paths, id, NOW);
  assert.equal(await refreshReminder(paths, OPT), 'written');
  const { rmSync } = await import('node:fs');
  const real = paths.pictures; // make the second read (after the pick) fail: drop the png/json right after a pick via a getter
  let n = 0; const p2 = { ...paths, get pictures() { return n++ < 1 ? real : real + '-gone'; } };
  assert.equal(await refreshReminder(p2, OPT), 'cleared');
  assert.equal(existsSync(paths.reminder), false);
});
