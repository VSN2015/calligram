import { join, resolve as resolvePath } from 'node:path';
import { SMALLEST_MODEL } from './claude-run.mjs';
import { ensureDir } from './fsutil.mjs';
import { listProjects } from './diagnose.mjs';
import { projectPaths } from './paths.mjs';
import { readMemorySettings } from './memory-settings.mjs';
import { loadRemoved, isRemoved } from './removed.mjs';
import { noticePending } from './notice.mjs';
import { logEvent } from './log.mjs';
import { forgetBeforeOf } from './project.mjs';
import { loadSessionChunk } from './sessions.mjs';
import { planSummaries, pruneEnded, isDue, readEnded } from './summary-plan.mjs';
import { summaryPrompt, SUMMARY_SYSTEM_PROMPT } from './summary-prompt.mjs';
import { parseSummary, writeSummary, pruneSummaries, readSummary } from './summary.mjs';

export const TICK_MS = 60000;
export const SUMMARY_TIMEOUT_MS = 120000;
export const PAUSE_MS = 6 * 3600000;
export const BACKOFF_BASE_MS = 300000;
export const BACKOFF_MAX_MS = 6 * 3600000;
export const MAX_ATTEMPTS = 3;
export const MAX_PROJECTS_PER_TICK = 50;
export const PAUSE_CODES = ['spawn_failed', 'unsupported_claude', 'not_logged_in', 'model_unavailable', 'wrong_model'];

export const backoffMs = (n) => Math.min(BACKOFF_BASE_MS * 3 ** (n - 1), BACKOFF_MAX_MS);

