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

// Export-time only: a copy of the image without the metadata that can hold GPS, camera, author or free text. Returns null when the file cannot be walked to its end, so the caller never embeds unstripped bytes.
export function stripImageMetadata(buf) {
  const kind = sniffImage(buf);
  if (!kind) return null;
  try { return { png, jpg, gif, webp }[kind.ext](buf); } catch { return null; }
}

const need = (ok) => { if (!ok) throw new Error('unparsable'); };

function png(b) {
  const drop = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);
  const out = [b.subarray(0, 8)];
  for (let i = 8; i < b.length;) {
    need(i + 12 <= b.length);
    const end = i + 12 + b.readUInt32BE(i);
    need(end <= b.length);
    const type = b.toString('latin1', i + 4, i + 8);
    if (!drop.has(type)) out.push(b.subarray(i, end));
    i = end;
    if (type === 'IEND') return Buffer.concat(out);
  }
  return null;
}

function jpg(b) {
  const out = [b.subarray(0, 2)];
  let i = 2;
  while (i < b.length) {
    need(b[i] === 0xff);
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; } // fill byte
    if (m === 0xd9) return Buffer.concat([...out, b.subarray(i, i + 2)]);
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { out.push(b.subarray(i, i + 2)); i += 2; continue; }
    need(i + 4 <= b.length);
    let end = i + 2 + b.readUInt16BE(i + 2);
    need(end <= b.length);
    if (!((m >= 0xe1 && m <= 0xef) || m === 0xfe)) out.push(b.subarray(i, end)); // keeps APP0/JFIF; drops APP1..15 and COM
    if (m === 0xda) { // entropy-coded data runs to the next real marker
      while (end + 1 < b.length && !(b[end] === 0xff && b[end + 1] !== 0 && b[end + 1] !== 0xff && !(b[end + 1] >= 0xd0 && b[end + 1] <= 0xd7))) end++;
      need(end + 1 < b.length);
      out.push(b.subarray(i + 2 + b.readUInt16BE(i + 2), end));
    }
    i = end;
  }
  return null;
}

function webp(b) {
  need(b.readUInt32LE(4) + 8 <= b.length);
  const out = [];
  for (let i = 12; i < Math.min(b.length, b.readUInt32LE(4) + 8);) {
    need(i + 8 <= b.length);
    const type = b.toString('latin1', i, i + 4);
    const end = i + 8 + b.readUInt32LE(i + 4) + (b.readUInt32LE(i + 4) & 1);
    need(end <= b.length);
    if (type !== 'EXIF' && type !== 'XMP ') {
      const c = Buffer.from(b.subarray(i, end));
      if (type === 'VP8X') c[8] &= ~0x0c; // EXIF and XMP flag bits
      out.push(c);
    }
    i = end;
  }
  const body = Buffer.concat(out);
  const head = Buffer.from('RIFF\0\0\0\0WEBP', 'latin1');
  head.writeUInt32LE(body.length + 4, 4);
  return Buffer.concat([head, body]);
}

function gif(b) {
  const out = [];
  let i = 13 + (b[10] & 0x80 ? 3 << ((b[10] & 7) + 1) : 0);
  need(i <= b.length);
  out.push(b.subarray(0, i));
  const subs = (j) => { for (;;) { need(j < b.length); if (!b[j]) return j + 1; j += b[j] + 1; } };
  while (i < b.length) {
    const t = b[i];
    if (t === 0x3b) return Buffer.concat([...out, b.subarray(i, i + 1)]);
    let end;
    if (t === 0x21) { need(i + 2 < b.length); end = subs(i + 2); if (b[i + 1] === 0xfe || b[i + 1] === 0xff) { i = end; continue; } } // comment and application extensions
    else if (t === 0x2c) { need(i + 10 <= b.length); end = subs(i + 10 + (b[i + 9] & 0x80 ? 3 << ((b[i + 9] & 7) + 1) : 0) + 1); }
    else need(false);
    out.push(b.subarray(i, end)); i = end;
  }
  return null;
}
