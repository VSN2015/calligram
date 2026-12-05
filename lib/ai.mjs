import { join } from 'node:path';
import { runClaude, findClaude, RUN_CODES, SMALLEST_MODEL } from './claude-run.mjs';
import { createJobs } from './jobs.mjs';
import { DRAW_TIMEOUT_MS, DRAW_SYSTEM_PROMPT, drawPrompt, svgFromOutput } from './draw.mjs';
import { cleanPhrase, rangeDays, STYLES, createDrawing, finishDrawing, failDrawing, restartDrawing, readPicture } from './pictures.mjs';
import { ensureDir } from './fsutil.mjs';
import { logEvent } from './log.mjs';
import os from 'node:os';

// 'cancelled' always becomes 'interrupted' on the record, so it is not a stored code.
export const AI_FAIL_CODES = [...RUN_CODES.filter((c) => c !== 'cancelled'), 'bad_output', 'interrupted'];

export function createAi({ home, env, homedir = os.homedir, resolve = () => findClaude(env, { homedir }), run = runClaude, timeoutMs = DRAW_TIMEOUT_MS, maxPending, jobs = createJobs({ maxPending }) }) {
  const live = new Map(); // key -> { slug, paths, id }: drawings queued or running
  const keyOf = (slug, id) => `draw:${slug}:${id}`;

  const fail = (slug, paths, id, code) => {
    try {
      const r = failDrawing(paths, id, code);
      logEvent(home, 'draw_failed', { slug, code: r ? code : 'superseded' });
    } catch { logEvent(home, 'draw_failed', { slug, code: 'claude_failed' }); }
  };

  function queue(slug, paths, record, command) {
    const { id } = record;
    const key = keyOf(slug, id);
    const phrase = record.subject.phrase;
    live.set(key, { slug, paths, id });
    const placed = jobs.submit(key, async (signal) => {
      const t0 = Date.now();
      try {
        logEvent(home, 'draw_started', { slug });
        const cwd = join(home, 'run');
        ensureDir(cwd);
        const r = await run({ command, prompt: drawPrompt(phrase), system: DRAW_SYSTEM_PROMPT, model: SMALLEST_MODEL, timeoutMs, cwd, env, signal });
        if (!r.ok) return fail(slug, paths, id, r.code === 'cancelled' ? 'interrupted' : r.code);
        const s = svgFromOutput(r.text);
        if (!s.ok) return fail(slug, paths, id, 'bad_output');
        const done = finishDrawing(paths, id, s.svg);
        if (!done) return logEvent(home, 'draw_failed', { slug, code: 'superseded' });
        logEvent(home, 'draw_done', { slug, ms: Date.now() - t0, bytes: Buffer.byteLength(s.svg), elements: s.elements, ...(typeof r.costUsd === 'number' ? { cost: r.costUsd } : {}) });
      } catch { fail(slug, paths, id, 'claude_failed'); } finally { live.delete(key); }
    });
    if (placed !== 'started' && placed !== 'queued') { live.delete(key); fail(slug, paths, id, 'claude_failed'); }
  }

  return {
    jobs, resolve, run,
    status() {
      const available = resolve() !== null;
      return { available, reason: available ? null : 'no_claude', busy: jobs.busy(), pending: jobs.lanes().normal, summaryPending: jobs.lanes().background, timeoutMs }; // the page words its wait from this, never its own number
    },
    startDrawing(slug, paths, input) {
      const phrase = cleanPhrase(input?.phrase);
      if (phrase === null) return { ok: false, code: 'bad_phrase' };
      if (!rangeDays(input.range)) return { ok: false, code: 'bad_range' };
      if (!STYLES.includes(input.style)) return { ok: false, code: 'bad_style' };
      const command = resolve();
      if (!command) return { ok: false, code: 'no_claude' };
      if (!jobs.canAccept()) return { ok: false, code: 'queue_full' };
      const record = createDrawing(paths, { range: input.range, style: input.style, phrase });
      queue(slug, paths, record, command);
      return { ok: true, record };
    },
    retryDrawing(slug, paths, id) {
      const rec = readPicture(paths, id);
      if (!rec) return { ok: false, code: 'not_found' };
      if (rec.subject.kind !== 'phrase') return { ok: false, code: 'not_a_drawing' };
      if (rec.subject.status !== 'failed') return { ok: false, code: 'not_failed' };
      const command = resolve();
      if (!command) return { ok: false, code: 'no_claude' };
      if (!jobs.canAccept()) return { ok: false, code: 'queue_full' };
      const record = restartDrawing(paths, id);
      if (!record) return { ok: false, code: 'not_failed' };
      queue(slug, paths, record, command);
      return { ok: true, record };
    },
    settle(slug, paths, record) {
      if (record.subject.kind !== 'phrase' || record.subject.status !== 'drawing' || jobs.has(keyOf(slug, record.id))) return record;
      return failDrawing(paths, record.id, 'interrupted') ?? record;
    },
    has: (slug, id) => jobs.has(keyOf(slug, id)),
    async shutdown() {
      await jobs.shutdown();
      // Whatever is still live was queued and dropped; its record must not stay 'drawing'.
      for (const [key, { slug, paths, id }] of [...live]) { live.delete(key); fail(slug, paths, id, 'interrupted'); }
    },
  };
}
