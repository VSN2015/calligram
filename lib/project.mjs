import path from 'node:path';
import { readJsonFile, writeJsonAtomic, ensureDir } from './fsutil.mjs';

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

// The mark lives outside the project folder, so a folder deleted by hand is still recognised as a wipe.
function leaveMark(paths) {
  try { ensureDir(path.dirname(paths.known)); writeJsonAtomic(paths.known, { v: 1 }); } catch { /* the mark is best effort */ }
}

export function forgetBeforeOf(paths) {
  const r = readJsonFile(paths.projectJson);
  const v = r.ok && r.value && typeof r.value === 'object' ? r.value.forgetBefore : null;
  return typeof v === 'string' ? v : null;
}

// Fails closed: an unreadable file or an unusable forgetBefore means "archive nothing".
export function loadProject(paths, { slug, root, folder, now = new Date() }) {
  const r = readJsonFile(paths.projectJson);
  if (!r.ok && r.code === 'ENOENT') {
    const name = root.split(/[/\\]/).filter(Boolean).pop() || slug;
    const k = readJsonFile(paths.known);
    const restored = k.ok || k.code !== 'ENOENT'; // an unreadable mark still means "was known": never re-import
    const base = { v: 1, slug, path: root, name, folders: [folder] };
    writeJsonAtomic(paths.projectJson, restored ? { ...base, forgetBefore: now.toISOString() } : base);
    leaveMark(paths);
    return { ok: true, forgetBeforeMs: restored ? now.getTime() : null, created: true, restored };
  }
  const c = checkProjectJson(r);
  if (!c.ok) return c;
  if (!readJsonFile(paths.known).ok) leaveMark(paths);
  const p = r.value;
  if (!Array.isArray(p.folders) || !p.folders.includes(folder)) {
    const kept = Array.isArray(p.folders) ? p.folders.filter((f) => typeof f === 'string') : [];
    writeJsonAtomic(paths.projectJson, { ...p, folders: [...kept, folder] });
  }
  return { ok: true, forgetBeforeMs: c.forgetBeforeMs, created: false, restored: false };
}
