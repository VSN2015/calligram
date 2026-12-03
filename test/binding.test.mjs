import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { makeSandbox, ts, asst, writeTranscript } from './helpers/sandbox.mjs';
import { mkRepo, mkWorktree, slugOf } from './helpers/gitfix.mjs';
import { canonicalize } from '../lib/gitroot.mjs';
import { bindingPath, foldersDir } from '../lib/paths.mjs';
import { firstCwdOf, resolveBinding } from '../lib/binding.mjs';

const T = (t) => { const sb = makeSandbox(); t.after(sb.cleanup); return sb; };
const args = (sb, folder, extra = {}) => ({ home: sb.home, folder, transcriptDir: path.join(sb.claude, 'projects', folder), ...extra });
const rec = (n, cwd) => asst({ uuid: `u${n}`, ts: ts(n), text: 't', cwd });

test('firstCwdOf returns the first cwd, skipping lines without one and unparsable lines', (t) => {
  const sb = T(t);
  const f = writeTranscript(sb, '-a', 's1', [{ type: 'mode' }, '{bad', rec(1, '/a/one'), rec(2, '/b/two')]);
  assert.equal(firstCwdOf(f), '/a/one');
});
test('firstCwdOf gives up after maxLines and returns null for a missing file', (t) => {
  const sb = T(t);
  const f = writeTranscript(sb, '-a', 's1', [...Array.from({ length: 250 }, () => ({ type: 'mode' })), rec(1, '/late')]);
  assert.equal(firstCwdOf(f), null);
  assert.equal(firstCwdOf(path.join(sb.root, 'nope.jsonl')), null);
});
test('the start directory is the first cwd in the session transcript, not the hook cwd', (t) => {
  const sb = T(t); const a = mkRepo(sb, 'a'), b = mkRepo(sb, 'b');
  const f = writeTranscript(sb, '-a', 's1', [{ type: 'mode' }, rec(1, a), rec(2, b)]);
  const r = resolveBinding(args(sb, '-a', { transcriptPath: f, hookCwd: b }));
  assert.deepEqual(r, { ok: true, slug: slugOf(a), root: canonicalize(a), startDir: a, created: true });
  assert.deepEqual(JSON.parse(readFileSync(bindingPath(sb.home, '-a'), 'utf8')),
    { v: 1, folder: '-a', startDir: a, root: canonicalize(a), slug: slugOf(a) });
});
test('the hook cwd is used only when the transcript has no cwd yet (new or missing file)', (t) => {
  const sb = T(t); const a = mkRepo(sb, 'a');
  const missing = path.join(sb.claude, 'projects', '-a', 's1.jsonl');
  assert.equal(resolveBinding(args(sb, '-a', { transcriptPath: missing, hookCwd: a })).slug, slugOf(a));
});
test('without a transcript path, sibling transcripts of the folder supply the start directory', (t) => {
  const sb = T(t); const a = mkRepo(sb, 'a');
  writeTranscript(sb, '-a', 's1', [{ type: 'mode' }, rec(1, a)]);
  assert.equal(resolveBinding(args(sb, '-a')).slug, slugOf(a));
});
test('a bound folder gives the same answer later, whatever the hook cwd or the repo has become', (t) => {
  const sb = T(t); const a = mkRepo(sb, 'a'), b = mkRepo(sb, 'b');
  const first = resolveBinding(args(sb, '-a', { hookCwd: a }));
  const again = resolveBinding(args(sb, '-a', { hookCwd: b }));
  assert.deepEqual(again, { ...first, created: false });
});
test('no start directory, or a malformed .git, fails closed and binds nothing', (t) => {
  const sb = T(t);
  assert.deepEqual(resolveBinding(args(sb, '-x')), { ok: false, reason: 'no_start_dir' });
  const bad = path.join(sb.root, 'work', 'bad'); mkdirSync(bad); writeFileSync(path.join(bad, '.git'), 'nonsense');
  assert.deepEqual(resolveBinding(args(sb, '-y', { hookCwd: bad })), { ok: false, reason: 'bad_git_entry' });
  assert.equal(existsSync(bindingPath(sb.home, '-x')) || existsSync(bindingPath(sb.home, '-y')), false);
});
test('a corrupt or invalid binding file fails closed instead of being replaced', (t) => {
  const sb = T(t); mkdirSync(foldersDir(sb.home), { recursive: true });
  for (const body of ['{nope', '{"v":1,"folder":"-a","root":"/r","slug":"../x"}', '{"v":1,"folder":"-other","root":"/r","slug":"r-0123456789"}']) {
    writeFileSync(bindingPath(sb.home, '-a'), body);
    assert.deepEqual(resolveBinding(args(sb, '-a', { hookCwd: sb.cwd })), { ok: false, reason: 'binding_unreadable' }, body);
    assert.equal(readFileSync(bindingPath(sb.home, '-a'), 'utf8'), body);
  }
});
test('a dotfiles repo at the user home does not absorb the folders under it', (t) => {
  const sb = T(t); const home = sb.userHome; mkdirSync(path.join(home, '.git'));
  const a = path.join(home, 'a'); mkdirSync(a);
  const r = resolveBinding({ ...args(sb, '-a', { hookCwd: a }), userHome: home });
  assert.deepEqual([r.slug, r.root], [slugOf(a), canonicalize(a)]);
});
test('the main checkout and a linked worktree bind to one project; two repos with one name bind to two', (t) => {
  const sb = T(t); const repo = mkRepo(sb, 'app');
  const wt = mkWorktree(path.join(repo, '.git'), path.join(sb.root, 'work', 'app-wt'), 'wt');
  const other = mkRepo(sb, 'x'); const twin = path.join(other, 'app'); mkdirSync(path.join(twin, '.git'), { recursive: true });
  const a = resolveBinding(args(sb, '-app', { hookCwd: repo })), b = resolveBinding(args(sb, '-app-wt', { hookCwd: wt })), c = resolveBinding(args(sb, '-x-app', { hookCwd: twin }));
  assert.equal(a.slug, b.slug); assert.equal(a.root, b.root);
  assert.notEqual(a.slug, c.slug);
  assert.match(c.slug, /^app-[0-9a-f]{10}$/);
});
test('a transcript that cannot be read fails closed instead of falling back to the hook cwd', (t) => {
  const sb = T(t); const b = mkRepo(sb, 'b');
  const dir = path.join(sb.claude, 'projects', '-a', 's1.jsonl'); mkdirSync(dir, { recursive: true });
  assert.deepEqual(resolveBinding(args(sb, '-a', { transcriptPath: dir, hookCwd: b })), { ok: false, reason: 'io_error' });
  assert.equal(existsSync(bindingPath(sb.home, '-a')), false);
});
