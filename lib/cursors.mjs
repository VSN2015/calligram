import { readJsonFile, writeJsonAtomic } from './fsutil.mjs';

// A missing, corrupt or foreign-version file means a full re-scan, which uuid dedupe makes safe.
export function loadCursors(paths) {
  const r = readJsonFile(paths.cursors);
  return r.ok && r.value?.v === 1 && r.value.files && typeof r.value.files === 'object' ? r.value.files : {};
}

export const saveCursors = (paths, cursors) => writeJsonAtomic(paths.cursors, { v: 1, files: cursors });
