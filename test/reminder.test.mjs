import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { makeSandbox } from './helpers/sandbox.mjs';
import { writeProject, PNG_1PX } from './helpers/fakeproject.mjs';
import { createPicture, deletePicture } from '../lib/pictures.mjs';
import { ensureDir } from '../lib/fsutil.mjs';
import { reminderLine } from '../lib/reminder.mjs';
import { writeReplies } from './helpers/fakeproject.mjs';
import { writeSummary } from '../lib/summary.mjs';
import { deleteReply } from '../lib/delete-reply.mjs';
import { writeMemorySettings } from '../lib/memory-settings.mjs';

const NOW = new Date('2026-12-06T12:00:00Z');
const DAY = '2026-12-06';
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
function setup(t, fields = {}, rem = {}) {
  const sb = makeSandbox(); t.after(() => sb.cleanup());
  const paths = writeProject(sb.home, 'a', fields);
  ensureDir(paths.state);
  const id = createPicture(paths, { range: { kind: 'day', anchor: DAY }, style: 'fill', image: { ext: 'png', bytes: PNG_1PX }, now: new Date(2026, 11, 6, 10) }).id;
  const put = (o = {}) => writeFileSync(paths.reminder, JSON.stringify({ v: 1, picture: id, name: 'your picture for ' + DAY, level: 2, n: 9000, missing: 23000, sessions: 5, open: 'ship it', at: NOW.toISOString(), ...o }));
  put(rem);
  const ask = (o = {}) => reminderLine({ paths, event: 'session-start', source: 'startup', now: NOW, tz: 'UTC', ...o });
  return { sb, paths, id, put, ask };
}

test('the start line appears once per day for a new session and not for resume or compact; the level-up line appears once per level and wins over the start line', (t) => {
  const { paths, put, ask } = setup(t);
  assert.equal(ask({ source: 'resume' }), null);
  assert.equal(ask({ source: 'compact' }), null);
  assert.equal(ask({ event: 'stop' }), null);
  assert.equal(ask(), 'Calligram: your picture for 2026-12-06 is at sharpness 2 (23,000 more characters to sharpness 3, about 5 more sessions). Still open from last time: "ship it"');
  assert.equal(read(paths.reminded).day, DAY);
  assert.equal(ask(), null);
  assert.equal(ask({ source: undefined }), null);
  put({ level: 3, missing: 100 });
  assert.equal(ask(), 'Calligram: your picture for 2026-12-06 just reached sharpness 3. 100 more characters to sharpness 4.');
  assert.equal(ask({ event: 'stop' }), null);
  put({ level: 4, missing: 100 });
  assert.equal(ask({ event: 'stop' }), 'Calligram: your picture for 2026-12-06 just reached sharpness 4. 100 more characters to sharpness 5.');
  assert.equal(ask({ now: new Date('2026-12-06T23:00:00Z') }), null); // same day
  const r = read(paths.reminded);
  writeFileSync(paths.reminded, JSON.stringify({ ...r, day: '2026-12-05' })); // a later day
  assert.match(ask(), /^Calligram: your picture for 2026-12-06 is at sharpness 4 /);
});

test('the first sighting of a picture at level 3 sets the baseline and says nothing about levels 1 to 3; reaching level 4 later says so once; a level that drops and returns is not announced again', (t) => {
  const { paths, id, put, ask } = setup(t, {}, { level: 3 });
  assert.equal(ask({ event: 'stop' }), null);
  assert.deepEqual(read(paths.reminded).levels, { [id]: 3 });
  assert.doesNotMatch(ask(), /just reached/);
  put({ level: 4 });
  assert.match(ask({ event: 'stop' }), /just reached sharpness 4/);
  assert.equal(ask({ event: 'stop' }), null);
  put({ level: 3 });
  assert.equal(ask({ event: 'stop' }), null);
  assert.deepEqual(read(paths.reminded).levels, { [id]: 4 });
  put({ level: 4 });
  assert.equal(ask({ event: 'stop' }), null);
});

test('no line without an ongoing picture, with reminders false, for a picture deleted or expired, or when reminder.json belongs to another picture', (t) => {
  const { sb, paths, id, put, ask } = setup(t);
  assert.equal(ask({ now: new Date('2026-12-08T12:00:00Z') }), null); // expired
  assert.equal(existsSync(paths.reminded), false);
  put({ picture: 'p-20261206-100000-zzzz' });
  assert.equal(ask(), null);
  put({ picture: 'nope' });
  assert.equal(ask(), null);
  put();
  writeProject(sb.home, 'a', { reminders: false });
  assert.equal(ask(), null); // stale reminder.json, switch off
  writeProject(sb.home, 'a', {});
  deletePicture(paths, id);
  assert.equal(ask(), null);
  rmSync(paths.reminder);
  assert.equal(ask(), null);
  assert.equal(existsSync(paths.reminded), false);
});