// Logs carry slugs, counts and codes only: never titles, text, session ids or paths.
export function createSummarizer({ home, env, resolve, run, jobs, budget, now = () => new Date(), tz, timeoutMs = SUMMARY_TIMEOUT_MS }) {
  let closed = false;
  let paused = null; // { code, until }: machine-wide
  let rateStreak = 0;
  const failures = new Map(); // key -> { n, until }
  const live = new Set(); // job keys of this summarizer
  const skippedToday = new Set(); // slug:day already logged as budget-skipped

  const isPaused = () => {
    if (paused && now().getTime() >= paused.until) paused = null;
    return paused !== null;
  };
  const pause = (code, ms) => { paused = { code, until: now().getTime() + ms }; logEvent(home, 'summary_paused', { code }); };
  const fail = (slug, key, code) => {
    const n = (failures.get(key)?.n ?? 0) + 1;
    failures.set(key, { n, until: now().getTime() + backoffMs(n) });
    logEvent(home, 'summary_failed', { slug, code });
  };
  const onRunFailure = (slug, key, code) => {
    if (code === 'cancelled') return;
    if (PAUSE_CODES.includes(code)) { pause(code, PAUSE_MS); return; }
    if (code === 'rate_limited') { pause(code, Math.min(3600000 * 2 ** rateStreak, PAUSE_MS)); rateStreak++; return; }
    fail(slug, key, code);
  };
  // The headless model sees its cwd (<home>/run); keep that path out of what it writes.
  const homeDir = resolvePath(home);
  const scrubHome = (b) => {
    if (!b) return null;
    const title = b.title.split(homeDir).join('').trim();
    if (!title) return null;
    const keep = (a) => a.filter((x) => !x.includes(homeDir));
    return { ...b, title, done: keep(b.done), decisions: keep(b.decisions), open: keep(b.open), refs: keep(b.refs) };
  };
  // A throwing spend counts as "not called".
  const spendOne = (paths) => { try { if (!budget.canSpend(paths)) return false; budget.spend(paths); return true; } catch { return false; } };
  const wanted = (paths, session) => { const s = readMemorySettings(paths); return s.ok && s.mode === 'ai' && !s.excluded.has(session); };

  // The user excluded, switched off, removed text of this chunk or of its base summary, or wiped the project since the job started.
  const stale = (paths, session, chunk, forgot, previous) => {
    if (forgetBeforeOf(paths) !== forgot) return true;
    if ((readSummary(paths, session)?.upto ?? null) !== (previous?.upto ?? null)) return true; // the base summary was deleted or replaced: it may hold removed text
    const removed = loadRemoved(paths);
    return !wanted(paths, session) || !removed.ok || chunk.some((b) => isRemoved(removed, b));
  };

  async function summarise({ slug, paths, session, previous, afterUuid, key, command, forgot }, signal) {
    const t0 = Date.now();
    try {
      if (closed || signal.aborted || isPaused() || !wanted(paths, session)) return;
      if (forgetBeforeOf(paths) !== forgot) return; // wiped since the job was planned: `previous` may hold wiped text
      const removed = loadRemoved(paths);
      if (!removed.ok) return;
      const c = loadSessionChunk(paths, session, { afterUuid, removed });
      const due = c.chunkLastUuid && isDue({ hasSummary: !!previous, totalChars: c.totalChars, pendingChars: c.pendingChars, lastMs: Date.parse(c.last), endedMs: readEnded(paths, session), nowMs: now().getTime() });
      if (!due) return;
      const cwd = join(home, 'run');
      ensureDir(cwd);
      const prompt = summaryPrompt({ previous, blocks: c.chunk, tz });
      let body = null; let cost;
      for (let attempt = 0; attempt < 2 && !body; attempt++) {
        if (closed || isPaused() || stale(paths, session, c.chunk, forgot, previous)) return; // every send re-checks: the base summary may have been deleted since planning
        if (!spendOne(paths)) { if (attempt) break; return logEvent(home, 'summary_skipped', { slug, reason: 'budget' }); } // budget is spent only after the check
        if (!attempt) logEvent(home, 'summary_started', { slug });
        const r = await run({ command, prompt, system: SUMMARY_SYSTEM_PROMPT, model: SMALLEST_MODEL, timeoutMs, cwd, env, signal });
        if (signal.aborted) return;
        if (!r.ok) return onRunFailure(slug, key, r.code);
        rateStreak = 0;
        const p = parseSummary(typeof r.text === 'string' ? r.text : '');
        if (p.ok) { body = p.summary; cost = r.costUsd; }
      }
      body = scrubHome(body);
      if (!body) return fail(slug, key, 'bad_output');
      if (signal.aborted || stale(paths, session, c.chunk, forgot, previous)) return; // changed while the call ran: discard
      writeSummary(paths, { v: 1, session, from: previous?.from ?? c.first, to: c.chunk.at(-1).ts, upto: c.chunkLastUuid, ...body });
      failures.delete(key);
      logEvent(home, 'summary_done', { slug, ms: Date.now() - t0, chars: c.chunk.reduce((n, b) => n + b.text.length, 0), ...(typeof cost === 'number' ? { cost } : {}) });
    } catch {
      if (!signal.aborted) fail(slug, key, 'internal_error');
    }
  }

  function planProject(slug, command, nowDate) {
    const paths = projectPaths(home, slug);
    const settings = readMemorySettings(paths);
    if (!settings.ok) return 0;
    const forgot = forgetBeforeOf(paths);
    const removed = loadRemoved(paths);
    if (!removed.ok || noticePending(paths)) return 0;
    pruneEnded(paths, nowDate.getTime());
    const { due, keep } = planSummaries({ paths, settings, removed, now: nowDate, tz });
    if (keep.size) pruneSummaries(paths, keep); // an empty keep is more likely a failed read than an empty project
    if (due.length && !budget.canSpend(paths)) { // nothing to submit; the job-level check stays the last guard
      const k = `${slug}:${nowDate.toLocaleDateString('en-CA', { timeZone: tz })}`;
      if (!skippedToday.has(k)) { skippedToday.add(k); logEvent(home, 'summary_skipped', { slug, reason: 'budget' }); }
      return 0;
    }
    let n = 0;
    for (const d of due) {
      const jobKey = `memory:${slug}:${d.session}`;
      if (jobs.has(jobKey)) continue;
      if (!jobs.canAccept(true)) break;
      const c = loadSessionChunk(paths, d.session, { afterUuid: d.afterUuid, removed });
      // shortcut: the key (last uuid of the first pending chunk) never reopens when new text lands after a full 40,000-char chunk; the session falls back to its closing until the worker restarts — reopen on totalChars growth if this bites.
      const key = `${slug}:${d.session}:${c.chunkLastUuid}`; // changes when new text arrives
      const f = failures.get(key);
      if (f && (f.n >= MAX_ATTEMPTS || nowDate.getTime() < f.until)) continue;
      live.add(jobKey);
      const placed = jobs.submit(jobKey, (signal) => summarise({ slug, paths, session: d.session, previous: d.previous, afterUuid: d.afterUuid, key, command, forgot }, signal).finally(() => live.delete(jobKey)), { background: true });
      if (placed === 'started' || placed === 'queued') n++; else live.delete(jobKey);
    }
    return n;
  }

  return {
    async tick() {
      let submitted = 0;
      try {
        if (closed || isPaused()) return { submitted };
        const command = resolve();
        if (!command) return { submitted };
        const at = now();
        // shortcut: the first 50 projects by name every tick, no rotation; add one when anyone has more.
        for (const { slug } of listProjects(home).slice(0, MAX_PROJECTS_PER_TICK)) {
          try { submitted += planProject(slug, command, at); } catch { /* one broken project never stops the others */ }
        }
      } catch { /* tick never rejects */ }
      return { submitted };
    },
    async idle() {
      while ([...live].some((k) => jobs.has(k))) await new Promise((r) => setTimeout(r, 5));
      live.clear(); // jobs dropped by jobs.shutdown() never run their cleanup
    },
    status() {
      const p = isPaused() ? paused : null;
      return { available: resolve() !== null, paused: p?.code ?? null, pausedUntil: p ? new Date(p.until).toISOString() : null };
    },
    shutdown() { closed = true; },
  };
}
