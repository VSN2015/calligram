import test from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, existsSync, mkdirSync, writeFileSync, readFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox, FOLDER, ts, asst, writeTranscript, readArchive } from './helpers/sandbox.mjs';
import { writeProject, writeReplies } from './helpers/fakeproject.mjs';
import { wipeProject } from '../lib/wipe.mjs';
import { withLock } from '../lib/lock.mjs';
import { sweep } from '../lib/sweep.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { writeSummary } from '../lib/summary.mjs';

const NOW = new Date('2026-12-05T10:00:00.000Z');
const json = (p) => JSON.parse(readFileSync(p, 'utf8'));

function store(t, fields = { memory: 'closing', memoryExcluded: ['s9'] }) {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const p = writeProject(sb.home, 'alpha', fields);
  writeReplies(sb, 'alpha', '2026-12-01', ['one']); writeReplies(sb, 'alpha', '2026-12-02', ['two']); writeReplies(sb, 'alpha', '2026-12-03', ['three']);
  mkdirSync(p.pictures, { recursive: true }); writeFileSync(join(p.pictures, 'a.json'), '{}');
  mkdirSync(p.subjects, { recursive: true }); writeFileSync(join(p.subjects, 'a.png'), 'x');
  const stamp = '2026-12-01T00:00:00.000Z';
  writeSummary(p, { v: 1, session: 's1', from: stamp, to: stamp, upto: 'z', title: 't', done: [], decisions: [], open: [], refs: [] });
  mkdirSync(p.ended, { recursive: true }); writeFileSync(join(p.ended, 's1'), '1');
  writeFileSync(p.removed, JSON.stringify({ v: 1, items: [{ uuid: 'u1' }] }));
  writeFileSync(p.health, '{}');
  for (const f of [p.reminder, p.opened, p.reminded]) writeFileSync(f, '{}');
  writeFileSync(p.memoryCalls, '{"n":1}');
  return { sb, p };
}
const gone = (p) => [p.replies, p.pictures, p.subjects, p.summaries, p.ended, p.removed, p.health, p.reminder, p.opened, p.reminded].every((x) => !existsSync(x));

test('wipe removes replies, pictures, subjects, summaries, ended marks, removed.json and health.json, and keeps project.json fields, state/ and the call counters', async (t) => {
  const { p } = store(t);
  assert.deepEqual(await wipeProject(p, { now: NOW }), { ok: true, forgetBefore: NOW.toISOString() });
  assert.ok(gone(p));
  const d = json(p.projectJson);
  assert.equal(d.forgetBefore, NOW.toISOString()); assert.equal(d.memory, 'closing'); assert.deepEqual(d.memoryExcluded, ['s9']); assert.equal(d.slug, 'alpha');
  assert.ok(existsSync(p.state)); assert.equal(readFileSync(p.memoryCalls, 'utf8'), '{"n":1}');
});

test('forgetBefore is written before anything is removed: with a removal that throws, project.json already has it, every other target is still removed and the result is delete_failed with that value', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async (t) => {
  const { p } = store(t);
  const locked = join(p.replies, 'locked');
  mkdirSync(locked); writeFileSync(join(locked, 'f'), 'x'); chmodSync(locked, 0o500);
  try { assert.deepEqual(await wipeProject(p, { now: NOW }), { ok: false, code: 'delete_failed', forgetBefore: NOW.toISOString() }); } finally { chmodSync(locked, 0o700); }
  assert.ok([p.pictures, p.subjects, p.summaries, p.ended, p.removed, p.health].every((x) => !existsSync(x)));
  // before the sandbox cleanup
  assert.equal(json(p.projectJson).forgetBefore, NOW.toISOString());
});

test('a held sweep lock gives busy after the timeout and removes nothing', async (t) => {
  const { p } = store(t);
  let r;
  await withLock(p.lock, async () => { r = await wipeProject(p, { now: NOW, timeoutMs: 100 }); });
  assert.deepEqual(r, { ok: false, code: 'busy' });
  assert.ok(existsSync(p.replies) && existsSync(p.removed));
  assert.equal(json(p.projectJson).forgetBefore, undefined);
});

test('an unreadable project.json gives project_unreadable and removes nothing; an unreadable removed.json is cured by the wipe', async (t) => {
  const { p } = store(t);
  const good = readFileSync(p.projectJson, 'utf8');
  writeFileSync(p.projectJson, '{nope');
  assert.deepEqual(await wipeProject(p, { now: NOW }), { ok: false, code: 'project_unreadable' });
  assert.ok(existsSync(p.replies) && existsSync(p.removed));
  writeFileSync(p.projectJson, good); writeFileSync(p.removed, '{nope');
  assert.equal((await wipeProject(p, { now: NOW })).ok, true);
  assert.ok(!existsSync(p.removed));
});

test('after a wipe the next sweep imports only text newer than the wipe although the transcript holds all of it', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const run = () => sweep({ folder: FOLDER, cwd: sb.cwd, env: sb.env, homedir: sb.homedir, tz: 'UTC' });
  const rec = (n, text) => asst({ uuid: `u${n}`, ts: ts(n), text });
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'old1'), rec(2, 'old2')]);
  await run();
  const slug = readdirSyncOne(join(sb.home, 'projects'));
  const p = projectPaths(sb.home, slug);
  assert.equal(readArchive(sb, slug).records.length, 2);
  assert.equal((await wipeProject(p, { now: new Date(ts(2)) })).ok, true);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'old1'), rec(2, 'old2'), rec(3, 'new3')]);
  rmSync(p.cursors, { force: true }); // old text is reachable again: only forgetBefore filters it
  await run();
  assert.deepEqual(readArchive(sb, slug).records.map((x) => x.text), ['new3']);
});
import { readdirSync } from 'node:fs';
function readdirSyncOne(d) { return readdirSync(d)[0]; }

test('a project.json that cannot be written gives write_failed and removes nothing, and never throws', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async (t) => {
  const { p } = store(t);
  chmodSync(p.dir, 0o500);
  try { assert.deepEqual(await wipeProject(p, { now: NOW }), { ok: false, code: 'write_failed' }); } finally { chmodSync(p.dir, 0o700); }
  assert.ok(existsSync(p.replies) && existsSync(p.removed));
});
