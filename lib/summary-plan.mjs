import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { readJsonFile, writeJsonAtomic, ensureDir } from './fsutil.mjs';
import { listRecentSessions, loadSessionChunk } from './sessions.mjs';
import { readSummary, SESSION_ID } from './summary.mjs';

export const MIN_SESSION_CHARS = 1500;
export const RESUMMARIZE_GROWTH_CHARS = 3000;
export const QUIET_MS = 900000;
export const ENDED_SETTLE_MS = 30000;
export const ENDED_KEEP_MS = 3 * 86400000;

export function isDue({ hasSummary, totalChars, pendingChars, lastMs, endedMs, nowMs }) {
  if (totalChars < MIN_SESSION_CHARS || pendingChars < (hasSummary ? RESUMMARIZE_GROWTH_CHARS : MIN_SESSION_CHARS)) return false;
  return nowMs - lastMs >= QUIET_MS || (endedMs !== null && endedMs >= lastMs && nowMs - endedMs >= ENDED_SETTLE_MS);
}

const ok = (s) => typeof s === 'string' && SESSION_ID.test(s);
const markFile = (paths, session) => join(paths.ended, session + '.json');
const atOf = (file) => {
  const r = readJsonFile(file);
  const ms = r.ok && typeof r.value?.at === 'string' ? Date.parse(r.value.at) : NaN;
  return Number.isNaN(ms) ? null : ms;
};

export function writeEndedMark(paths, session, now) {
  if (!ok(session)) return false;
  try { ensureDir(paths.ended); writeJsonAtomic(markFile(paths, session), { v: 1, at: now.toISOString() }); return true; } catch { return false; }
}

export const readEnded = (paths, session) => (ok(session) ? atOf(markFile(paths, session)) : null);

export function pruneEnded(paths, nowMs) {
  let n = 0;
  let names = [];
  try { names = readdirSync(paths.ended); } catch { /* none yet */ }
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const at = atOf(join(paths.ended, name));
    if (at === null || nowMs - at > ENDED_KEEP_MS) { try { rmSync(join(paths.ended, name), { force: true }); n++; } catch { /* next time */ } }
  }
  return n;
}

export function planSummaries({ paths, settings, removed, now, tz }) {
  const list = listRecentSessions(paths, { now, tz, removed, excluded: settings.excluded });
  const keep = new Set(list.map((s) => s.session));
  if (settings.mode !== 'ai') return { due: [], keep };
  const due = [];
  for (const { session, last } of list) {
    if (!ok(session)) continue; // writeSummary would throw on it, and it would be due every tick
    const previous = readSummary(paths, session);
    const afterUuid = previous?.upto ?? null;
    const c = loadSessionChunk(paths, session, { afterUuid, removed, maxChars: 0 });
    if (isDue({ hasSummary: !!previous, totalChars: c.totalChars, pendingChars: c.pendingChars, lastMs: Date.parse(last), endedMs: readEnded(paths, session), nowMs: now.getTime() })) {
      due.push({ session, previous, afterUuid });
    }
  }
  return { due, keep };
}
