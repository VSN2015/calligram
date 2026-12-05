import { dayFiles, readDay } from './corpus.mjs';
import { isRemoved } from './removed.mjs';
import { rangeDays } from './pictures.mjs';
import { foldText } from '../web/js/fold.js';

export const SEARCH_DEFAULT_LIMIT = 20;
export const SEARCH_MAX_LIMIT = 50;
export const EXCERPT_CONTEXT = 80;
export const MAX_QUERY_CHARS = 200;
export const READ_MAX_CONTEXT = 3;
export const READ_MAX_CHARS = 20000;

// shortcut: a uuid outside [A-Za-z0-9_-] gets an id that readReply refuses; Claude Code always uses plain lowercase uuids, upgrade if that changes
const ID = /^(\d{4}-\d{2}-\d{2}):([A-Za-z0-9_-]{6,64})$/;
const validDay = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && rangeDays({ kind: 'day', anchor: d }) !== null;
const byTs = (blocks) => blocks.map((b) => ({ b, t: Date.parse(b.ts) })).sort((x, y) => x.t - y.t).map((x) => x.b);
const collapse = (s) => s.replace(/\s+/g, ' ').trim();

// Folds code point by code point; srcStart/srcEnd map each folded UTF-16 unit back to its code point in `text`.
function foldMap(text) {
  let folded = '';
  const srcStart = [], srcEnd = [];
  for (let i = 0; i < text.length;) {
    const cp = String.fromCodePoint(text.codePointAt(i));
    const piece = foldText(cp);
    for (let k = 0; k < piece.length; k++) { srcStart.push(i); srcEnd.push(i + cp.length); }
    folded += piece;
    i += cp.length;
  }
  return { folded, srcStart, srcEnd };
}

function excerpt(text, s, e) {
  let a = Math.max(0, s - EXCERPT_CONTEXT), b = Math.min(text.length, e + EXCERPT_CONTEXT);
  if (a > 0 && /[\uDC00-\uDFFF]/.test(text[a])) a++;
  if (b < text.length && /[\uD800-\uDBFF]/.test(text[b - 1])) b--;
  return (a > 0 ? '…' : '') + text.slice(a, b) + (b < text.length ? '…' : '');
}

function idFor(day, uuid, blocks) {
  let n = Math.min(8, uuid.length);
  while (n < uuid.length && blocks.some((o) => o.uuid !== uuid && o.uuid.startsWith(uuid.slice(0, n)))) n++;
  return `${day}:${uuid.slice(0, n)}`;
}

export function searchReplies(paths, { query, from, to, limit, removed, tz } = {}) {
  if (typeof query !== 'string' || query.length > MAX_QUERY_CHARS) return { ok: false, code: 'bad_query' };
  const q = foldText(query).replace(/\s+/g, ' ').trim();
  if (!q) return { ok: false, code: 'bad_query' };
  if ((from !== undefined && !validDay(from)) || (to !== undefined && !validDay(to)) || (from !== undefined && to !== undefined && from > to)) return { ok: false, code: 'bad_range' };
  if (limit === undefined) limit = SEARCH_DEFAULT_LIMIT;
  else if (!Number.isInteger(limit) || limit < 1 || limit > SEARCH_MAX_LIMIT) return { ok: false, code: 'bad_limit' };
  const days = dayFiles(paths).filter((d) => (from === undefined || d >= from) && (to === undefined || d <= to)).reverse();
  const hits = [];
  for (const day of days) {
    const blocks = readDay(paths, day);
    for (const b of byTs(blocks).reverse()) {
      if (isRemoved(removed, b)) continue;
      const text = collapse(b.text);
      const { folded, srcStart, srcEnd } = foldMap(text);
      const a = folded.indexOf(q);
      if (a < 0) continue;
      if (hits.length >= limit) return { ok: true, hits, truncated: true };
      hits.push({ id: idFor(day, b.uuid, blocks), day, ts: b.ts, session: b.session, excerpt: excerpt(text, srcStart[a], srcEnd[a + q.length - 1]) });
    }
  }
  return { ok: true, hits, truncated: false };
}

export function readReply(paths, { id, around = 0, offset = 0, removed } = {}) {
  const m = typeof id === 'string' ? ID.exec(id) : null;
  if (!m || !validDay(m[1])) return { ok: false, code: 'bad_id' };
  if (!Number.isInteger(around) || around < 0 || around > READ_MAX_CONTEXT) return { ok: false, code: 'bad_around' };
  if (!Number.isInteger(offset) || offset < 0) return { ok: false, code: 'bad_offset' };
  const [, day, prefix] = m;
  if (!dayFiles(paths).includes(day)) return { ok: false, code: 'not_found' };
  const live = byTs(readDay(paths, day)).filter((b) => !isRemoved(removed, b));
  const found = live.filter((b) => b.uuid.startsWith(prefix));
  if (found.length === 0) return { ok: false, code: 'not_found' };
  if (found.length > 1) return { ok: false, code: 'ambiguous' };
  const same = live.filter((b) => b.session === found[0].session);
  const i = same.indexOf(found[0]);
  const block = (b, focus) => {
    const start = focus ? offset : 0;
    const text = b.text.slice(start, start + READ_MAX_CHARS);
    return { id: idFor(day, b.uuid, live), day, ts: b.ts, session: b.session, text, focus, rest: Math.max(0, b.text.length - start - text.length) };
  };
  return { ok: true, offset, blocks: same.slice(Math.max(0, i - around), i + around + 1).map((b) => block(b, b === found[0])) };
}

export function formatStamp(ts, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

export function formatSearch(r, tz) {
  if (r.hits.length === 0) return 'No matches. The search is by keyword, ignoring case and accents: try other words or widen --from/--to.';
  const lines = [`${r.hits.length} match(es), newest first.`];
  for (const h of r.hits) lines.push(`${formatStamp(h.ts, tz)} | session ${h.session.slice(0, 8)} | id ${h.id} | ${h.excerpt}`);
  if (r.truncated) lines.push('More matches exist: narrow with --from/--to or more specific words.');
  return lines.join('\n');
}

export function formatRead(r, tz) {
  const out = [];
  for (const b of r.blocks) {
    out.push(`--- ${formatStamp(b.ts, tz)} | session ${b.session.slice(0, 8)} | id ${b.id}${b.focus ? '' : ' | neighbour'}`, b.text);
    if (b.focus && b.rest > 0) out.push(`[${b.rest} more characters: continue with --offset ${r.offset + READ_MAX_CHARS}]`);
  }
  return out.join('\n');
}
