# Calligram 1: Collector Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Claude Code plugin skeleton whose hooks archive Claude's visible replies, word for word, per project, into `~/.calligram/projects/<slug>/replies/YYYY-MM-DD.jsonl`, safely and idempotently, with a one-time notice.

**Architecture:** Three hooks (SessionStart, Stop, SessionEnd) run `bin/hook.mjs`, which starts `bin/sweep.mjs` as a detached child and exits 0 at once. The sweep reads new bytes of the project's transcript files (per-file byte cursors), extracts main-thread assistant `text` blocks, drops duplicates by `uuid`, and appends JSON lines to day files, all under a per-project directory lock. Everything is a small ES module in `lib/` that takes `env` and `homedir` as parameters, so tests never touch the real home.

**Tech Stack:** Node.js 22+ (ES modules, built-ins only), `node:test`. No npm dependencies, no build step.

**Spec:** `docs/superpowers/specs/2026-12-03-calligram-design.md` (Vietnamese, authoritative). This plan covers sections 5.2, 5.8, the `replies/`, `project.json` and `logs/` parts of 5.9, the collector lines of 5.10, the collector and deletion tests of section 6, and the cross-cutting rules of sections 2 and 5.1. Facts about transcripts and hooks: `docs/agent-work/research/2026-12-03-ai-output-history-sources.md` and `docs/agent-work/research/2026-12-03-claude-code-plugin-mechanics.md` (not in git; read them by path from the main checkout if present). Everything this plan needs from them is restated below.

## Global Constraints

- Node.js 22 or newer is the only runtime requirement. Zero npm dependencies, no install step, no build step. ES modules, tests with `node:test` run by `node --test`.
- Runs on macOS, Linux and Windows. Never build paths by string concatenation; use `node:path`. Never rely on the shell for anything except the one-line hook command.
- Code, comments, test names and commit messages are in English. The only user-facing text in this plan is the notice and the Node-missing message, in English.
- Plugin name `calligram`; manifest `defaultEnabled: false`, so right after install the plugin is off everywhere and saves nothing. Per-project enabling is Claude Code's own `enabledPlugins`; there is no switch of our own.
- Data lives in `~/.calligram/` (resolved with `os.homedir()`; env `CALLIGRAM_HOME` overrides), outside every repo, owner-only (dirs `0o700`, files `0o600`). Transcripts are read from `CLAUDE_CONFIG_DIR` if set, else `~/.claude`, in `projects/<slug>/`. Tests must never touch the real home or real transcripts.
- A project is its transcript folder name `<slug>`, taken from the hook input's `transcript_path`.
- Archive record, one JSON line per assistant `text` block, keys in this order: `{"v":1,"uuid","msg","session","ts","text"}`. `ts` keeps the transcript's ISO 8601 UTC string unchanged. Files are `replies/YYYY-MM-DD.jsonl`, partitioned by the machine's **local** calendar day of `ts`.
- Only main-thread assistant `text` blocks are archived. Skip thinking blocks, tool_use blocks, every `isSidechain` record, and the user's own messages. Text is stored verbatim.
- A `uuid` is archived at most once, across runs and across transcript files, and also when two sweeps of one project overlap.
- A half-written last transcript line is skipped and read again by the next sweep. Unknown record shapes are skipped and counted, never fatal.
- Deletion is respected: `project.json` may hold `forgetBefore` (ISO timestamp); a block whose `ts` is at or before it is never archived.
- Hooks never slow or break a session: start a detached child, exit 0. All errors go to `~/.calligram/logs/`; logs hold counts and error codes only, never reply text.
- Files that carry a format get `"v": 1`.
- No network access of any kind, no telemetry, no web server, no AI calls in this plan.

## Review Focus

Failure modes the spec implies but its own test list does not name, most likely first. Each is pinned by a test in the task shown.

