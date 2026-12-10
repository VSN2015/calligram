import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { calligramHome, projectPaths, splitTranscriptPath } from './paths.mjs';
import { logEvent } from './log.mjs';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { ensureDir, ensurePrivateRoot, writeJsonAtomic } from './fsutil.mjs';
import { resolveBinding } from './binding.mjs';
import { localDay } from './archive.mjs';
import { HEALTH_WARNING, healthWarningDue, markHealthWarned } from './health.mjs';
import { spawnDetachedWorker, workerLooksAlive } from './worker.mjs';
import { pluginVersion } from './version.mjs';
import { sessionStartContext, MEMORY_SOURCES } from './memory.mjs';
import { writeEndedMark } from './summary-plan.mjs';
import { reminderLine } from './reminder.mjs';
import { noticeMessage, noticePending, markNoticeShown } from './notice.mjs';

export const HOOK_EVENTS = ['session-start', 'stop', 'session-end'];

const SWEEP = fileURLToPath(new URL('../scripts/sweep.mjs', import.meta.url));

// The sweep gets the project through --cwd; its own cwd is the user's home folder, so it pins neither the project nor ~/.calligram.
export function spawnDetachedSweep({ transcriptPath, cwd, env, homedir = os.homedir, spawnFn = spawn }) {
  const child = spawnFn(process.execPath, [SWEEP, transcriptPath, ...(cwd ? ['--cwd', cwd] : [])],
    { detached: true, stdio: 'ignore', windowsHide: true, env, cwd: homedir() });
  child.on('error', (e) => logEvent(calligramHome(env, homedir), 'hook_spawn_failed', { code: e?.code }));
  child.unref();
}

export function readStdin(stream, timeoutMs) {
  return new Promise((resolve) => {
    const chunks = [];
    let timer;
    const done = () => { clearTimeout(timer); resolve(Buffer.concat(chunks.map((c) => (typeof c === 'string' ? Buffer.from(c, 'utf8') : c))).toString('utf8')); };
    timer = setTimeout(done, timeoutMs);
    stream.on('data', (c) => chunks.push(c));
    stream.on('end', done);
    stream.on('error', done);
  });
}

export function handleHook({ event, stdinText, env, homedir, now = () => new Date(), tz, spawnSweep = spawnDetachedSweep, spawnWorker = spawnDetachedWorker, workerAlive = workerLooksAlive, memory = sessionStartContext }) {
  const none = { stdout: '' };
  if (env.CALLIGRAM_HEADLESS) return none; // our own headless Claude runs: touch nothing
  let home;
  try {
    const h = calligramHome(env, homedir ?? os.homedir);
    if (!ensurePrivateRoot(h)) return none;
    home = h;
    let input = null;
    try { input = JSON.parse(stdinText); } catch { /* bad input below */ }
    const split = input && typeof input === 'object' && !Array.isArray(input) ? splitTranscriptPath(input.transcript_path) : null;
    if (!split) { logEvent(home, 'hook_bad_input', { hook: event }); return none; }
    const cwd = typeof input.cwd === 'string' ? input.cwd : null;
    const b = resolveBinding({ home, folder: split.folder, transcriptDir: split.dir, transcriptPath: input.transcript_path, hookCwd: cwd, userHome: (homedir ?? os.homedir)() });
    if (!b.ok) { logEvent(home, 'hook_bind_failed', { hook: event, reason: b.reason }); return none; }
    const paths = projectPaths(home, b.slug);
    ensureDir(paths.state);
    // Durable "plugin was on from here" mark, independent of the sweep; compact is not a new start; clear is only when it opened a new transcript file.
    if (event === 'session-start' && ([undefined, 'startup', 'resume'].includes(input.source) || (input.source === 'clear' && !existsSync(input.transcript_path)))) {
      try {
        ensureDir(paths.start);
        writeJsonAtomic(path.join(paths.start, `${path.basename(input.transcript_path)}.json`), { v: 1, since: now().toISOString() });
      } catch (e) { logEvent(home, 'start_mark_failed', { hook: event, slug: b.slug, code: e?.code }); }
    }
    try { spawnSweep({ transcriptPath: input.transcript_path, cwd, env, homedir }); } catch (e) {
      logEvent(home, 'hook_spawn_failed', { hook: event, slug: b.slug, code: e?.code });
    }
    if (event === 'session-start' && !env.CALLIGRAM_NO_WORKER) {
      try { if (!workerAlive(home, pluginVersion())) spawnWorker({ env, homedir }); } catch (e) {
        logEvent(home, 'worker_spawn_failed', { hook: event, slug: b.slug, code: e?.code });
      }
    }
    if (event === 'session-end') {
      if (!writeEndedMark(paths, split.session, now())) logEvent(home, 'ended_mark_failed', { hook: event, slug: b.slug });
      return none;
    }
    let systemMessage;
    if (noticePending(paths) && markNoticeShown(paths, now())) systemMessage = noticeMessage(paths);
    else {
      const day = localDay(now().toISOString(), tz);
      if (healthWarningDue(paths, day) && markHealthWarned(paths, day, now())) systemMessage = HEALTH_WARNING;
    }
    if (!systemMessage) systemMessage = reminderLine({ paths, event, source: input.source, now: now(), tz }) ?? undefined;
    let ctx = null;
    if (event === 'session-start' && MEMORY_SOURCES.includes(input.source)) {
      try { ctx = memory({ paths, now: now(), tz, skip: split.session }); } catch (e) { logEvent(home, 'memory_failed', { hook: event, slug: b.slug, code: e?.code ?? e?.name }); }
    }
    const out = {};
    if (systemMessage) out.systemMessage = systemMessage;
    if (ctx) out.hookSpecificOutput = { hookEventName: 'SessionStart', additionalContext: ctx };
    return Object.keys(out).length ? { stdout: JSON.stringify(out) } : none;
  } catch (e) {
    if (home) logEvent(home, 'hook_failed', { hook: event, code: e?.code });
    return none;
  }
}
