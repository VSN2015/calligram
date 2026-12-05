import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { makeSandbox } from './helpers/sandbox.mjs';
import { writeProject } from './helpers/fakeproject.mjs';
import { readMemorySettings, writeMemorySettings, MEMORY_MODES } from '../lib/memory-settings.mjs';
import { writeSummary } from '../lib/summary.mjs';
import { withLock } from '../lib/lock.mjs';
import { writeJsonAtomic } from '../lib/fsutil.mjs';

const sb0 = (t) => { const sb = makeSandbox(); t.after(() => sb.cleanup()); return sb; };

test('defaults to ai with nothing excluded; reads closing, off and the excluded sessions', (t) => {
  const sb = sb0(t);
  assert.deepEqual(MEMORY_MODES, ['ai', 'closing', 'off']);
  assert.deepEqual(readMemorySettings(writeProject(sb.home, 'a')), { ok: true, mode: 'ai', excluded: new Set(), reminders: true });
  assert.deepEqual(readMemorySettings(writeProject(sb.home, 'a', { memory: 'closing' })), { ok: true, mode: 'closing', excluded: new Set(), reminders: true });
  assert.deepEqual(readMemorySettings(writeProject(sb.home, 'a', { memory: 'off', memoryExcluded: ['s1', 's2'] })), { ok: true, mode: 'off', excluded: new Set(['s1', 's2']), reminders: true });
});
test('a missing or unreadable project.json, an unknown mode, or a bad excluded list is not ok', (t) => {
  const sb = sb0(t);
  const p = writeProject(sb.home, 'a');
  for (const bad of ['{corrupt', '[]', '{"memory":"AI"}', '{"memory":5}', '{"memoryExcluded":"s1"}', '{"memoryExcluded":[1]}']) {
    writeFileSync(p.projectJson, bad);
    assert.deepEqual(readMemorySettings(p), { ok: false }, bad);
  }
  assert.deepEqual(readMemorySettings(writeProject(sb.home, 'nope', {}) && { projectJson: p.projectJson + '.missing' }), { ok: false });
});

test('reminders defaults to true, reads false only for an explicit false, and a non-boolean stored value reads as true', (t) => {
  const sb = sb0(t);
  const r = (f) => readMemorySettings(writeProject(sb.home, 'a', f)).reminders;
  assert.equal(r({}), true);
  assert.equal(r({ reminders: false }), false);
  assert.equal(r({ reminders: true }), true);
  for (const v of ['false', 0, null, 'no', []]) assert.equal(r({ reminders: v }), true, JSON.stringify(v));
});

const disk = (p) => JSON.parse(readFileSync(p.projectJson, 'utf8'));
const SUM = (session) => ({ v: 1, session, from: '2026-12-01T00:00:00Z', to: '2026-12-01T01:00:00Z', upto: 'u1', title: 't', done: [], decisions: [], open: [], refs: [] });

