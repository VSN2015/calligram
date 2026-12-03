import { statSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

export function parseGitdir(text) {
  const first = String(text).split('\n')[0].replace(/\r$/, '');
  if (!first.startsWith('gitdir:')) return null;
  return first.slice('gitdir:'.length).trim() || null;
}

export function canonicalize(p) {
  try {
    return realpathSync.native(p);
  } catch (e) {
    const parent = path.dirname(p);
    if (e.code !== 'ENOENT' || parent === p) throw e;
    return path.join(canonicalize(parent), path.basename(p));
  }
}

const notThere = (e) => e.code === 'ENOENT' || e.code === 'ENOTDIR';
const statOrNull = (p) => {
  try { return statSync(p); } catch (e) {
    if (notThere(e)) return null;
    throw e;
  }
};
const isDir = (p) => { try { return statSync(p).isDirectory(); } catch (e) { if (notThere(e)) return false; throw e; } };
const bad = { ok: false, code: 'bad_git_entry' };
const smallFile = (st) => st.isFile() && st.size <= 4096; // a hostile entry (FIFO, device, huge file) is never read

function findRoot(start) {
  for (let dir = start; ; dir = path.dirname(dir)) {
    const st = statOrNull(path.join(dir, '.git'));
    if (st?.isDirectory()) return { ok: true, root: dir };
    if (!st) {
      try { lstatSync(path.join(dir, '.git')); return bad; } catch (e) { if (!notThere(e)) throw e; } // dangling symlink
    }
    if (st) {
      if (!smallFile(st)) return bad;
      const g = parseGitdir(readFileSync(path.join(dir, '.git'), 'utf8'));
      if (g === null) return bad;
      const gitdir = path.resolve(dir, g);
      if (!isDir(gitdir)) return bad;
      const cd = statOrNull(path.join(gitdir, 'commondir'));
      if (!cd) return { ok: true, root: dir }; // submodule
      if (!smallFile(cd)) return bad;
      const rel = readFileSync(path.join(gitdir, 'commondir'), 'utf8').trim();
      if (!rel) return bad;
      const common = canonicalize(path.resolve(gitdir, rel));
      if (!isDir(common)) return bad;
      return { ok: true, root: path.basename(common) === '.git' ? path.dirname(common) : common };
    }
    if (path.dirname(dir) === dir) return { ok: true, root: start };
  }
}

export function resolveProjectRoot(startDir, opts = {}) {
  try {
    const start = canonicalize(startDir);
    const r = findRoot(start);
    if (r.ok && opts.userHome && r.root === canonicalize(opts.userHome)) return { ok: true, root: start };
    return r;
  } catch {
    return { ok: false, code: 'io_error' };
  }
}

export function projectSlug(root) {
  let base = path.basename(root).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 64);
  if (base === '' || base === '.' || base === '..') base = 'project';
  return `${base}-${createHash('sha256').update(root).digest('hex').slice(0, 10)}`;
}
