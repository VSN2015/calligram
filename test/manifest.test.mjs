import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';

const json = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const EVENTS = [['SessionStart', 'session-start'], ['Stop', 'stop'], ['SessionEnd', 'session-end']];

test('plugin.json names the plugin calligram and turns it off by default', () => {
  const m = json('.claude-plugin/plugin.json');
  assert.equal(m.name, 'calligram');
  assert.equal(m.defaultEnabled, false);
  assert.deepEqual(m.network, { hosts: ['127.0.0.1'] });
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
    assert.ok(c.command.includes(`node "$CLAUDE_PLUGIN_ROOT/scripts/hook.mjs" ${arg}`), ev);
    // Windows text-substitutes the braced form into C:\Users\..., and Git Bash strips the backslashes
    assert.ok(!c.command.includes('${CLAUDE_PLUGIN_ROOT}'), ev);
    assert.ok(c.timeout > 0);
  }
  assert.ok(h.SessionEnd[0].hooks[0].timeout <= 5); // Claude Code gives SessionEnd about 1.5 s
});

// POSIX: /bin/sh. Windows: Git Bash, the shell Claude Code uses for "shell": "bash" (plain `bash` may be WSL's).
function hookShell() {
  if (process.platform !== 'win32') return { argv: ['/bin/sh'], path: (extra) => `${extra}:/usr/bin:/bin`, env: {} };
  const where = spawnSync('where', ['git'], { encoding: 'utf8' }).stdout?.split(/\r?\n/)[0];
  const candidates = [
    process.env.CLAUDE_CODE_GIT_BASH_PATH,
    where && join(dirname(where), '..', 'bin', 'bash.exe'), // <Git>\cmd\git.exe
    where && join(dirname(where), '..', '..', 'bin', 'bash.exe'), // <Git>\mingw64\bin\git.exe
    'C:\\Program Files\\Git\\bin\\bash.exe',
  ].filter(Boolean);
  const bash = candidates.find((c) => existsSync(c));
  if (!bash) {
    if (process.env.CI) assert.fail(`Git Bash not found; tried ${candidates.join(', ')}`);
    return null;
  }
  return { argv: [bash], path: (extra) => extra, env: { SYSTEMROOT: process.env.SYSTEMROOT } };
}
const runHook = (sh, command, env, t, label) => {
  const t0 = performance.now();
  const r = spawnSync(sh.argv[0], ['-c', command], { env: { ...sh.env, ...env }, encoding: 'utf8' });
  t.diagnostic(`${label}: ${Math.round(performance.now() - t0)} ms`);
  return r;
};
const skipNoShell = () => (hookShell() ? false : 'Git Bash not found');

test('each hook command reaches scripts/hook.mjs through the CLAUDE_PLUGIN_ROOT environment variable alone', { skip: skipNoShell() }, (t) => {
  const sh = hookShell();
  const root = mkdtempSync(join(tmpdir(), 'plugin root '));
  mkdirSync(join(root, 'scripts'));
  writeFileSync(join(root, 'scripts', 'hook.mjs'), 'process.stdout.write("reached " + process.argv[2]);');
  const h = json('hooks/hooks.json').hooks;
  // native form (backslashes on Windows); we do not know which form Claude Code exports, so also forward slashes
  const roots = process.platform === 'win32' ? [root, root.replaceAll('\\', '/')] : [root];
  for (const rt of roots) for (const [ev, arg] of EVENTS) {
    const r = runHook(sh, h[ev][0].hooks[0].command,
      { PATH: sh.path(dirname(process.execPath)), CLAUDE_PLUGIN_ROOT: rt }, t, `${ev} root=${rt}`);
    assert.equal(r.stdout, `reached ${arg}`, `${ev} root=${rt} stderr=${r.stderr}`);
  }
  rmSync(root, { recursive: true, force: true });
});

test('each skill command reaches its script when ${CLAUDE_PLUGIN_ROOT} is replaced by the plugin path as text', { skip: skipNoShell() }, (t) => {
  const sh = hookShell();
  const cmds = [];
  for (const d of readdirSync(new URL('../skills/', import.meta.url))) {
    const md = readFileSync(new URL(`../skills/${d}/SKILL.md`, import.meta.url), 'utf8');
    for (const m of md.matchAll(/node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/(\w+)\.mjs"/g)) cmds.push({ cmd: m[0], name: m[1] });
  }
  assert.ok(cmds.length >= 3, `found ${cmds.length} skill commands`);
  const root = mkdtempSync(join(tmpdir(), 'plugin root '));
  mkdirSync(join(root, 'scripts'));
  for (const n of ['open', 'recall']) {
    writeFileSync(join(root, 'scripts', `${n}.mjs`), `process.stdout.write("reached ${n} " + process.argv[2]);`);
  }
  const roots = process.platform === 'win32' ? [root, root.replaceAll('\\', '/')] : [root];
  for (const rt of roots) for (const { cmd, name } of cmds) {
    const r = runHook(sh, `${cmd.replace('${CLAUDE_PLUGIN_ROOT}', () => rt)} probe`,
      { PATH: sh.path(dirname(process.execPath)) }, t, `${name} root=${rt}`);
    assert.equal(r.stdout, `reached ${name} probe`, `${name} root=${rt} stderr=${r.stderr}`);
  }
  rmSync(root, { recursive: true, force: true });
});

test('without node on PATH the hook command exits 0; only session-start prints the install notice', { skip: skipNoShell() }, (t) => {
  const sh = hookShell();
  const h = json('hooks/hooks.json').hooks;
  for (const [ev] of EVENTS) {
    const r = runHook(sh, h[ev][0].hooks[0].command,
      { PATH: process.platform === 'win32' ? 'C:\\nonexistent' : '/nonexistent', CLAUDE_PLUGIN_ROOT: '/x' }, t, ev);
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
