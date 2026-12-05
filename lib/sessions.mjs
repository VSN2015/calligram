import { dayFiles, readDay } from './corpus.mjs';
import { localDay } from './archive.mjs';
import { isRemoved } from './removed.mjs';

export const MEMORY_SESSIONS = 4;
export const INDEX_DAYS = 7;
export const MAX_SCAN_DAYS = 30;
export const CLOSING_MIN_CHARS = 200;

const dayShift = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export function closingOf(blocks) {
  const sentences = [];
  let prev;
  for (const b of blocks) {
    if (b.msg && b.msg === prev) sentences[sentences.length - 1].push(b.text);
    else sentences.push([b.text]);
    prev = b.msg;
  }
  for (let i = sentences.length - 1; i >= 0; i--) {
    const s = sentences[i].join('\n\n').trim();
    if (s.length >= CLOSING_MIN_CHARS) return s;
  }
  return null;
}

export function listRecentSessions(paths, { now, tz, limit = MEMORY_SESSIONS, removed, excluded, skip }) {
  try {
    const cutoff = dayShift(localDay(now, tz), -INDEX_DAYS);
    const sessions = new Map(); // session -> blocks, oldest first
    const days = dayFiles(paths).reverse();
    // only: the sessions to collect (undefined = any, until the scan stops)
    const merge = (day, only) => {
      const fresh = new Map();
      for (const b of readDay(paths, day)) {
        if (isRemoved(removed, b) || excluded.has(b.session) || b.session === skip || (only && !sessions.has(b.session))) continue;
        if (!fresh.has(b.session)) fresh.set(b.session, []);
        fresh.get(b.session).push(b);
      }
      for (const [s, bs] of fresh) sessions.set(s, [...bs, ...(sessions.get(s) ?? [])]); // earlier day goes in front
    };
    for (const [i, day] of days.slice(0, MAX_SCAN_DAYS).entries()) {
      merge(day);
      if (sessions.size >= limit || (sessions.size >= 1 && day < cutoff)) {
        if (i + 1 < days.length) merge(days[i + 1], true); // a closing may sit in the day before
        break;
      }
    }
    const list = [...sessions].map(([session, bs]) => {
      bs.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts)); // stable
      return { session, last: bs.at(-1).ts, closing: closingOf(bs) };
    }).sort((a, b) => Date.parse(b.last) - Date.parse(a.last));
    return list.filter((s, i) => i === 0 || localDay(s.last, tz) >= cutoff).slice(0, limit);
  } catch { return []; }
}

export const CHUNK_CHARS = 40000;

export function loadSessionChunk(paths, session, { afterUuid = null, removed, maxChars = CHUNK_CHARS }) {
  const blocks = [];
  for (const day of dayFiles(paths).slice(-MAX_SCAN_DAYS)) { // oldest day first, so the stable sort keeps file order on equal ts
    for (const b of readDay(paths, day)) if (b.session === session && !isRemoved(removed, b)) blocks.push(b);
  }
  blocks.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  const size = (bs) => bs.reduce((n, b) => n + b.text.length, 0);
  const at = afterUuid ? blocks.findIndex((b) => b.uuid === afterUuid) : -1;
  const rest = blocks.slice(at + 1);
  const chunk = [];
  let used = 0;
  for (const b of rest) {
    if (chunk.length && used + b.text.length > maxChars) break;
    chunk.push(b.text.length > maxChars ? { ...b, text: b.text.slice(0, maxChars) } : b);
    used += chunk.at(-1).text.length;
  }
  return {
    first: blocks[0]?.ts ?? null, last: blocks.at(-1)?.ts ?? null,
    totalChars: size(blocks), pendingChars: size(rest),
    chunk, chunkLastUuid: chunk.at(-1)?.uuid ?? null, more: chunk.length < rest.length,
  };
}
