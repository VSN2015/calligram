import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rangeDays } from './pictures.mjs';

export const MAX_CHARS = 10_000_000;
const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;

export const dayFiles = (paths) => {
  try { return readdirSync(paths.replies).map((n) => DAY_FILE.exec(n)).filter(Boolean).map((m) => m[1]).sort(); } catch { return []; }
};

// shortcut: reads a whole day file, upgrade to streaming if one day ever passes ~100 MB
export function readDay(paths, day) {
  let text;
  try { text = readFileSync(join(paths.replies, `${day}.jsonl`), 'utf8'); } catch { return []; }
  const out = [];
  for (const line of text.split('\n')) {
    let r;
    try { r = JSON.parse(line); } catch { continue; } // torn last line or junk
    if (r?.v !== 1 || typeof r.uuid !== 'string' || typeof r.text !== 'string' || typeof r.ts !== 'string') continue;
    if (typeof r.session !== 'string' || !r.session) continue;
    if (Number.isNaN(Date.parse(r.ts))) continue;
    out.push({ uuid: r.uuid, msg: typeof r.msg === 'string' ? r.msg : null, session: r.session, ts: r.ts, text: r.text });
  }
  return out;
}

function* records(paths, days) {
  for (const day of days) for (const block of readDay(paths, day)) yield { t: Date.parse(block.ts), block };
}

// opts.exclude(block) drops a block (the removed list) before it counts toward the cap.
export function loadCorpus(paths, range, { maxChars = MAX_CHARS, exclude } = {}) {
  const r = rangeDays(range);
  if (!r) return { ok: true, blocks: [], chars: 0 };
  const days = dayFiles(paths).filter((d) => r.from === null || (d >= r.from && d <= r.to));
  const found = [];
  let chars = 0;
  for (const rec of records(paths, days)) {
    if (exclude?.(rec.block)) continue;
    chars += rec.block.text.length;
    if (chars > maxChars) return { ok: false, reason: 'too_big', chars };
    found.push(rec);
  }
  found.sort((a, b) => a.t - b.t); // Array.sort is stable
  return { ok: true, blocks: found.map((f) => f.block), chars };
}

export function sessionMedian(paths, { exclude } = {}) {
  const per = new Map();
  for (const { block } of records(paths, dayFiles(paths))) if (!exclude?.(block)) per.set(block.session, (per.get(block.session) ?? 0) + block.text.length);
  if (per.size < 3) return null;
  const sorted = [...per.values()].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}
