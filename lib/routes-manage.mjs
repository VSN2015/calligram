import { isSafeName, projectPaths } from './paths.mjs';
import { readJsonFile } from './fsutil.mjs';
import { diagnoseProject } from './diagnose.mjs';
import { deletePicture } from './pictures.mjs';
import { wipeProject } from './wipe.mjs';
import { readBody, sendJson, tooLarge } from './routes.mjs';

const STATUS = { busy: 503, project_unreadable: 409, delete_failed: 500, write_failed: 500 };

// POST /api/projects/:slug/pictures/:id/delete and /api/projects/:slug/wipe; returns true if it answered.
export async function manageRoutes(ctx, req, res, url, seg) {
  const isDelete = seg.length === 6 && seg[3] === 'pictures' && seg[5] === 'delete';
  const isWipe = seg.length === 4 && seg[3] === 'wipe';
  if (req.method !== 'POST' || seg[1] !== 'projects' || !(isDelete || isWipe)) return false;
  const slug = seg[2];
  const paths = isSafeName(slug) ? projectPaths(ctx.home, slug) : null;
  if (!paths || readJsonFile(paths.projectJson).code === 'ENOENT') { sendJson(res, 404, { error: 'not_found' }); return true; }
  if (isDelete) {
    if (ctx.ai.has(slug, seg[4])) sendJson(res, 409, { error: 'drawing_in_progress' });
    else if (deletePicture(paths, seg[4])) sendJson(res, 200, { ok: true });
    else sendJson(res, 404, { error: 'not_found' });
    return true;
  }
  const body = await readBody(req, 1024);
  if (body === null) { tooLarge(req, res); return true; }
  let confirm;
  try { confirm = JSON.parse(body.toString('utf8'))?.confirm; } catch { /* not JSON */ }
  if (typeof confirm !== 'string') { sendJson(res, 400, { error: 'bad_request' }); return true; }
  if (confirm !== diagnoseProject(ctx.home, slug).name) { sendJson(res, 400, { error: 'confirm_mismatch' }); return true; }
  const r = await wipeProject(paths);
  if (r.ok) sendJson(res, 200, { ok: true }); else sendJson(res, STATUS[r.code] ?? 500, { error: r.code });
  return true;
}
