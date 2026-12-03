import { mkdirSync, readFileSync, writeFileSync, renameSync, linkSync, rmSync } from 'node:fs';

export const ensureDir = (dir) => { mkdirSync(dir, { recursive: true, mode: 0o700 }); };

export function readJsonFile(file) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch (e) { return { ok: false, code: e?.code || 'EIO' }; }
  try { return { ok: true, value: JSON.parse(text) }; } catch { return { ok: false, code: 'PARSE' }; }
}

// The temp file is written in full first, so `file` is never visible half-written.
function withTemp(file, value, publish) {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 });
    return publish(tmp);
  } finally { rmSync(tmp, { force: true }); }
}

export const writeJsonAtomic = (file, value) => { withTemp(file, value, (tmp) => renameSync(tmp, file)); };

export const writeJsonExclusive = (file, value) =>
  withTemp(file, value, (tmp) => {
    try { linkSync(tmp, file); return true; } catch (e) { if (e?.code === 'EEXIST') return false; throw e; }
  });
