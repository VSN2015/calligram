import { isSafeName, projectPaths } from './paths.mjs';
import { readJsonFile } from './fsutil.mjs';
import { readPicture, attachUpload } from './pictures.mjs';
import { readBody, readImage, rangeAndStyle, sendJson, tooLarge } from './routes.mjs';

const STATUS = { bad_phrase: 400, bad_range: 400, bad_style: 400, not_a_drawing: 400, not_found: 404, not_failed: 409, queue_full: 429, no_claude: 503 };
const answer = (res, r) => (r.ok ? sendJson(res, 202, r.record) : sendJson(res, STATUS[r.code] ?? 500, { error: r.code }));

// AI drawing routes; returns true if it answered.
export async function drawRoutes(ctx, req, res, url, seg) {
  if (req.method === 'GET' && seg.length === 2 && seg[1] === 'ai') { sendJson(res, 200, ctx.ai.status()); return true; }
  if (req.method !== 'POST' || seg[1] !== 'projects') return false;
  const [, , slug, kind, id, sub] = seg;
  const drawings = seg.length === 4 && kind === 'drawings';
  const onPicture = seg.length === 6 && kind === 'pictures' && (sub === 'retry' || sub === 'subject');
  if (!drawings && !onPicture) return false;
  if (!isSafeName(slug)) { sendJson(res, 404, { error: 'not_found' }); return true; }
  const paths = projectPaths(ctx.home, slug);
  if (!readJsonFile(paths.projectJson).ok) { sendJson(res, 404, { error: 'not_found' }); return true; }

  if (drawings) {
    const body = await readBody(req, 4096);
    if (body === null) { tooLarge(req, res); return true; }
    let phrase;
    try { phrase = JSON.parse(body.toString('utf8')).phrase; } catch { /* not JSON */ }
    if (typeof phrase !== 'string') { sendJson(res, 400, { error: 'bad_phrase' }); return true; }
    const v = rangeAndStyle(url.searchParams);
    if (v.error) { sendJson(res, 400, { error: v.error }); return true; }
    answer(res, ctx.ai.startDrawing(slug, paths, { phrase, range: v.range, style: v.style }));
    return true;
  }

  const found = readPicture(paths, id);
  const record = found && ctx.ai.settle(slug, paths, found); // a stale 'drawing' reads as failed, so it can be retried or replaced
  if (!record) sendJson(res, 404, { error: 'not_found' });
  else if (record.subject.kind !== 'phrase') sendJson(res, 400, { error: 'not_a_drawing' });
  else if (sub === 'retry') answer(res, ctx.ai.retryDrawing(slug, paths, id));
  else if (record.subject.status !== 'failed') sendJson(res, 409, { error: 'not_failed' });
  else {
    const image = await readImage(req, res);
    if (!image) return true;
    const next = attachUpload(paths, id, image);
    if (next) sendJson(res, 200, next); else sendJson(res, 409, { error: 'not_failed' });
  }
  return true;
}