1. **Garbage hook input** (empty stdin, non-JSON, no `transcript_path`, slug `..`, Windows backslash paths): hook exits 0, prints nothing, writes nothing outside `CALLIGRAM_HOME`. Pinned in Task 2 (slug parsing), Task 11 (`handleHook`), Task 12 (real process).
2. **Multi-byte text** (Vietnamese diacritics, emoji, `\n` inside a reply) split across read-chunk boundaries: archived byte for byte. Pinned in Task 6 and Task 9.
3. **Corrupt or unreadable `project.json`** (may hide a `forgetBefore`): the sweep fails closed and archives nothing rather than ignoring deletion. Pinned in Task 4 and Task 9.
4. **A transcript that shrinks, is replaced, or is deleted mid-run** (Claude Code's 30-day cleanup): no crash, no duplicates, the cursor is pruned. Pinned in Task 9.
5. **Leftovers of a crashed sweep** (stale lock directory, torn last line in a day file): later sweeps recover and never glue two records onto one line. Pinned in Task 7, Task 8, Task 10.

## File Structure

```
.claude-plugin/plugin.json      manifest (name, version, description, defaultEnabled:false)
hooks/hooks.json                three hook entries
bin/hook.mjs                    hook entry: Node-version gate, read stdin, call lib/hook.mjs, exit 0
bin/sweep.mjs                   sweep CLI: used by the hook (detached), the tests and the manual check
lib/paths.mjs                   data/config roots, per-project paths, slug rules
lib/log.mjs                     counts-only log lines
lib/fsutil.mjs                  ensureDir, readJsonFile, writeJsonAtomic
lib/project.mjs                 project.json: create if missing, read forgetBefore (fail closed)
lib/transcript.mjs              one transcript line -> reply / skip / unknown / invalid
lib/jsonl-reader.mjs            chunked line reader that reports byte offsets and unterminated tails
lib/archive.mjs                 local-day partition, uuid dedupe, append to day files
lib/lock.mjs                    directory lock with stale recovery
lib/cursors.mjs                 per-transcript byte cursors
lib/sweep.mjs                   the collector: orchestrates everything above
lib/notice.mjs                  one-time notice text, marker file
lib/hook.mjs                    hook logic: input -> slug, spawn sweep, notice
test/helpers/sandbox.mjs        temp dirs, fixture builders, archive/log readers
test/*.test.mjs                 one test file per module, named in each task
package.json                    "type":"module", engines, scripts.test
```

Data layout added by this plan (the spec's 5.9 tree gains a `state/` folder for collector-private files):

```
~/.calligram/logs/collector-YYYY-MM-DD.log
~/.calligram/projects/<slug>/project.json            {"v":1,"slug","path","name"} (+ "forgetBefore" set by plan 5)
~/.calligram/projects/<slug>/replies/YYYY-MM-DD.jsonl
~/.calligram/projects/<slug>/state/cursors.json      {"v":1,"files":{"<file>.jsonl":{"offset":N}}}
~/.calligram/projects/<slug>/state/notice.json       {"v":1,"version":1,"shownAt":ISO}
~/.calligram/projects/<slug>/state/sweep.lock/       lock directory
```

Transcript record fields the collector relies on (from the research; the format is undocumented, so every field is checked): an assistant line is `{"type":"assistant","uuid","sessionId","timestamp","isSidechain","isApiErrorMessage","message":{"id","role","model","content":[ONE block]}}`. Blocks: `{"type":"text","text"}`, `{"type":"thinking","thinking","signature"}`, `{"type":"tool_use","id","name","input"}`. Other record types (`user`, `attachment`, `system`, ...) are ignored. Files end every line with `\n`. Timestamps look like `2026-12-03T07:02:11.123Z`. Real folder names match `^[A-Za-z0-9._-]+$`.

---

### Task 1: Plugin skeleton, manifest, hooks.json, test helpers

**Files:**
- Create: `package.json`, `.claude-plugin/plugin.json`, `hooks/hooks.json`, `test/helpers/sandbox.mjs`
- Test: `test/manifest.test.mjs`

**Interfaces:**
- Consumes: nothing.
- Produces: `test/helpers/sandbox.mjs` exports, used by every later test:
  - `makeSandbox(): { root, home, claude, env, homedir, cleanup() }`. `root` is a `mkdtempSync` dir under `os.tmpdir()` and is the only directory created; `home` = `root/home` (the `CALLIGRAM_HOME`) and `claude` = `root/claude` (the `CLAUDE_CONFIG_DIR`) are paths only, created on demand by the code under test or by the fixture builders; `env` = `{ CALLIGRAM_HOME: home, CLAUDE_CONFIG_DIR: claude }` and nothing else; `homedir` = a function that throws `Error('real home touched')`; `cleanup()` removes `root` recursively.
  - `SLUG = '-tmp-proj'`.
  - `ts(minutes: number, base = '2026-12-03T07:00:00.000Z'): string` ISO string `base + minutes` (milliseconds kept).
  - `asst({ uuid, ts, text, msg = 'msg_1', session = 's1', block, sidechain = false, extra = {} }): object` one transcript assistant record in the shape above; `block` overrides the default `{type:'text', text}`; `extra` is merged on top of the record.
  - `userRec({ uuid, ts, text }): object`.
  - `writeTranscript(sb, slug, session, lines: Array<object|string>, { finalNewline = true } = {}): string` writes `claude/projects/<slug>/<session>.jsonl` (objects `JSON.stringify`-ed, strings verbatim, joined with `\n`, trailing `\n` unless `finalNewline` is false) and returns the path. `appendTranscript(path, lines, { finalNewline = true })` appends `lines.join('\n')` (plus `\n` when `finalNewline`) with no leading newline, so it can complete a half-written line; `lines: []` with `finalNewline: true` appends just `\n`.
  - `readArchive(sb, slug): { files: string[], records: object[] }`: sorted day-file names and every parseable line of every day file, unparsable lines skipped; `{ files: [], records: [] }` when the folder does not exist.
  - `readLogs(sb): string`: concatenated text of every file under `home/logs`, `''` if none.
  - `waitFor(fn: () => boolean, timeoutMs = 10000, stepMs = 50): Promise<void>`: polls, rejects on timeout.

- [ ] **Step 1: Write the failing test** `test/manifest.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
    assert.ok(c.command.includes(`node "\${CLAUDE_PLUGIN_ROOT}/bin/hook.mjs" ${arg}`), ev);
    assert.ok(c.timeout > 0);
  }
  assert.ok(h.SessionEnd[0].hooks[0].timeout <= 5); // Claude Code gives SessionEnd about 1.5 s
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
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node --test test/manifest.test.mjs`
Expected: FAIL with ENOENT for `.claude-plugin/plugin.json`.

- [ ] **Step 3: Create the files**
  - `package.json`: `{"name":"calligram","version":"0.1.0","private":true,"type":"module","engines":{"node":">=22"},"scripts":{"test":"node --test \"test/**/*.test.mjs\""}}`.
  - `.claude-plugin/plugin.json`: `name` `calligram`, `version` `0.1.0`, a one-line `description`, `defaultEnabled` `false`. Do **not** add `engines`, `author`, `license` or any other field (their semantics are unverified or belong to plan 6). Fields `name` and `defaultEnabled` were confirmed with `claude plugin validate` on Claude Code 2.1.335, which warns on unknown keys.
  - `hooks/hooks.json`: shape `{"hooks":{"SessionStart":[{"hooks":[{ ... }]}], "Stop":[...], "SessionEnd":[...]}}`, no `matcher` (every start source), each entry `{"type":"command","shell":"bash","timeout":N,"command":...}`. Timeouts in seconds: 10, 10, 2. Do not add a `powershell` key (not in the 2.1.335 hook schema). Command strings, exactly:
    - SessionStart: `if command -v node >/dev/null 2>&1; then node "${CLAUDE_PLUGIN_ROOT}/bin/hook.mjs" session-start; else printf '%s' '{"systemMessage":"Calligram needs Node.js 22 or newer on the PATH that Claude Code uses, so it is not saving anything. Install it from https://nodejs.org (or fix the PATH) and restart Claude Code."}'; fi`
    - Stop: `if command -v node >/dev/null 2>&1; then node "${CLAUDE_PLUGIN_ROOT}/bin/hook.mjs" stop; fi`
    - SessionEnd: same as Stop with `session-end`.
  - `test/helpers/sandbox.mjs`: implement the Interfaces above.

- [ ] **Step 4: Run tests, then validate the manifest**

Run: `node --test test/manifest.test.mjs` → PASS (4 tests; the PATH test is skipped on Windows).
Run: `claude plugin validate .` → prints `Validation passed` (warnings about author, README, license, icon are expected and belong to plan 6; do not use `--strict`).

- [ ] **Step 5: Commit**

```bash
git add docs/superpowers/plans
git commit -m "docs: add collector implementation plan"
git add package.json .claude-plugin hooks test
git commit -m "feat: plugin skeleton with manifest, hooks and test helpers"
```
(The spec and mockup are already committed on this branch; the first commit adds only this plan.)

---

### Task 2: Paths and slug rules

**Files:**
- Create: `lib/paths.mjs`
- Test: `test/paths.test.mjs`

**Interfaces:**
- Consumes: nothing.
- Produces (`lib/paths.mjs`), all pure:
  - `calligramHome(env, homedir = os.homedir): string` is `path.resolve(env.CALLIGRAM_HOME)` if set and non-empty, else `join(homedir(), '.calligram')`. `homedir` is not called when the env var is set.
  - `claudeConfigDir(env, homedir = os.homedir): string` same rule with `CLAUDE_CONFIG_DIR` and `.claude`.
  - `logsDir(home): string` is `join(home, 'logs')`.
  - `projectPaths(home, slug): { dir, projectJson, replies, state, cursors, notice, lock }`: `dir = join(home,'projects',slug)`, `projectJson = dir/project.json`, `replies = dir/replies`, `state = dir/state`, `cursors = state/cursors.json`, `notice = state/notice.json`, `lock = state/sweep.lock`.
  - `transcriptDir(claudeDir, slug): string` is `join(claudeDir, 'projects', slug)`.
  - `isSafeSlug(slug: unknown): boolean`: a string of 1..255 chars matching `^[A-Za-z0-9._-]+$`, not `.` or `..`.
  - `slugFromTranscriptPath(p: unknown): string | null`: splits `p` on both `/` and `\`, drops empty parts, takes the second to last part (the folder holding the file); returns it only if `isSafeSlug`, else `null`.

- [ ] **Step 1: Write the failing test** `test/paths.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { calligramHome, claudeConfigDir, logsDir, projectPaths, transcriptDir, isSafeSlug, slugFromTranscriptPath } from '../lib/paths.mjs';

const boom = () => { throw new Error('homedir must not be called'); };

test('CALLIGRAM_HOME overrides the home without asking the OS', () => {
  assert.equal(calligramHome({ CALLIGRAM_HOME: '/tmp/x' }, boom), path.resolve('/tmp/x'));
});
test('default data root is <homedir>/.calligram; an empty env var counts as unset', () => {
  assert.equal(calligramHome({}, () => '/h'), path.join('/h', '.calligram'));
  assert.equal(calligramHome({ CALLIGRAM_HOME: '' }, () => '/h'), path.join('/h', '.calligram'));
});
test('CLAUDE_CONFIG_DIR overrides ~/.claude', () => {
  assert.equal(claudeConfigDir({ CLAUDE_CONFIG_DIR: '/c' }, boom), path.resolve('/c'));
  assert.equal(claudeConfigDir({}, () => '/h'), path.join('/h', '.claude'));
});
test('projectPaths, logsDir and transcriptDir lay out the tree', () => {
  const p = projectPaths('/h', '-a-b');
  const dir = path.join('/h', 'projects', '-a-b');
  assert.deepEqual(p, { dir, projectJson: path.join(dir, 'project.json'), replies: path.join(dir, 'replies'),
    state: path.join(dir, 'state'), cursors: path.join(dir, 'state', 'cursors.json'),
    notice: path.join(dir, 'state', 'notice.json'), lock: path.join(dir, 'state', 'sweep.lock') });
  assert.equal(logsDir('/h'), path.join('/h', 'logs'));
  assert.equal(transcriptDir('/c', '-a-b'), path.join('/c', 'projects', '-a-b'));
});
test('isSafeSlug accepts real folder names and rejects traversal', () => {
  for (const ok of ['-Users-sang-Projects-my-drawing', 'C--Users-x']) assert.equal(isSafeSlug(ok), true, ok);
  for (const bad of ['', '.', '..', '../x', 'a/b', 'a\\b', 'a b', 'é', 'x'.repeat(256), null, 5]) assert.equal(isSafeSlug(bad), false, String(bad));
});
test('slugFromTranscriptPath handles POSIX and Windows paths and rejects bad input', () => {
  assert.equal(slugFromTranscriptPath('/home/u/.claude/projects/-home-u-app/0fb0e58a.jsonl'), '-home-u-app');
  assert.equal(slugFromTranscriptPath('C:\\Users\\u\\.claude\\projects\\C--Users-u-app\\abc.jsonl'), 'C--Users-u-app');
  for (const bad of ['/a/../x.jsonl', 'x.jsonl', '', undefined, 7, {}]) assert.equal(slugFromTranscriptPath(bad), null, String(bad));
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `node --test test/paths.test.mjs` → FAIL, module not found.
- [ ] **Step 3: Implement** the functions above in `lib/paths.mjs`.
- [ ] **Step 4: Run to verify it passes.** Run: `node --test test/paths.test.mjs` → PASS (6 tests).
- [ ] **Step 5: Commit**

```bash
git add lib/paths.mjs test/paths.test.mjs
git commit -m "feat: data and transcript path resolution with safe slug rules"
```

---

### Task 3: Counts-only logging

**Files:**
- Create: `lib/log.mjs`
- Test: `test/log.test.mjs`

**Interfaces:**
- Consumes: `logsDir` from Task 2.
- Produces: `logEvent(home: string, event: string, fields?: Record<string, unknown>, now?: Date): void`. Appends one JSON line `{"ts": <now ISO>, "event": event, ...kept fields}` to `logsDir(home)/collector-YYYY-MM-DD.log` (UTC date of `now`; creates dirs `0o700`, file `0o600`). Keeps only fields whose value is a finite number, a boolean, or a string of at most 80 chars with no newline; everything else is dropped. Never throws (any error is swallowed). Callers pass counts, slugs and error codes only. Errors are logged by `err.code ?? err.name`, never by message, because `JSON.parse` messages quote input.

- [ ] **Step 1: Write the failing test** `test/log.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { logEvent } from '../lib/log.mjs';

test('writes one JSON line to logs/collector-<UTC date>.log', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  logEvent(sb.home, 'sweep_done', { written: 3, ok: true, slug: '-a' }, new Date('2026-12-03T23:59:59.000Z'));
  assert.deepEqual(readdirSync(path.join(sb.home, 'logs')), ['collector-2026-12-03.log']);
  const line = JSON.parse(readFileSync(path.join(sb.home, 'logs', 'collector-2026-12-03.log'), 'utf8').trim());
  assert.deepEqual(line, { ts: '2026-12-03T23:59:59.000Z', event: 'sweep_done', written: 3, ok: true, slug: '-a' });
});
test('drops long strings, multi-line strings and objects so reply text cannot leak', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  logEvent(sb.home, 'x', { a: 'y'.repeat(81), b: 'two\nlines', c: { text: 'hi' }, d: [1], n: NaN, keep: 'ok' });
  const line = JSON.parse(readFileSync(path.join(sb.home, 'logs', readdirSync(path.join(sb.home, 'logs'))[0]), 'utf8').trim());
  assert.deepEqual(Object.keys(line).sort(), ['event', 'keep', 'ts']);
});
test('never throws, even when the log directory cannot be created', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const blocker = path.join(sb.root, 'file'); writeFileSync(blocker, 'x');
  assert.doesNotThrow(() => logEvent(blocker, 'x', {}));
});
test('log files are owner-only on POSIX', { skip: process.platform === 'win32' }, (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  logEvent(sb.home, 'x');
  const dir = path.join(sb.home, 'logs');
  assert.equal(statSync(dir).mode & 0o077, 0);
  assert.equal(statSync(path.join(dir, readdirSync(dir)[0])).mode & 0o077, 0);
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `node --test test/log.test.mjs` → FAIL, module not found.
- [ ] **Step 3: Implement** `logEvent` in `lib/log.mjs` (a small private `mkdir` helper is fine here; Task 4 introduces the shared `ensureDir`, so do not import from `lib/fsutil.mjs` yet).
- [ ] **Step 4: Run to verify it passes.** Run: `node --test test/log.test.mjs` → PASS (4 tests).
- [ ] **Step 5: Commit**

```bash
git add lib/log.mjs test/log.test.mjs
git commit -m "feat: counts-only collector log"
```

---

### Task 4: File helpers and project.json (fail-closed)

**Files:**
- Create: `lib/fsutil.mjs`, `lib/project.mjs`
- Test: `test/project.test.mjs`

**Interfaces:**
- Consumes: `projectPaths` (Task 2).
- Produces:
  - `lib/fsutil.mjs`: `ensureDir(dir): void` (recursive, mode `0o700`); `readJsonFile(file): { ok: true, value } | { ok: false, code: string }` where `code` is `'ENOENT'`, `'PARSE'`, or another errno code; `writeJsonAtomic(file, value): void` (write `file.<pid>.tmp` with mode `0o600`, then `renameSync` over `file`).
  - `lib/project.mjs`: `loadProject(paths: ProjectPaths, init: { slug: string, cwd: string | null }): { ok: true, forgetBeforeMs: number | null } | { ok: false, reason: 'unreadable' | 'bad_forget_before' }`.
    - Missing `project.json`: create it as `{ "v": 1, "slug", "path": cwd, "name": <last segment of cwd, split on / and \, or slug when cwd is null> }` and return `forgetBeforeMs: null`.
    - Existing file: never rewritten. Not valid JSON, or not a plain object: `unreadable`. `forgetBefore` absent or `null`: `forgetBeforeMs: null`. A string that `Date.parse` accepts: its milliseconds. Anything else (non-string, unparsable string): `bad_forget_before`.

- [ ] **Step 1: Write the failing test** `test/project.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { ensureDir, readJsonFile, writeJsonAtomic } from '../lib/fsutil.mjs';
import { loadProject } from '../lib/project.mjs';

const mk = (t, slug = '-app') => { const sb = makeSandbox(); t.after(sb.cleanup); const p = projectPaths(sb.home, slug); ensureDir(p.dir); return p; };
const created = (p) => JSON.parse(readFileSync(p.projectJson, 'utf8'));

test('creates project.json from the cwd when missing, handling POSIX and Windows paths', (t) => {
  const p = mk(t);
  assert.deepEqual(loadProject(p, { slug: '-app', cwd: '/work/app' }), { ok: true, forgetBeforeMs: null });
  assert.deepEqual(created(p), { v: 1, slug: '-app', path: '/work/app', name: 'app' });
  const w = mk(t, 'w'); loadProject(w, { slug: 'w', cwd: 'C:\\work\\win-app' });
  assert.equal(created(w).name, 'win-app');
  const n = mk(t, 'n'); loadProject(n, { slug: 'n', cwd: null });
  assert.deepEqual(created(n), { v: 1, slug: 'n', path: null, name: 'n' });
});
test('never rewrites an existing project.json and returns forgetBefore in ms', (t) => {
  const p = mk(t);
  const body = JSON.stringify({ v: 1, slug: '-app', path: '/old', name: 'old', forgetBefore: '2026-12-03T07:00:00.000Z', excludedSessions: ['s1'] });
  writeFileSync(p.projectJson, body);
  assert.deepEqual(loadProject(p, { slug: '-app', cwd: '/new' }), { ok: true, forgetBeforeMs: Date.parse('2026-12-03T07:00:00.000Z') });
  assert.equal(readFileSync(p.projectJson, 'utf8'), body);
});
test('forgetBefore null or absent means no cut-off', (t) => {
  const p = mk(t);
  writeFileSync(p.projectJson, '{"v":1,"forgetBefore":null}');
  assert.equal(loadProject(p, { slug: '-app', cwd: null }).forgetBeforeMs, null);
});
test('fails closed: corrupt JSON, a non-object, or a bad forgetBefore', (t) => {
  const p = mk(t);
  for (const [body, reason] of [['{"v":1,"forgetBe', 'unreadable'], ['[1]', 'unreadable'], ['{"forgetBefore":"yesterday"}', 'bad_forget_before'], ['{"forgetBefore":5}', 'bad_forget_before']]) {
    writeFileSync(p.projectJson, body);
    assert.deepEqual(loadProject(p, { slug: '-app', cwd: null }), { ok: false, reason }, body);
    assert.equal(readFileSync(p.projectJson, 'utf8'), body);
  }
});
test('writeJsonAtomic leaves no temp file; readJsonFile reports ENOENT and PARSE', (t) => {
  const p = mk(t);
  const f = path.join(p.dir, 'a.json');
  assert.deepEqual(readJsonFile(f), { ok: false, code: 'ENOENT' });
  writeJsonAtomic(f, { v: 1 });
  assert.deepEqual(readJsonFile(f), { ok: true, value: { v: 1 } });
  assert.deepEqual(readdirSync(p.dir), ['a.json']);
  writeFileSync(f, '{'); assert.deepEqual(readJsonFile(f), { ok: false, code: 'PARSE' });
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `node --test test/project.test.mjs` → FAIL, module not found.
- [ ] **Step 3: Implement** `lib/fsutil.mjs` and `lib/project.mjs` as specified. Then change `lib/log.mjs` to use `ensureDir` from `lib/fsutil.mjs` instead of its private helper (behaviour unchanged).
- [ ] **Step 4: Run to verify it passes.** Run: `node --test test/project.test.mjs test/log.test.mjs` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/fsutil.mjs lib/project.mjs lib/log.mjs test/project.test.mjs
git commit -m "feat: project.json loader that fails closed on unreadable deletion marker"
```

---

### Task 5: Transcript line parser

**Files:**
- Create: `lib/transcript.mjs`
- Test: `test/transcript.test.mjs`

**Interfaces:**
- Consumes: nothing.
- Produces: `parseTranscriptLine(line: string, fileSession: string): ParseResult` where
  `ParseResult = { kind: 'reply', reply: { uuid, msg: string|null, session, ts, text } } | { kind: 'skip', reason: 'ignored'|'sidechain'|'synthetic'|'nonText'|'empty' } | { kind: 'unknown' } | { kind: 'invalid' }`.
  Rules, applied in this order:
  1. `JSON.parse` throws → `invalid`.
  2. Parsed value is not a plain object → `unknown`.
  3. `type !== 'assistant'` → `skip/ignored` (this includes record types the collector has never seen).
  4. `isSidechain === true` → `skip/sidechain`.
  5. `isApiErrorMessage === true` or `message.model === '<synthetic>'` → `skip/synthetic` (Claude Code's own error and placeholder lines, not Claude's words).
  6. `uuid` not a non-empty string, `message` not an object, `message.content` not an array, or `timestamp` not a string that `Date.parse` accepts → `unknown`.
  7. Any content block that is not an object, or a `type:'text'` block whose `text` is not a string → `unknown`.
  8. No `text` blocks → `skip/nonText`. The text blocks joined with `"\n\n"` (a record has exactly one block in all observed data; joining is the safe fallback) that are empty after `trim()` → `skip/empty`.
  9. Otherwise `reply`: `uuid`; `msg` = `message.id` if a string else `null`; `session` = `sessionId` if a non-empty string else `fileSession`; `ts` = `timestamp` unchanged; `text` unchanged.

- [ ] **Step 1: Write the failing test** `test/transcript.test.mjs`

```js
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
  for (const s of ['42', 'null', '[1]', line({ type: 'assistant' }), line(noUuid), line(strContent), line(badTs), line(badBlock)])
    assert.deepEqual(P(s, 'f'), { kind: 'unknown' }, s);
});
test('invalid JSON is reported as invalid', () => {
  assert.deepEqual(P('{"type":"assistant","uuid":"u1","times', 'f'), { kind: 'invalid' });
});
test('several text blocks in one record are joined with a blank line', () => {
  const rec = asst({ uuid: 'u', ts: ts(1), text: 'a' }); rec.message.content = [{ type: 'text', text: 'a' }, { type: 'tool_use', id: 'x', name: 'n', input: {} }, { type: 'text', text: 'b' }];
  assert.equal(P(line(rec), 'f').reply.text, 'a\n\nb');
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `node --test test/transcript.test.mjs` → FAIL, module not found.
- [ ] **Step 3: Implement** `parseTranscriptLine` in `lib/transcript.mjs` following the ordered rules.
- [ ] **Step 4: Run to verify it passes.** Run: `node --test test/transcript.test.mjs` → PASS (6 tests).
- [ ] **Step 5: Commit**

```bash
git add lib/transcript.mjs test/transcript.test.mjs
git commit -m "feat: parse transcript lines into replies, skips or unknown shapes"
```

---

### Task 6: Chunked line reader with byte offsets

**Files:**
- Create: `lib/jsonl-reader.mjs`
- Test: `test/jsonl-reader.test.mjs`

**Interfaces:**
- Consumes: nothing.
- Produces: `readLinesFrom(file: string, offset = 0, chunkBytes = 1 << 20): Generator<{ line: string, end: number, terminated: boolean }>`. Reads the file synchronously in chunks starting at byte `offset`. Splits on the byte `0x0A` and decodes UTF-8 only from whole lines, so a multi-byte character cut by a chunk boundary is never corrupted. `end` is the absolute byte offset just after the line's `\n` (or the end of file for an unterminated last line). A last line without `\n` is yielded with `terminated: false`. Empty lines are skipped. A missing file throws the native `ENOENT` error on the first `next()`.

- [ ] **Step 1: Write the failing test** `test/jsonl-reader.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { readLinesFrom } from '../lib/jsonl-reader.mjs';

const mk = (t, body) => { const sb = makeSandbox(); t.after(sb.cleanup); const f = path.join(sb.root, 'f.jsonl'); writeFileSync(f, body); return f; };

test('yields terminated lines with absolute end offsets and skips empty lines', (t) => {
  const f = mk(t, 'ab\n\ncde\n');
  assert.deepEqual([...readLinesFrom(f)], [{ line: 'ab', end: 3, terminated: true }, { line: 'cde', end: 8, terminated: true }]);
});
test('flags an unterminated tail and ends at end of file', (t) => {
  const f = mk(t, 'ab\ncd');
  assert.deepEqual([...readLinesFrom(f)], [{ line: 'ab', end: 3, terminated: true }, { line: 'cd', end: 5, terminated: false }]);
});
test('starts at a byte offset', (t) => {
  const f = mk(t, 'ab\ncd\nef\n');
  assert.deepEqual([...readLinesFrom(f, 3)].map((x) => x.line), ['cd', 'ef']);
});
test('multi-byte text split across chunk boundaries is decoded intact', (t) => {
  const body = 'Mình đã sửa lỗi 👋 xong\nHôm nay trời đẹp 🌤️\n'.repeat(50);
  const f = mk(t, body);
  const big = [...readLinesFrom(f)], tiny = [...readLinesFrom(f, 0, 5)];
  assert.deepEqual(tiny, big);
  assert.equal(big.map((x) => x.line).join('\n') + '\n', body);
  assert.equal(big.at(-1).end, Buffer.byteLength(body));
});
test('a missing file throws ENOENT', () => {
  assert.throws(() => [...readLinesFrom('/nonexistent/x.jsonl')], { code: 'ENOENT' });
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `node --test test/jsonl-reader.test.mjs` → FAIL, module not found.
- [ ] **Step 3: Implement** `readLinesFrom` with `openSync`/`readSync`, a carried `Buffer` for the partial line, and `closeSync` in a `finally` (generator `return()` must close the descriptor).
- [ ] **Step 4: Run to verify it passes.** Run: `node --test test/jsonl-reader.test.mjs` → PASS (5 tests).
- [ ] **Step 5: Commit**

```bash
git add lib/jsonl-reader.mjs test/jsonl-reader.test.mjs
git commit -m "feat: chunked JSONL reader with byte offsets"
```

---

### Task 7: Archive (local-day partition, dedupe, append)

**Files:**
- Create: `lib/archive.mjs`
- Test: `test/archive.test.mjs`

**Interfaces:**
- Consumes: nothing from other tasks (it takes a `replies` directory path; `ensureDir` from Task 4 is used to create it).
- Produces (`lib/archive.mjs`):
  - `localDay(ts: string, tz?: string): string`: `YYYY-MM-DD` of `ts` in IANA zone `tz` (system zone when omitted). Build it with `Intl.DateTimeFormat(...).formatToParts`, not from a locale's date string.
  - `neighbourDays(ts: string): string[]`: the UTC dates of `ts - 24h`, `ts`, `ts + 24h`, in that order. Any local date of `ts` in any zone is one of these, so dedupe still works after the machine changes time zone.
  - `createDedupe(repliesDir: string): { has(reply): boolean, add(reply): void }`: `has` is true if the uuid was `add`ed in this object, or appears in any of the day files named by `neighbourDays(reply.ts)` (each file read at most once per object, unparsable lines skipped).
  - `appendRecords(repliesDir: string, replies: ParsedReply[], tz?: string): number`: stable-sorts by `Date.parse(ts)`, groups by `localDay(ts, tz)`, and for each day appends `JSON.stringify({ v: 1, uuid, msg, session, ts, text }) + '\n'` lines in one `appendFileSync` (mode `0o600`). If the day file exists and does not end with `\n` (a torn line from a crash), first writes `\n` so records never share a line. Returns the number of records written.

- [ ] **Step 1: Write the failing test** `test/archive.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { ensureDir } from '../lib/fsutil.mjs';
import { localDay, neighbourDays, createDedupe, appendRecords } from '../lib/archive.mjs';

const R = (uuid, ts, text = 't') => ({ uuid, msg: 'm', session: 's', ts, text });
const dir = (t) => { const sb = makeSandbox(); t.after(sb.cleanup); const d = path.join(sb.root, 'replies'); ensureDir(d); return d; };

test('localDay follows the time zone, not UTC', () => {
  assert.equal(localDay('2026-12-03T23:30:00.000Z', 'Asia/Ho_Chi_Minh'), '2026-12-04');
  assert.equal(localDay('2026-12-03T23:30:00.000Z', 'America/Los_Angeles'), '2026-12-03');
  assert.equal(localDay('2026-12-03T02:00:00.000Z', 'America/Los_Angeles'), '2026-12-02');
  assert.equal(localDay('2026-12-03T02:00:00.000Z', 'UTC'), '2026-12-03');
});
test('neighbourDays covers the UTC day before and after', () => {
  assert.deepEqual(neighbourDays('2026-12-03T07:02:11.123Z'), ['2026-12-02', '2026-12-03', '2026-12-04']);
});
test('appendRecords writes the spec record shape, sorted by time, one file per local day', (t) => {
  const d = dir(t);
  const n = appendRecords(d, [R('b', '2026-12-03T10:00:00.000Z', 'later'), R('a', '2026-12-03T09:00:00.000Z', 'early'), R('c', '2026-12-04T23:30:00.000Z')], 'Asia/Ho_Chi_Minh');
  assert.equal(n, 3);
  assert.deepEqual(readdirSync(d).sort(), ['2026-12-03.jsonl', '2026-12-05.jsonl']);
  const lines = readFileSync(path.join(d, '2026-12-03.jsonl'), 'utf8').trim().split('\n');
  assert.equal(lines[0], '{"v":1,"uuid":"a","msg":"m","session":"s","ts":"2026-12-03T09:00:00.000Z","text":"early"}');
  assert.equal(JSON.parse(lines[1]).uuid, 'b');
});
test('createDedupe sees uuids in existing day files, in this run, and in neighbouring days', (t) => {
  const d = dir(t);
  appendRecords(d, [R('old', '2026-12-03T22:00:00.000Z')], 'UTC');           // file 2026-12-03
  const dd = createDedupe(d);
  assert.equal(dd.has(R('old', '2026-12-03T22:00:00.000Z')), true);
  assert.equal(dd.has(R('old', '2026-12-04T01:00:00.000Z')), true);           // matches by uuid; 12-03 is a neighbour day of 12-04
  assert.equal(dd.has(R('new', '2026-12-03T22:00:00.000Z')), false);
  dd.add(R('new', '2026-12-03T22:00:00.000Z'));
  assert.equal(dd.has(R('new', '2026-12-03T22:00:00.000Z')), true);
});
test('a record archived under one time zone is still found after the zone changes', (t) => {
  const d = dir(t);
  appendRecords(d, [R('u', '2026-12-03T23:30:00.000Z')], 'America/Los_Angeles');   // 2026-12-03.jsonl
  assert.equal(localDay('2026-12-03T23:30:00.000Z', 'Asia/Ho_Chi_Minh'), '2026-12-04');
  assert.equal(createDedupe(d).has(R('u', '2026-12-03T23:30:00.000Z')), true);
});
test('a torn last line never gets a record glued onto it', (t) => {
  const d = dir(t);
  writeFileSync(path.join(d, '2026-12-03.jsonl'), '{"v":1,"uuid":"torn"');
  appendRecords(d, [R('a', '2026-12-03T09:00:00.000Z')], 'UTC');
  const lines = readFileSync(path.join(d, '2026-12-03.jsonl'), 'utf8').split('\n');
  assert.equal(lines[0], '{"v":1,"uuid":"torn"');
  assert.equal(JSON.parse(lines[1]).uuid, 'a');
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `node --test test/archive.test.mjs` → FAIL, module not found.
- [ ] **Step 3: Implement** the four functions in `lib/archive.mjs`. Cache one `Intl.DateTimeFormat` per `tz`.
- [ ] **Step 4: Run to verify it passes.** Run: `node --test test/archive.test.mjs` → PASS (6 tests).
- [ ] **Step 5: Commit**

```bash
git add lib/archive.mjs test/archive.test.mjs
git commit -m "feat: day-partitioned archive with uuid dedupe and torn-line repair"
```

---

### Task 8: Directory lock and cursors

**Files:**
- Create: `lib/lock.mjs`, `lib/cursors.mjs`
- Test: `test/lock.test.mjs`, `test/cursors.test.mjs`

**Interfaces:**
- Consumes: `readJsonFile`, `writeJsonAtomic`, `ensureDir` (Task 4); `ProjectPaths` (Task 2).
- Produces:
  - `lib/lock.mjs`: `withLock<T>(lockDir: string, fn: () => T | Promise<T>, opts?: { timeoutMs = 30000, staleMs = 600000, pollMs = 50 }): Promise<{ acquired: true, value: T } | { acquired: false }>`. Acquire with non-recursive `mkdirSync(lockDir)` (atomic on all three OSes; the parent must exist). On `EEXIST`: if the lock dir's mtime is older than `staleMs`, `rmSync` it and retry at once; otherwise wait `pollMs` and retry until `timeoutMs`, then return `{ acquired: false }`. Always remove the lock in `finally`, also when `fn` throws (the error propagates). Comment: `shortcut: two processes can both clear the same stale lock; the crash-plus-simultaneous-start case is rare, upgrade to pid liveness if it ever bites`.
  - `lib/cursors.mjs`: `loadCursors(paths): Record<string, { offset: number }>` reads `paths.cursors` (`{"v":1,"files":{...}}`), returning `{}` when missing, corrupt, or `v` is not 1 (a full re-scan is safe because of uuid dedupe). `saveCursors(paths, cursors): void` writes `{ v: 1, files: cursors }` with `writeJsonAtomic`.

- [ ] **Step 1: Write the failing tests**

`test/lock.test.mjs`:
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, utimesSync } from 'node:fs';
import path from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { withLock } from '../lib/lock.mjs';

const lockPath = (t) => { const sb = makeSandbox(); t.after(sb.cleanup); return path.join(sb.root, 'sweep.lock'); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('runs fn under the lock and releases it, also when fn throws', async (t) => {
  const l = lockPath(t);
  assert.deepEqual(await withLock(l, () => { assert.ok(existsSync(l)); return 7; }), { acquired: true, value: 7 });
  assert.equal(existsSync(l), false);
  await assert.rejects(withLock(l, () => { throw new Error('boom'); }), /boom/);
  assert.equal(existsSync(l), false);
});
test('a second caller waits for the first and never overlaps it', async (t) => {
  const l = lockPath(t); const order = [];
  const a = withLock(l, async () => { order.push('a1'); await sleep(150); order.push('a2'); });
  await sleep(20);
  const b = withLock(l, () => { order.push('b'); }, { pollMs: 10 });
  await Promise.all([a, b]);
  assert.deepEqual(order, ['a1', 'a2', 'b']);
});
test('gives up after timeoutMs without running fn', async (t) => {
  const l = lockPath(t); mkdirSync(l);
  let ran = false;
  assert.deepEqual(await withLock(l, () => { ran = true; }, { timeoutMs: 100, pollMs: 10 }), { acquired: false });
  assert.equal(ran, false);
});
test('recovers a stale lock left by a crashed sweep', async (t) => {
  const l = lockPath(t); mkdirSync(l);
  const old = new Date(Date.now() - 3600_000); utimesSync(l, old, old);
  assert.deepEqual(await withLock(l, () => 'ok', { staleMs: 60_000 }), { acquired: true, value: 'ok' });
});
```

`test/cursors.test.mjs`:
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { makeSandbox } from './helpers/sandbox.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { ensureDir } from '../lib/fsutil.mjs';
import { loadCursors, saveCursors } from '../lib/cursors.mjs';

const setup = (t) => { const sb = makeSandbox(); t.after(sb.cleanup); const p = projectPaths(sb.home, '-a'); ensureDir(p.state); return p; };

test('round-trips cursors', (t) => {
  const p = setup(t);
  assert.deepEqual(loadCursors(p), {});
  saveCursors(p, { 'a.jsonl': { offset: 12 } });
  assert.deepEqual(loadCursors(p), { 'a.jsonl': { offset: 12 } });
});
test('a corrupt or foreign-version cursor file means a full rescan, not a crash', (t) => {
  const p = setup(t);
  writeFileSync(p.cursors, '{nope'); assert.deepEqual(loadCursors(p), {});
  writeFileSync(p.cursors, '{"v":2,"files":{"a":{"offset":1}}}'); assert.deepEqual(loadCursors(p), {});
});
```

- [ ] **Step 2: Run to verify they fail.** Run: `node --test test/lock.test.mjs test/cursors.test.mjs` → FAIL, modules not found.
- [ ] **Step 3: Implement** `withLock` and the cursor functions.
- [ ] **Step 4: Run to verify they pass.** Run: `node --test test/lock.test.mjs test/cursors.test.mjs` → PASS (6 tests).
- [ ] **Step 5: Commit**

```bash
git add lib/lock.mjs lib/cursors.mjs test/lock.test.mjs test/cursors.test.mjs
git commit -m "feat: directory lock with stale recovery and per-file cursors"
```

---

### Task 9: The sweep (collector core)

**Files:**
- Create: `lib/sweep.mjs`
- Test: `test/sweep.test.mjs`

**Interfaces:**
- Consumes: Task 2 (`calligramHome`, `claudeConfigDir`, `projectPaths`, `transcriptDir`, `isSafeSlug`), Task 3 `logEvent`, Task 4 (`ensureDir`, `loadProject`), Task 5 `parseTranscriptLine`, Task 6 `readLinesFrom`, Task 7 (`createDedupe`, `appendRecords`), Task 8 (`withLock`, `loadCursors`, `saveCursors`).
- Produces: `sweep(opts): Promise<SweepResult>` from `lib/sweep.mjs`, where
  - `opts = { slug: string, cwd?: string | null, env: Record<string, string | undefined>, homedir?: () => string, tz?: string, now?: () => Date, lock?: { timeoutMs?, staleMs?, pollMs? } }`
  - `SweepResult = { ok: true, stats: Stats } | { ok: false, reason: 'bad_slug' | 'lock_timeout' | 'project_unreadable' | 'bad_forget_before' | 'error', code?: string }`
  - `Stats = { files, linesRead, written, duplicates, forgotten, sidechain, synthetic, nonText, empty, ignored, unknown, invalid, partialTail }`, all integers. `ignored` counts every non-assistant record; `unknown` counts only malformed assistant records and non-object lines; `invalid` counts newline-terminated lines that are not JSON; `partialTail` counts unterminated last lines that were not yet valid JSON.
  - Later plans (the worker, the search command, session-start injection) rely on this on-disk contract: day files are append-only and approximately time-ordered (strictly ordered within one sweep); readers that need strict order sort by `ts`. A reader must skip any line that does not parse.

- [ ] **Step 1: Write the failing test** `test/sweep.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, readdirSync, rmSync, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { makeSandbox, SLUG, ts, asst, userRec, writeTranscript, appendTranscript, readArchive, readLogs } from './helpers/sandbox.mjs';
import { sweep } from '../lib/sweep.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { loadCursors } from '../lib/cursors.mjs';

const T = (t) => { const sb = makeSandbox(); t.after(sb.cleanup); return sb; };
const run = (sb, o = {}) => sweep({ slug: SLUG, cwd: '/work/app', env: sb.env, homedir: sb.homedir, tz: 'UTC', ...o });
const rec = (n, text, o = {}) => asst({ uuid: `u${n}`, ts: ts(n), text, ...o });
const pick = (s, ks) => Object.fromEntries(ks.map((k) => [k, s[k]]));

test('blocks of one message are linked through msg; thinking and tool_use between them are skipped', async (t) => {
  const sb = T(t);
  writeTranscript(sb, SLUG, 's1', [rec(1, 'first', { msg: 'msg_A' }),
    asst({ uuid: 'u2', ts: ts(2), msg: 'msg_A', block: { type: 'thinking', thinking: 'x', signature: 's' } }),
    asst({ uuid: 'u3', ts: ts(3), msg: 'msg_A', block: { type: 'tool_use', id: 't', name: 'Bash', input: {} } }),
    rec(4, 'second', { msg: 'msg_A' }), rec(5, 'third', { msg: 'msg_B' })]);
  const r = await run(sb);
  assert.deepEqual(readArchive(sb, SLUG).records.map((x) => [x.uuid, x.msg, x.text]), [['u1', 'msg_A', 'first'], ['u4', 'msg_A', 'second'], ['u5', 'msg_B', 'third']]);
  assert.deepEqual(pick(r.stats, ['written', 'nonText']), { written: 3, nonText: 2 });
});
test('a uuid repeated across two transcript files is archived once', async (t) => {
  const sb = T(t);
  writeTranscript(sb, SLUG, 's1', [rec(1, 'a'), rec(2, 'b')]);
  writeTranscript(sb, SLUG, 's2', [rec(1, 'a'), rec(3, 'c')]); // resumed copy repeats u1
  const r = await run(sb);
  assert.deepEqual(readArchive(sb, SLUG).records.map((x) => x.uuid), ['u1', 'u2', 'u3']);
  assert.deepEqual(pick(r.stats, ['written', 'duplicates']), { written: 3, duplicates: 1 });
});
test('sidechain, user, synthetic and API-error records are skipped', async (t) => {
  const sb = T(t);
  writeTranscript(sb, SLUG, 's1', [rec(1, 'keep'), rec(2, 'agent', { sidechain: true }), userRec({ uuid: 'u3', ts: ts(3), text: 'q' }),
    rec(4, 'API Error', { extra: { isApiErrorMessage: true } })]);
  const r = await run(sb);
  assert.deepEqual(readArchive(sb, SLUG).records.map((x) => x.text), ['keep']);
  assert.deepEqual(pick(r.stats, ['sidechain', 'ignored', 'synthetic']), { sidechain: 1, ignored: 1, synthetic: 1 });
});
test('a half-written last line is skipped, then picked up by the next sweep', async (t) => {
  const sb = T(t);
  const full = JSON.stringify(rec(3, 'third'));
  const f = writeTranscript(sb, SLUG, 's1', [rec(1, 'one'), rec(2, 'two'), full.slice(0, 40)], { finalNewline: false });
  const r1 = await run(sb);
  assert.deepEqual(pick(r1.stats, ['written', 'partialTail', 'invalid']), { written: 2, partialTail: 1, invalid: 0 });
  appendTranscript(f, [full.slice(40)], { finalNewline: true });
  const r2 = await run(sb);
  assert.equal(r2.stats.written, 1);
  assert.deepEqual(readArchive(sb, SLUG).records.map((x) => x.uuid), ['u1', 'u2', 'u3']);
});
test('a complete last line that only lacks its newline is accepted once', async (t) => {
  const sb = T(t);
  const f = writeTranscript(sb, SLUG, 's1', [rec(1, 'one'), rec(2, 'two')], { finalNewline: false });
  assert.equal((await run(sb)).stats.written, 2);
  appendTranscript(f, [], { finalNewline: true }); // the newline arrives late
  assert.equal((await run(sb)).stats.written, 0);
});
test('unknown record shapes are skipped and counted without crashing', async (t) => {
  const sb = T(t);
  const noUuid = rec(9, 'x'); delete noUuid.uuid;
  writeTranscript(sb, SLUG, 's1', ['42', JSON.stringify(noUuid), JSON.stringify(rec(8, 'x', { extra: { timestamp: 'nope' } })),
    JSON.stringify({ type: 'assistant', uuid: 'c', timestamp: ts(7), message: { content: 'str' } }),
    '{"type":"hologram"}', '{oops', JSON.stringify(rec(1, 'ok'))]);
  const r = await run(sb);
  assert.deepEqual(pick(r.stats, ['unknown', 'invalid', 'ignored', 'written']), { unknown: 4, invalid: 1, ignored: 1, written: 1 });
});
test('days are partitioned by the local calendar day under two time zones', async (t) => {
  const mk = () => { const sb = T(t); writeTranscript(sb, SLUG, 's1', [asst({ uuid: 'a', ts: '2026-12-03T23:30:00.000Z', text: 'late' }), asst({ uuid: 'b', ts: '2026-12-03T02:00:00.000Z', text: 'early' })]); return sb; };
  const vn = mk(); await run(vn, { tz: 'Asia/Ho_Chi_Minh' });
  assert.deepEqual(readArchive(vn, SLUG).files, ['2026-12-03.jsonl', '2026-12-04.jsonl']);
  const la = mk(); await run(la, { tz: 'America/Los_Angeles' });
  assert.deepEqual(readArchive(la, SLUG).files, ['2026-12-02.jsonl', '2026-12-03.jsonl']);
});
test('running the sweep twice adds nothing and leaves the files byte-identical', async (t) => {
  const sb = T(t);
  writeTranscript(sb, SLUG, 's1', [rec(1, 'a'), rec(2, 'b')]);
  await run(sb);
  const dir = projectPaths(sb.home, SLUG).replies;
  const before = readdirSync(dir).map((f) => readFileSync(path.join(dir, f), 'utf8'));
  const r = await run(sb);
  assert.equal(r.stats.written, 0);
  assert.deepEqual(readdirSync(dir).map((f) => readFileSync(path.join(dir, f), 'utf8')), before);
});
test('a reply appended later is archived by the next sweep, once', async (t) => {
  const sb = T(t);
  const f = writeTranscript(sb, SLUG, 's1', [rec(1, 'a')]);
  await run(sb);
  appendTranscript(f, [rec(2, 'b')]);
  assert.equal((await run(sb)).stats.written, 1);
  assert.equal((await run(sb)).stats.written, 0);
  assert.equal(readArchive(sb, SLUG).records.length, 2);
});
test('forgetBefore is honoured, inclusive, even though transcripts still hold older text', async (t) => {
  const sb = T(t);
  const p = projectPaths(sb.home, SLUG);
  mkdirSync(p.dir, { recursive: true });
  writeFileSync(p.projectJson, JSON.stringify({ v: 1, slug: SLUG, forgetBefore: ts(2) }));
  writeTranscript(sb, SLUG, 's1', [rec(1, 'gone'), rec(2, 'gone too (equal)'), rec(3, 'kept')]);
  const r = await run(sb);
  assert.deepEqual(readArchive(sb, SLUG).records.map((x) => x.text), ['kept']);
  assert.equal(r.stats.forgotten, 2);
});
test('the first sweep of a newly enabled project imports everything the transcripts hold', async (t) => {
  const sb = T(t);
  const day = (d, n) => asst({ uuid: `d${d}-${n}`, ts: `2026-11-${String(d).padStart(2, '0')}T09:0${n}:00.000Z`, text: `day ${d} reply ${n}` });
  writeTranscript(sb, SLUG, 'a', [day(8, 1), day(8, 2), day(20, 1)]);
  writeTranscript(sb, SLUG, 'b', [day(25, 1), day(30, 1)]);
  writeTranscript(sb, SLUG, 'c', [asst({ uuid: 'dec', ts: '2026-12-03T09:00:00.000Z', text: 'today' }), day(8, 1)]);
  const r = await run(sb);
  assert.deepEqual(pick(r.stats, ['files', 'written', 'duplicates']), { files: 3, written: 6, duplicates: 1 });
  assert.deepEqual(readArchive(sb, SLUG).files, ['2026-11-08.jsonl', '2026-11-20.jsonl', '2026-11-25.jsonl', '2026-11-30.jsonl', '2026-12-03.jsonl']);
  assert.deepEqual(JSON.parse(readFileSync(projectPaths(sb.home, SLUG).projectJson, 'utf8')), { v: 1, slug: SLUG, path: '/work/app', name: 'app' });
});
test('logs contain counts but never reply text', async (t) => {
  const sb = T(t);
  const SECRET = 'ZEBRA-SECRET-42';
  writeTranscript(sb, SLUG, 's1', [rec(1, `reply ${SECRET}`), `{"text":"${SECRET}`, JSON.stringify({ type: 'assistant', uuid: 'x', timestamp: ts(2), message: { content: `${SECRET}` } })]);
  await run(sb); await run(sb);
  const logs = readLogs(sb);
  assert.match(logs, /"event":"sweep_done"/);
  assert.equal(logs.includes(SECRET), false);
});
test('transcripts come from CLAUDE_CONFIG_DIR and the archive goes under CALLIGRAM_HOME, nowhere else', async (t) => {
  const sb = T(t);
  writeTranscript(sb, SLUG, 's1', [rec(1, 'a')]);
  await run(sb);
  assert.equal(readArchive(sb, SLUG).records.length, 1);
  assert.deepEqual(readdirSync(sb.root).sort(), ['claude', 'home']);
});
test('two projects stay apart', async (t) => {
  const sb = T(t);
  writeTranscript(sb, '-proj-a', 's1', [rec(1, 'text of A')]);
  writeTranscript(sb, '-proj-b', 's2', [rec(2, 'text of B')]);
  await run(sb, { slug: '-proj-a' });
  assert.deepEqual(readArchive(sb, '-proj-a').records.map((x) => x.text), ['text of A']);
  assert.deepEqual(readdirSync(path.join(sb.home, 'projects')), ['-proj-a']);
});
test('Vietnamese, emoji and newlines inside a reply are stored verbatim', async (t) => {
  const sb = T(t);
  const text = 'Mình đã sửa lỗi 👋\n\n- dòng một\r\n- dòng hai\t“trích dẫn”\u2028x';
  writeTranscript(sb, SLUG, 's1', [rec(1, text)]);
  await run(sb);
  assert.equal(readArchive(sb, SLUG).records[0].text, text);
});
test('a transcript that shrinks is re-read without duplicates; one that vanishes is dropped from the cursors', async (t) => {
  const sb = T(t);
  const a = writeTranscript(sb, SLUG, 'a', [rec(1, 'one'), rec(2, 'two'), rec(3, 'three')]);
  const b = writeTranscript(sb, SLUG, 'b', [rec(4, 'four')]);
  await run(sb);
  writeFileSync(a, JSON.stringify(rec(1, 'one')) + '\n'); // replaced by a shorter file
  rmSync(b);
  const r = await run(sb);
  assert.equal(r.ok, true);
  assert.equal(r.stats.written, 0);
  assert.equal(readArchive(sb, SLUG).records.length, 4);
  assert.deepEqual(Object.keys(loadCursors(projectPaths(sb.home, SLUG))), ['a.jsonl']);
});
test('fails closed when project.json is unreadable or its forgetBefore is bad', async (t) => {
  for (const [body, reason] of [['{"v":1,"forge', 'project_unreadable'], ['{"forgetBefore":"soon"}', 'bad_forget_before']]) {
    const sb = T(t);
    const p = projectPaths(sb.home, SLUG);
    mkdirSync(p.dir, { recursive: true }); writeFileSync(p.projectJson, body);
    writeTranscript(sb, SLUG, 's1', [rec(1, 'a')]);
    assert.deepEqual(await run(sb), { ok: false, reason });
    assert.deepEqual(readArchive(sb, SLUG).records, []);
    assert.equal(readFileSync(p.projectJson, 'utf8'), body);
  }
});
test('a time-zone change between sweeps does not archive a resumed copy twice', async (t) => {
  const sb = T(t);
  const r0 = asst({ uuid: 'u', ts: '2026-12-03T23:30:00.000Z', text: 'x' });
  writeTranscript(sb, SLUG, 's1', [r0]);
  await run(sb, { tz: 'America/Los_Angeles' });
  writeTranscript(sb, SLUG, 's2', [r0]);
  const r = await run(sb, { tz: 'Asia/Ho_Chi_Minh' });
  assert.deepEqual(pick(r.stats, ['written', 'duplicates']), { written: 0, duplicates: 1 });
});
test('an unsafe slug and a missing transcript folder are handled', async (t) => {
  const sb = T(t);
  assert.deepEqual(await run(sb, { slug: '..' }), { ok: false, reason: 'bad_slug' });
  const r = await run(sb); // no transcripts at all
  assert.equal(r.ok, true); assert.equal(r.stats.files, 0);
});
test('archive and state are owner-only on POSIX', { skip: process.platform === 'win32' }, async (t) => {
  const sb = T(t);
  writeTranscript(sb, SLUG, 's1', [rec(1, 'a')]);
  await run(sb);
  const p = projectPaths(sb.home, SLUG);
  for (const x of [sb.home, p.dir, p.replies, path.join(p.replies, readdirSync(p.replies)[0]), p.projectJson]) assert.equal(statSync(x).mode & 0o077, 0, x);
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `node --test test/sweep.test.mjs` → FAIL, module not found.
- [ ] **Step 3: Implement `sweep` in `lib/sweep.mjs`.** Algorithm (the order matters):
  1. `isSafeSlug(slug)` else return `bad_slug`. Resolve `home`, `claudeDir`, `paths`. `ensureDir` for `home`, `paths.dir`, `paths.replies`, `paths.state`.
  2. `withLock(paths.lock, body, opts.lock)`; if not acquired, log `lock_timeout` and return that reason.
  3. In `body`: `loadProject(paths, {slug, cwd})`; map `unreadable` to `project_unreadable`; return the failure before reading any transcript.
  4. List `transcriptDir(claudeDir, slug)`: regular files ending `.jsonl`, top level only (never `<session>/subagents/`), sorted by name; a missing folder means zero files.
  5. `cursors = loadCursors(paths)`. For each file: `size = statSync(file).size` (a vanished file is skipped, so its cursor is dropped); start offset = `cursors[name].offset` if `<= size` else `0`; iterate `readLinesFrom(file, offset)`; `fileSession` is the file name without `.jsonl`. For each line: `parseTranscriptLine`, bump the matching stat, and `linesRead++`. On `invalid`: if `!terminated`, `partialTail++` and stop reading this file (cursor stays at the end of the previous consumed line); otherwise `invalid++` and consume it. For a `reply`: if `Date.parse(ts) <= forgetBeforeMs` then `forgotten++`; else if `dedupe.has(reply)` then `duplicates++`; else `dedupe.add(reply)` and push to `fresh`. Consuming a line sets `newOffset = end`. A read error other than `ENOENT` on a file: log its `code`, keep that file's old cursor, continue with the next file.
  6. `written = appendRecords(paths.replies, fresh, opts.tz)`; **only after that succeeds** `saveCursors(paths, newCursors)` (names of files not seen this run are not carried over). A crash between the two steps just re-reads lines that dedupe then rejects.
  7. `logEvent(home, 'sweep_done', { slug, ...stats, ms })` and return `{ ok: true, stats }`. Any thrown error: `logEvent(home, 'sweep_failed', { slug, code: err.code ?? err.name })` and return `{ ok: false, reason: 'error', code }`; the sweep never rejects.
- [ ] **Step 4: Run to verify it passes.** Run: `node --test test/sweep.test.mjs` → PASS (20 tests).
- [ ] **Step 5: Commit**

```bash
git add lib/sweep.mjs test/sweep.test.mjs
git commit -m "feat: collector sweep with cursors, dedupe, forgetBefore and fail-closed project loading"
```

---

### Task 10: Sweep CLI, overlap and crash-recovery tests

**Files:**
- Create: `bin/sweep.mjs`
- Test: `test/sweep-cli.test.mjs`

**Interfaces:**
- Consumes: `sweep` (Task 9).
- Produces: `node bin/sweep.mjs <slug> [--cwd <dir>]`. Uses `process.env` and the real `os.homedir`. Prints exactly one line of JSON, the `SweepResult`, to stdout (counts only, never text). Exit code 0 when `ok`, 1 otherwise, 2 on bad usage (no slug). Used by Task 11 (spawned detached), by the tests, and by Task 13.

- [ ] **Step 1: Write the failing test** `test/sweep-cli.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, utimesSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeSandbox, SLUG, ts, asst, writeTranscript, readArchive } from './helpers/sandbox.mjs';
import { projectPaths } from '../lib/paths.mjs';

const CLI = fileURLToPath(new URL('../bin/sweep.mjs', import.meta.url));
const runCli = (sb, args = [SLUG]) => new Promise((resolve) => {
  const c = spawn(process.execPath, [CLI, ...args], { env: { ...process.env, ...sb.env } });
  let out = ''; c.stdout.on('data', (d) => (out += d));
  c.on('close', (code) => resolve({ code, out }));
});
const fixture = (sb, n) => writeTranscript(sb, SLUG, 's1', Array.from({ length: n }, (_, i) => asst({ uuid: `u${i}`, ts: ts(i), text: `reply ${i} SECRET-TEXT` })));

test('prints one JSON line of counts only and exits 0', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); fixture(sb, 3);
  const { code, out } = await runCli(sb);
  assert.equal(code, 0);
  assert.equal(out.trim().split('\n').length, 1);
  assert.equal(JSON.parse(out).stats.written, 3);
  assert.equal(out.includes('SECRET-TEXT'), false);
});
test('two sweeps started at the same moment do not duplicate', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); fixture(sb, 300);
  const results = await Promise.all([runCli(sb), runCli(sb)]);
  assert.deepEqual(results.map((r) => r.code), [0, 0]);
  assert.equal(results.reduce((n, r) => n + JSON.parse(r.out).stats.written, 0), 300);
  const { records } = readArchive(sb, SLUG);
  assert.equal(records.length, 300);
  assert.equal(new Set(records.map((r) => r.uuid)).size, 300);
});
test('a stale lock left by a crashed sweep is recovered and removed', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); fixture(sb, 2);
  const p = projectPaths(sb.home, SLUG);
  mkdirSync(p.lock, { recursive: true });
  const old = new Date(Date.now() - 3 * 3600_000); utimesSync(p.lock, old, old);
  const { code, out } = await runCli(sb);
  assert.equal(code, 0); assert.equal(JSON.parse(out).stats.written, 2);
  assert.equal(existsSync(p.lock), false);
});
test('no slug is a usage error and creates nothing', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const { code } = await runCli(sb, []);
  assert.equal(code, 2);
  assert.equal(existsSync(sb.home), false);
});
test('an unsafe slug exits 1 with a reason', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const { code, out } = await runCli(sb, ['..']);
  assert.equal(code, 1); assert.equal(JSON.parse(out).reason, 'bad_slug');
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `node --test test/sweep-cli.test.mjs` → FAIL (the script does not exist).
- [ ] **Step 3: Implement `bin/sweep.mjs`**: parse argv (`<slug>`, optional `--cwd <dir>`), call `sweep({ slug, cwd, env: process.env })`, print `JSON.stringify(result)`, set `process.exitCode`.
- [ ] **Step 4: Run to verify it passes.** Run: `node --test test/sweep-cli.test.mjs` → PASS (5 tests). Then `npm test` → everything so far passes.
- [ ] **Step 5: Commit**

```bash
git add bin/sweep.mjs test/sweep-cli.test.mjs
git commit -m "feat: sweep CLI with overlap and stale-lock tests"
```

---

### Task 11: Notice and hook handler

**Files:**
- Create: `lib/notice.mjs`, `lib/hook.mjs`
- Test: `test/notice.test.mjs`, `test/hook.test.mjs`

**Interfaces:**
- Consumes: Task 2 (`calligramHome`, `projectPaths`, `slugFromTranscriptPath`), Task 3 `logEvent`, Task 4 (`ensureDir`, `readJsonFile`, `writeJsonAtomic`).
- Produces:
  - `lib/notice.mjs`:
    - `NOTICE_VERSION = 1`. Plan 4 raises it when it extends the text, so projects that saw an older notice see the new one.
    - `NOTICE_TEMPLATE: string` (the single exported constant holding the text; contains the literal placeholder `{dir}`): `Calligram is saving Claude's replies from this project, word for word, to {dir}. Nothing leaves your machine. To stop, disable the calligram plugin for this project (run /plugin, or set it to false under enabledPlugins in .claude/settings.local.json). Text already saved stays until you delete that folder.`
    - `noticeMessage(replyDir: string): string` replaces `{dir}`.
    - `noticePending(paths: ProjectPaths): boolean` is true unless `paths.notice` holds `{ version: n }` with `n >= NOTICE_VERSION` (missing or corrupt file means pending).
    - `markNoticeShown(paths: ProjectPaths, now: Date): boolean` writes `{ v: 1, version: NOTICE_VERSION, shownAt: now.toISOString() }`; returns `false` instead of throwing when the write fails.
  - `lib/hook.mjs`:
    - `HOOK_EVENTS = ['session-start', 'stop', 'session-end']`.
    - `handleHook({ event, stdinText, env, homedir?, now?, spawnSweep? }): { stdout: string }`. Never throws. Steps: parse `stdinText` as JSON (not an object → bad input); `slug = slugFromTranscriptPath(input.transcript_path)` (null → bad input); on bad input `logEvent(home, 'hook_bad_input', { event })`, return `{ stdout: '' }` and touch nothing else. Otherwise `ensureDir(paths.state)`; call `spawnSweep({ slug, cwd: typeof input.cwd === 'string' ? input.cwd : null, env })` inside try/catch (failure logs `hook_spawn_failed` with the error code and continues); then, only for `session-start` and `stop` (Claude Code discards SessionEnd output), if `noticePending(paths)` and `markNoticeShown(paths, now)` succeeds, return `{ stdout: JSON.stringify({ systemMessage: noticeMessage(paths.replies) }) }`; else `{ stdout: '' }`. `spawnSweep` defaults to `spawnDetachedSweep`; `now` defaults to `() => new Date()`.
    - `spawnDetachedSweep({ slug, cwd, env }): void` runs `spawn(process.execPath, [<abs path of ../bin/sweep.mjs>, slug, ...(cwd ? ['--cwd', cwd] : [])], { detached: true, stdio: 'ignore', windowsHide: true, env })`, attaches an `'error'` listener that logs `hook_spawn_failed`, and calls `.unref()`.
    - `readStdin(stream, timeoutMs): Promise<string>` resolves with the chunks (strings or Buffers) collected so far when the stream ends or after `timeoutMs`, whichever comes first; never rejects.
  - Field names verified: `systemMessage` ("display a message to the user, all hooks") and `hookSpecificOutput.additionalContext` (adds context; plan 4 uses it) are both in Claude Code 2.1.335's hook output schema and in claude-mem's hook output code. This plan emits only `systemMessage`.

- [ ] **Step 1: Write the failing tests**

`test/notice.test.mjs`:
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { makeSandbox } from './helpers/sandbox.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { ensureDir } from '../lib/fsutil.mjs';
import { NOTICE_VERSION, NOTICE_TEMPLATE, noticeMessage, noticePending, markNoticeShown } from '../lib/notice.mjs';

const setup = (t) => { const sb = makeSandbox(); t.after(sb.cleanup); const p = projectPaths(sb.home, '-a'); ensureDir(p.state); return p; };

test('the notice says where text is saved and how to turn the plugin off', () => {
  const m = noticeMessage('/h/projects/-a/replies');
  assert.ok(NOTICE_TEMPLATE.includes('{dir}'));
  assert.ok(m.includes('/h/projects/-a/replies'));
  assert.match(m, /saving Claude's replies/);
  assert.match(m, /\/plugin/);
  assert.match(m, /disable/);
  assert.equal(m.includes('{dir}'), false);
});
test('pending until marked, then not pending; an older version is pending again', (t) => {
  const p = setup(t);
  assert.equal(noticePending(p), true);
  assert.equal(markNoticeShown(p, new Date('2026-12-03T00:00:00.000Z')), true);
  assert.equal(noticePending(p), false);
  writeFileSync(p.notice, JSON.stringify({ v: 1, version: NOTICE_VERSION - 1 }));
  assert.equal(noticePending(p), true);
  writeFileSync(p.notice, '{corrupt');
  assert.equal(noticePending(p), true);
});
test('markNoticeShown returns false instead of throwing when it cannot write', (t) => {
  const p = setup(t);
  assert.equal(markNoticeShown({ ...p, notice: '/nonexistent-dir/x/notice.json' }, new Date()), false);
});
```

`test/hook.test.mjs`:
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { makeSandbox, SLUG, readLogs } from './helpers/sandbox.mjs';
import { handleHook, readStdin, HOOK_EVENTS } from '../lib/hook.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { noticeMessage } from '../lib/notice.mjs';
import { Readable } from 'node:stream';

const input = (sb, extra = {}) => JSON.stringify({ session_id: 's1', cwd: '/work/app', hook_event_name: 'x',
  transcript_path: path.join(sb.claude, 'projects', SLUG, 's1.jsonl'), ...extra });
const call = (sb, event, stdinText, spawns = []) => handleHook({ event, stdinText, env: sb.env, homedir: sb.homedir, spawnSweep: (a) => spawns.push(a) });

test('events are session-start, stop, session-end', () => assert.deepEqual(HOOK_EVENTS, ['session-start', 'stop', 'session-end']));

test('session-start spawns one sweep for the project and shows the notice once', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const spawns = [];
  const dir = projectPaths(sb.home, SLUG).replies;
  const r1 = call(sb, 'session-start', input(sb), spawns);
  assert.deepEqual(JSON.parse(r1.stdout), { systemMessage: noticeMessage(dir) });
  assert.deepEqual(spawns, [{ slug: SLUG, cwd: '/work/app', env: sb.env }]);
  const r2 = call(sb, 'session-start', input(sb), spawns);
  assert.equal(r2.stdout, ''); assert.equal(spawns.length, 2);
});
test('stop shows the notice when the plugin was enabled mid-session', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  assert.match(JSON.parse(call(sb, 'stop', input(sb)).stdout).systemMessage, /saving Claude's replies/);
  assert.equal(call(sb, 'stop', input(sb)).stdout, '');
});
test('session-end spawns a sweep but never prints or marks the notice', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const spawns = [];
  assert.equal(call(sb, 'session-end', input(sb), spawns).stdout, '');
  assert.equal(spawns.length, 1);
  assert.equal(existsSync(projectPaths(sb.home, SLUG).notice), false);
});
test('bad input prints nothing, spawns nothing, creates nothing, and is logged', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const spawns = [];
  for (const bad of ['', 'not json', '[]', '{}', '{"transcript_path":5}', '{"transcript_path":"/a/../x.jsonl"}', '{"transcript_path":"x.jsonl"}'])
    assert.deepEqual(call(sb, 'session-start', bad, spawns), { stdout: '' }, bad);
  assert.equal(spawns.length, 0);
  assert.equal(existsSync(path.join(sb.home, 'projects')), false);
  assert.match(readLogs(sb), /hook_bad_input/);
});
test('Windows-style transcript paths are accepted', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const spawns = [];
  call(sb, 'stop', JSON.stringify({ transcript_path: 'C:\\Users\\u\\.claude\\projects\\C--Users-u-app\\abc.jsonl' }), spawns);
  assert.equal(spawns[0].slug, 'C--Users-u-app');
});
test('a failing spawn is logged and the notice still works', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const r = handleHook({ event: 'session-start', stdinText: input(sb), env: sb.env, homedir: sb.homedir, spawnSweep: () => { throw Object.assign(new Error('x'), { code: 'EACCES' }); } });
  assert.match(JSON.parse(r.stdout).systemMessage, /Calligram/);
  assert.match(readLogs(sb), /hook_spawn_failed/);
});
test('readStdin returns what arrived and gives up on a stream that never ends', async () => {
  assert.equal(await readStdin(Readable.from(['{"a":', '1}']), 1000), '{"a":1}');
  const never = new Readable({ read() {} }); never.push('{"a":1}');
  assert.equal(await readStdin(never, 100), '{"a":1}');
});
```

- [ ] **Step 2: Run to verify they fail.** Run: `node --test test/notice.test.mjs test/hook.test.mjs` → FAIL, modules not found.
- [ ] **Step 3: Implement** `lib/notice.mjs` and `lib/hook.mjs` as specified.
- [ ] **Step 4: Run to verify they pass.** Run: `node --test test/notice.test.mjs test/hook.test.mjs` → PASS (3 + 8 tests).
- [ ] **Step 5: Commit**

```bash
git add lib/notice.mjs lib/hook.mjs test/notice.test.mjs test/hook.test.mjs
git commit -m "feat: hook handler with one-time notice and detached sweep spawn"
```

---

### Task 12: Hook entry script

**Files:**
- Create: `bin/hook.mjs`
- Test: `test/hook-entry.test.mjs`

**Interfaces:**
- Consumes: `handleHook`, `readStdin`, `HOOK_EVENTS` (Task 11), `bin/sweep.mjs` (Task 10, spawned detached).
- Produces: `node bin/hook.mjs <session-start|stop|session-end>`, the command in `hooks/hooks.json`. Reads the hook JSON on stdin, prints at most one JSON line, always exits 0. The first lines of the file must parse on any Node that supports ES modules and dynamic `import()` (no syntax newer than Node 14, no top-level `await`): they compute `major` from `process.versions.node` (overridable for tests by env `CALLIGRAM_TEST_NODE_MAJOR`); if `major < 22`, print `{"systemMessage":"Calligram needs Node.js 22 or newer, so it is not saving anything. Install it from https://nodejs.org and restart Claude Code."}` for `session-start` only, then stop. Otherwise `import('../lib/hook.mjs')`, read stdin with a 3000 ms limit, call `handleHook({ event: process.argv[2], stdinText, env: process.env })`, write `stdout` if non-empty. An unknown or missing event argument does nothing at all (no sweep, no output). Every failure path is swallowed and leaves exit code 0.

- [ ] **Step 1: Write the failing test** `test/hook-entry.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeSandbox, SLUG, ts, asst, writeTranscript, readArchive, readLogs, waitFor } from './helpers/sandbox.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { noticeMessage } from '../lib/notice.mjs';

const HOOK = fileURLToPath(new URL('../bin/hook.mjs', import.meta.url));
const run = (sb, event, stdin, extraEnv = {}) => new Promise((resolve) => {
  const started = Date.now();
  const c = spawn(process.execPath, [HOOK, event], { env: { ...process.env, ...sb.env, ...extraEnv } });
  let out = ''; c.stdout.on('data', (d) => (out += d)); c.stdin.end(stdin);
  c.on('close', (code) => resolve({ code, out, ms: Date.now() - started }));
});
const payload = (sb, slug = SLUG) => JSON.stringify({ session_id: 's1', cwd: '/work/app', hook_event_name: 'x', transcript_path: path.join(sb.claude, 'projects', slug, 's1.jsonl') });
const sweepsDone = (sb) => (readLogs(sb).match(/"event":"sweep_done"/g) ?? []).length;

test('session-start returns at once with the notice, and a detached sweep archives the reply', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  writeTranscript(sb, SLUG, 's1', [asst({ uuid: 'u1', ts: ts(1), text: 'hello from Claude' })]);
  const r = await run(sb, 'session-start', payload(sb));
  assert.equal(r.code, 0);
  assert.ok(r.ms < 3000, `took ${r.ms} ms`);
  assert.deepEqual(JSON.parse(r.out), { systemMessage: noticeMessage(projectPaths(sb.home, SLUG).replies) });
  await waitFor(() => readArchive(sb, SLUG).records.length === 1);
  assert.equal(readArchive(sb, SLUG).records[0].text, 'hello from Claude');
  await waitFor(() => sweepsDone(sb) === 1);
  const again = await run(sb, 'stop', payload(sb));
  assert.equal(again.out, '');
  await waitFor(() => sweepsDone(sb) === 2);
});
test('garbage stdin and unknown events exit 0 with no output and no files', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  for (const [event, stdin] of [['session-start', ''], ['session-start', 'not json'], ['stop', '{}'], ['bogus', payload(sb)], [undefined, payload(sb)]]) {
    const r = await run(sb, event ?? '', stdin);
    assert.equal(r.code, 0); assert.equal(r.out, '', `${event} ${stdin}`);
  }
  assert.ok(readdirSync(sb.root).every((d) => ['home', 'claude'].includes(d)));
  assert.equal(existsSync(path.join(sb.home, 'projects')), false);
});
test('Node older than 22: session-start prints the install message, other events print nothing, exit 0, nothing written', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const old = { CALLIGRAM_TEST_NODE_MAJOR: '18' };
  const a = await run(sb, 'session-start', payload(sb), old);
  assert.equal(a.code, 0); assert.match(JSON.parse(a.out).systemMessage, /Node\.js 22/);
  for (const ev of ['stop', 'session-end']) { const r = await run(sb, ev, payload(sb), old); assert.equal(r.code, 0); assert.equal(r.out, ''); }
  assert.equal(readdirSync(sb.root).includes('home'), false);
});
test('session-end on a new project sweeps but prints nothing', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  writeTranscript(sb, SLUG, 's1', [asst({ uuid: 'u1', ts: ts(1), text: 'last words' })]);
  const r = await run(sb, 'session-end', payload(sb));
  assert.equal(r.code, 0); assert.equal(r.out, '');
  await waitFor(() => readArchive(sb, SLUG).records.length === 1);
  await waitFor(() => sweepsDone(sb) === 1);
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `node --test test/hook-entry.test.mjs` → FAIL (script missing).
- [ ] **Step 3: Implement `bin/hook.mjs`** per the Interfaces paragraph. Add a comment on the old-Node gate: `shortcut: Node older than 14.8 cannot parse even this file; Claude Code shows a non-blocking hook error then, which is acceptable`.
- [ ] **Step 4: Run to verify it passes.** Run: `node --test test/hook-entry.test.mjs` → PASS (4 tests). Then `npm test` → all tests pass; `claude plugin validate .` → `Validation passed`.
- [ ] **Step 5: Commit**

```bash
git add bin/hook.mjs test/hook-entry.test.mjs
git commit -m "feat: hook entry that gates on Node 22, spawns the sweep detached and exits 0"
```

---

### Task 13: Manual verification (human-visible, counts only)

**Files:** none are committed. Scratch files go in the session scratchpad or `mktemp -d`, never in the repo.

**Interfaces:**
- Consumes: `bin/sweep.mjs` (Task 10) and the finished plugin.
- Produces: a short report with numbers only. Do not print, `cat`, `head` or otherwise display any transcript or archive content; do not read `~/.claude-mem`.

- [ ] **Step 1: Pick the project and get an independent figure.** List `~/.claude/projects` folder names. Write a throwaway script (outside the repo) that, for every folder except `*observer-sessions*`, sums the `length` of `text` blocks of non-sidechain `assistant` records in top-level `*.jsonl` files, deduped by `uuid`, and prints `<slug> <total chars>` lines only. Choose the slug with the largest total. The research brief's figure for the largest non-observer project is **869,591 chars**; that figure also counts subagent text and was taken earlier on 2026-12-03, so the new total should be the same or a little lower for the subagent share and a little higher for text written since.
- [ ] **Step 2: Run the collector into a temporary home.**

```bash
export CALLIGRAM_HOME="$(mktemp -d)"
node bin/sweep.mjs <slug>          # note written, duplicates, unknown, invalid, partialTail, synthetic
node bin/sweep.mjs <slug>          # expect written 0
```
Expected: `ok: true`; the first run's `written` is in the thousands, `unknown` and `invalid` are 0 or tiny (investigate and report any larger number), the second run's `written` is `0`.
- [ ] **Step 3: Compare totals, counts only.** Run a one-off `node -e` that sums `JSON.parse(line).text.length` over `$CALLIGRAM_HOME/projects/<slug>/replies/*.jsonl` and prints only that number, the record count, and the number of day files. Expected: the sum equals the Step 1 independent figure for that slug minus the `synthetic` records' text (a few thousand chars at most), and is within about 5% of 869,591 (or of the Step 1 figure if the project differs). If it is off by more than 10%, stop and report the numbers; do not adjust the parser.
- [ ] **Step 4: Check permissions (POSIX).** `ls -ld "$CALLIGRAM_HOME" "$CALLIGRAM_HOME"/projects/<slug>` shows `drwx------`; list the sizes of `replies/*.jsonl` with `ls -l` (sizes only).
- [ ] **Step 5: Delete the temporary home.** `rm -rf "$CALLIGRAM_HOME"; unset CALLIGRAM_HOME`. Confirm `~/.calligram` was not created by this check (`ls -d ~/.calligram` should not exist unless the user already had one).
- [ ] **Step 6 (human-run; the implementer only writes the instructions into its report): live hook smoke test.** In a scratch folder, with a temp `CALLIGRAM_HOME`, run `claude --plugin-dir <path to this repo>`. Expected: the notice appears once at the start of the first session; after one reply and `/exit`, `ls "$CALLIGRAM_HOME/projects/*/replies"` shows today's file and the line count equals the number of Claude text replies; a second session in the same folder shows no notice; `claude plugin validate .` passes. Things this confirms that no automated test can: `systemMessage` renders on SessionStart and Stop, the detached sweep survives Claude Code exiting, and an inline `--plugin-dir` plugin behaves as expected with `defaultEnabled: false`. Report any that fail; do not change code.
