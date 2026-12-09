import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';

const json = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const EVENTS = [['SessionStart', 'session-start'], ['Stop', 'stop'], ['SessionEnd', 'session-end']];

test('plugin.json names the plugin calligram and turns it off by default', () => {
  const m = json('.claude-plugin/plugin.json');
  assert.equal(m.name, 'calligram');
  assert.equal(m.defaultEnabled, false);
});

test('package.json is ESM, needs Node 22+, has no dependencies', () => {
  const p = json('package.json');
  assert.equal(p.type, 'module');
  assert.equal(p.engines.node, '>=22');
  assert.ok(p.scripts.test);
  assert.equal(p.dependencies, undefined);
  assert.equal(p.devDependencies, undefined);
});

test('hooks.json registers exactly SessionStart, Stop and SessionEnd, nothing that runs at install', () => {
  const h = json('hooks/hooks.json').hooks;
  assert.deepEqual(Object.keys(h).sort(), ['SessionEnd', 'SessionStart', 'Stop']);
  for (const [ev, arg] of EVENTS) {
    assert.equal(h[ev].length, 1);
    assert.equal(h[ev][0].hooks.length, 1);
    const c = h[ev][0].hooks[0];
    assert.equal(c.type, 'command');
    assert.equal(c.shell, 'bash');
    assert.ok(c.command.includes(`node "$CLAUDE_PLUGIN_ROOT/bin/hook.mjs" ${arg}`), ev);
    // Windows text-substitutes the braced form into C:\Users\..., and Git Bash strips the backslashes
    assert.ok(!c.command.includes('${CLAUDE_PLUGIN_ROOT}'), ev);
    assert.ok(c.timeout > 0);
  }
  assert.ok(h.SessionEnd[0].hooks[0].timeout <= 5); // Claude Code gives SessionEnd about 1.5 s
});

test('each hook command reaches bin/hook.mjs through the CLAUDE_PLUGIN_ROOT environment variable alone', { skip: process.platform === 'win32' }, () => {
  const root = mkdtempSync(join(tmpdir(), 'plugin root '));
  mkdirSync(join(root, 'bin'));
  writeFileSync(join(root, 'bin', 'hook.mjs'), 'process.stdout.write("reached " + process.argv[2]);');
  const h = json('hooks/hooks.json').hooks;
  for (const [ev, arg] of EVENTS) {
    const r = spawnSync('/bin/sh', ['-c', h[ev][0].hooks[0].command],
      { env: { PATH: dirname(process.execPath) + ':/usr/bin:/bin', CLAUDE_PLUGIN_ROOT: root }, encoding: 'utf8' });
    assert.equal(r.stdout, `reached ${arg}`, ev);
  }
  rmSync(root, { recursive: true, force: true });
});

test('without node on PATH the hook command exits 0; only session-start prints the install notice', { skip: process.platform === 'win32' }, () => {
  const h = json('hooks/hooks.json').hooks;
  for (const [ev] of EVENTS) {
    const r = spawnSync('/bin/sh', ['-c', h[ev][0].hooks[0].command],
      { env: { PATH: '/nonexistent', CLAUDE_PLUGIN_ROOT: '/x' }, encoding: 'utf8' });
    assert.equal(r.status, 0, ev);
    if (ev === 'SessionStart') assert.match(JSON.parse(r.stdout).systemMessage, /Node\.js 22/);
    else assert.equal(r.stdout, '', ev);
  }
});

test('marketplace.json lists exactly the calligram plugin at the repo root, with no version of its own', () => {
  const m = json('.claude-plugin/marketplace.json');
  assert.equal(m.name, 'calligram');
  assert.equal(typeof m.owner.name, 'string');
  assert.ok(m.owner.name.length > 0);
  assert.equal(m.plugins.length, 1);
  assert.equal(m.plugins[0].name, 'calligram');
  assert.equal(m.plugins[0].source, './');
  assert.equal(m.plugins[0].version, undefined);
  assert.ok(existsSync(new URL('../.claude-plugin/plugin.json', import.meta.url)));
  assert.equal(json('.claude-plugin/plugin.json').name, m.plugins[0].name);
});

test('package.json and plugin.json carry the same version', () => {
  assert.equal(json('package.json').version, json('.claude-plugin/plugin.json').version);
});
