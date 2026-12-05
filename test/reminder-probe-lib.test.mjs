import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildProbePlugin } from './tools/reminder-probe-lib.mjs';

const CODE = 'k7q2x9';

test('hooksJson has exactly SessionStart and Stop, each running the probe hook with its event', () => {
  const { hooksJson, pluginJson } = buildProbePlugin({ code: CODE });
  assert.deepEqual(Object.keys(hooksJson.hooks).sort(), ['SessionStart', 'Stop']);
  const cmd = (e) => hooksJson.hooks[e][0].hooks[0].command;
  assert.equal(cmd('SessionStart'), 'node "${CLAUDE_PLUGIN_ROOT}/probe-hook.mjs" session-start');
  assert.equal(cmd('Stop'), 'node "${CLAUDE_PLUGIN_ROOT}/probe-hook.mjs" stop');
  assert.equal(typeof pluginJson.name, 'string');
});

function runHook(stdin) {
  const dir = mkdtempSync(join(tmpdir(), 'probe-'));
  try {
    mkdirSync(join(dir, 'probe'));
    writeFileSync(join(dir, 'probe', 'probe-hook.mjs'), buildProbePlugin({ code: CODE }).hookSource);
    const run = (event, input) => spawnSync(process.execPath, [join(dir, 'probe', 'probe-hook.mjs'), event], { input, encoding: 'utf8' });
    return { run, log: () => readFileSync(join(dir, 'probe.log'), 'utf8'), dir };
  } finally { /* cleaned by caller */ }
}

test('hookSource prints one JSON object with only systemMessage, the code once, and logs the source', () => {
  const { run, log, dir } = runHook();
  try {
    const r = run('session-start', JSON.stringify({ source: 'resume' }));
    assert.equal(r.status, 0);
    const o = JSON.parse(r.stdout);
    assert.deepEqual(Object.keys(o), ['systemMessage']);
    assert.equal(o.systemMessage, `CALLIGRAM-PROBE session-start ${CODE}`);
    assert.equal(r.stdout.split(CODE).length, 2);
    assert.equal(run('stop', '').status, 0);
    assert.equal(run('session-start', 'not json').status, 0);
    assert.equal(log(), 'session-start resume\nstop -\nsession-start -\n');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('hookSource exits 0 and still prints the message when the log cannot be written', () => {
  const dir = mkdtempSync(join(tmpdir(), 'probe-'));
  try {
    mkdirSync(join(dir, 'a', 'probe'), { recursive: true });
    mkdirSync(join(dir, 'a', 'probe.log')); // a folder where the log file should be
    writeFileSync(join(dir, 'a', 'probe', 'probe-hook.mjs'), buildProbePlugin({ code: CODE }).hookSource);
    const r = spawnSync(process.execPath, [join(dir, 'a', 'probe', 'probe-hook.mjs'), 'stop'], { input: '{}', encoding: 'utf8' });
    assert.equal(r.status, 0);
    assert.equal(JSON.parse(r.stdout).systemMessage, `CALLIGRAM-PROBE stop ${CODE}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
