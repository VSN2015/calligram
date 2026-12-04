import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pluginVersion } from '../lib/version.mjs';

test('pluginVersion matches .claude-plugin/plugin.json', () => {
  const want = JSON.parse(readFileSync(new URL('../.claude-plugin/plugin.json', import.meta.url), 'utf8')).version;
  assert.equal(pluginVersion(), want);
  assert.match(pluginVersion(), /^\d+\.\d+\.\d+/);
});
