export const sendJson = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
};

// Handles /api/*; returns true if it answered. Later tasks add routes here.
export async function route(ctx, req, res, url) {
  if (!url.pathname.startsWith('/api/')) return false;
  if (req.method === 'GET' && url.pathname === '/api/ping') sendJson(res, 200, { ok: true, version: ctx.version, pid: process.pid });
  else sendJson(res, 404, { error: 'not_found' });
  return true;
}