test('writeMemorySettings sets the mode and keeps every other project.json field; exclude and include edit the list; exclude deletes the summary', async (t) => {
  const sb = sb0(t);
  const p = writeProject(sb.home, 'a', { forgetBefore: '2026-01-01T00:00:00Z', extra: { x: 1 } });
  assert.deepEqual(await writeMemorySettings(p, { mode: 'closing' }), { ok: true, mode: 'closing', excluded: [] });
  assert.equal(disk(p).memory, 'closing'); assert.deepEqual(disk(p).extra, { x: 1 }); assert.equal(disk(p).forgetBefore, '2026-01-01T00:00:00Z'); assert.deepEqual(disk(p).folders, []);
  writeSummary(p, SUM('s1'));
  assert.deepEqual(await writeMemorySettings(p, { exclude: 's1' }), { ok: true, mode: 'closing', excluded: ['s1'] });
  assert.equal(existsSync(`${p.summaries}/s1.json`), false);
  assert.deepEqual(await writeMemorySettings(p, { include: 's1' }), { ok: true, mode: 'closing', excluded: [] });
  assert.deepEqual(disk(p).memoryExcluded, []);
  assert.deepEqual(await writeMemorySettings(p, { mode: 'ai' }), { ok: true, mode: 'ai', excluded: [] });
});
test('it refuses zero or several keys, an unknown mode and a bad session id, and an unreadable project.json is left untouched', async (t) => {
  const sb = sb0(t);
  const p = writeProject(sb.home, 'a');
  const code = async (patch) => (await writeMemorySettings(p, patch)).code;
  assert.equal(await code({}), 'bad_request');
  assert.equal(await code({ mode: 'ai', exclude: 's1' }), 'bad_request');
  assert.equal(await code(null), 'bad_request');
  assert.equal(await code({ mode: 'AI' }), 'bad_mode');
  assert.equal(await code({ mode: 5 }), 'bad_mode');
  assert.equal(await code({ exclude: '../x' }), 'bad_session');
  assert.equal(await code({ include: 7 }), 'bad_session');
  for (const bad of ['{corrupt', '[]']) {
    writeFileSync(p.projectJson, bad);
    assert.equal(await code({ mode: 'off' }), 'project_unreadable');
    assert.equal(readFileSync(p.projectJson, 'utf8'), bad);
  }
});
test('an exclude beyond 200 is refused with too_many_excluded and changes nothing; an id already listed still succeeds', async (t) => {
  const sb = sb0(t);
  const p = writeProject(sb.home, 'a', { memoryExcluded: Array.from({ length: 200 }, (_, i) => `s${i}`) });
  const before = readFileSync(p.projectJson, 'utf8');
  assert.deepEqual(await writeMemorySettings(p, { exclude: 'new' }), { ok: false, code: 'too_many_excluded' });
  assert.equal(readFileSync(p.projectJson, 'utf8'), before);
  const r = await writeMemorySettings(p, { exclude: 's7' });
  assert.equal(r.ok, true); assert.equal(r.excluded.length, 200);
  assert.equal(disk(p).memoryExcluded.filter((x) => x === 's7').length, 1);
  assert.equal((await writeMemorySettings(p, { include: 's0' })).excluded.length, 199);
  assert.equal((await writeMemorySettings(p, { exclude: 'new' })).ok, true);
});
test('it takes the collector lock: a held lock gives busy, and a concurrent sweep keeps both the folders list and the new mode', async (t) => {
  const sb = sb0(t);
  const p = writeProject(sb.home, 'a', { folders: ['f1'] });
  mkdirSync(p.state, { recursive: true });
  let release; const held = new Promise((r) => { release = r; });
  const holder = withLock(p.lock, () => held);
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(await writeMemorySettings(p, { mode: 'off' }, { timeoutMs: 100 }), { ok: false, code: 'busy' });
  const pending = writeMemorySettings(p, { mode: 'off' });
  writeJsonAtomic(p.projectJson, { ...disk(p), folders: ['f1', 'f2'] }); // the collector's write, under its lock
  release(); await holder;
  assert.equal((await pending).ok, true);
  assert.deepEqual(disk(p).folders, ['f1', 'f2']); assert.equal(disk(p).memory, 'off');
});
test('exclude and include never turn an invalid memory value into ai, a mode write repairs it, and a refused write creates no state dir', async (t) => {
  const sb = sb0(t);
  const p = writeProject(sb.home, 'a', { memory: 'Off' });
  for (const patch of [{ exclude: 's1' }, { include: 's1' }]) assert.deepEqual(await writeMemorySettings(p, patch), { ok: false, code: 'project_unreadable' });
  assert.equal(disk(p).memory, 'Off');
  assert.equal((await writeMemorySettings(p, { mode: 'off' })).ok, true);
  const q = writeProject(sb.home, 'b'); writeFileSync(q.projectJson, '{corrupt');
  assert.equal((await writeMemorySettings(q, { mode: 'off' })).code, 'project_unreadable');
  assert.equal(existsSync(q.state), false);
  assert.equal((await writeMemorySettings(writeProject(sb.home, 'c') && { ...q, projectJson: q.projectJson + '.none' }, { mode: 'off' })).code, 'project_unreadable');
  assert.equal(existsSync(q.state), false);
});

test('writing reminders false then true keeps mode, memoryExcluded and every other field; a string value gives bad_request', async (t) => {
  const sb = sb0(t);
  const p = writeProject(sb.home, 'a', { memory: 'closing', memoryExcluded: ['s1'], extra: { x: 1 } });
  assert.equal((await writeMemorySettings(p, { reminders: false })).ok, true);
  assert.equal(disk(p).reminders, false); assert.equal(disk(p).memory, 'closing'); assert.deepEqual(disk(p).memoryExcluded, ['s1']); assert.deepEqual(disk(p).extra, { x: 1 });
  assert.equal(readMemorySettings(p).reminders, false);
  assert.equal((await writeMemorySettings(p, { reminders: true })).ok, true);
  assert.equal(disk(p).reminders, true); assert.equal(disk(p).memory, 'closing'); assert.deepEqual(disk(p).extra, { x: 1 });
  const before = readFileSync(p.projectJson, 'utf8');
  for (const v of ['false', 0, null, undefined]) assert.equal((await writeMemorySettings(p, { reminders: v })).code, 'bad_request', String(v));
  assert.equal((await writeMemorySettings(p, { reminders: true, mode: 'ai' })).code, 'bad_request');
  assert.equal(readFileSync(p.projectJson, 'utf8'), before);
  writeFileSync(p.projectJson, '{"memory":"AI"}');
  assert.equal((await writeMemorySettings(p, { reminders: false })).code, 'project_unreadable');
  assert.equal(readFileSync(p.projectJson, 'utf8'), '{"memory":"AI"}');
});
