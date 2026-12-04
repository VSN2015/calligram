import { readdirSync } from 'node:fs';
import path from 'node:path';
import { bindingPath, foldersDir, isSafeName } from './paths.mjs';
import { ensureDir, readJsonFile, writeJsonExclusive } from './fsutil.mjs';
import { readLinesFrom } from './jsonl-reader.mjs';
import { resolveProjectRoot, projectSlug } from './gitroot.mjs';

export function firstCwdOf(file, maxLines = 200) {
  try {
    let n = 0;
    for (const { line } of readLinesFrom(file)) {
      if (++n > maxLines) break;
      let rec;
      try { rec = JSON.parse(line); } catch { continue; }
      if (typeof rec?.cwd === 'string' && rec.cwd !== '') return rec.cwd;
    }
  } catch (e) { if (e?.code !== 'ENOENT') throw e; }
  return null;
}

function startDirOf({ transcriptDir, transcriptPath, hookCwd }) {
  let cwd = null;
  if (transcriptPath) cwd = firstCwdOf(transcriptPath);
  else {
    let names = [];
    try { names = readdirSync(transcriptDir).filter((n) => n.endsWith('.jsonl')).sort(); } catch (e) { if (e?.code !== 'ENOENT') throw e; }
    for (const n of names) if ((cwd = firstCwdOf(path.join(transcriptDir, n)))) break;
  }
  return cwd || (typeof hookCwd === 'string' && hookCwd !== '' ? hookCwd : null);
}

export function readBinding(home, folder) {
  const r = readJsonFile(bindingPath(home, folder));
  if (!r.ok) return r.code === 'ENOENT' ? null : { ok: false, reason: 'binding_unreadable' };
  const b = r.value;
  if (b?.v === 1 && b.folder === folder && typeof b.root === 'string' && b.root !== '' && isSafeName(b.slug)) {
    return { ok: true, slug: b.slug, root: b.root, startDir: typeof b.startDir === 'string' ? b.startDir : null, created: false };
  }
  return { ok: false, reason: 'binding_unreadable' };
}

export function resolveBinding(opts) {
  const { home, folder, userHome = null } = opts;
  for (let attempt = 0; attempt < 2; attempt++) {
    const existing = readBinding(home, folder);
    if (existing) return existing;
    let startDir;
    try { startDir = startDirOf(opts); } catch { return { ok: false, reason: 'io_error' }; }
    if (!startDir) return { ok: false, reason: 'no_start_dir' };
    const r = resolveProjectRoot(startDir, { userHome });
    if (!r.ok) return { ok: false, reason: r.code };
    const slug = projectSlug(r.root);
    try {
      ensureDir(foldersDir(home));
      if (writeJsonExclusive(bindingPath(home, folder), { v: 1, folder, startDir, root: r.root, slug })) {
        return { ok: true, slug, root: r.root, startDir, created: true };
      }
    } catch { return { ok: false, reason: 'io_error' }; }
  }
  return { ok: false, reason: 'binding_unreadable' };
}
