import { isSafeName, projectPaths } from './paths.mjs';
import { listSummaries } from './summary.mjs';
import { readMemorySettings, writeMemorySettings, MAX_EXCLUDED } from './memory-settings.mjs';
import { listRecentSessions } from './sessions.mjs';
import { loadRemoved } from './removed.mjs';
import { readSummary } from './summary.mjs';
import { readBody, sendJson, tooLarge } from './routes.mjs';
import { readJsonFile } from './fsutil.mjs';
import { nextSteps } from './suggest.mjs';

const STATUS = { bad_request: 400, bad_mode: 400, bad_session: 400, project_unreadable: 409, too_many_excluded: 409, busy: 503 };

function state(ctx, paths) {
  const s = readMemorySettings(paths);
  if (!s.ok) return null;
  const { paused, pausedUntil, available } = ctx.summarizer.status(paths);
  const summaries = listSummaries(paths).filter((x) => !s.excluded.has(x.session)).map(({ session, title, from, to }) => ({ session, title, from, to }));
  // the sessions the start-of-session block would use
  const removed = loadRemoved(paths);
  const sessions = s.mode === 'off' || !removed.ok ? [] : listRecentSessions(paths, { now: new Date(ctx.now()), tz: ctx.tz, removed, excluded: s.excluded })
    .map(({ session, last }) => ({ session, last, title: s.mode === 'ai' ? readSummary(paths, session)?.title ?? null : null }));
  return { mode: s.mode, excluded: [...s.excluded], summaries, calls: ctx.budget.usage(paths), paused, pausedUntil, available, claudeMem: ctx.claudeMem(), maxExcluded: MAX_EXCLUDED, sessions };
}

// GET/POST /api/projects/:slug/memory and GET /api/projects/:slug/next-steps; returns true if it answered.
export async function memoryRoutes(ctx, req, res, url, seg) {
  const steps = seg[3] === 'next-steps';
  if (seg.length !== 4 || seg[1] !== 'projects' || (seg[3] !== 'memory' && !steps) || (req.method !== 'GET' && req.method !== 'POST')) return false;
  const slug = seg[2];
  const paths = isSafeName(slug) ? projectPaths(ctx.home, slug) : null;
  if (!paths || readJsonFile(paths.projectJson).code === 'ENOENT') { sendJson(res, 404, { error: 'not_found' }); return true; }
  if (steps) {
    if (req.method !== 'GET') { sendJson(res, 404, { error: 'not_found' }); return true; }
    sendJson(res, 200, { items: nextSteps(paths, { now: new Date(ctx.now()), tz: ctx.tz }) });
    return true;
  }
  if (req.method === 'POST') {
    const body = await readBody(req, 1024);
    if (body === null) { tooLarge(req, res); return true; }
    let patch = null;
    try { patch = JSON.parse(body.toString('utf8')); } catch { /* not JSON */ }
    const r = await writeMemorySettings(paths, patch);
    if (!r.ok) { sendJson(res, STATUS[r.code] ?? 500, { error: r.code }); return true; }
  }
  const out = state(ctx, paths);
  if (out) sendJson(res, 200, out); else sendJson(res, 409, { error: 'project_unreadable' });
  return true;
}
