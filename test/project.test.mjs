import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { ensureDir, readJsonFile, writeJsonAtomic, writeJsonExclusive } from '../lib/fsutil.mjs';
import { loadProject } from '../lib/project.mjs';

const mk = (t, slug = 'app-0123456789') => { const sb = makeSandbox(); t.after(sb.cleanup); const p = projectPaths(sb.home, slug); ensureDir(p.dir); return p; };
const created = (p) => JSON.parse(readFileSync(p.projectJson, 'utf8'));
const init = (o = {}) => ({ slug: 'app-0123456789', root: '/work/app', folder: '-work-app', ...o });

test('creates project.json from the root and folder when missing, handling POSIX and Windows roots', (t) => {
  const p = mk(t);
  assert.deepEqual(loadProject(p, init()), { ok: true, forgetBeforeMs: null, created: true });
  assert.deepEqual(created(p), { v: 1, slug: 'app-0123456789', path: '/work/app', name: 'app', folders: ['-work-app'] });
  const w = mk(t, 'w'); loadProject(w, init({ slug: 'w', root: 'C:\\work\\win-app' }));
  assert.equal(created(w).name, 'win-app');
});
test('never rewrites an existing project.json that already lists the folder; returns forgetBefore in ms', (t) => {
  const p = mk(t);
  const body = JSON.stringify({ v: 1, slug: 'x', path: '/old', name: 'old', folders: ['-work-app'], forgetBefore: '2026-12-03T07:00:00.000Z' });
  writeFileSync(p.projectJson, body);
  assert.deepEqual(loadProject(p, init()), { ok: true, forgetBeforeMs: Date.parse('2026-12-03T07:00:00.000Z'), created: false });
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
