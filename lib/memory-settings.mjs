import { readJsonFile, writeJsonAtomic, ensureDir } from './fsutil.mjs';
import { withLock } from './lock.mjs';
import { SESSION_ID, deleteSummary } from './summary.mjs';

export const MEMORY_MODES = ['ai', 'closing', 'off'];

export function readMemorySettings(paths) {
  const r = readJsonFile(paths.projectJson);
  const d = r.ok ? r.value : null;
  if (d === null || typeof d !== 'object' || Array.isArray(d)) return { ok: false };
  const mode = d.memory === undefined ? 'ai' : d.memory;
  if (!MEMORY_MODES.includes(mode)) return { ok: false };
  const ex = d.memoryExcluded === undefined ? [] : d.memoryExcluded;
  if (!Array.isArray(ex) || !ex.every((s) => typeof s === 'string')) return { ok: false };
  return { ok: true, mode, excluded: new Set(ex), reminders: d.reminders !== false };
}

export const MAX_EXCLUDED = 200;

// Writes one setting under the collector's lock, keeping every other project.json field.
export async function writeMemorySettings(paths, patch, { timeoutMs = 5000 } = {}) {
  const keys = patch && typeof patch === 'object' ? Object.keys(patch) : [];
  if (keys.length !== 1 || !['mode', 'exclude', 'include', 'reminders'].includes(keys[0])) return { ok: false, code: 'bad_request' };
  const [key] = keys;
  const value = patch[key];
  if (key === 'reminders' && typeof value !== 'boolean') return { ok: false, code: 'bad_request' };
  if (key === 'mode' && !MEMORY_MODES.includes(value)) return { ok: false, code: 'bad_mode' };
  if (key !== 'mode' && key !== 'reminders' && !(typeof value === 'string' && SESSION_ID.test(value))) return { ok: false, code: 'bad_session' };
  const load = () => {
    const f = readJsonFile(paths.projectJson);
    const d = f.ok ? f.value : null;
    return d === null || typeof d !== 'object' || Array.isArray(d) ? null : d;
  };
  if (!load()) return { ok: false, code: 'project_unreadable' }; // before the lock dir, so a refused write creates nothing
  ensureDir(paths.state);
  const r = await withLock(paths.lock, () => {
    const d = load();
    if (!d) return { ok: false, code: 'project_unreadable' };
    // Only an explicit mode write may repair an invalid mode; anything else must not turn it into 'ai'.
    if (key !== 'mode' && d.memory !== undefined && !MEMORY_MODES.includes(d.memory)) return { ok: false, code: 'project_unreadable' };
    const old = d.memoryExcluded ?? [];
    if (!Array.isArray(old) || !old.every((x) => typeof x === 'string')) return { ok: false, code: 'project_unreadable' };
    let mode = MEMORY_MODES.includes(d.memory) ? d.memory : 'ai';
    let excluded = old;
    if (key === 'mode') mode = value;
    else if (key === 'include') excluded = old.filter((x) => x !== value);
    else if (key === 'exclude' && !old.includes(value)) {
      if (old.length >= MAX_EXCLUDED) return { ok: false, code: 'too_many_excluded' };
      excluded = [...old, value];
    }
    writeJsonAtomic(paths.projectJson, { ...d, memory: mode, memoryExcluded: excluded, ...(key === 'reminders' && { reminders: value }) });
    if (key === 'exclude') deleteSummary(paths, value);
    return { ok: true, mode, excluded };
  }, { timeoutMs });
  return r.acquired ? r.value : { ok: false, code: 'busy' };
}
