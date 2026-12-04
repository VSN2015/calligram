import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { writeProject } from './helpers/fakeproject.mjs';
import { listProjects, diagnoseProject } from '../lib/diagnose.mjs';
import { bindingPath, foldersDir } from '../lib/paths.mjs';

const sb0 = (t) => { const sb = makeSandbox(); t.after(() => sb.cleanup()); return sb; };

test('a healthy project has nothing blocked and no health yet', (t) => {
  const sb = sb0(t); writeProject(sb.home, 'a', { name: 'Alpha' });
  assert.deepEqual(diagnoseProject(sb.home, 'a', { userHome: sb.userHome }), { exists: true, name: 'Alpha', blocked: [], health: null });
});
test('a corrupt project.json, a bad forgetBefore and a corrupt removed.json are reported', (t) => {
  const sb = sb0(t);
  const p = writeProject(sb.home, 'a'); writeFileSync(p.projectJson, '{nope');
  assert.deepEqual(diagnoseProject(sb.home, 'a').blocked, ['project_unreadable']);
  assert.equal(diagnoseProject(sb.home, 'a').name, 'a');
  writeProject(sb.home, 'b', { forgetBefore: 'not a date' });
  assert.deepEqual(diagnoseProject(sb.home, 'b').blocked, ['bad_forget_before']);
  const c = writeProject(sb.home, 'c'); writeFileSync(c.removed, '{oops');
  assert.deepEqual(diagnoseProject(sb.home, 'c').blocked, ['removed_unreadable']);
});
test('a corrupt binding for a listed folder is reported; unlisted or unsafe folders are not', (t) => {
  const sb = sb0(t);
  writeProject(sb.home, 'a', { folders: ['-f1', '../evil'] });
  mkdirSync(foldersDir(sb.home), { recursive: true });
  writeFileSync(bindingPath(sb.home, '-f1'), '{nope');
  assert.deepEqual(diagnoseProject(sb.home, 'a').blocked, ['binding_unreadable']);
  writeProject(sb.home, 'b', { folders: ['-missing'] });
  assert.deepEqual(diagnoseProject(sb.home, 'b').blocked, []);
});
test('a .git file of 5000 bytes at the project path is bad_git_entry', (t) => {
  const sb = sb0(t);
  const dir = join(sb.root, 'proj'); mkdirSync(dir);
  writeFileSync(join(dir, '.git'), 'x'.repeat(5000));
  writeProject(sb.home, 'a', { path: dir });
  assert.deepEqual(diagnoseProject(sb.home, 'a', { userHome: sb.userHome }).blocked, ['bad_git_entry']);
});
test('degraded health is passed through; an unknown project does not exist; no project.json reports nothing', (t) => {
  const sb = sb0(t);
  const p = writeProject(sb.home, 'a');
  writeFileSync(p.health, JSON.stringify({ v: 1, status: 'degraded', reason: 'no_text', since: '2026-12-01T00:00:00.000Z' }));
  assert.deepEqual(diagnoseProject(sb.home, 'a').health, { status: 'degraded', reason: 'no_text', since: '2026-12-01T00:00:00.000Z' });
  assert.equal(diagnoseProject(sb.home, 'nope').exists, false);
  assert.equal(diagnoseProject(sb.home, '..').exists, false);
  mkdirSync(join(sb.home, 'projects', 'empty'), { recursive: true });
  assert.deepEqual(diagnoseProject(sb.home, 'empty'), { exists: true, name: 'empty', blocked: [], health: null });
});
test('listProjects skips unsafe names, keeps a project with a broken project.json by slug, sorts by name', (t) => {
  const sb = sb0(t);
  writeProject(sb.home, 'z', { name: 'Alpha' });
  const b = writeProject(sb.home, 'b'); writeFileSync(b.projectJson, '{nope');
  mkdirSync(join(sb.home, 'projects', 'bad name'), { recursive: true });
  assert.deepEqual(listProjects(sb.home), [{ slug: 'z', name: 'Alpha' }, { slug: 'b', name: 'b' }]);
  assert.deepEqual(listProjects(join(sb.root, 'nowhere')), []);
});
