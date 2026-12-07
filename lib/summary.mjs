import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { readJsonFile, writeJsonAtomic, ensureDir } from './fsutil.mjs';
import { forgetBeforeOf } from './project.mjs';

export const SUMMARY_LIMITS = { title: 100, item: 200, ref: 120, done: 6, decisions: 5, open: 5, refs: 8 };
export const SESSION_ID = /^[A-Za-z0-9._-]{1,128}$/;

const L = SUMMARY_LIMITS;
const ITEM_LIMITS = { done: L.item, decisions: L.item, open: L.item, refs: L.ref };
const clean = (s, max) => [...s.replace(/\p{Cf}/gu, '').replace(/\s+/gu, ' ').replace(/\p{Cc}/gu, '').trim()].slice(0, max).join('').trim();

// Returns the cleaned body or null; the one gate for model output and for records read back from disk.
function cleanBody(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o) || typeof o.title !== 'string') return null;
  const title = clean(o.title, L.title);
  if (!title) return null;
  const body = { title };
  for (const k of Object.keys(ITEM_LIMITS)) {
    const v = o[k] ?? [];
    if (!Array.isArray(v) || !v.every((x) => typeof x === 'string')) return null;
    body[k] = v.map((x) => clean(x, ITEM_LIMITS[k])).filter(Boolean).slice(0, L[k]);
  }
  return body;
}

export function parseSummary(text) {
  const a = text.indexOf('{'); const b = text.lastIndexOf('}');
  if (a < 0 || b < a) return { ok: false };
  let o;
  try { o = JSON.parse(text.slice(a, b + 1)); } catch { return { ok: false }; }
  const summary = cleanBody(o);
  return summary ? { ok: true, summary } : { ok: false };
}

const file = (paths, session) => join(paths.summaries, session + '.json');
const isoOk = (s) => typeof s === 'string' && /^\d{4}-\d\d-\d\dT/.test(s) && !Number.isNaN(Date.parse(s));

export function readSummary(paths, session) {
  if (typeof session !== 'string' || !SESSION_ID.test(session)) return null;
  const r = readJsonFile(file(paths, session));
  const o = r.ok ? r.value : null;
  if (!o || o.v !== 1 || o.session !== session || !isoOk(o.from) || !isoOk(o.to) || typeof o.upto !== 'string' || !o.upto) return null;
  const cut = paths.projectJson ? forgetBeforeOf(paths) : null;
  if (cut && Date.parse(o.from) <= Date.parse(cut)) return null; // older than a wipe: deletion is final, whatever left it behind
  const body = cleanBody(o);
  return body && { v: 1, session, from: o.from, to: o.to, upto: o.upto, ...body };
}

export function writeSummary(paths, s) {
  if (typeof s?.session !== 'string' || !SESSION_ID.test(s.session)) throw new Error('bad session id');
  ensureDir(paths.summaries);
  writeJsonAtomic(file(paths, s.session), s);
}

export const deleteSummary = (paths, session) => {
  if (typeof session === 'string' && SESSION_ID.test(session)) rmSync(file(paths, session), { force: true });
  rmSync(paths.reminder, { force: true }); // it may hold the first open item of the removed summary
};

const names = (paths) => { try { return readdirSync(paths.summaries); } catch { return []; } };

export const listSummaries = (paths) =>
  names(paths).filter((n) => n.endsWith('.json')).map((n) => readSummary(paths, n.slice(0, -5))).filter(Boolean)
    .sort((x, y) => Date.parse(y.to) - Date.parse(x.to));

export function pruneSummaries(paths, keep) {
  let n = 0;
  for (const name of names(paths)) {
    const id = name.endsWith('.json') ? name.slice(0, -5) : null;
    if (id && keep.has(id) && readSummary(paths, id)) continue;
    try { rmSync(join(paths.summaries, name), { force: true, recursive: true }); n++; } catch { /* left for the next prune */ }
  }
  return n;
}
