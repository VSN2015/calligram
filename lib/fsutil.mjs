import { mkdirSync, readFileSync, writeFileSync, renameSync, linkSync, rmSync, statSync, chmodSync } from 'node:fs';

export const ensureDir = (dir) => { mkdirSync(dir, { recursive: true, mode: 0o700 }); };

// The data root must be ours: a directory owned by this user, never group- or world-accessible.
export function ensurePrivateRoot(home) {
  try {
    mkdirSync(home, { recursive: true, mode: 0o700 });
    if (typeof process.getuid !== 'function') return true;
    const st = statSync(home);
    if (!st.isDirectory() || st.uid !== process.getuid()) return false;
    if ((st.mode & 0o077) !== 0) chmodSync(home, 0o700);
    return true;
  } catch { return false; }
}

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
  } finally { try { rmSync(tmp, { force: true }); } catch { /* must not replace the write's outcome */ } }
}

export const writeJsonAtomic = (file, value) => { withTemp(file, value, (tmp) => renameSync(tmp, file)); };

export const writeJsonExclusive = (file, value) =>
  withTemp(file, value, (tmp) => {
    try { linkSync(tmp, file); return true; } catch (e) { if (e?.code === 'EEXIST') return false; throw e; }
  });

// Text twin of writeJsonAtomic: temp file in the same directory, then rename.
export function writeTextAtomic(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, text, { mode: 0o600 });
    renameSync(tmp, file);
  } finally { try { rmSync(tmp, { force: true }); } catch { /* must not replace the write's outcome */ } }
}
