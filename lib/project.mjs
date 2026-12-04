import { readJsonFile, writeJsonAtomic } from './fsutil.mjs';

// Pure part of loadProject, shared with the read-only diagnosis in diagnose.mjs.
export function checkProjectJson(r) {
  const p = r.value;
  if (!r.ok || p === null || typeof p !== 'object' || Array.isArray(p)) return { ok: false, reason: 'unreadable' };
  let forgetBeforeMs = null;
  if (p.forgetBefore !== undefined && p.forgetBefore !== null) {
    forgetBeforeMs = typeof p.forgetBefore === 'string' ? Date.parse(p.forgetBefore) : NaN;
    if (Number.isNaN(forgetBeforeMs)) return { ok: false, reason: 'bad_forget_before' };
  }
  return { ok: true, forgetBeforeMs };
}

// Fails closed: an unreadable file or an unusable forgetBefore means "archive nothing".
export function loadProject(paths, { slug, root, folder }) {
  const r = readJsonFile(paths.projectJson);
  if (!r.ok && r.code === 'ENOENT') {
    const name = root.split(/[/\\]/).filter(Boolean).pop() || slug;
    writeJsonAtomic(paths.projectJson, { v: 1, slug, path: root, name, folders: [folder] });
    return { ok: true, forgetBeforeMs: null, created: true };
  }
  const c = checkProjectJson(r);
  if (!c.ok) return c;
  const p = r.value;
  if (!Array.isArray(p.folders) || !p.folders.includes(folder)) {
    const kept = Array.isArray(p.folders) ? p.folders.filter((f) => typeof f === 'string') : [];
    writeJsonAtomic(paths.projectJson, { ...p, folders: [...kept, folder] });
  }
  return { ok: true, forgetBeforeMs: c.forgetBeforeMs, created: false };
}
