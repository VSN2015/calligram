import { test } from 'node:test';
import assert from 'node:assert/strict';
import { breakingVars, countHookEvents, initIsolation } from './tools/probe-lib.mjs';

test('breakingVars lists only vars whose removal alone fixes the run', () => {
  const ok = (drop) => drop.length === 1 && drop[0] === 'B';
  assert.deepEqual(breakingVars(['A', 'B', 'C'], ok), ['B']);
});

test('countHookEvents counts hook lines and tolerates null stdout', () => {
  const s = ['{"type":"system","subtype":"hook_started"}', 'junk', '{"type":"result"}'].join('\n');
  assert.equal(countHookEvents(s), 1);
  assert.equal(countHookEvents(null), 0);
});

test('initIsolation reads tool and MCP server names and counts from the first system init event', () => {
  const s = ['junk', '{"type":"system","subtype":"init","tools":["Bash","mcp__a__x"],"mcp_servers":[{"name":"a","status":"connected"}]}', '{"type":"system","subtype":"init","tools":[]}'].join('\n');
  assert.deepEqual(initIsolation(s), { tools: ['Bash', 'mcp__a__x'], toolCount: 2, mcpServers: ['a'], mcpCount: 1 });
  assert.equal(initIsolation('{"type":"result"}'), null);
  assert.equal(initIsolation(null), null);
});
