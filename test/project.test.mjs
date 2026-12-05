import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { ensureDir, readJsonFile, writeJsonAtomic, writeJsonExclusive } from '../lib/fsutil.mjs';
import { loadProject, forgetBeforeOf } from '../lib/project.mjs';

const mk = (t, slug = 'app-0123456789') => { const sb = makeSandbox(); t.after(sb.cleanup); const p = projectPaths(sb.home, slug); ensureDir(p.dir); return p; };
const created = (p) => JSON.parse(readFileSync(p.projectJson, 'utf8'));
const init = (o = {}) => ({ slug: 'app-0123456789', root: '/work/app', folder: '-work-app', ...o });

test('creates project.json from the root and folder when missing, handling POSIX and Windows roots', (t) => {
  const p = mk(t);
  assert.deepEqual(loadProject(p, init()), { ok: true, forgetBeforeMs: null, created: true, restored: false });
  assert.deepEqual(created(p), { v: 1, slug: 'app-0123456789', path: '/work/app', name: 'app', folders: ['-work-app'] });
  const w = mk(t, 'w'); loadProject(w, init({ slug: 'w', root: 'C:\\work\\win-app' }));
  assert.equal(created(w).name, 'win-app');
});
test('never rewrites an existing project.json that already lists the folder; returns forgetBefore in ms', (t) => {
  const p = mk(t);
  const body = JSON.stringify({ v: 1, slug: 'x', path: '/old', name: 'old', folders: ['-work-app'], forgetBefore: '2026-12-03T07:00:00.000Z' });
  writeFileSync(p.projectJson, body);
  assert.deepEqual(loadProject(p, init()), { ok: true, forgetBeforeMs: Date.parse('2026-12-03T07:00:00.000Z'), created: false, restored: false });
  assert.equal(readFileSync(p.projectJson, 'utf8'), body);
});
test('records a new feeding folder once and preserves every other field', (t) => {
  const p = mk(t);
  writeFileSync(p.projectJson, JSON.stringify({ v: 1, slug: 'x', path: '/r', name: 'r', folders: ['-a'], forgetBefore: null, excludedSessions: ['s1'] }));
  loadProject(p, init({ folder: '-b' })); loadProject(p, init({ folder: '-b' }));
  assert.deepEqual(created(p), { v: 1, slug: 'x', path: '/r', name: 'r', folders: ['-a', '-b'], forgetBefore: null, excludedSessions: ['s1'] });
});
test('forgetBefore null means no cut-off', (t) => {
  const p = mk(t);
  writeFileSync(p.projectJson, '{"v":1,"forgetBefore":null,"folders":["-work-app"]}');
  assert.equal(loadProject(p, init()).forgetBeforeMs, null);
});
test('fails closed: corrupt JSON, a non-object, or a bad forgetBefore', (t) => {
  const p = mk(t);
  for (const [body, reason] of [['{"v":1,"forgetBe', 'unreadable'], ['[1]', 'unreadable'], ['{"forgetBefore":"yesterday"}', 'bad_forget_before'], ['{"forgetBefore":5}', 'bad_forget_before']]) {
    writeFileSync(p.projectJson, body);
    assert.deepEqual(loadProject(p, init()), { ok: false, reason }, body);
    assert.equal(readFileSync(p.projectJson, 'utf8'), body);
  }
});
test('writeJsonAtomic leaves no temp file; readJsonFile reports ENOENT and PARSE', (t) => {
  const p = mk(t);
  const f = path.join(p.dir, 'a.json');
  assert.deepEqual(readJsonFile(f), { ok: false, code: 'ENOENT' });
  writeJsonAtomic(f, { v: 1 });
  assert.deepEqual(readJsonFile(f), { ok: true, value: { v: 1 } });
  assert.deepEqual(readdirSync(p.dir), ['a.json']);
  writeFileSync(f, '{'); assert.deepEqual(readJsonFile(f), { ok: false, code: 'PARSE' });
});
test('writeJsonExclusive creates once and never overwrites', (t) => {
  const p = mk(t);
  const f = path.join(p.dir, 'b.json');
  assert.equal(writeJsonExclusive(f, { n: 1 }), true);
  assert.equal(writeJsonExclusive(f, { n: 2 }), false);
  assert.deepEqual(readJsonFile(f), { ok: true, value: { n: 1 } });
  assert.deepEqual(readdirSync(p.dir), ['b.json']);
});

const NOW = new Date('2026-12-05T10:00:00.000Z');
test('the first project.json is created with no forgetBefore and leaves a known mark outside the project folder', (t) => {
  const p = mk(t);
  assert.deepEqual(loadProject(p, init({ now: NOW })), { ok: true, forgetBeforeMs: null, created: true, restored: false });
  assert.equal(p.known, path.join(path.dirname(path.dirname(p.dir)), 'known', 'app-0123456789'));
  assert.deepEqual(readJsonFile(p.known).value, { v: 1 });
  assert.equal('forgetBefore' in created(p), false);
});
test('project.json missing while the mark exists: recreated with forgetBefore = now and restored true', (t) => {
  const p = mk(t);
  loadProject(p, init({ now: NOW }));
  rmSync(p.dir, { recursive: true }); ensureDir(p.dir);
  const later = new Date('2026-12-06T08:00:00.000Z');
  assert.deepEqual(loadProject(p, init({ now: later })), { ok: true, forgetBeforeMs: later.getTime(), created: true, restored: true });
  assert.equal(created(p).forgetBefore, later.toISOString());
});
for (const [what, setup] of [['a corrupt mark', (p) => writeFileSync(p.known, 'not json')], ['a directory at the mark path', (p) => ensureDir(p.known)]]) {
  test(`${what} still counts as known: a deleted project folder is a wipe`, (t) => {
    const p = mk(t);
    loadProject(p, init({ now: NOW }));
    rmSync(p.known, { force: true, recursive: true }); setup(p);
    rmSync(p.dir, { recursive: true }); ensureDir(p.dir);
    const later = new Date('2026-12-06T08:00:00.000Z');
    assert.deepEqual(loadProject(p, init({ now: later })), { ok: true, forgetBeforeMs: later.getTime(), created: true, restored: true });
  });
}
test('an existing project.json without a mark gets the mark and is otherwise untouched', (t) => {
  const p = mk(t);
  const body = JSON.stringify({ v: 1, slug: 'x', folders: ['-work-app'], memory: 'm' });
  writeFileSync(p.projectJson, body);
  assert.equal(loadProject(p, init()).restored, false);
  assert.deepEqual(readJsonFile(p.known).value, { v: 1 });
  assert.equal(readFileSync(p.projectJson, 'utf8'), body);
});
test('forgetBeforeOf returns the raw string, null when absent, null when the file is unreadable', (t) => {
  const p = mk(t);
  assert.equal(forgetBeforeOf(p), null);
  writeFileSync(p.projectJson, '{"forgetBefore":"2026-12-03T07:00:00.000Z"}');
  assert.equal(forgetBeforeOf(p), '2026-12-03T07:00:00.000Z');
  writeFileSync(p.projectJson, '{"v":1}');
  assert.equal(forgetBeforeOf(p), null);
  writeFileSync(p.projectJson, '{oops');
  assert.equal(forgetBeforeOf(p), null);
});
