import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { readLinesFrom } from '../lib/jsonl-reader.mjs';

const mk = (t, body) => { const sb = makeSandbox(); t.after(sb.cleanup); const f = path.join(sb.root, 'f.jsonl'); writeFileSync(f, body); return f; };

test('yields terminated lines with absolute end offsets and skips empty lines', (t) => {
  const f = mk(t, 'ab\n\ncde\n');
  assert.deepEqual([...readLinesFrom(f)], [{ line: 'ab', end: 3, terminated: true }, { line: 'cde', end: 8, terminated: true }]);
});
test('flags an unterminated tail and ends at end of file', (t) => {
  const f = mk(t, 'ab\ncd');
  assert.deepEqual([...readLinesFrom(f)], [{ line: 'ab', end: 3, terminated: true }, { line: 'cd', end: 5, terminated: false }]);
});
test('starts at a byte offset', (t) => {
  const f = mk(t, 'ab\ncd\nef\n');
  assert.deepEqual([...readLinesFrom(f, 3)].map((x) => x.line), ['cd', 'ef']);
});
test('multi-byte text split across chunk boundaries is decoded intact', (t) => {
  const body = 'Mình đã sửa lỗi 👋 xong\nHôm nay trời đẹp 🌤️\n'.repeat(50);
  const f = mk(t, body);
  const big = [...readLinesFrom(f)], tiny = [...readLinesFrom(f, 0, 5)];
  assert.deepEqual(tiny, big);
  assert.equal(big.map((x) => x.line).join('\n') + '\n', body);
  assert.equal(big.at(-1).end, Buffer.byteLength(body));
});
test('a missing file throws ENOENT', () => {
  assert.throws(() => [...readLinesFrom('/nonexistent/x.jsonl')], { code: 'ENOENT' });
});
