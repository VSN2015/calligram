import { readJsonFile } from './fsutil.mjs';

export const MEMORY_MODES = ['ai', 'closing', 'off'];

export function readMemorySettings(paths) {
  const r = readJsonFile(paths.projectJson);
  const d = r.ok ? r.value : null;
  if (d === null || typeof d !== 'object' || Array.isArray(d)) return { ok: false };
  const mode = d.memory === undefined ? 'ai' : d.memory;
  if (!MEMORY_MODES.includes(mode)) return { ok: false };
  const ex = d.memoryExcluded === undefined ? [] : d.memoryExcluded;
  if (!Array.isArray(ex) || !ex.every((s) => typeof s === 'string')) return { ok: false };
  return { ok: true, mode, excluded: new Set(ex) };
}
