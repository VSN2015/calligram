export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const starts = (buf, bytes, at = 0) => buf.length >= at + bytes.length && bytes.every((b, i) => buf[at + i] === b);
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));

// Type comes from the leading bytes only; never from a header or a name. SVG and HTML are not images here.
export function sniffImage(buf) {
  if (!Buffer.isBuffer(buf)) return null;
  if (starts(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: 'image/png', ext: 'png' };
  if (starts(buf, [0xff, 0xd8, 0xff])) return { mime: 'image/jpeg', ext: 'jpg' };
  if (starts(buf, ascii('GIF87a')) || starts(buf, ascii('GIF89a'))) return { mime: 'image/gif', ext: 'gif' };
  if (starts(buf, ascii('RIFF')) && starts(buf, ascii('WEBP'), 8)) return { mime: 'image/webp', ext: 'webp' };
  return null;
}
