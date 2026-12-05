export class ApiError extends Error {
  constructor(status, code) { super(`${status} ${code}`); this.status = status; this.code = code; }
}

async function send(path, init, kind = 'json') {
  let res;
  try { res = await fetch(path, init); } catch { throw new ApiError(0, 'network'); }
  if (res.ok && kind === 'blob') return res.blob();
  let body = null;
  try { body = await res.json(); } catch { /* no JSON body */ }
  if (!res.ok) throw new ApiError(res.status, body?.error ?? 'http');
  return body;
}

export const getJson = (path) => send(path);
export const getBlob = (path) => send(path, undefined, 'blob');
// No Content-Type: the server sniffs the bytes, and the browser sets the Origin header itself.
export const postJson = (path, body) => send(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
export const postImage = (path, file) => send(path, { method: 'POST', body: file });

// Must equal MAX_UPLOAD_BYTES in lib/images.mjs (a test checks); lets the page refuse before streaming a huge file.
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
