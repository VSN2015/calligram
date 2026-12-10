import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runClaude, findClaude, headlessEnv, classifyFailure, RUN_CODES, SMALLEST_MODEL, HEADLESS_ARGS, SCRUBBED_ENV } from '../lib/claude-run.mjs';
import { fakeCommand, fakeEnv } from './helpers/fakeclaude.mjs';

const tmp = (t) => { const d = mkdtempSync(path.join(tmpdir(), 'calligram-cr-')); t.after(() => rmSync(d, { recursive: true, force: true })); return d; };
const tmpLog = (t) => path.join(tmp(t), 'log.jsonl');
const readLog = (f) => JSON.parse(readFileSync(f, 'utf8').trim().split('\n')[0]);
const base = (mode, log, o = {}) => ({ command: fakeCommand(), prompt: 'p', timeoutMs: 10000, cwd: tmpdir(), env: fakeEnv(mode, log), ...o });
// The CLAUDE* names seen in a real SessionStart hook env (2026-12-05); all are dropped.
const REAL_HOOK_ENV = ['CLAUDECODE', 'CLAUDE_CODE_CHILD_NOTES_DIR', 'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_MESSAGING_SOCKET', 'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_CODE_SESSION_ATTENDED', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS', 'CLAUDE_ENV_FILE', 'CLAUDE_PID', 'CLAUDE_PLUGIN_DATA', 'CLAUDE_PLUGIN_ROOT', 'CLAUDE_PROJECT_DIR'];
const gone = async (pid) => {
  for (let i = 0; i < 40; i++) { try { process.kill(pid, 0); } catch (e) { return e.code === 'ESRCH'; } await new Promise((r) => setTimeout(r, 50)); }
  return false;
};

test('the arguments are the fixed headless set plus the smallest model, and never a fallback or a resume', async (t) => {
  const log = tmpLog(t); await runClaude({ ...base('ok', log), prompt: 'CANARY-PROMPT', system: 'SYS' });
  const { argv } = readLog(log);
  assert.deepEqual(argv.slice(0, HEADLESS_ARGS.length), HEADLESS_ARGS);
  assert.equal(argv[argv.indexOf('--model') + 1], SMALLEST_MODEL);
  assert.equal(argv[argv.indexOf('--system-prompt') + 1], 'SYS');
  for (const bad of ['--fallback-model', '--resume', '--continue', '--session-id', '-r', '-c']) assert.ok(!argv.includes(bad), bad);
  assert.ok(argv.includes('--no-session-persistence'));
});
test('HEADLESS_ARGS loads no MCP server and never uses the flags that break login or switch model', () => {
  assert.ok(HEADLESS_ARGS.includes('--strict-mcp-config'));
  assert.ok(!HEADLESS_ARGS.includes('--mcp-config'));
  for (const bad of ['--fallback-model', '--bare', '--setting-sources']) assert.ok(!HEADLESS_ARGS.includes(bad), bad);
});
test('the prompt goes through stdin only, never through argv', async (t) => {
  const log = tmpLog(t); await runClaude({ ...base('ok', log), prompt: 'CANARY-PROMPT' });
  const { argv, stdin } = readLog(log);
  assert.equal(stdin, 'CANARY-PROMPT');
  assert.ok(!JSON.stringify(argv).includes('CANARY'));
});
test('the child env drops CLAUDECODE, ANTHROPIC_MODEL and CLAUDE_* except CLAUDE_CONFIG_DIR, keeps login names, and marks itself headless', async (t) => {
  const log = tmpLog(t);
  const env = fakeEnv('ok', log, { ANTHROPIC_MODEL: 'opus', CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_PLUGIN_ROOT: '/r', CLAUDE_PROJECT_DIR: '/p', CLAUDE_CODE_SSE_PORT: '1', CLAUDE_CONFIG_DIR: '/c', ANTHROPIC_API_KEY: 'k', CLAUDE_CODE_USE_BEDROCK: '1', CLAUDE_CODE_USE_VERTEX: '1', CLAUDE_CODE_OAUTH_TOKEN: 't', CLAUDE_CODE_SKIP_BEDROCK_AUTH: '1', CLAUDE_CODE_CLIENT_CERT: 'c', CLAUDE_CODE_CLIENT_KEY: 'k', CLAUDE_CODE_CLIENT_KEY_PASSPHRASE: 'p', CLAUDE_CODE_API_KEY_HELPER_TTL_MS: '1' });
  for (const n of REAL_HOOK_ENV) env[n] = 'x';
  if ('PATH' in env) { env.Path = env.PATH; delete env.PATH; } // a copy of process.env on Windows already spells it Path; the name must survive in whatever case it came
  assert.ok(env.Path);
  await runClaude({ ...base('ok', log), env });
  const { envNames } = readLog(log);
  for (const n of ['ANTHROPIC_MODEL', 'CLAUDE_CODE_SSE_PORT', ...REAL_HOOK_ENV]) assert.ok(!envNames.includes(n), n);
  for (const n of ['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_SKIP_BEDROCK_AUTH', 'CLAUDE_CODE_CLIENT_CERT', 'CLAUDE_CODE_CLIENT_KEY', 'CLAUDE_CODE_CLIENT_KEY_PASSPHRASE', 'CLAUDE_CODE_API_KEY_HELPER_TTL_MS', 'ANTHROPIC_API_KEY', 'CALLIGRAM_HEADLESS', 'CALLIGRAM_NO_WORKER']) assert.ok(envNames.includes(n), n);
  assert.ok(envNames.includes('Path'));
  assert.ok(SCRUBBED_ENV.exact.includes('CLAUDECODE'));
  assert.equal(headlessEnv({ A: '1' }).CALLIGRAM_HEADLESS, '1');
});
test('on win32 env names match case-insensitively; on POSIX they stay case-sensitive', () => {
  const mixed = { ClaudeCode: '1', claude_plugin_root: '/r', Anthropic_Model: 'opus', Claude_Config_Dir: '/c', Path: 'p', Calligram_Headless: '0', claude_code_oauth_token: 't', Claude_Code_Use_Bedrock: '1' };
  assert.deepEqual(headlessEnv(mixed, 'win32'), { Claude_Config_Dir: '/c', Path: 'p', claude_code_oauth_token: 't', Claude_Code_Use_Bedrock: '1', CALLIGRAM_HEADLESS: '1', CALLIGRAM_NO_WORKER: '1' });
  assert.deepEqual(headlessEnv({ ClaudeCode: '1', Path: 'p' }, 'linux'), { ClaudeCode: '1', Path: 'p', CALLIGRAM_HEADLESS: '1', CALLIGRAM_NO_WORKER: '1' });
});
test('success returns the text, the cost and the models, and only haiku-family models are accepted', async () => {
  assert.deepEqual(await runClaude(base('ok')), { ok: true, text: '<svg/>', costUsd: 0.001, models: ['claude-haiku-fake'] });
  for (const mode of ['models:claude-haiku-x,claude-opus-x', 'models:claude-sonnet-x', 'nomodels']) assert.deepEqual(await runClaude(base(mode)), { ok: false, code: 'wrong_model' }, mode);
});
test('a hanging child is killed at the deadline and is really gone', async (t) => {
  const log = tmpLog(t); const t0 = Date.now();
  assert.deepEqual(await runClaude({ ...base('hang', log), timeoutMs: 800 }), { ok: false, code: 'timeout' });
  assert.ok(Date.now() - t0 < 5000);
  assert.ok(await gone(readLog(log).pid));
});
test('an AbortSignal cancels and kills; output over maxBytes is too_big and kills', async (t) => {
  const log = tmpLog(t); const ac = new AbortController();
  const p = runClaude({ ...base('hang', log), signal: ac.signal });
  for (let i = 0; i < 100; i++) { try { readLog(log); break; } catch { await new Promise((r) => setTimeout(r, 50)); } }
  ac.abort();
  assert.deepEqual(await p, { ok: false, code: 'cancelled' });
  assert.ok(await gone(readLog(log).pid));
  const log2 = tmpLog(t);
  assert.deepEqual(await runClaude({ ...base('big', log2), maxBytes: 1000 }), { ok: false, code: 'too_big' });
  assert.ok(await gone(readLog(log2).pid));
  assert.deepEqual(await runClaude({ ...base('ok'), signal: AbortSignal.abort() }), { ok: false, code: 'cancelled' });
});
test('real failure samples map to their codes; plain failure is claude_failed; junk is bad_json; a missing binary is spawn_failed', async () => {
  for (const [mode, code] of [['sample:unknown-flag', 'unsupported_claude'], ['sample:not-logged-in', 'not_logged_in'], ['sample:bad-model', 'model_unavailable'], ['error', 'claude_failed'], ['bad-json', 'bad_json']]) {
    assert.deepEqual(await runClaude(base(mode)), { ok: false, code }, mode);
  }
  assert.deepEqual(await runClaude({ ...base('ok'), command: { file: '/no/such/claude', prefix: [] } }), { ok: false, code: 'spawn_failed' });
  assert.equal(classifyFailure({ exit: 1, stdout: '{"is_error":true,"result":"Rate limit reached"}', stderr: '' }), 'rate_limited');
});
test('a failure never carries stdout, stderr or the prompt', async () => {
  for (const mode of ['sample:unknown-flag', 'sample:not-logged-in', 'error', 'bad-json', 'nomodels', 'hang']) {
    const r = await runClaude({ ...base(mode, undefined, { prompt: 'SECRET' }), timeoutMs: mode === 'hang' ? 500 : 10000 });
    assert.equal(r.ok, false); assert.deepEqual(Object.keys(r), ['ok', 'code']);
  }
});
test('findClaude: override, PATH, fixed places, nothing; a directory named claude is refused; win32 wants .exe', () => {
  const files = (...fs) => (p) => fs.includes(p);
  const env = { PATH: '/a:/b' }; const homedir = () => '/h';
  assert.deepEqual(findClaude({ ...env, CALLIGRAM_CLAUDE: '/x/claude' }, { homedir, platform: 'linux', isFile: files('/x/claude', '/a/claude') }), { file: '/x/claude', prefix: [] });
  assert.equal(findClaude({ ...env, CALLIGRAM_CLAUDE: 'rel/claude' }, { homedir, platform: 'linux', isFile: files('rel/claude') }), null);
  assert.equal(findClaude(env, { homedir, platform: 'linux', isFile: files('/b/claude', '/usr/local/bin/claude') }).file, '/b/claude');
  assert.equal(findClaude(env, { homedir, platform: 'linux', isFile: files('/usr/local/bin/claude', '/h/.local/bin/claude') }).file, '/h/.local/bin/claude');
  assert.equal(findClaude(env, { homedir, platform: 'linux', isFile: files('/opt/homebrew/bin/claude') }).file, '/opt/homebrew/bin/claude');
  assert.equal(findClaude(env, { homedir, platform: 'linux', isFile: () => false }), null);
  const w = { homedir: () => 'C:\\Users\\u', platform: 'win32' };
  assert.equal(findClaude({ PATH: 'C:\\bin' }, { ...w, isFile: files('C:\\bin\\claude') }), null);
  assert.equal(findClaude({ PATH: 'C:\\bin' }, { ...w, isFile: files('C:\\bin\\claude.exe') }).file, 'C:\\bin\\claude.exe');
});
test('findClaude refuses a real directory named claude', (t) => {
  const d = tmp(t); mkdirSync(path.join(d, 'claude'));
  assert.equal(findClaude({ PATH: d }, { homedir: () => d }), null);
});
test('every RUN_CODES entry is a distinct lower-case snake_case string', () => {
  assert.equal(new Set(RUN_CODES).size, RUN_CODES.length);
  for (const c of RUN_CODES) assert.match(c, /^[a-z_]{1,30}$/);
});

test('findClaude ignores relative PATH entries', () => {
  assert.equal(findClaude({ PATH: 'bin:.' }, { homedir: () => '/h', platform: 'linux', isFile: (p) => p === 'bin/claude' || p === 'claude' }), null);
});
test('a model that could be read as a flag is refused before spawning', async () => {
  for (const model of ['--fallback-model', '-x', 'a b', '']) assert.deepEqual(await runClaude({ ...base('ok'), model }), { ok: false, code: 'spawn_failed' }, model);
  assert.equal((await runClaude({ ...base('ok'), model: 'claude-haiku-5-5' })).ok, true);
});
test('a grandchild holding stdout cannot stretch the deadline and is killed with the group', async (t) => {
  const d = tmp(t); const pidFile = path.join(d, 'gc.pid'); const t0 = Date.now();
  const r = await runClaude({ ...base('grandchild', tmpLog(t)), env: fakeEnv('grandchild', undefined, { FAKE_GC_PID: pidFile }), timeoutMs: 1500 }); // the deadline must outlast a slow node start, or the group is killed before gc.pid is written
  assert.deepEqual(r, { ok: false, code: 'timeout' });
  assert.ok(Date.now() - t0 < 4500, `took ${Date.now() - t0}`); // the grandchild lives 6000 ms: a stretched deadline would show
  assert.ok(await gone(Number(readFileSync(pidFile, 'utf8'))));
});
test('a child that exits while an escaped descendant holds stdout still settles', async (t) => {
  const d = tmp(t); const pidFile = path.join(d, 'gc.pid'); const t0 = Date.now();
  t.after(() => { try { process.kill(Number(readFileSync(pidFile, 'utf8')), 'SIGKILL'); } catch { /* gone */ } });
  const r = await runClaude({ ...base('escaper', tmpLog(t)), env: fakeEnv('escaper', undefined, { FAKE_GC_PID: pidFile }), timeoutMs: 30000 });
  assert.equal(r.ok, false); assert.equal(r.code, 'bad_json');
  assert.ok(Date.now() - t0 < 5000, `took ${Date.now() - t0}`);
});
test('the process exit handler kills the live claude group when the host dies', async (t) => {
  const d = tmp(t);
  const script = path.join(d, 'host.mjs');
  writeFileSync(script, `import { runClaude } from ${JSON.stringify(new URL('../lib/claude-run.mjs', import.meta.url).href)};
import { fakeCommand, fakeEnv } from ${JSON.stringify(new URL('./helpers/fakeclaude.mjs', import.meta.url).href)};
runClaude({ command: fakeCommand(), prompt: 'p', timeoutMs: 60000, cwd: process.cwd(), env: fakeEnv('hang', undefined, {}) });
setTimeout(() => process.exit(0), 700);
`);
  const host = spawnSync(process.execPath, [script], { env: { ...process.env, FAKE_CLAUDE_LOG: path.join(d, 'l.jsonl') }, encoding: 'utf8' });
  assert.equal(host.status, 0);
  const pid = readLog(path.join(d, 'l.jsonl')).pid;
  t.after(() => { try { process.kill(-pid, 'SIGKILL'); } catch { /* gone */ } });
  assert.ok(await gone(pid), 'claude child survived the worker');
});
