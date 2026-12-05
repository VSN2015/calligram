import { wrapNotes, neutralize } from './notes.mjs';
import { readMemorySettings } from './memory-settings.mjs';
import { listRecentSessions } from './sessions.mjs';
import { loadRemoved } from './removed.mjs';
import { formatStamp } from './recall.mjs';

export const BLOCK_BUDGET_CHARS = 6000;
export const FULL_CLOSING_CHARS = 1500;
export const INDEX_CLOSING_CHARS = 200;
export const MEMORY_SOURCES = [undefined, 'startup', 'clear'];

const FOOTER = 'For details of any earlier work, use the calligram:recall skill (the /calligram:recall command) to search and read the saved replies.';

// Keeps the end of the text, cut at a space, with a leading ellipsis; never longer than max.
function keepEnd(s, max) {
  if (s.length <= max) return s;
  const cut = s.slice(-Math.max(max - 1, 0));
  const sp = cut.search(/\s/);
  return `…${sp >= 0 ? cut.slice(sp + 1) : cut}`;
}

const indexLine = (s, tz) => {
  const flat = s.closing.replace(/\s+/g, ' ').trim();
  const text = flat.length > INDEX_CLOSING_CHARS ? `${flat.slice(0, INDEX_CLOSING_CHARS)}…` : flat;
  return `- ${formatStamp(s.last, tz)} (session ${s.session.slice(0, 8)}): ${text}`;
};

export function buildMemoryBody({ sessions, tz, budget }) {
  // Neutralize first: it only lengthens text, so measuring afterwards is honest.
  const list = sessions.filter((s) => s.closing);
  if (list.length === 0) return null;
  // The latest closing is cut before neutralizing so a huge one costs little; only its tail is ever shown.
  const [latest, ...rest] = list.map((s, i) => ({ ...s, closing: neutralize(i === 0 ? keepEnd(s.closing, FULL_CLOSING_CHARS * 2) : s.closing) }));
  const header = `Latest session, ${formatStamp(latest.last, tz)} (session ${latest.session.slice(0, 8)}), closing reply:`;
  const lines = rest.map((s) => indexLine(s, tz));
  const compose = (n, full) => [header, full, ...(n ? ['', 'Earlier sessions:', ...lines.slice(0, n)] : []), '', FOOTER].join('\n');
  let full = keepEnd(latest.closing, FULL_CLOSING_CHARS);
  for (let n = lines.length; n >= 0; n--) {
    const body = compose(n, full);
    if (body.length <= budget) return body;
    if (n === 0) full = keepEnd(full, Math.max(full.length - (body.length - budget), 0));
  }
  return compose(0, full);
}

// Unexpected errors are left to the caller (the hook logs them); listRecentSessions has its own guard.
export function sessionStartContext({ paths, now, tz, skip }) {
  const s = readMemorySettings(paths);
  if (!s.ok || s.mode === 'off') return null;
  const removed = loadRemoved(paths);
  if (!removed.ok) return null;
  const sessions = listRecentSessions(paths, { now, tz, removed, excluded: s.excluded, skip });
  const body = buildMemoryBody({ sessions, tz, budget: BLOCK_BUDGET_CHARS - wrapNotes('memory', '').length });
  return body === null ? null : wrapNotes('memory', body);
}
