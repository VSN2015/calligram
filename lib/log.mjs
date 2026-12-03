import { mkdirSync, appendFileSync } from 'node:fs';
import path from 'node:path';
import { logsDir } from './paths.mjs';

const keep = (v) =>
  (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean' ||
  (typeof v === 'string' && v.length <= 80 && !/[\r\n]/.test(v));

// Counts, slugs and error codes only; anything else is dropped so reply text and paths cannot leak.
export function logEvent(home, event, fields = {}, now = new Date()) {
  try {
    const kept = Object.fromEntries(Object.entries(fields).filter(([, v]) => keep(v)));
    const dir = logsDir(home);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const line = JSON.stringify({ ts: now.toISOString(), event, ...kept }) + '\n';
    appendFileSync(path.join(dir, `collector-${now.toISOString().slice(0, 10)}.log`), line, { mode: 0o600 });
  } catch { /* logging must never break a hook */ }
}
