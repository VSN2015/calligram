import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeSandbox, asst, ts, writeTranscript, appendTranscript, FOLDER } from './helpers/sandbox.mjs';

test('appendTranscript serialises objects like writeTranscript and completes a half-written line', (t) => {
  const sb = makeSandbox();
  t.after(() => sb.cleanup());
  const a = asst({ uuid: 'a', ts: ts(1), text: 'one' });
  const b = asst({ uuid: 'b', ts: ts(2), text: 'two' });
  const full = JSON.stringify(a);
  const file = writeTranscript(sb, FOLDER, 's1', [full.slice(0, 10)], { finalNewline: false });
  appendTranscript(file, [full.slice(10), b]);
  appendTranscript(file, [], { finalNewline: true });
  assert.equal(readFileSync(file, 'utf8'), full + '\n' + JSON.stringify(b) + '\n' + '\n');
});
