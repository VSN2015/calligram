// Manual probe (costs real `claude -p` runs on the smallest model); NOT part of `npm test`
// (the runner only picks up test/**/*.test.mjs). Prints one JSON line: booleans, counts,
// model names, env var names. Never the reply, a path or an env value.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { HEADLESS_ARGS, headlessEnv } from '../../lib/claude-run.mjs';
import { breakingVars, countHookEvents, initIsolation } from './probe-lib.mjs';

const CHECKS = ['login', 'model', 'persistence', 'hooks', 'env', 'errors', 'isolation'];
const PROMPT = 'Reply with the single word ok.';
const MODEL = 'haiku';
const BOGUS = 'no-such-model-xyz';
const A = process.argv.slice(2);
const opt = (n, d) => (A.includes(n) ? A[A.indexOf(n) + 1] : d);
const candidate = opt('--candidate', 'safe');
const delay = Number(opt('--delay', 0));
const out = opt('--out');
const flagVals = new Set(['--candidate', '--delay', '--out'].flatMap((n) => (A.includes(n) ? [A[A.indexOf(n) + 1]] : [])));
let wanted = A.filter((a) => !a.startsWith('--') && !flagVals.has(a));
if (wanted.includes('all')) wanted = CHECKS.filter((c) => c !== 'isolation'); // isolation is run on purpose, per candidate
if (!wanted.length || wanted.some((w) => !CHECKS.includes(w))) {
  console.error('usage: headless-probe.mjs <login|model|persistence|hooks|env|errors|isolation|all>... [--candidate safe|sources|control|shipped] [--delay s] [--out file]');
  process.exit(2);
}

// --tools takes many values, so --model stays last.
function args(cand, { format = 'json', model = MODEL, extra = [] } = {}) {
  const f = ['--output-format', format, ...(format === 'stream-json' ? ['--verbose', '--include-hook-events'] : [])];
  if (cand === 'shipped') { // HEADLESS_ARGS itself, with only the output format swapped and extras inserted
    const a = [...HEADLESS_ARGS]; const i = a.indexOf('--output-format');
    a.splice(i, 2, ...f); a.splice(a.indexOf('--tools'), 0, ...extra);
    return [...a, '--model', model];
  }
  if (cand === 'control') return ['-p', ...f, ...extra, '--model', model];
  const iso = cand === 'safe'
    ? ['--safe-mode']
    : ['--setting-sources', '', '--disable-slash-commands', '--strict-mcp-config'];
  return ['-p', ...iso, '--no-session-persistence', ...f, ...extra, '--tools', '', '--model', model];
}

const mkcwd = () => mkdtempSync(join(tmpdir(), 'calligram-probe-'));
function run(a, { cwd, env = {}, drop = [], keep = false } = {}) {
  const before = keep ? [] : snap().mine;
  const e = { ...(candidate === 'shipped' ? headlessEnv(process.env) : process.env), ...env };
  for (const d of drop) delete e[d];
  const t = Date.now();
  const r = spawnSync('claude', a, { cwd: cwd ?? mkcwd(), env: e, input: PROMPT, encoding: 'utf8', timeout: 180000 });
  // control runs fire the user's real hooks and save a session; delete only the files this run created
  if (!keep) for (const p of snap().mine) if (!before.includes(p)) rmSync(p, { force: true });
  return { ...r, ms: Date.now() - t, ran: r.error === undefined };
}
function parse(r) { try { return JSON.parse(r.stdout); } catch { return null; } }
const isOk = (j) => !!j && typeof j.result === 'string' && j.result.trim().replace(/[.!\s]/g, '').toLowerCase() === 'ok';
const models = (j) => Object.keys(j?.modelUsage ?? {});

const projects = join(homedir(), '.claude', 'projects');
function jsonl(dir) {
  const acc = [];
  const walk = (d) => {
    if (!existsSync(d)) return;
    for (const x of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, x.name);
      if (x.isDirectory()) walk(p); else if (x.name.endsWith('.jsonl')) acc.push(p);
    }
  };
  walk(dir);
  return acc;
}
const snap = () => {
  const dirs = existsSync(projects) ? readdirSync(projects) : [];
  const mine = dirs.filter((d) => d.includes('calligram-probe')).flatMap((d) => jsonl(join(projects, d)));
  const obs = dirs.filter((d) => d.includes('observer-sessions')).flatMap((d) => jsonl(join(projects, d)));
  return { total: jsonl(projects).length, mine, obs, hasObs: dirs.some((d) => d.includes('observer-sessions')) };
};
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));

const res = { candidate };
if (delay) await sleep(delay);

