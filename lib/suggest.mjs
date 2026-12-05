import { readMemorySettings } from './memory-settings.mjs';
import { loadRemoved } from './removed.mjs';
import { listRecentSessions, loadSessionChunk } from './sessions.mjs';
import { MIN_SESSION_CHARS } from './summary-plan.mjs';
import { readSummary } from './summary.mjs';

export const MAX_STEPS = 3;

// Open items of the newest session long enough to be summarised; never falls back to an older one (it may be done).
export function nextSteps(paths, { now, tz }) {
  try {
    const s = readMemorySettings(paths);
    const removed = loadRemoved(paths);
    if (!s.ok || s.mode !== 'ai' || !removed.ok) return [];
    const list = listRecentSessions(paths, { now, tz, removed, excluded: s.excluded });
    const long = list.find(({ session }) => loadSessionChunk(paths, session, { removed, maxChars: 0 }).totalChars >= MIN_SESSION_CHARS);
    return (long && readSummary(paths, long.session)?.open.slice(0, MAX_STEPS)) || [];
  } catch { return []; }
}
