import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isSafeName, projectPaths } from './paths.mjs';
import { readJsonFile } from './fsutil.mjs';
import { MAX_UPLOAD_BYTES, sniffImage } from './images.mjs';
import { MAX_CHARS, loadCorpus, sessionMedian } from './corpus.mjs';
import { diagnoseProject, listProjects } from './diagnose.mjs';
import { isRemoved, loadRemoved } from './removed.mjs';
import { localDay } from './archive.mjs';
import { DEFAULT_STYLE, isOngoing, STYLES, createPicture, listPictures, rangeDays, readPicture } from './pictures.mjs';

export const sendJson = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
};

const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

// Counts bytes as chunks arrive; returns null once the cap is passed, without holding the rest.
function readBody(req, max) {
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

function dataRoute(ctx, res, paths, slug, picture) {
  const removed = loadRemoved(paths);
  if (!removed.ok) return sendJson(res, 503, { error: 'removed_unreadable' }); // fail closed: never show text the user removed
  const exclude = (b) => isRemoved(removed, b);
  const corpus = loadCorpus(paths, picture.range, { maxChars: ctx.maxChars ?? MAX_CHARS, exclude });
  if (!corpus.ok) return sendJson(res, 413, { error: 'too_big', chars: corpus.chars });
  const ongoing = isOngoing(picture.range, localDay(new Date().toISOString(), ctx.tz));
  const name = diagnoseProject(ctx.home, slug).name;
  sendJson(res, 200, { v: 1, project: { slug, name }, picture, ongoing, sessionMedian: ongoing ? sessionMedian(paths, { exclude }) : null, chars: corpus.chars, blocks: corpus.blocks });
}

async function pictureRoutes(ctx, req, res, url, seg) {
  const [, , slugRaw, , idRaw, sub] = seg;
  if (!isSafeName(slugRaw) || (idRaw !== undefined && !/^[A-Za-z0-9._-]+$/.test(idRaw))) return sendJson(res, 404, { error: 'not_found' });
  const paths = projectPaths(ctx.home, slugRaw);
  if (!readJsonFile(paths.projectJson).ok) return sendJson(res, 404, { error: 'not_found' });

  if (idRaw === undefined) {
    if (req.method === 'GET') return sendJson(res, 200, listPictures(paths));
    if (req.method !== 'POST') return sendJson(res, 404, { error: 'not_found' });
    const q = url.searchParams;
    const kind = q.get('range');
    const range = kind === 'all' ? { kind } : { kind, anchor: q.get('anchor') };
    if (!rangeDays(range)) return sendJson(res, 400, { error: 'bad_range' });
    const style = q.get('style') ?? DEFAULT_STYLE;
    if (!STYLES.includes(style)) return sendJson(res, 400, { error: 'bad_style' });
    const body = await readBody(req, MAX_UPLOAD_BYTES);
    if (body === null) {
      res.writeHead(413, { 'content-type': 'application/json; charset=utf-8', connection: 'close' });
      return res.end(JSON.stringify({ error: 'too_large' }), () => req.socket.destroy());
    }
    if (body.length === 0) return sendJson(res, 400, { error: 'empty' });
    const image = sniffImage(body);
    if (!image) return sendJson(res, 415, { error: 'unsupported_type' });
    return sendJson(res, 201, createPicture(paths, { range, style, image: { ext: image.ext, bytes: body } }));
  }

  if (req.method !== 'GET') return sendJson(res, 404, { error: 'not_found' });
  const record = readPicture(paths, idRaw);
  if (!record || (sub !== undefined && sub !== 'subject' && sub !== 'data') || seg.length > 6) return sendJson(res, 404, { error: 'not_found' });
  if (sub === undefined) return sendJson(res, 200, record);
  if (sub === 'data') return dataRoute(ctx, res, paths, slugRaw, record);
  let data;
  try { data = await readFile(join(paths.dir, record.subject.file)); } catch { return sendJson(res, 404, { error: 'not_found' }); }
  res.writeHead(200, { 'content-type': MIME[record.subject.file.split('.').pop()], 'x-content-type-options': 'nosniff' });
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
  if (seg && req.method === 'GET' && seg.length === 2 && seg[1] === 'projects') sendJson(res, 200, listProjects(ctx.home));
  else if (seg && req.method === 'GET' && seg.length === 4 && seg[1] === 'projects' && seg[3] === 'status') {
    const d = isSafeName(seg[2]) ? diagnoseProject(ctx.home, seg[2], { userHome: ctx.userHome }) : { exists: false };
    if (!d.exists) sendJson(res, 404, { error: 'not_found' });
    else sendJson(res, 200, { name: d.name, health: d.health, blocked: d.blocked });
  } else if (seg && seg[1] === 'projects' && seg[3] === 'pictures') await pictureRoutes(ctx, req, res, url, seg);
  else sendJson(res, 404, { error: 'not_found' });
  return true;
}
