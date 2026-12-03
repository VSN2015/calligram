import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTranscriptLine as P } from '../lib/transcript.mjs';
import { asst, userRec, ts } from './helpers/sandbox.mjs';

const line = (o) => JSON.stringify(o);

test('a main-thread text block becomes a reply linked to its message id', () => {
  const r = P(line(asst({ uuid: 'u1', ts: ts(1), text: 'Xin chào 👋\nmột dòng', msg: 'msg_A', session: 'S1' })), 'file-session');
  assert.deepEqual(r, { kind: 'reply', reply: { uuid: 'u1', msg: 'msg_A', session: 'S1', ts: ts(1), text: 'Xin chào 👋\nmột dòng' } });
});
test('session falls back to the file name and msg to null', () => {
  const rec = asst({ uuid: 'u1', ts: ts(1), text: 'a' }); delete rec.sessionId; delete rec.message.id;
  assert.deepEqual(P(line(rec), 'F').reply, { uuid: 'u1', msg: null, session: 'F', ts: ts(1), text: 'a' });
});
test('skips: user records, unknown types, sidechain, thinking, tool_use, empty text, API-error and synthetic', () => {
  const cases = [
    [userRec({ uuid: 'u', ts: ts(1), text: 'hi' }), 'ignored'],
    [{ type: 'hologram', x: 1 }, 'ignored'],
    [asst({ uuid: 'u', ts: ts(1), text: 'a', sidechain: true }), 'sidechain'],
    [asst({ uuid: 'u', ts: ts(1), block: { type: 'thinking', thinking: 't', signature: 's' } }), 'nonText'],
    [asst({ uuid: 'u', ts: ts(1), block: { type: 'tool_use', id: 'x', name: 'Bash', input: {} } }), 'nonText'],
    [asst({ uuid: 'u', ts: ts(1), text: '  \n' }), 'empty'],
    [asst({ uuid: 'u', ts: ts(1), text: 'API Error', extra: { isApiErrorMessage: true } }), 'synthetic'],
    [(() => { const r = asst({ uuid: 'u', ts: ts(1), text: 'No response requested.' }); r.message.model = '<synthetic>'; return r; })(), 'synthetic'],
  ];
  for (const [rec, reason] of cases) assert.deepEqual(P(line(rec), 'f'), { kind: 'skip', reason }, reason);
});
test('unknown shapes: non-object JSON, missing uuid, string content, bad timestamp, bad block', () => {
  const noUuid = asst({ uuid: 'u', ts: ts(1), text: 'a' }); delete noUuid.uuid;
  const strContent = asst({ uuid: 'u', ts: ts(1), text: 'a' }); strContent.message.content = 'a';
  const badTs = asst({ uuid: 'u', ts: 'not a date', text: 'a' });
  const badBlock = asst({ uuid: 'u', ts: ts(1), block: { type: 'text', text: 5 } });
  const cases = [['42', false], ['null', false], ['[1]', false], [line({ type: 'assistant' }), true], [line(noUuid), true], [line(strContent), true], [line(badTs), true], [line(badBlock), true]];
  for (const [s, assistant] of cases) assert.deepEqual(P(s, 'f'), { kind: 'unknown', assistant }, s);
});
test('invalid JSON is reported as invalid', () => {
  assert.deepEqual(P('{"type":"assistant","uuid":"u1","times', 'f'), { kind: 'invalid' });
});
test('several text blocks in one record are joined with a blank line', () => {
  const rec = asst({ uuid: 'u', ts: ts(1), text: 'a' }); rec.message.content = [{ type: 'text', text: 'a' }, { type: 'tool_use', id: 'x', name: 'n', input: {} }, { type: 'text', text: 'b' }];
  assert.equal(P(line(rec), 'f').reply.text, 'a\n\nb');
});