test('corrupt, empty or wrong-typed reminder.json, reminded.json and project.json give null and throw nothing', (t) => {
  const { paths, put, ask } = setup(t);
  for (const bad of ['', '{bad', '[]', 'null', '"x"', '{"v":1}']) { writeFileSync(paths.reminder, bad); assert.equal(ask(), null, bad); }
  for (const o of [{ level: '3' }, { level: 9 }, { level: -1 }, { missing: 'a' }, { name: 5 }, { name: '\u0000' }, { v: 2 }, { open: 5 }, { sessions: 'x' }]) { put(o); assert.equal(ask(), null, JSON.stringify(o)); }
  put();
  for (const bad of ['', '{bad', '[]', '{"v":1,"levels":[]}', '{"v":1,"levels":{"x":"y"},"day":5}']) {
    writeFileSync(paths.reminded, bad);
    assert.match(ask(), /^Calligram: .* at sharpness 2/, bad);
    rmSync(paths.reminded);
  }
  for (const bad of ['', '{bad', '[]', '{"memory":"zzz"}']) { writeFileSync(paths.projectJson, bad); assert.equal(ask(), null, bad); }
});

test('the open item loses control characters and ESC, collapses to one line and is cut at 120 characters; sessions and open are left out when absent; level 0 reads "still a sketch" and the top level omits the missing part', (t) => {
  const { paths, put, ask } = setup(t);
  put({ open: '\u001b[31mred\u001b[0m\nline\u0007two\u202e\u200bx\t  y ' + 'z'.repeat(200) });
  const line = ask();
  const open = line.split('Still open from last time: "')[1].slice(0, -1);
  assert.equal(open.length, 120);
  assert.ok(open.startsWith('[31mred [0m line two x y zzz'));
  assert.ok(!/[\u0000-\u001f\u200b\u202e]/.test(line));
  const fresh = () => rmSync(paths.reminded, { force: true });
  fresh(); put({ sessions: null, open: null, level: 0, missing: 2000 });
  assert.equal(ask(), 'Calligram: your picture for 2026-12-06 is still a sketch (2,000 more characters to sharpness 1).');
  fresh(); put({ open: '\u0000 \u200b' });
  assert.equal(ask(), 'Calligram: your picture for 2026-12-06 is at sharpness 2 (23,000 more characters to sharpness 3, about 5 more sessions).');
  fresh(); put({ level: 7, missing: null, sessions: null, open: 'x' });
  assert.equal(ask(), 'Calligram: your picture for 2026-12-06 is at sharpness 7. Still open from last time: "x"');
  fresh(); put({ level: 7, missing: null, sessions: null, open: null });
  assert.equal(ask(), 'Calligram: your picture for 2026-12-06 is at sharpness 7.');
  put({ level: 1, missing: 6000, sessions: 1 }); fresh();
  assert.match(ask(), /\(6,000 more characters to sharpness 2, about 1 more session\)/);
});

test('L1: session-start with source compact never shows the level-up and does not record it; a later stop announces it', (t) => {
  const { paths, put, ask } = setup(t);
  ask(); // baseline at level 2
  put({ level: 3, missing: 100 });
  assert.equal(ask({ source: 'compact' }), null);
  assert.equal(read(paths.reminded).levels[Object.keys(read(paths.reminded).levels)[0]], 2);
  assert.match(ask({ event: 'stop' }), /just reached sharpness 3/);
});

test('L2: the open item is cut by code points, never leaving a lone surrogate', (t) => {
  const { put, ask } = setup(t);
  put({ open: 'a'.repeat(119) + '\u{1F600}' + 'b' });
  const o = ask().split('last time: "')[1].slice(0, -1);
  assert.equal(Array.from(o).length, 120);
  assert.ok(o.endsWith('\u{1F600}'));
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])/.test(o));
});

test('L3/L7: an oversized name is cut to 80 characters and counts above 1e9 are rejected', (t) => {
  const { put, ask } = setup(t);
  put({ name: 'n'.repeat(200) });
  assert.ok(ask().startsWith(`Calligram: ${'n'.repeat(80)} is `));
  for (const o of [{ missing: 2e9 }, { sessions: 2e9 }, { n: 2e9 }]) { put(o); assert.equal(ask(), null, JSON.stringify(o)); }
});

test('L9: the open item is printed only in mode ai, and a deleted reply, an excluded session or a wipe removes it from disk', async (t) => {
  const { sb, paths, put, ask } = setup(t);
  const fresh = () => rmSync(paths.reminded, { force: true });
  for (const memory of ['closing', 'off']) {
    writeFileSync(paths.projectJson, JSON.stringify({ v: 1, memory })); fresh();
    assert.equal(ask().includes('Still open'), false, memory);
  }
  writeFileSync(paths.projectJson, JSON.stringify({ v: 1, memory: 'ai' })); fresh();
  assert.ok(ask().includes('ship it'));
  const stamp = '2026-12-06T09:00:00.000Z';
  writeSummary(paths, { v: 1, session: 's1', from: stamp, to: stamp, upto: 'u', title: 't', done: [], decisions: [], open: ['ship it'], refs: [] });
  writeReplies(sb, 'a', DAY, [{ uuid: 'u1', msg: 'M', text: 'hi', session: 's1' }]);
  assert.equal((await deleteReply(paths, { msg: 'M' }, { now: NOW })).ok, true);
  assert.equal(existsSync(paths.reminder), false); fresh();
  assert.equal(ask(), null);
  put(); writeSummary(paths, { v: 1, session: 's2', from: stamp, to: stamp, upto: 'u', title: 't', done: [], decisions: [], open: ['x'], refs: [] });
  assert.equal((await writeMemorySettings(paths, { exclude: 's2' })).ok, true);
  assert.equal(existsSync(paths.reminder), false);
});
