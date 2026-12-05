import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { writeProject, writeReplies } from './helpers/fakeproject.mjs';
import { replyStamp } from '../lib/stamp.mjs';

const sb0 = (t) => { const sb = makeSandbox(); t.after(() => sb.cleanup()); return sb; };

test('the stamp changes when a reply is appended, when a day file is rewritten shorter (a reply deleted), and when a day file appears; it does not change when nothing does', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  writeReplies(sb, 'a', '2026-12-03', ['one', 'two']);
  const s0 = replyStamp(p);
  assert.match(s0, /^[0-9a-f]{12}$/);
  assert.equal(replyStamp(p), s0);
  appendFileSync(join(p.replies, '2026-12-03.jsonl'), '{}\n');
  const s1 = replyStamp(p);
  assert.notEqual(s1, s0);
  writeReplies(sb, 'a', '2026-12-03', ['one']);
  const s2 = replyStamp(p);
  assert.notEqual(s2, s1); assert.notEqual(s2, s0);
  writeReplies(sb, 'a', '2026-12-04', ['x']);
  assert.notEqual(replyStamp(p), s2);
});
test('the stamp of an empty or missing replies folder is stable and never throws', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  const missing = replyStamp(p);
  mkdirSync(p.replies, { recursive: true });
  writeFileSync(join(p.replies, 'notes.txt'), 'not a day file');
  assert.equal(replyStamp(p), missing);
  assert.match(missing, /^[0-9a-f]{12}$/);
});
