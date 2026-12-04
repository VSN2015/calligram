import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { tokenPath } from './paths.mjs';

const VALID = /^[0-9a-f]{64}$/;

export function readToken(home) {
  try {
    const text = readFileSync(tokenPath(home), 'utf8');
    return VALID.test(text) ? text : null;
  } catch { return null; }
}

// The file holds the raw hex only; written via a temp file so a reader never sees a partial token.
export function ensureToken(home) {
  const existing = readToken(home);
  if (existing) return existing;
  const token = randomBytes(32).toString('hex');
  const file = tokenPath(home);
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, token, { mode: 0o600 });
    renameSync(tmp, file);
  } finally { rmSync(tmp, { force: true }); }
  return token;
}

export function tokenEquals(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a === '' || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
