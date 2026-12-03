import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { makeSandbox } from './helpers/sandbox.mjs';
import { mkRepo, mkBare, mkWorktree, mkSubmodule } from './helpers/gitfix.mjs';
import { parseGitdir, canonicalize, resolveProjectRoot, projectSlug } from '../lib/gitroot.mjs';

const T = (t) => { const sb = makeSandbox(); t.after(sb.cleanup); return sb; };
const dirs = (...p) => { const d = path.join(...p); mkdirSync(d, { recursive: true }); return d; };
const ok = (d) => ({ ok: true, root: canonicalize(d) });

test('parseGitdir reads POSIX, Windows (drive letters, backslashes, CRLF) and relative paths', () => {
  assert.equal(parseGitdir('gitdir: /home/u/app/.git/worktrees/feat\n'), '/home/u/app/.git/worktrees/feat');
  assert.equal(parseGitdir('gitdir: C:\\work\\app\\.git\\worktrees\\feat\r\n'), 'C:\\work\\app\\.git\\worktrees\\feat');
  assert.equal(parseGitdir('gitdir: C:/work/app/.git/worktrees/feat'), 'C:/work/app/.git/worktrees/feat');
  assert.equal(parseGitdir('gitdir:   ../.git/modules/sub  \n'), '../.git/modules/sub');
  assert.equal(parseGitdir('gitdir: /path with spaces/x\n'), '/path with spaces/x');
  for (const bad of ['', '\n', 'gitdir:', 'gitdir:   \n', 'nonsense', 'GITDIR: /x', '/x']) assert.equal(parseGitdir(bad), null, bad);
});
test('main checkout, subdirectory, linked worktree and a subdirectory of the worktree resolve to one root', (t) => {
  const sb = T(t); const repo = mkRepo(sb, 'app');
  const wt = mkWorktree(path.join(repo, '.git'), path.join(sb.root, 'work', 'app-feature'), 'feature');
  for (const d of [repo, dirs(repo, 'src', 'deep'), wt, dirs(wt, 'src')]) assert.deepEqual(resolveProjectRoot(d), ok(repo), d);
});
test('a folder outside any repo is its own project', (t) => {
  const sb = T(t);
  assert.deepEqual(resolveProjectRoot(sb.cwd), ok(sb.cwd));
});
test('a repo whose root is the home directory is treated as no repo, while a nested repo still wins', (t) => {
  const sb = T(t); const home = sb.userHome; mkdirSync(path.join(home, '.git'));
  const notes = dirs(home, 'notes', 'deep'); const proj = dirs(home, 'code', 'app'); mkdirSync(path.join(proj, '.git'));
  assert.deepEqual(resolveProjectRoot(notes, { userHome: home }), ok(notes));       // not merged into home
  assert.deepEqual(resolveProjectRoot(home, { userHome: home }), ok(home));
  assert.deepEqual(resolveProjectRoot(dirs(proj, 'src'), { userHome: home }), ok(proj));
  assert.deepEqual(resolveProjectRoot(notes), ok(home));                            // without the option the dotfiles repo is the root
  const wt = mkWorktree(path.join(home, '.git'), path.join(sb.root, 'work', 'dot-wt'), 'dot');
  assert.deepEqual(resolveProjectRoot(wt, { userHome: home }), ok(wt));             // a worktree of the home repo too
});
test('a submodule (relative gitdir, no commondir) is its own project, apart from its parent repo', (t) => {
  const sb = T(t); const sup = mkRepo(sb, 'super');
  const sm = mkSubmodule(sup, dirs(sup, 'libs', 'sub'), 'sub');
  assert.deepEqual(resolveProjectRoot(sm), ok(sm));
  assert.deepEqual(resolveProjectRoot(dirs(sm, 'src')), ok(sm));
  assert.deepEqual(resolveProjectRoot(sup), ok(sup));
});
test('a worktree of a bare repository resolves to the bare folder', (t) => {
  const sb = T(t); const bare = mkBare(sb, 'lib');
  const wt = mkWorktree(bare, path.join(sb.root, 'work', 'lib-wt'), 'wt');
  assert.deepEqual(resolveProjectRoot(wt), ok(bare));
});
test('a malformed .git entry fails closed', (t) => {
  const sb = T(t); let i = 0;
  for (const body of ['nonsense\n', 'gitdir:\n', '', 'gitdir: /nonexistent/x\n']) {
    const d = dirs(sb.root, 'work', `bad${i++}`); writeFileSync(path.join(d, '.git'), body);
    assert.deepEqual(resolveProjectRoot(d), { ok: false, code: 'bad_git_entry' }, body);
  }
  const repo = mkRepo(sb, 'app'); const common = path.join(repo, '.git');
  for (const commondir of ['', '../../nowhere']) {
    const wt = mkWorktree(common, path.join(sb.root, 'work', `wt-${i++}`), `w${i}`);
    writeFileSync(path.join(common, 'worktrees', `w${i}`, 'commondir'), commondir);
    assert.deepEqual(resolveProjectRoot(wt), { ok: false, code: 'bad_git_entry' }, commondir);
  }
});
test('a starting directory that no longer exists resolves through its nearest existing ancestor', (t) => {
  const sb = T(t); const repo = mkRepo(sb, 'app');
  assert.deepEqual(resolveProjectRoot(path.join(repo, 'src', 'gone', 'deep')), ok(repo));
  assert.deepEqual(resolveProjectRoot(path.join(sb.root, 'work', 'gone-wt')),
    { ok: true, root: path.join(canonicalize(path.join(sb.root, 'work')), 'gone-wt') });
});
test('a symlinked starting directory resolves like the real one', { skip: process.platform === 'win32' }, (t) => {
  const sb = T(t); const repo = mkRepo(sb, 'app'); const link = path.join(sb.root, 'link');
  symlinkSync(repo, link);
  assert.deepEqual(resolveProjectRoot(link), ok(repo));
});
test('projectSlug is base name plus 10 hex of SHA-256; same name, different path, different slug', () => {
  const hex = (s) => createHash('sha256').update(s).digest('hex').slice(0, 10);
  assert.equal(projectSlug('/a/app'), `app-${hex('/a/app')}`);
  assert.notEqual(projectSlug('/a/app'), projectSlug('/b/app'));
  assert.equal(projectSlug('/a/app'), projectSlug('/a/app'));
  assert.equal(projectSlug('/a/My App!'), `My_App_-${hex('/a/My App!')}`);
  assert.match(projectSlug('/'), /^project-[0-9a-f]{10}$/);
  assert.equal(projectSlug('/a/' + 'x'.repeat(100)).length, 64 + 11);
});
test('a .git file larger than 4096 bytes is bad_git_entry and is never read', (t) => {
  const sb = T(t); const d = dirs(sb.root, 'work', 'big');
  writeFileSync(path.join(d, '.git'), 'gitdir: ' + 'x'.repeat(5000));
  assert.deepEqual(resolveProjectRoot(d), { ok: false, code: 'bad_git_entry' });
});
test('a dangling .git symlink inside a real repo is bad_git_entry, not the outer repo', (t) => {
  const sb = T(t); const outer = mkRepo(sb, 'outer'); const inner = dirs(outer, 'inner');
  try { symlinkSync(path.join(sb.root, 'nowhere'), path.join(inner, '.git')); } catch { return t.skip('symlinks not allowed'); }
  assert.deepEqual(resolveProjectRoot(inner), { ok: false, code: 'bad_git_entry' });
});
test('a .git symlink to a real directory still marks a repository root', (t) => {
  const sb = T(t); const real = mkRepo(sb, 'real'); const d = dirs(sb.root, 'work', 'linked');
  try { symlinkSync(path.join(real, '.git'), path.join(d, '.git')); } catch { return t.skip('symlinks not allowed'); }
  assert.deepEqual(resolveProjectRoot(d), ok(d));
});