if (wanted.includes('login')) {
  const r = run(args(candidate)); const j = parse(r);
  res.login = {
    ran: r.ran, exit: r.status, isError: j?.is_error === true, replyIsOk: isOk(j), ms: r.ms,
    keys: j ? Object.keys(j) : [], hasModelUsage: !!j?.modelUsage, hasTotalCostUsd: 'total_cost_usd' in (j ?? {}), hasResult: 'result' in (j ?? {}),
  };
}
if (wanted.includes('isolation')) { // control must list the user's MCP servers, shipped must list none (names and counts only)
  const r = run(args(candidate, { format: 'stream-json' }));
  res.isolation = { ran: r.ran, exit: r.status, ...(initIsolation(r.stdout) ?? { noInitEvent: true }) };
}
if (wanted.includes('model')) {
  const j = parse(run(args(candidate)));
  const o = parse(run(args(candidate), { env: { ANTHROPIC_MODEL: 'opus' } }));
  const b = run(args(candidate, { model: BOGUS })); const bj = parse(b);
  res.model = {
    models: models(j), allHaiku: models(j).length > 0 && models(j).every((m) => /haiku/i.test(m)),
    envOverrideStillHaiku: models(o).length > 0 && models(o).every((m) => /haiku/i.test(m)),
    bogusFailsLoud: b.ran && (b.status !== 0 || bj?.is_error === true), bogusModels: models(bj),
  };
}
if (wanted.includes('persistence')) {
  const measure = async (cand) => {
    const cwd = mkcwd(); const before = snap();
    run(args(cand), { cwd, keep: true }); await sleep(10);
    const after = snap();
    const made = after.mine.filter((p) => !before.mine.includes(p));
    return { delta: after.total - before.total, mineDelta: made.length, obsDelta: after.obs.length - before.obs.length, made, hasObs: after.hasObs };
  };
  const c = await measure(candidate === 'control' ? 'safe' : candidate);
  const k = await measure('control');
  for (const p of k.made) rmSync(p, { force: true }); // only the files `control` just created
  res.persistence = {
    delta: c.delta, projectDelta: c.mineDelta, controlDelta: k.delta, controlProjectDelta: k.mineDelta,
    vacuous: k.mineDelta < 1,
    observerDelta: c.hasObs || k.hasObs ? c.obsDelta : 'absent',
    observerControlDelta: c.hasObs || k.hasObs ? k.obsDelta : 'absent',
  };
}
if (wanted.includes('hooks')) {
  const cwd = mkcwd(); const marker = join(cwd, 'marker.txt');
  mkdirSync(join(cwd, '.claude'));
  const cmd = `node -e "require('fs').writeFileSync('${marker}', 'x')"`;
  writeFileSync(join(cwd, '.claude', 'settings.local.json'), JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: cmd }] }] } }));
  const count = (r) => countHookEvents(r.stdout);
  const kr = run(args('control', { format: 'stream-json' }), { cwd });
  const controlMarker = existsSync(marker); const controlHookEvents = count(kr);
  rmSync(marker, { force: true });
  const cr = run(args(candidate === 'control' ? 'safe' : candidate, { format: 'stream-json' }), { cwd });
  res.hooks = { controlMarker, controlHookEvents, markerCreated: existsSync(marker), hookEvents: count(cr), ...(controlMarker && !controlHookEvents ? { eventCountVacuous: true } : {}) };
}
if (wanted.includes('env')) {
  const fake = { CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_PLUGIN_ROOT: '/x', CLAUDE_PROJECT_DIR: '/x' };
  const ok = (drop) => isOk(parse(run(args(candidate), { env: fake, drop })));
  const replyIsOk = ok([]);
  res.env = { replyIsOk, ...(replyIsOk ? {} : { breakingVars: breakingVars(Object.keys(fake), ok) }) };
}
if (wanted.includes('errors')) {
  if (!process.env.P) { console.error('errors: set P to the directory that should receive samples/'); process.exit(2); }
  const dir = join(process.env.P, 'samples');
  mkdirSync(dir, { recursive: true });
  const cut = (s) => String(s ?? '').slice(0, 400);
  const save = (name, r) => writeFileSync(join(dir, `${name}.json`), JSON.stringify({ exit: r.status, stdout: cut(r.stdout), stderr: cut(r.stderr) }));
  const c = candidate === 'control' ? 'safe' : candidate;
  save('unknown-flag', run(args(c, { extra: ['--definitely-unknown-flag'] })));
  save('not-logged-in', run(args(c), { env: { CLAUDE_CONFIG_DIR: mkcwd() } }));
  save('bad-model', run(args(c, { model: BOGUS })));
  res.errors = { samples: ['unknown-flag', 'not-logged-in', 'bad-model'] };
}

const line = JSON.stringify(res);
if (out) writeFileSync(out, line + '\n');
console.log(line);
