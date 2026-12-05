import os from 'node:os';
import path from 'node:path';
import { readdirSync, statSync } from 'node:fs';
import { calligramHome, claudeConfigDir, projectPaths, transcriptDir, isSafeName, splitTranscriptPath } from './paths.mjs';
import { logEvent } from './log.mjs';
import { ensureDir, ensurePrivateRoot, readJsonFile } from './fsutil.mjs';
import { loadProject } from './project.mjs';
import { parseTranscriptLine } from './transcript.mjs';
import { readLinesFrom } from './jsonl-reader.mjs';
import { resolveBinding, firstCwdOf } from './binding.mjs';
import { canonicalize } from './gitroot.mjs';
import { createDedupe, appendRecords } from './archive.mjs';
import { withLock } from './lock.mjs';
import { loadCursors, saveCursors } from './cursors.mjs';
import { maskSecrets } from './mask.mjs';
import { loadRemoved, isRemoved } from './removed.mjs';
import { updateHealth } from './health.mjs';

const newStats = () => ({
  files: 0, linesRead: 0, repliesSeen: 0, written: 0, duplicates: 0, forgotten: 0, removed: 0, masked: 0, sidechain: 0,
  synthetic: 0, nonText: 0, empty: 0, ignored: 0, unknown: 0, unknownAssistant: 0, invalid: 0, partialTail: 0, foreignStart: 0, notTriggered: 0, beforeEnable: 0,
});

const sameDir = (a, b) => {
  if (a === b) return true;
  if (typeof b !== 'string') return false;
  try { return canonicalize(a) === canonicalize(b); } catch { return false; }
};

