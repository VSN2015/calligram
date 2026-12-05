import test from 'node:test';
import assert from 'node:assert/strict';
import { sniffImage, stripImageMetadata, MAX_UPLOAD_BYTES } from '../lib/images.mjs';
import { crc32 } from 'node:zlib';
import { PNG_1PX } from './helpers/fakeproject.mjs';

test('each supported format is recognised by its leading bytes', () => {
  assert.deepEqual(sniffImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), { mime: 'image/png', ext: 'png' });
  assert.equal(sniffImage(PNG_1PX).ext, 'png');
  assert.deepEqual(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), { mime: 'image/jpeg', ext: 'jpg' });
  assert.equal(sniffImage(Buffer.from('GIF89a')).ext, 'gif');
  assert.equal(sniffImage(Buffer.from('GIF87a')).ext, 'gif');
  assert.deepEqual(sniffImage(Buffer.from('RIFF\0\0\0\0WEBP')), { mime: 'image/webp', ext: 'webp' });
  assert.equal(sniffImage(Buffer.from('RIFF\0\0\0\0WAVE')), null);
  assert.equal(MAX_UPLOAD_BYTES, 10 * 1024 * 1024);
});

test('SVG, HTML, empty, too short and BOM-prefixed SVG are not images', () => {
  for (const b of [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), Buffer.from('<html>'), Buffer.alloc(0), Buffer.from([0x89, 0x50]), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('<svg')])]) assert.equal(sniffImage(b), null);
});

test('a PNG with a script after it is still a PNG (served with nosniff)', () => {
  assert.equal(sniffImage(Buffer.concat([PNG_1PX, Buffer.from('<script>alert(1)</script>')])).ext, 'png');
});

const seg = (m, data) => { const h = Buffer.alloc(4); h[0] = 0xff; h[1] = m; h.writeUInt16BE(data.length + 2, 2); return Buffer.concat([h, data]); };
const JPEG_BODY = [seg(0xe0, Buffer.from([0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0])), seg(0xdb, Buffer.alloc(65, 1)), seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]), Buffer.from([0xff, 0xd9])];
const SOI = Buffer.from([0xff, 0xd8]);

test('JPEG: APP1 (Exif, XMP), APP13 and COM segments go; JFIF, tables, scan data (stuffed 0xFF, restart) and EOI stay byte for byte', () => {
  const dirty = Buffer.concat([SOI, JPEG_BODY[0], seg(0xe1, Buffer.from('Exif\0\0GPS-MARKER')), seg(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0XMP-MARKER')), seg(0xed, Buffer.from('Photoshop-MARKER')), seg(0xfe, Buffer.from('COM-MARKER')), ...JPEG_BODY.slice(1)]);
  const out = stripImageMetadata(dirty);
  assert.ok(!out.includes('Exif') && !out.includes('MARKER') && !out.includes('xap'));
  assert.deepEqual(out, Buffer.concat([SOI, ...JPEG_BODY]));
});

test('JPEG that cannot be walked to its EOI is refused (null), never passed through', () => {
  assert.equal(stripImageMetadata(Buffer.concat([SOI, seg(0xe1, Buffer.from('Exif\0\0X'))])), null);
  assert.equal(stripImageMetadata(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00])), null);
});

const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
const pngChunks = (b) => { const r = []; for (let i = 8; i < b.length; i += 12 + b.readUInt32BE(i)) { const d = b.subarray(i + 8, i + 8 + b.readUInt32BE(i)); assert.equal(b.readUInt32BE(i + 8 + d.length), crc32(b.subarray(i + 4, i + 8 + d.length))); r.push(b.toString('latin1', i + 4, i + 8)); } return r; };

test('PNG: tEXt, zTXt, iTXt, eXIf and tIME chunks go; IHDR, IDAT and IEND stay with valid CRCs', () => {
  const sig = PNG_1PX.subarray(0, 8);
  const ihdr = chunk('IHDR', PNG_1PX.subarray(16, 29));
  const dirty = Buffer.concat([sig, ihdr, chunk('tEXt', Buffer.from('Comment\0MARKER')), chunk('eXIf', Buffer.from('Exif-MARKER')), chunk('zTXt', Buffer.from('k\0\0z')), chunk('iTXt', Buffer.from('k\0\0\0\0\0MARKER')), chunk('tIME', Buffer.alloc(7)), chunk('IDAT', Buffer.from('data')), chunk('IEND', Buffer.alloc(0))]);
  const out = stripImageMetadata(dirty);
  assert.deepEqual(pngChunks(out), ['IHDR', 'IDAT', 'IEND']);
  assert.ok(!out.includes('MARKER'));
  assert.deepEqual(stripImageMetadata(PNG_1PX), PNG_1PX); // a clean file is unchanged
  assert.equal(stripImageMetadata(dirty.subarray(0, dirty.length - 5)), null); // no IEND
});

test('WebP: EXIF and XMP chunks go, the VP8X flag bits clear and the RIFF size matches the new length', () => {
  const ch = (type, data) => { const h = Buffer.alloc(8); h.write(type, 0, 'latin1'); h.writeUInt32LE(data.length, 4); return Buffer.concat([h, data, data.length & 1 ? Buffer.alloc(1) : Buffer.alloc(0)]); };
  const vp8x = Buffer.alloc(10); vp8x[0] = 0x2c; // ICC? no: alpha 0x10 | EXIF 0x08 | XMP 0x04 | animation 0x20 cleared below
  vp8x[0] = 0x1c;
  const body = Buffer.concat([Buffer.from('WEBP'), ch('VP8X', vp8x), ch('VP8 ', Buffer.from('pix')), ch('EXIF', Buffer.from('Exif\0\0MARKER')), ch('XMP ', Buffer.from('MARKER!'))]);
  const h = Buffer.alloc(8); h.write('RIFF', 0, 'latin1'); h.writeUInt32LE(body.length, 4);
  const out = stripImageMetadata(Buffer.concat([h, body]));
  assert.ok(!out.includes('MARKER') && !out.includes('EXIF') && !out.includes('XMP '));
  assert.equal(out.readUInt32LE(4), out.length - 8);
  assert.equal(out[20], 0x10); // only alpha is left
  assert.ok(out.includes('pix'));
  assert.equal(stripImageMetadata(Buffer.concat([h, body]).subarray(0, 30)), null);
});

test('GIF: comment and application extensions go, frames stay; a truncated GIF is refused', () => {
  const head = Buffer.concat([Buffer.from('GIF89a'), Buffer.from([1, 0, 1, 0, 0x80, 0, 0]), Buffer.alloc(6)]);
  const comment = Buffer.concat([Buffer.from([0x21, 0xfe, 6]), Buffer.from('MARKER'), Buffer.from([0])]);
  const app = Buffer.concat([Buffer.from([0x21, 0xff, 11]), Buffer.from('XMP DataXMP'), Buffer.from([3, 1, 2, 3, 0])]);
  const frame = Buffer.concat([Buffer.from([0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 0x01, 0]), Buffer.from([0x3b])]);
  const out = stripImageMetadata(Buffer.concat([head, comment, app, frame]));
  assert.deepEqual(out, Buffer.concat([head, frame]));
  assert.equal(stripImageMetadata(Buffer.concat([head, comment])), null);
});

test('anything that is not a raster image is refused', () => {
  assert.equal(stripImageMetadata(Buffer.from('<svg/>')), null);
});
