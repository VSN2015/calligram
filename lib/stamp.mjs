import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { dayFiles } from './corpus.mjs';

// An opaque fingerprint of the day files (name, size, mtime): it changes when a reply is added or removed and reveals nothing else.
export function replyStamp(paths) {
  const parts = dayFiles(paths).map((d) => {
    try { const s = statSync(join(paths.replies, `${d}.jsonl`)); return `${d}:${s.size}:${s.mtimeMs}`; } catch { return `${d}:gone`; }
  });
  return createHash('sha1').update(parts.join('\n')).digest('hex').slice(0, 12);
}