// Never rejects. Logs carry counts, the slug and error codes only.
export async function sweep(opts) {
  const now = opts.now ?? (() => new Date());
  const started = Date.now();
  let home, slug;
  try {
    let folder, dir, transcriptPath;
    if (opts.transcriptPath !== undefined) {
      const s = splitTranscriptPath(opts.transcriptPath);
      if (!s) return { ok: false, reason: 'bad_folder' };
      ({ folder, dir } = s); transcriptPath = opts.transcriptPath;
    } else {
      if (!isSafeName(opts.folder)) return { ok: false, reason: 'bad_folder' };
      folder = opts.folder;
      dir = transcriptDir(claudeConfigDir(opts.env, opts.homedir), folder);
    }
    const homedir = opts.homedir ?? os.homedir;
    const h = calligramHome(opts.env, homedir);
    if (!ensurePrivateRoot(h)) return { ok: false, reason: 'unsafe_home' };
    home = h;

    const b = resolveBinding({ home, folder, transcriptDir: dir, transcriptPath, hookCwd: opts.cwd, userHome: homedir() });
    if (!b.ok) { logEvent(home, 'sweep_failed', { reason: b.reason }, now()); return { ok: false, reason: b.reason }; }
    ({ slug } = b);
    const root = b.root;
    const paths = projectPaths(home, slug);
    for (const d of [home, paths.dir, paths.replies, paths.state]) ensureDir(d);

    const stats = newStats();
    const locked = await withLock(paths.lock, async () => {
      const project = loadProject(paths, { slug, root, folder, now: now() });
      if (!project.ok) return { ok: false, reason: project.reason === 'unreadable' ? 'project_unreadable' : project.reason };
      const removed = loadRemoved(paths);
      if (!removed.ok) return { ok: false, reason: 'removed_unreadable' };
      const { forgetBeforeMs } = project;

      let names = [];
      try {
        names = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith('.jsonl')).map((e) => e.name).sort();
      } catch (e) { if (e?.code !== 'ENOENT') throw e; }
      const cursors = loadCursors(paths);
      const dedupe = createDedupe(paths.replies);
      const fresh = [];
      const mine = {};
      // Off means off: after the first sweep only the file that fired the hook is read.
      const only = !project.created && transcriptPath ? path.basename(transcriptPath) : null;
      for (const name of names) {
        const file = path.join(dir, name);
        const key = `${folder}/${name}`;
        if (only !== null && name !== only) { stats.notTriggered++; if (key in cursors) mine[key] = cursors[key]; continue; }
        let size;
        try { size = statSync(file).size; } catch { continue; } // vanished: its cursor is dropped
        stats.files++;
        if (cursors[key]?.foreign === true) { mine[key] = { offset: 0, foreign: true }; continue; }
        let since = cursors[key]?.since;
        if (only === name) {
          const m = readJsonFile(path.join(paths.state, 'start', `${name}.json`));
          const markMs = m.ok && m.value?.v === 1 && typeof m.value.since === 'string' ? Date.parse(m.value.since) : NaN;
          if (!Number.isNaN(markMs) && !(Date.parse(since) >= markMs)) since = m.value.since; // the later of mark and cursor
          else if (since === undefined && !(key in cursors)) since = now().toISOString();
        }
        const keep = () => { if (key in cursors || since) mine[key] = { ...cursors[key], ...(since && { since }) }; };
        let startOk = cursors[key]?.startOk === true;
        if (!startOk) {
          let cwd;
          try { cwd = firstCwdOf(file); } catch (e) {
            logEvent(home, 'file_read_failed', { slug, code: e?.code ?? e?.name }, now());
            keep();
            continue;
          }
          if (cwd !== null) {
            if (sameDir(cwd, b.startDir)) startOk = true;
            else { stats.foreignStart++; mine[key] = { offset: 0, foreign: true }; continue; }
          }
        }
        const sinceMs = since === undefined ? NaN : Date.parse(since);
        const c = cursors[key]?.offset;
        let offset = Number.isInteger(c) && c >= 0 && c <= size ? c : 0;
        try {
          for (const { line, end, terminated } of readLinesFrom(file, offset)) {
            try {
              const r = parseTranscriptLine(line, name.slice(0, -'.jsonl'.length));
              stats.linesRead++;
              if (r.kind === 'invalid') {
                if (!terminated) { stats.partialTail++; break; }
                stats.invalid++;
              } else if (r.kind === 'skip') stats[r.reason]++;
              else if (r.kind === 'unknown') { stats.unknown++; if (r.assistant) stats.unknownAssistant++; }
              else {
                const reply = r.reply;
                stats.repliesSeen++;
                if (Date.parse(reply.ts) < sinceMs) stats.beforeEnable++;
                else if (forgetBeforeMs !== null && Date.parse(reply.ts) <= forgetBeforeMs) stats.forgotten++;
                else if (isRemoved(removed, reply)) stats.removed++;
                else if (dedupe.has(reply)) stats.duplicates++;
                else {
                  dedupe.add(reply);
                  const m = maskSecrets(reply.text);
                  if (m.count > 0) stats.masked++;
                  fresh.push({ ...reply, text: m.text });
                }
              }
            } catch (err) {
              if (typeof err?.code === 'string') throw err; // file-level failure: handled below
              stats.invalid++;
              logEvent(home, 'line_failed', { slug, code: err?.name }, now());
            }
            offset = end;
          }
          mine[key] = { offset, ...(startOk && { startOk: true }), ...(since && { since }) };
        } catch (e) {
          if (e?.code === 'ENOENT') continue;
          logEvent(home, 'file_read_failed', { slug, code: e?.code ?? e?.name }, now());
          keep(); // keep the old cursor
        }
      }
      stats.written = appendRecords(paths.replies, fresh, opts.tz);
      const next = Object.fromEntries(Object.entries(cursors).filter(([k]) => !k.startsWith(`${folder}/`)));
      saveCursors(paths, { ...next, ...mine }); // only after the append succeeded
      try {
        updateHealth(paths, {
          lines: stats.linesRead - stats.partialTail,
          recognised: stats.repliesSeen + stats.nonText + stats.empty + stats.sidechain + stats.synthetic,
          unknownAssistant: stats.unknownAssistant, replies: stats.repliesSeen,
        }, now());
      } catch (e) { logEvent(home, 'health_write_failed', { slug, code: e?.code ?? e?.name }, now()); }
      return { ok: true };
    }, opts.lock);

    if (!locked.acquired) { logEvent(home, 'lock_timeout', { slug }, now()); return { ok: false, reason: 'lock_timeout' }; }
    if (!locked.value.ok) { logEvent(home, 'sweep_failed', { slug, reason: locked.value.reason }, now()); return locked.value; }
    logEvent(home, 'sweep_done', { slug, ...stats, ms: Date.now() - started }, now());
    return { ok: true, slug, root, stats };
  } catch (err) {
    const code = err?.code ?? err?.name;
    if (home) logEvent(home, 'sweep_failed', { slug, code }, now());
    return { ok: false, reason: 'error', code };
  }
}
