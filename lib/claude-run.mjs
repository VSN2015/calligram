// Shared headless Claude Code runner. Pure: callers log. Never returns Claude's text on failure, never logs the prompt.
import { spawn, spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const SMALLEST_MODEL = 'haiku';
export const MODEL_FAMILY = /haiku/i;
export const HEADLESS_ARGS = ['-p', '--safe-mode', '--no-session-persistence', '--output-format', 'json', '--strict-mcp-config', '--tools', ''];
// Strip CLAUDECODE, ANTHROPIC_MODEL and every CLAUDE_* session name, except the user's login/provider/mTLS settings (kept); other ANTHROPIC_* auth names stay.
// Reconciled with a real SessionStart hook env (2026-12-05): exactly these CLAUDE* names, all dropped: CLAUDECODE, CLAUDE_CODE_CHILD_NOTES_DIR,
// CLAUDE_CODE_CHILD_SESSION, CLAUDE_CODE_ENTRYPOINT, CLAUDE_CODE_MESSAGING_SOCKET, CLAUDE_CODE_MESSAGING_TOKEN, CLAUDE_CODE_SESSION_ATTENDED,
// CLAUDE_CODE_SESSION_ID, CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS, CLAUDE_ENV_FILE, CLAUDE_PID, CLAUDE_PLUGIN_DATA, CLAUDE_PLUGIN_ROOT, CLAUDE_PROJECT_DIR. No ANTHROPIC_* names were present.
export const SCRUBBED_ENV = {
  exact: ['CLAUDECODE', 'ANTHROPIC_MODEL'], prefix: 'CLAUDE_',
  keep: ['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_CLIENT_CERT', 'CLAUDE_CODE_CLIENT_KEY', 'CLAUDE_CODE_CLIENT_KEY_PASSPHRASE', 'CLAUDE_CODE_API_KEY_HELPER_TTL_MS'], keepPattern: /^CLAUDE_CODE_(USE_[A-Z0-9_]+|SKIP_[A-Z0-9_]+_AUTH)$/,
};
const MODEL_NAME = /^[a-z0-9][a-z0-9.\-]*$/i;
export const RUN_CODES = ['spawn_failed', 'unsupported_claude', 'not_logged_in', 'model_unavailable', 'rate_limited', 'timeout', 'cancelled', 'too_big', 'wrong_model', 'bad_json', 'claude_failed'];

// Windows env names are case-insensitive, so there the drop/keep decision (and our own two names) ignores case; kept names keep their spelling.
export function headlessEnv(env, platform = process.platform) {
  const up = platform === 'win32' ? (k) => k.toUpperCase() : (k) => k;
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    const n = up(k);
    if (SCRUBBED_ENV.exact.includes(n) || (n.startsWith(SCRUBBED_ENV.prefix) && !SCRUBBED_ENV.keep.includes(n) && !SCRUBBED_ENV.keepPattern.test(n))) continue;
    if (up('CALLIGRAM_HEADLESS') === n || up('CALLIGRAM_NO_WORKER') === n) continue;
    out[k] = v;
  }
  return { ...out, CALLIGRAM_HEADLESS: '1', CALLIGRAM_NO_WORKER: '1' };
}

const isRealFile = (p) => { try { return statSync(p).isFile(); } catch { return false; } };

export function findClaude(env, { homedir = os.homedir, platform = process.platform, isFile = isRealFile } = {}) {
  const win = platform === 'win32';
  const p = win ? path.win32 : path.posix;
  const name = win ? 'claude.exe' : 'claude';
  const cands = [];
  if (env.CALLIGRAM_CLAUDE && p.isAbsolute(env.CALLIGRAM_CLAUDE)) cands.push(env.CALLIGRAM_CLAUDE);
  for (const d of (env.PATH ?? '').split(win ? ';' : ':')) if (d && p.isAbsolute(d)) cands.push(p.join(d, name));
  const h = homedir();
  if (win) {
    if (env.LOCALAPPDATA) cands.push(p.join(env.LOCALAPPDATA, 'Programs', 'claude', name));
    cands.push(p.join(h, '.local', 'bin', name));
  } else cands.push(p.join(h, '.local/bin/claude'), p.join(h, '.claude/local/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude');
  const file = cands.find((c) => isFile(c));
  return file ? { file, prefix: [] } : null;
}

// Chosen from real samples in test/fixtures/claude-errors; only picks a code.
export function classifyFailure({ stdout = '', stderr = '' }) {
  let j = null;
  try { j = JSON.parse(stdout); } catch { /* stderr below */ }
  if (Array.isArray(j)) j = j.find((x) => x?.type === 'result') ?? null;
  const text = `${typeof j?.result === 'string' ? j.result : ''}\n${stderr}`;
  if (/unknown option|unknown argument|unrecognized (option|argument)/i.test(stderr)) return 'unsupported_claude';
  if (/not logged in|\/login|invalid api key|authentication/i.test(text) || j?.api_error_status === 401) return 'not_logged_in';
  if (/unrecognized_model|issue with the selected model/i.test(text) || j?.api_error_status === 404) return 'model_unavailable';
  if (/rate.?limit|usage limit|overloaded/i.test(text) || j?.api_error_status === 429) return 'rate_limited';
  return 'claude_failed';
}

// POSIX: the child leads its own process group, so one kill reaches descendants that hold our pipes.
function killTree(child) {
  if (process.platform === 'win32' && child.pid) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
  else { try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); } }
}

