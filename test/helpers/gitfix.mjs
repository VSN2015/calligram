import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { projectSlug, canonicalize } from '../../lib/gitroot.mjs';

export function mkRepo(sb, name) {
  const repo = path.join(sb.root, 'work', name);
  mkdirSync(path.join(repo, '.git'), { recursive: true });
  writeFileSync(path.join(repo, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  return repo;
}

export function mkBare(sb, name) {
  const bare = path.join(sb.root, 'work', `${name}.git`);
  mkdirSync(bare, { recursive: true });
  writeFileSync(path.join(bare, 'HEAD'), 'ref: refs/heads/main\n');
  return bare;
}

export function mkWorktree(commonDir, wtPath, name) {
  const entry = path.join(commonDir, 'worktrees', name);
  mkdirSync(entry, { recursive: true });
  writeFileSync(path.join(entry, 'commondir'), '../..\n');
  writeFileSync(path.join(entry, 'gitdir'), path.join(wtPath, '.git') + '\n');
  mkdirSync(wtPath, { recursive: true });
  writeFileSync(path.join(wtPath, '.git'), `gitdir: ${entry}\n`);
  return wtPath;
}

export function mkSubmodule(superDir, subPath, name) {
  const modDir = path.join(superDir, '.git', 'modules', name);
  mkdirSync(modDir, { recursive: true });
  mkdirSync(subPath, { recursive: true });
  writeFileSync(path.join(subPath, '.git'), `gitdir: ${path.relative(subPath, modDir)}\n`);
  return subPath;
}

export const slugOf = (dir) => projectSlug(canonicalize(dir));
