import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, linkSync, rmSync } from 'node:fs';
import { tokenPath } from './paths.mjs';

const VALID = /^[0-9a-f]{64}$/;

export function readToken(home) {
  try {
    const text = readFileSync(tokenPath(home), 'utf8');
    return VALID.test(text) ? text : null;
  } catch { return null; }
}

// The file holds the raw hex only; linked from a temp file so a reader never sees a partial token and concurrent first runs agree.
export function ensureToken(home) {
  const existing = readToken(home);
  if (existing) return existing;
  const token = randomBytes(32).toString('hex');
  const file = tokenPath(home);
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, token, { mode: 0o600 });
    try { linkSync(tmp, file); } catch (e) {
      if (e?.code !== 'EEXIST') throw e;
      const won = readToken(home); // first writer wins; only a malformed file is replaced
      if (won) return won;
      renameSync(tmp, file);
    }
  } finally { rmSync(tmp, { force: true }); }
  return token;
}

export function tokenEquals(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a), y = Buffer.from(b); // compare byte lengths: equal char counts can differ in bytes
  return x.length > 0 && x.length === y.length && timingSafeEqual(x, y);
}
