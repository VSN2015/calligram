import { rmSync } from 'node:fs';
import { readJsonFile, writeJsonAtomic, ensureDir } from './fsutil.mjs';
import { withLock } from './lock.mjs';

// Deletion is final: only the time of the wipe survives, written first so a failed removal is still safe.
export async function wipeProject(paths, { now = new Date(), timeoutMs = 5000 } = {}) {
  const load = () => {
    const f = readJsonFile(paths.projectJson);
    return f.ok && f.value && typeof f.value === 'object' && !Array.isArray(f.value) ? f.value : null;
  };
  if (!load()) return { ok: false, code: 'project_unreadable' }; // before the lock dir, so a refused wipe creates nothing
  try {
    ensureDir(paths.state);
    const r = await withLock(paths.lock, () => {
      const d = load();
      if (!d) return { ok: false, code: 'project_unreadable' };
      const forgetBefore = now.toISOString();
      try { writeJsonAtomic(paths.projectJson, { ...d, forgetBefore }); } catch { return { ok: false, code: 'write_failed' }; } // nothing deleted yet
      let failed = false;
      for (const x of [paths.replies, paths.pictures, paths.subjects, paths.summaries, paths.ended, paths.removed, paths.health, paths.reminder, paths.opened, paths.reminded]) {
        try { rmSync(x, { recursive: true, force: true }); } catch { failed = true; } // try every target
      }
      return failed ? { ok: false, code: 'delete_failed', forgetBefore } : { ok: true, forgetBefore };
    }, { timeoutMs });
    return r.acquired ? r.value : { ok: false, code: 'busy' };
  } catch { return { ok: false, code: 'write_failed' }; }
}
