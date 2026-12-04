import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { projectPaths } from '../../lib/paths.mjs';

export function writeProject(home, slug, fields = {}) {
  const p = projectPaths(home, slug);
  mkdirSync(p.dir, { recursive: true });
  writeFileSync(p.projectJson, JSON.stringify({ v: 1, slug, path: join(home, 'src', slug), name: slug, folders: [], ...fields }));
  return p;
}

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

// A valid single-colour (opaque white) RGB PNG that a browser can decode.
export function makePng(w, h) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 0xff)]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
export const PNG_1PX = makePng(1, 1);

// Writes replies/<day>.jsonl in the archive format; bare strings become blocks with generated ids and rising times.
export function writeReplies(sb, slug, day, items) {
  const p = projectPaths(sb.home, slug);
  mkdirSync(p.replies, { recursive: true });
  const base = Date.parse(`${day}T07:00:00.000Z`);
  const lines = items.map((it, i) => {
    const o = typeof it === 'string' ? { text: it } : it;
    return JSON.stringify({
      v: 1, uuid: o.uuid ?? `u-${day}-${i}`, msg: o.msg === undefined ? `m-${day}-${i}` : o.msg,
      session: o.session ?? 's1', ts: o.ts ?? new Date(base + i * 60000).toISOString(), text: o.text,
    });
  });
  writeFileSync(join(p.replies, `${day}.jsonl`), lines.join('\n') + '\n');
}

// Plausible Vietnamese filler for large measurements, split evenly over consecutive days from 2026-01-01.
export function writeFakeBulk(sb, slug, { chars, days }) {
  const para = 'Tôi đã sửa lỗi trong hàm đọc tệp và chạy lại các bài kiểm tra, mọi thứ đều qua. ';
  const per = Math.ceil(chars / days);
  for (let d = 0; d < days; d++) {
    const day = new Date(Date.UTC(2026, 0, 1 + d)).toISOString().slice(0, 10);
    const left = Math.min(per, chars - d * per);
    if (left <= 0) break;
    writeReplies(sb, slug, day, [{ text: para.repeat(Math.ceil(left / para.length)).slice(0, left), session: `bulk-${d}` }]);
  }
}
