import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { makeSandbox } from './helpers/sandbox.mjs';
import { writeProject } from './helpers/fakeproject.mjs';
import { readMemorySettings, MEMORY_MODES } from '../lib/memory-settings.mjs';

const sb0 = (t) => { const sb = makeSandbox(); t.after(() => sb.cleanup()); return sb; };

test('defaults to ai with nothing excluded; reads closing, off and the excluded sessions', (t) => {
  const sb = sb0(t);
  assert.deepEqual(MEMORY_MODES, ['ai', 'closing', 'off']);
  assert.deepEqual(readMemorySettings(writeProject(sb.home, 'a')), { ok: true, mode: 'ai', excluded: new Set() });
  assert.deepEqual(readMemorySettings(writeProject(sb.home, 'a', { memory: 'closing' })), { ok: true, mode: 'closing', excluded: new Set() });
  assert.deepEqual(readMemorySettings(writeProject(sb.home, 'a', { memory: 'off', memoryExcluded: ['s1', 's2'] })), { ok: true, mode: 'off', excluded: new Set(['s1', 's2']) });
});
test('a missing or unreadable project.json, an unknown mode, or a bad excluded list is not ok', (t) => {
  const sb = sb0(t);
  const p = writeProject(sb.home, 'a');
  for (const bad of ['{corrupt', '[]', '{"memory":"AI"}', '{"memory":5}', '{"memoryExcluded":"s1"}', '{"memoryExcluded":[1]}']) {
    writeFileSync(p.projectJson, bad);
    assert.deepEqual(readMemorySettings(p), { ok: false }, bad);
  }
  assert.deepEqual(readMemorySettings(writeProject(sb.home, 'nope', {}) && { projectJson: p.projectJson + '.missing' }), { ok: false });
});
