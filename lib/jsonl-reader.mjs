import { openSync, readSync, closeSync } from 'node:fs';

// Splits on the byte 0x0A and decodes only whole lines, so multi-byte characters cut by a chunk are safe.
export function* readLinesFrom(file, offset = 0, chunkBytes = 1 << 20) {
  const fd = openSync(file, 'r');
  try {
    const buf = Buffer.alloc(chunkBytes);
    let carry = Buffer.alloc(0);
    let pos = offset; // absolute offset of the start of `carry`
    for (;;) {
      const n = readSync(fd, buf, 0, chunkBytes, pos + carry.length);
      if (n === 0) break;
      let data = Buffer.concat([carry, buf.subarray(0, n)]);
      let start = 0, nl;
      while ((nl = data.indexOf(0x0a, start)) !== -1) {
        const line = data.toString('utf8', start, nl);
        const end = pos + nl + 1;
        if (line !== '') yield { line, end, terminated: true };
        start = nl + 1;
      }
      carry = Buffer.from(data.subarray(start));
      pos += start;
    }
    if (carry.length) yield { line: carry.toString('utf8'), end: pos + carry.length, terminated: false };
  } finally {
    closeSync(fd);
  }
}
