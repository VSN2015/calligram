import test from 'node:test';
import assert from 'node:assert/strict';
import { sniffImage, MAX_UPLOAD_BYTES } from '../lib/images.mjs';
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
