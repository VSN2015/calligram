import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isSafeName, projectPaths } from './paths.mjs';
import { readJsonFile } from './fsutil.mjs';
import { MAX_UPLOAD_BYTES, sniffImage, stripImageMetadata } from './images.mjs';
import { MAX_CHARS, loadCorpus, sessionMedian } from './corpus.mjs';
import { diagnoseProject, listProjects } from './diagnose.mjs';
import { isRemoved, loadRemoved } from './removed.mjs';
import { localDay } from './archive.mjs';
import { MAX_EXPORT_CHARS, buildExportHtml } from './export-html.mjs';
import { exportName } from '../web/js/export.js';
import { replyStamp } from './stamp.mjs';
import { projectOverview } from './overview.mjs';
import { drawRoutes } from './routes-draw.mjs';
import { memoryRoutes } from './routes-memory.mjs';
import { manageRoutes } from './routes-manage.mjs';
import { DEFAULT_STYLE, isOngoing, STYLES, createPicture, listPictures, rangeDays, readPicture } from './pictures.mjs';

export const sendJson = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
};

const MIME = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

// Counts bytes as chunks arrive; returns null once the cap is passed, without holding the rest.
export function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    req.on('data', (c) => {
      n += c.length;
      if (n > max) { chunks.length = 0; req.removeAllListeners('data'); req.resume(); resolve(null); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// The text of a picture as { status, body }; shared by /data and the HTML export.
export function loadPictureData(ctx, paths, slug, picture) {
  const removed = loadRemoved(paths);
  if (!removed.ok) return { status: 503, body: { error: 'removed_unreadable' } }; // fail closed: never show text the user removed
  const exclude = (b) => isRemoved(removed, b);
  const corpus = loadCorpus(paths, picture.range, { maxChars: ctx.maxChars ?? MAX_CHARS, exclude });
  if (!corpus.ok) return { status: 413, body: { error: 'too_big', chars: corpus.chars } };
  const ongoing = isOngoing(picture.range, localDay(new Date().toISOString(), ctx.tz));
  const name = diagnoseProject(ctx.home, slug).name;
  return { status: 200, body: { v: 1, project: { slug, name }, picture, ongoing, sessionMedian: ongoing ? sessionMedian(paths, { exclude }) : null, chars: corpus.chars, blocks: corpus.blocks } };
}

const dataRoute = (ctx, res, paths, slug, picture) => { const r = loadPictureData(ctx, paths, slug, picture); sendJson(res, r.status, r.body); };

async function exportRoute(ctx, res, paths, slug, record) {
  if (record.subject.kind === 'phrase' && record.subject.status !== 'ready') return sendJson(res, 409, { error: 'not_ready' });
  const r = loadPictureData(ctx, paths, slug, record);
  if (r.status !== 200) return sendJson(res, r.status, r.body);
  if (r.body.chars > MAX_EXPORT_CHARS) return sendJson(res, 413, { error: 'too_big_to_export', chars: r.body.chars });
  let bytes;
  try { bytes = await readFile(join(paths.dir, record.subject.file)); } catch { return sendJson(res, 404, { error: 'not_found' }); }
  const ext = record.subject.file.split('.').pop();
  if (ext !== 'svg') { bytes = stripImageMetadata(bytes); if (!bytes) return sendJson(res, 422, { error: 'image_unreadable' }); } // the file leaves the machine: no hidden EXIF/GPS/comments, and never unstripped bytes
  const pj = readJsonFile(paths.projectJson); // the slug fingerprints the project path, so never fall back to it as a name
  const name = pj.ok && typeof pj.value?.name === 'string' ? pj.value.name : '';
  const html = buildExportHtml({ webDir: ctx.webDir, version: ctx.version, exportedAt: new Date(), data: { ...r.body, project: { name } }, subject: { ext, bytes } });
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-disposition': `attachment; filename="${exportName(record.range, 'html')}"`, 'x-content-type-options': 'nosniff' });
  res.end(html);
}

// Validates ?range, ?anchor and ?style as POST /pictures does; { error } when refused.
export function rangeAndStyle(q) {
  const kind = q.get('range');
  const range = kind === 'all' ? { kind } : { kind, anchor: q.get('anchor') };
  if (!rangeDays(range)) return { error: 'bad_range' };
  const style = q.get('style') ?? DEFAULT_STYLE;
  return STYLES.includes(style) ? { range, style } : { error: 'bad_style' };
}

// 413 that also drops the connection, so the rest of an oversized body is never read.
export function tooLarge(req, res) {
  res.writeHead(413, { 'content-type': 'application/json; charset=utf-8', connection: 'close' });
  res.end(JSON.stringify({ error: 'too_large' }), () => req.socket.destroy());
}

// Reads an uploaded image under the size cap; answers 413/400/415 itself and returns null, else { ext, bytes }.
export async function readImage(req, res) {
  const body = await readBody(req, MAX_UPLOAD_BYTES);
  if (body === null) { tooLarge(req, res); return null; }
  if (body.length === 0) { sendJson(res, 400, { error: 'empty' }); return null; }
  const image = sniffImage(body);
  if (!image) { sendJson(res, 415, { error: 'unsupported_type' }); return null; }
  return { ext: image.ext, bytes: body };
}

async function pictureRoutes(ctx, req, res, url, seg) {
  const [, , slugRaw, , idRaw, sub] = seg;
  if (!isSafeName(slugRaw) || (idRaw !== undefined && !/^[A-Za-z0-9._-]+$/.test(idRaw))) return sendJson(res, 404, { error: 'not_found' });
  const paths = projectPaths(ctx.home, slugRaw);
  if (!readJsonFile(paths.projectJson).ok) return sendJson(res, 404, { error: 'not_found' });

  if (idRaw === undefined) {
    if (req.method === 'GET') {
      const today = localDay(new Date().toISOString(), ctx.tz);
      return sendJson(res, 200, listPictures(paths).map((r) => { const s = ctx.ai.settle(slugRaw, paths, r); return { ...s, ongoing: isOngoing(s.range, today) }; }));
    }
    if (req.method !== 'POST') return sendJson(res, 404, { error: 'not_found' });
    const v = rangeAndStyle(url.searchParams);
    if (v.error) return sendJson(res, 400, { error: v.error });
    const image = await readImage(req, res);
    if (!image) return;
    return sendJson(res, 201, createPicture(paths, { range: v.range, style: v.style, image }));
  }

  if (req.method !== 'GET') return sendJson(res, 404, { error: 'not_found' });
  const found = readPicture(paths, idRaw);
  const record = found && ctx.ai.settle(slugRaw, paths, found);
  if (!record || (sub !== undefined && sub !== 'subject' && sub !== 'data' && sub !== 'export.html') || seg.length > 6) return sendJson(res, 404, { error: 'not_found' });
  if (sub === undefined) return sendJson(res, 200, record);
  if (sub === 'data') return dataRoute(ctx, res, paths, slugRaw, record);
  if (sub === 'export.html') return exportRoute(ctx, res, paths, slugRaw, record);
  if (record.subject.kind === 'phrase' && record.subject.status !== 'ready') return sendJson(res, 404, { error: 'not_ready' });
  let data;
  try { data = await readFile(join(paths.dir, record.subject.file)); } catch { return sendJson(res, 404, { error: 'not_found' }); }
  const ext = record.subject.file.split('.').pop();
  res.writeHead(200, { 'content-type': MIME[ext], 'x-content-type-options': 'nosniff', ...(ext === 'svg' ? { 'content-security-policy': "default-src 'none'; sandbox" } : {}) });
  res.end(data);
}

// Handles /api/*; returns true if it answered. Later tasks add routes here.
export async function route(ctx, req, res, url) {
  if (!url.pathname.startsWith('/api/')) return false;
  if (req.method === 'GET' && url.pathname === '/api/ping') {
    const n = url.searchParams.get('n'); // challenge: prove we hold the token without ever sending it
    sendJson(res, 200, { ok: true, version: ctx.version, pid: process.pid, ...(n === null ? {} : { mac: ctx.mac(n) }) });
    return true;
  }
  let seg = null;
  try { seg = url.pathname.split('/').slice(1).map(decodeURIComponent); } catch { /* bad escape */ }
  if (seg && await drawRoutes(ctx, req, res, url, seg)) return true;
  if (seg && await memoryRoutes(ctx, req, res, url, seg)) return true;
  if (seg && await manageRoutes(ctx, req, res, url, seg)) return true;
  if (seg && req.method === 'GET' && seg.length === 2 && seg[1] === 'projects') sendJson(res, 200, listProjects(ctx.home));
  else if (seg && req.method === 'GET' && seg.length === 4 && seg[1] === 'projects' && seg[3] === 'status') {
    const d = isSafeName(seg[2]) ? diagnoseProject(ctx.home, seg[2], { userHome: ctx.userHome }) : { exists: false };
    if (!d.exists) sendJson(res, 404, { error: 'not_found' });
    else sendJson(res, 200, { name: d.name, health: d.health, blocked: d.blocked });
  } else if (seg && req.method === 'GET' && seg.length === 4 && seg[1] === 'projects' && seg[3] === 'stamp') {
    if (!isSafeName(seg[2]) || !readJsonFile(projectPaths(ctx.home, seg[2]).projectJson).ok) return sendJson(res, 404, { error: 'not_found' }), true;
    sendJson(res, 200, { stamp: replyStamp(projectPaths(ctx.home, seg[2])) });
  } else if (seg && req.method === 'GET' && seg.length === 4 && seg[1] === 'projects' && seg[3] === 'overview') {
    if (!isSafeName(seg[2]) || !readJsonFile(projectPaths(ctx.home, seg[2]).projectJson).ok) return sendJson(res, 404, { error: 'not_found' }), true;
    const paths = projectPaths(ctx.home, seg[2]);
    const removed = loadRemoved(paths);
    if (!removed.ok) sendJson(res, 503, { error: 'removed_unreadable' });
    else sendJson(res, 200, projectOverview(paths, { removed }));
  } else if (seg && seg[1] === 'projects' && seg[3] === 'pictures') await pictureRoutes(ctx, req, res, url, seg);
  else sendJson(res, 404, { error: 'not_found' });
  return true;
}