// Live child process groups. A worker that dies any other way than a clean stop must not orphan a claude (it would keep spending).
const live = new Set();
let exitHooked = false;
function killLive() {
  for (const pid of live) {
    try { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }); else process.kill(-pid, 'SIGKILL'); } catch { /* already gone */ }
  }
}
const EXIT_GRACE_MS = 2000;

export function runClaude({ command, prompt, system, model = SMALLEST_MODEL, timeoutMs, cwd, env, maxBytes = 1_048_576, signal }) {
  return new Promise((resolve) => {
    const args = [...command.prefix, ...HEADLESS_ARGS, '--model', model, ...(system ? ['--system-prompt', system] : [])];
    if (!MODEL_NAME.test(model)) return resolve({ ok: false, code: 'spawn_failed' });
    if (signal?.aborted) return resolve({ ok: false, code: 'cancelled' });
    let child;
    try { child = spawn(command.file, args, { cwd, env: headlessEnv(env), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' }); } catch { return resolve({ ok: false, code: 'spawn_failed' }); }
    if (child.pid) live.add(child.pid);
    if (!exitHooked) { exitHooked = true; process.on('exit', killLive); }
    const out = []; let bytes = 0; let err = ''; let verdict = null; let spawnFailed = false;
    const stop = (code) => { if (verdict) return; verdict = code; killTree(child); };
    const timer = setTimeout(() => stop('timeout'), timeoutMs);
    const onAbort = () => stop('cancelled');
    signal?.addEventListener('abort', onAbort, { once: true });
    child.on('error', () => { spawnFailed = true; });
    child.stdin.on('error', () => {});
    child.stdin.end(prompt);
    child.stdout.on('data', (c) => { if (verdict) return; out.push(c); bytes += c.length; if (bytes > maxBytes) stop('too_big'); });
    child.stderr.on('data', (c) => { if (err.length < 8192) err += c; });
    // After a verdict do not wait for 'close': a descendant may still hold the pipes.
    // Without a verdict, a descendant that left the group may still hold the pipes and 'close' never comes: settle from what was read after a short grace.
    child.on('exit', (exit) => {
      if (verdict) { child.stdout.destroy(); child.stderr.destroy(); return finish({ ok: false, code: verdict }); }
      setTimeout(() => { child.stdout.destroy(); child.stderr.destroy(); settle(exit); }, EXIT_GRACE_MS).unref();
    });
    let settled = false;
    const finish = (r) => { if (settled) return; settled = true; clearTimeout(timer); live.delete(child.pid); signal?.removeEventListener('abort', onAbort); resolve(r); };
    child.on('close', (exit) => settle(exit));
    function settle(exit) {
      if (settled) return;
      if (verdict) return finish({ ok: false, code: verdict });
      const resolve = finish;
      if (spawnFailed) return resolve({ ok: false, code: 'spawn_failed' });
      const stdout = Buffer.concat(out).toString('utf8');
      let j;
      try { j = JSON.parse(stdout); } catch { return resolve({ ok: false, code: exit === 0 ? 'bad_json' : classifyFailure({ stdout, stderr: err }) }); }
      if (Array.isArray(j)) j = j.find((x) => x?.type === 'result');
      if (exit !== 0 || !j || typeof j !== 'object' || j.is_error === true) return resolve({ ok: false, code: classifyFailure({ stdout, stderr: err }) });
      if (typeof j.result !== 'string') return resolve({ ok: false, code: 'bad_json' });
      const models = Object.keys(j.modelUsage && typeof j.modelUsage === 'object' ? j.modelUsage : {});
      if (!models.length || !models.every((m) => MODEL_FAMILY.test(m))) return resolve({ ok: false, code: 'wrong_model' });
      resolve({ ok: true, text: j.result, costUsd: typeof j.total_cost_usd === 'number' ? j.total_cost_usd : null, models });
    }
  });
}
