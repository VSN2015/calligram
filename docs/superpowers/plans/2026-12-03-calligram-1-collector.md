# Calligram 1: Collector Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Claude Code plugin skeleton whose hooks archive Claude's visible replies, word for word, per project (a project is a git repository, all its worktrees and subdirectories included), into `~/.calligram/projects/<slug>/replies/YYYY-MM-DD.jsonl`, safely and idempotently, with a one-time notice.

**Architecture:** Three hooks (SessionStart, Stop, SessionEnd) run `bin/hook.mjs`, which resolves which project the session belongs to, starts `bin/sweep.mjs` as a detached child, and exits 0 at once. A project is found from the session's starting directory by walking up to the first `.git` entry with Node only, and the transcript folder is bound to that project the first time it is seen. The sweep reads new bytes of only the triggering session's transcript folder (per-file byte cursors), extracts main-thread assistant `text` blocks, drops duplicates by `uuid`, and appends JSON lines to the repo-level project's day files, all under a per-project directory lock. Everything is a small ES module in `lib/` that takes `env` and `homedir` as parameters, so tests never touch the real home.

**Tech Stack:** Node.js 22+ (ES modules, built-ins only; no git binary), `node:test`. No npm dependencies, no build step.

**Spec:** `docs/superpowers/specs/2026-12-03-calligram-design.md` (Vietnamese, authoritative). This plan covers sections 5.2, 5.8 (including "a project is a git repository"), the `replies/`, `project.json`, `state/` and `logs/` parts of 5.9, the collector lines of 5.10, the collector and deletion tests of section 6, and the cross-cutting rules of sections 2 and 5.1. Facts about transcripts, hooks and enablement: `docs/agent-work/research/2026-12-03-ai-output-history-sources.md`, `.../2026-12-03-claude-code-plugin-mechanics.md` and `.../2026-12-03-plugin-enablement-in-worktrees.md` (not in git; read them by path from the main checkout if present). Everything this plan needs from them is restated below.

## Global Constraints

- Node.js 22 or newer is the only runtime requirement. Zero npm dependencies, no install step, no build step, no git binary. ES modules, tests with `node:test` run by `node --test`.
- Runs on macOS, Linux and Windows. Never build paths by string concatenation; use `node:path`. Never rely on the shell for anything except the one-line hook command.
- Code, comments, test names and commit messages are in English. The only user-facing text in this plan is the notice and the Node-missing message, in English.
- Plugin name `calligram`; manifest `defaultEnabled: false`, so right after install the plugin is off everywhere and saves nothing. Per-project enabling is Claude Code's own `enabledPlugins`; there is no switch of our own.
- Data lives in `~/.calligram/` (resolved with `os.homedir()`; env `CALLIGRAM_HOME` overrides), outside every repo, owner-only (dirs `0o700`, files `0o600`). Transcripts are read from `CLAUDE_CONFIG_DIR` if set, else `~/.claude`, in `projects/<folder>/`. Tests must never touch the real home, real transcripts or real repos.
- **A project is a git repository.** Sessions opened in any worktree or subdirectory of a repo merge into the root repo's project; a folder in no repo is its own project; two repos never share a data folder, even with the same name. Terms used below: `folder` is a transcript folder name under `projects/` in the Claude config dir; `slug` is the project's folder name under `~/.calligram/projects/`; `root` is the canonical project path.
- The project is resolved from the session's **starting directory**: the `cwd` of the first transcript record that carries one; the hook input's `cwd` only when the transcript has none yet. From there walk up to the first `.git`: a directory means that folder is the root; a file `gitdir: <path>` with `<gitdir>/commondir` is a linked worktree, whose root is the parent of the common dir when that is named `.git`, else the common dir itself (bare repo); a `.git` file without `commondir` is a submodule and its own project; no `.git` anywhere means the starting directory itself. The root is canonicalized.
- `slug` = sanitized base name of `root` + `-` + first 10 hex chars of the SHA-256 of the canonical root path.
- A `folder` is bound to one project the first time it is seen; the binding is stored and reused whatever the current directory is.
- A sweep is triggered by one session's hook and reads only that session's transcript folder (`dirname(transcript_path)`), never other folders of the same repo, because only a session where the plugin is enabled may cause capture. Lock, `uuid` dedupe, `forgetBefore` and the one-time notice are per project, not per worktree.
- A `.git` entry, binding file or `project.json` that is unreadable or malformed means fail closed: archive nothing, log a code.
- Archive record, one JSON line per assistant `text` block, keys in this order: `{"v":1,"uuid","msg","session","ts","text"}`. `ts` keeps the transcript's ISO 8601 UTC string unchanged. Files are `replies/YYYY-MM-DD.jsonl`, partitioned by the machine's **local** calendar day of `ts`.
- Only main-thread assistant `text` blocks are archived. Skip thinking blocks, tool_use blocks, every `isSidechain` record, and the user's own messages. Text is stored verbatim.
- A `uuid` is archived at most once per project, across runs, across transcript files and folders, and also when two sweeps of one project overlap.
- A half-written last transcript line is skipped and read again by the next sweep. Unknown record shapes are skipped and counted, never fatal.
- Deletion is respected: `project.json` may hold `forgetBefore` (ISO timestamp); a block whose `ts` is at or before it is never archived.
- Hooks never slow or break a session: start a detached child, exit 0. All errors go to `~/.calligram/logs/`; logs hold counts, slugs and error codes only, never reply text.
- Files that carry a format get `"v": 1`.
- No network access of any kind, no telemetry, no web server, no AI calls in this plan.

## Review Focus

Failure modes the spec implies but its own test list does not name, most likely first. Each is pinned by a test in the task shown.

1. **A session whose directory moves, or that starts in a worktree or subdirectory**: the hook's `cwd` points into another repo, or the starting directory is a linked worktree. Capture must still go to the project of the starting directory, and later sweeps must give the same answer. Pinned in Task 8, Task 11, Task 13.
2. **Garbage hook input** (empty stdin, non-JSON, no `transcript_path`, folder `..`, Windows backslash paths): the hook exits 0, prints nothing, writes nothing outside `CALLIGRAM_HOME`. Pinned in Task 2, Task 13, Task 14.
3. **Unreadable or malformed state that could hide a deletion or mix projects** (malformed `.git` file, corrupt `project.json`, corrupt binding file): the sweep fails closed and archives nothing. Pinned in Task 4, Task 7, Task 8, Task 11.
4. **Things that vanish or crash mid-way**: a starting directory that no longer exists (a deleted worktree), a transcript that shrinks, is replaced or is deleted, a stale lock, a torn last line in a day file. No crash, no duplicates, no glued records. Pinned in Task 7, Task 9, Task 10, Task 11.
5. **Multi-byte text** (Vietnamese diacritics, emoji, `\n` inside a reply) split across read-chunk boundaries is archived byte for byte. Pinned in Task 6 and Task 11.

## File Structure

```
.claude-plugin/plugin.json      manifest (name, version, description, defaultEnabled:false)
hooks/hooks.json                three hook entries
bin/hook.mjs                    hook entry: Node-version gate, read stdin, call lib/hook.mjs, exit 0
bin/sweep.mjs                   sweep CLI: used by the hook (detached), the tests and the manual check
lib/paths.mjs                   data/config roots, per-project paths, folder rules, transcript-path parsing
lib/log.mjs                     counts-only log lines
lib/fsutil.mjs                  ensureDir, readJsonFile, writeJsonAtomic, writeJsonExclusive
lib/project.mjs                 project.json: create if missing, record feeding folders, read forgetBefore (fail closed)
lib/transcript.mjs              one transcript line -> reply / skip / unknown / invalid
lib/jsonl-reader.mjs            chunked line reader that reports byte offsets and unterminated tails
lib/gitroot.mjs                 .git walk without git, canonical paths, project slug
lib/binding.mjs                 start directory of a session, folder -> project binding
lib/archive.mjs                 local-day partition, uuid dedupe, append to day files
lib/lock.mjs                    directory lock with stale recovery
lib/cursors.mjs                 per-transcript byte cursors
lib/sweep.mjs                   the collector: orchestrates everything above
lib/notice.mjs                  one-time notice text, marker file
lib/hook.mjs                    hook logic: input -> binding, spawn sweep, notice
test/helpers/sandbox.mjs        temp dirs, transcript fixture builders, archive/log readers
test/helpers/gitfix.mjs         synthetic .git structures (no git binary), slugOf
test/*.test.mjs                 one test file per module, named in each task
package.json                    "type":"module", engines, scripts.test
```

Data layout added by this plan (the spec's 5.9 tree already has `state/`; `folders/` is new):

```
~/.calligram/logs/collector-YYYY-MM-DD.log
~/.calligram/folders/<folder>.json                   binding: {"v":1,"folder","startDir","root","slug"}
~/.calligram/projects/<slug>/project.json            {"v":1,"slug","path":<root>,"name","folders":[<folder>,...]} (+ "forgetBefore" set by plan 5)
~/.calligram/projects/<slug>/replies/YYYY-MM-DD.jsonl
~/.calligram/projects/<slug>/state/cursors.json      {"v":1,"files":{"<folder>/<file>.jsonl":{"offset":N}}}
~/.calligram/projects/<slug>/state/notice.json       {"v":1,"version":1,"shownAt":ISO}
~/.calligram/projects/<slug>/state/sweep.lock/       lock directory
```

Anything that writes `project.json` later (plan 5 sets `forgetBefore`) must hold `state/sweep.lock` while doing so.

Transcript record fields the collector relies on (from the research; the format is undocumented, so every field is checked): an assistant line is `{"type":"assistant","uuid","sessionId","timestamp","cwd","isSidechain","isApiErrorMessage","message":{"id","role","model","content":[ONE block]}}`. Blocks: `{"type":"text","text"}`, `{"type":"thinking","thinking","signature"}`, `{"type":"tool_use","id","name","input"}`. Other record types (`user`, `attachment`, `system`, ...) are ignored. Files end every line with `\n`. Timestamps look like `2026-12-03T07:02:11.123Z`. Real folder names match `^[A-Za-z0-9._-]+$` and equal the session's starting directory with every non-alphanumeric character replaced by `-` (checked on 6,500 transcript files; `cwd` is absent from the first one or two records and appears by the 24th record in all of them; 7 sessions had more than one `cwd` because the session changed directory).

---

### Task 1: Plugin skeleton, manifest, hooks.json, test helpers

**Files:**
- Create: `package.json`, `.claude-plugin/plugin.json`, `hooks/hooks.json`, `test/helpers/sandbox.mjs`
- Test: `test/manifest.test.mjs`

**Interfaces:**
- Consumes: nothing.
- Produces: `test/helpers/sandbox.mjs` exports, used by every later test:
  - `makeSandbox(): { root, home, claude, cwd, env, homedir, cleanup() }`. `root` is a `mkdtempSync` dir under `os.tmpdir()`; `cwd` = `root/work/plain`, created as a plain directory (a folder in no repo; it is the default starting directory); `home` = `root/home` (the `CALLIGRAM_HOME`) and `claude` = `root/claude` (the `CLAUDE_CONFIG_DIR`) are paths only, created on demand by the code under test or by the fixture builders; `env` = `{ CALLIGRAM_HOME: home, CLAUDE_CONFIG_DIR: claude }` and nothing else; `homedir` = a function that throws `Error('real home touched')`; `cleanup()` removes `root` recursively.
  - `FOLDER = '-tmp-proj'` (a transcript folder name).
  - `ts(minutes: number, base = '2026-12-03T07:00:00.000Z'): string` ISO string `base + minutes` (milliseconds kept).
  - `asst({ uuid, ts, text, msg = 'msg_1', session = 's1', block, sidechain = false, cwd, extra = {} }): object` one transcript assistant record in the shape above; `block` overrides the default `{type:'text', text}`; `cwd` is set only when given; `extra` is merged on top of the record.
  - `userRec({ uuid, ts, text }): object`.
  - `writeTranscript(sb, folder, session, lines: Array<object|string>, { finalNewline = true } = {}): string` writes `claude/projects/<folder>/<session>.jsonl` (objects `JSON.stringify`-ed, strings verbatim, joined with `\n`, trailing `\n` unless `finalNewline` is false) and returns the path. `appendTranscript(path, lines, { finalNewline = true })` appends `lines.join('\n')` (plus `\n` when `finalNewline`) with no leading newline, so it can complete a half-written line; `lines: []` with `finalNewline: true` appends just `\n`.
  - `readArchive(sb, slug): { files: string[], records: object[] }`: sorted day-file names and every parseable line of every day file of `home/projects/<slug>/replies`, unparsable lines skipped; `{ files: [], records: [] }` when the folder does not exist.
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
  - `test/helpers/sandbox.mjs`: implement the Interfaces above (it must not import anything from `lib/`).

- [ ] **Step 4: Run tests, then validate the manifest**

Run: `node --test test/manifest.test.mjs` → PASS (4 tests; the PATH test is skipped on Windows).
Run: `claude plugin validate .` → prints `Validation passed` (warnings about author, README, license, icon are expected and belong to plan 6; do not use `--strict`).

- [ ] **Step 5: Commit**

```bash
git add package.json .claude-plugin hooks test
git commit -m "feat: plugin skeleton with manifest, hooks and test helpers"
```
(Commit this plan file first if it is still untracked: `git add docs/superpowers/plans && git commit -m "docs: add collector implementation plan"`.)

---

### Task 2: Paths, folder names and transcript-path parsing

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
  - `foldersDir(home): string` is `join(home, 'folders')`; `bindingPath(home, folder): string` is `join(foldersDir(home), folder + '.json')`.
  - `transcriptDir(claudeDir, folder): string` is `join(claudeDir, 'projects', folder)`.
  - `isSafeName(name: unknown): boolean`: a string of 1..255 chars matching `^[A-Za-z0-9._-]+$`, not `.` or `..`. Used for both folder names and slugs.
  - `splitTranscriptPath(p: unknown): { dir: string, folder: string, session: string } | null`: `p` must be a string that is absolute in POSIX or Windows style (starts with `/`, `\`, or a drive letter and separator). Split on both `/` and `\`; the last part is the file (must end `.jsonl`, `session` is its name without the suffix), the part before it is `folder` (must satisfy `isSafeName`), `dir` is `p` up to but excluding the last separator, unchanged. Anything else returns `null`.

- [ ] **Step 1: Write the failing test** `test/paths.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { calligramHome, claudeConfigDir, logsDir, projectPaths, foldersDir, bindingPath, transcriptDir, isSafeName, splitTranscriptPath } from '../lib/paths.mjs';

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
test('project, binding, log and transcript paths lay out the tree', () => {
  const p = projectPaths('/h', 'app-0123456789');
  const dir = path.join('/h', 'projects', 'app-0123456789');
  assert.deepEqual(p, { dir, projectJson: path.join(dir, 'project.json'), replies: path.join(dir, 'replies'),
    state: path.join(dir, 'state'), cursors: path.join(dir, 'state', 'cursors.json'),
    notice: path.join(dir, 'state', 'notice.json'), lock: path.join(dir, 'state', 'sweep.lock') });
  assert.equal(logsDir('/h'), path.join('/h', 'logs'));
  assert.equal(foldersDir('/h'), path.join('/h', 'folders'));
  assert.equal(bindingPath('/h', '-a-b'), path.join('/h', 'folders', '-a-b.json'));
  assert.equal(transcriptDir('/c', '-a-b'), path.join('/c', 'projects', '-a-b'));
});
test('isSafeName accepts real folder names and rejects traversal', () => {
  for (const ok of ['-Users-sang-Projects-my-drawing', 'C--Users-x', 'app-0123456789']) assert.equal(isSafeName(ok), true, ok);
  for (const bad of ['', '.', '..', '../x', 'a/b', 'a\\b', 'a b', 'é', 'x'.repeat(256), null, 5]) assert.equal(isSafeName(bad), false, String(bad));
});
test('splitTranscriptPath handles POSIX and Windows paths and rejects bad input', () => {
  assert.deepEqual(splitTranscriptPath('/home/u/.claude/projects/-home-u-app/0fb0e58a.jsonl'),
    { dir: '/home/u/.claude/projects/-home-u-app', folder: '-home-u-app', session: '0fb0e58a' });
  assert.deepEqual(splitTranscriptPath('C:\\Users\\u\\.claude\\projects\\C--Users-u-app\\abc.jsonl'),
    { dir: 'C:\\Users\\u\\.claude\\projects\\C--Users-u-app', folder: 'C--Users-u-app', session: 'abc' });
  for (const bad of ['/a/../x.jsonl', 'x.jsonl', 'rel/dir/x.jsonl', '/a/b/x.txt', '', undefined, 7, {}]) assert.equal(splitTranscriptPath(bad), null, String(bad));
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `node --test test/paths.test.mjs` → FAIL, module not found.
- [ ] **Step 3: Implement** the functions above in `lib/paths.mjs`.
- [ ] **Step 4: Run to verify it passes.** Run: `node --test test/paths.test.mjs` → PASS (6 tests).
- [ ] **Step 5: Commit**

```bash
git add lib/paths.mjs test/paths.test.mjs
git commit -m "feat: data and transcript path resolution with safe name rules"
```

---

### Task 3: Counts-only logging

**Files:**
- Create: `lib/log.mjs`
- Test: `test/log.test.mjs`

**Interfaces:**
- Consumes: `logsDir` from Task 2.
- Produces: `logEvent(home: string, event: string, fields?: Record<string, unknown>, now?: Date): void`. Appends one JSON line `{"ts": <now ISO>, "event": event, ...kept fields}` to `logsDir(home)/collector-YYYY-MM-DD.log` (UTC date of `now`; creates dirs `0o700`, file `0o600`). Keeps only fields whose value is a finite number, a boolean, or a string of at most 80 chars with no newline; everything else is dropped. Never throws (any error is swallowed). Callers pass counts, folder names, slugs and error codes only. Errors are logged by `err.code ?? err.name`, never by message, because `JSON.parse` messages quote input.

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
  logEvent(sb.home, 'sweep_done', { written: 3, ok: true, slug: 'a-0123456789' }, new Date('2026-12-03T23:59:59.000Z'));
  assert.deepEqual(readdirSync(path.join(sb.home, 'logs')), ['collector-2026-12-03.log']);
  const line = JSON.parse(readFileSync(path.join(sb.home, 'logs', 'collector-2026-12-03.log'), 'utf8').trim());
  assert.deepEqual(line, { ts: '2026-12-03T23:59:59.000Z', event: 'sweep_done', written: 3, ok: true, slug: 'a-0123456789' });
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
  - `lib/fsutil.mjs`: `ensureDir(dir): void` (recursive, mode `0o700`); `readJsonFile(file): { ok: true, value } | { ok: false, code: string }` where `code` is `'ENOENT'`, `'PARSE'`, or another errno code; `writeJsonAtomic(file, value): void` (write `file.<pid>.tmp` with mode `0o600`, then `renameSync` over `file`); `writeJsonExclusive(file, value): boolean` (write the temp file, then `linkSync(tmp, file)` and remove the temp; returns `true` if it created `file`, `false` if `file` already existed (`EEXIST`), rethrows anything else; the file is never visible half-written).
  - `lib/project.mjs`: `loadProject(paths: ProjectPaths, init: { slug: string, root: string, folder: string }): { ok: true, forgetBeforeMs: number | null } | { ok: false, reason: 'unreadable' | 'bad_forget_before' }`.
    - Missing `project.json`: create it as `{ "v": 1, "slug", "path": root, "name": <last segment of root, split on / and \, or slug when empty>, "folders": [folder] }` and return `forgetBeforeMs: null`.
    - Existing file: not valid JSON, or not a plain object: `unreadable`. `forgetBefore` absent or `null`: `forgetBeforeMs: null`. A string that `Date.parse` accepts: its milliseconds. Anything else (non-string, unparsable string): `bad_forget_before`. Both failures leave the file untouched.
    - If `folders` is not an array containing `folder`: rewrite the file atomically with every other field preserved and `folder` appended (string entries kept, non-strings dropped). Otherwise never rewritten.

- [ ] **Step 1: Write the failing test** `test/project.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { ensureDir, readJsonFile, writeJsonAtomic, writeJsonExclusive } from '../lib/fsutil.mjs';
import { loadProject } from '../lib/project.mjs';

const mk = (t, slug = 'app-0123456789') => { const sb = makeSandbox(); t.after(sb.cleanup); const p = projectPaths(sb.home, slug); ensureDir(p.dir); return p; };
const created = (p) => JSON.parse(readFileSync(p.projectJson, 'utf8'));
const init = (o = {}) => ({ slug: 'app-0123456789', root: '/work/app', folder: '-work-app', ...o });

test('creates project.json from the root and folder when missing, handling POSIX and Windows roots', (t) => {
  const p = mk(t);
  assert.deepEqual(loadProject(p, init()), { ok: true, forgetBeforeMs: null });
  assert.deepEqual(created(p), { v: 1, slug: 'app-0123456789', path: '/work/app', name: 'app', folders: ['-work-app'] });
  const w = mk(t, 'w'); loadProject(w, init({ slug: 'w', root: 'C:\\work\\win-app' }));
  assert.equal(created(w).name, 'win-app');
});
test('never rewrites an existing project.json that already lists the folder; returns forgetBefore in ms', (t) => {
  const p = mk(t);
  const body = JSON.stringify({ v: 1, slug: 'x', path: '/old', name: 'old', folders: ['-work-app'], forgetBefore: '2026-12-03T07:00:00.000Z' });
  writeFileSync(p.projectJson, body);
  assert.deepEqual(loadProject(p, init()), { ok: true, forgetBeforeMs: Date.parse('2026-12-03T07:00:00.000Z') });
  assert.equal(readFileSync(p.projectJson, 'utf8'), body);
});
test('records a new feeding folder once and preserves every other field', (t) => {
  const p = mk(t);
  writeFileSync(p.projectJson, JSON.stringify({ v: 1, slug: 'x', path: '/r', name: 'r', folders: ['-a'], forgetBefore: null, excludedSessions: ['s1'] }));
  loadProject(p, init({ folder: '-b' })); loadProject(p, init({ folder: '-b' }));
  assert.deepEqual(created(p), { v: 1, slug: 'x', path: '/r', name: 'r', folders: ['-a', '-b'], forgetBefore: null, excludedSessions: ['s1'] });
});
test('forgetBefore null means no cut-off', (t) => {
  const p = mk(t);
  writeFileSync(p.projectJson, '{"v":1,"forgetBefore":null,"folders":["-work-app"]}');
  assert.equal(loadProject(p, init()).forgetBeforeMs, null);
});
test('fails closed: corrupt JSON, a non-object, or a bad forgetBefore', (t) => {
  const p = mk(t);
  for (const [body, reason] of [['{"v":1,"forgetBe', 'unreadable'], ['[1]', 'unreadable'], ['{"forgetBefore":"yesterday"}', 'bad_forget_before'], ['{"forgetBefore":5}', 'bad_forget_before']]) {
    writeFileSync(p.projectJson, body);
    assert.deepEqual(loadProject(p, init()), { ok: false, reason }, body);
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
test('writeJsonExclusive creates once and never overwrites', (t) => {
  const p = mk(t);
  const f = path.join(p.dir, 'b.json');
  assert.equal(writeJsonExclusive(f, { n: 1 }), true);
  assert.equal(writeJsonExclusive(f, { n: 2 }), false);
  assert.deepEqual(readJsonFile(f), { ok: true, value: { n: 1 } });
  assert.deepEqual(readdirSync(p.dir), ['b.json']);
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
- Produces: `readLinesFrom(file: string, offset = 0, chunkBytes = 1 << 20): Generator<{ line: string, end: number, terminated: boolean }>`. Reads the file synchronously in chunks starting at byte `offset`. Splits on the byte `0x0A` and decodes UTF-8 only from whole lines, so a multi-byte character cut by a chunk boundary is never corrupted. `end` is the absolute byte offset just after the line's `\n` (or the end of file for an unterminated last line). A last line without `\n` is yielded with `terminated: false`. Empty lines are skipped. A missing file throws the native `ENOENT` error on the first `next()`. Closing the generator early (a `break`) closes the file descriptor.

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
- [ ] **Step 3: Implement** `readLinesFrom` with `openSync`/`readSync`, a carried `Buffer` for the partial line, and `closeSync` in a `finally`.
- [ ] **Step 4: Run to verify it passes.** Run: `node --test test/jsonl-reader.test.mjs` → PASS (5 tests).
- [ ] **Step 5: Commit**

```bash
git add lib/jsonl-reader.mjs test/jsonl-reader.test.mjs
git commit -m "feat: chunked JSONL reader with byte offsets"
```

---

### Task 7: Project root from a directory (no git binary)

**Files:**
- Create: `lib/gitroot.mjs`, `test/helpers/gitfix.mjs`
- Test: `test/gitroot.test.mjs`

**Interfaces:**
- Consumes: nothing from `lib/`.
- Produces (`lib/gitroot.mjs`):
  - `parseGitdir(text: string): string | null`: from the first line of a `.git` file, the path after `gitdir:` with surrounding whitespace and a trailing `\r` removed; `null` if the first line does not start with exactly `gitdir:` or the path is empty. The path is returned as written (Windows drive letters and backslashes are kept).
  - `canonicalize(p: string): string`: `fs.realpathSync.native(p)`; if `p` does not exist, canonicalize its nearest existing ancestor and append the missing segments.
  - `resolveProjectRoot(startDir: string): { ok: true, root: string } | { ok: false, code: 'bad_git_entry' | 'io_error' }`. Algorithm: `start = canonicalize(startDir)`; for `dir` from `start` up to the filesystem root, `statSync(join(dir, '.git'))`:
    - `ENOENT` or `ENOTDIR`: continue to the parent; any other error: `io_error`.
    - a directory: `root = dir`.
    - a file: `g = parseGitdir(contents)`, `null` → `bad_git_entry`; `gitdir = path.resolve(dir, g)` (relative paths are relative to the folder holding the file), not an existing directory → `bad_git_entry`. If `gitdir/commondir` does not exist, it is a submodule: `root = dir`. Otherwise `common = canonicalize(path.resolve(gitdir, <trimmed commondir contents>))`; empty contents or a `common` that is not a directory → `bad_git_entry`; `root = basename(common) === '.git' ? dirname(common) : common` (bare repository).
    - no `.git` found up to the root: `root = start`.
  - `projectSlug(root: string): string`: `<base>-<10 hex>` where `<base>` is the last path segment of `root` with every character outside `[A-Za-z0-9._-]` replaced by `_`, cut to 64 chars, and `project` if that is empty, `.` or `..`; `<10 hex>` is the first 10 chars of the SHA-256 (hex) of the exact `root` string.
- Produces (`test/helpers/gitfix.mjs`, synthetic structures only, under `sb.root/work`, returning absolute paths):
  - `mkRepo(sb, name)`: `work/<name>/.git/` directory with a `HEAD` file; returns the repo folder.
  - `mkBare(sb, name)`: `work/<name>.git/` with `HEAD`; returns that folder.
  - `mkWorktree(commonDir, wtPath, name)`: creates `<commonDir>/worktrees/<name>/` with `commondir` containing `../..` and a `gitdir` file, creates `wtPath` with a `.git` file `gitdir: <absolute path of that worktrees entry>\n`; returns `wtPath`.
  - `mkSubmodule(superDir, subPath, name)`: creates `<superDir>/.git/modules/<name>/`, creates `subPath` with a `.git` file whose `gitdir:` value is the **relative** path from `subPath` to that folder; returns `subPath`.
  - `slugOf(dir)`: `projectSlug(canonicalize(dir))`.

- [ ] **Step 1: Write the failing test** `test/gitroot.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { makeSandbox } from './helpers/sandbox.mjs';
import { mkRepo, mkBare, mkWorktree, mkSubmodule } from './helpers/gitfix.mjs';
import { parseGitdir, canonicalize, resolveProjectRoot, projectSlug } from '../lib/gitroot.mjs';

const T = (t) => { const sb = makeSandbox(); t.after(sb.cleanup); return sb; };
const dirs = (...p) => { const d = path.join(...p); mkdirSync(d, { recursive: true }); return d; };
const ok = (d) => ({ ok: true, root: canonicalize(d) });

test('parseGitdir reads POSIX, Windows (drive letters, backslashes, CRLF) and relative paths', () => {
  assert.equal(parseGitdir('gitdir: /home/u/app/.git/worktrees/feat\n'), '/home/u/app/.git/worktrees/feat');
  assert.equal(parseGitdir('gitdir: C:\\work\\app\\.git\\worktrees\\feat\r\n'), 'C:\\work\\app\\.git\\worktrees\\feat');
  assert.equal(parseGitdir('gitdir: C:/work/app/.git/worktrees/feat'), 'C:/work/app/.git/worktrees/feat');
  assert.equal(parseGitdir('gitdir:   ../.git/modules/sub  \n'), '../.git/modules/sub');
  assert.equal(parseGitdir('gitdir: /path with spaces/x\n'), '/path with spaces/x');
  for (const bad of ['', '\n', 'gitdir:', 'gitdir:   \n', 'nonsense', 'GITDIR: /x', '/x']) assert.equal(parseGitdir(bad), null, bad);
});
test('main checkout, subdirectory, linked worktree and a subdirectory of the worktree resolve to one root', (t) => {
  const sb = T(t); const repo = mkRepo(sb, 'app');
  const wt = mkWorktree(path.join(repo, '.git'), path.join(sb.root, 'work', 'app-feature'), 'feature');
  for (const d of [repo, dirs(repo, 'src', 'deep'), wt, dirs(wt, 'src')]) assert.deepEqual(resolveProjectRoot(d), ok(repo), d);
});
test('a folder outside any repo is its own project', (t) => {
  const sb = T(t);
  assert.deepEqual(resolveProjectRoot(sb.cwd), ok(sb.cwd));
});
test('a submodule (relative gitdir, no commondir) is its own project, apart from its parent repo', (t) => {
  const sb = T(t); const sup = mkRepo(sb, 'super');
  const sm = mkSubmodule(sup, dirs(sup, 'libs', 'sub'), 'sub');
  assert.deepEqual(resolveProjectRoot(sm), ok(sm));
  assert.deepEqual(resolveProjectRoot(dirs(sm, 'src')), ok(sm));
  assert.deepEqual(resolveProjectRoot(sup), ok(sup));
});
test('a worktree of a bare repository resolves to the bare folder', (t) => {
  const sb = T(t); const bare = mkBare(sb, 'lib');
  const wt = mkWorktree(bare, path.join(sb.root, 'work', 'lib-wt'), 'wt');
  assert.deepEqual(resolveProjectRoot(wt), ok(bare));
});
test('a malformed .git entry fails closed', (t) => {
  const sb = T(t); let i = 0;
  for (const body of ['nonsense\n', 'gitdir:\n', '', 'gitdir: /nonexistent/x\n']) {
    const d = dirs(sb.root, 'work', `bad${i++}`); writeFileSync(path.join(d, '.git'), body);
    assert.deepEqual(resolveProjectRoot(d), { ok: false, code: 'bad_git_entry' }, body);
  }
  const repo = mkRepo(sb, 'app'); const common = path.join(repo, '.git');
  for (const commondir of ['', '../../nowhere']) {
    const wt = mkWorktree(common, path.join(sb.root, 'work', `wt-${i++}`), `w${i}`);
    writeFileSync(path.join(common, 'worktrees', `w${i}`, 'commondir'), commondir);
    assert.deepEqual(resolveProjectRoot(wt), { ok: false, code: 'bad_git_entry' }, commondir);
  }
});
test('a starting directory that no longer exists resolves through its nearest existing ancestor', (t) => {
  const sb = T(t); const repo = mkRepo(sb, 'app');
  assert.deepEqual(resolveProjectRoot(path.join(repo, 'src', 'gone', 'deep')), ok(repo));
  assert.deepEqual(resolveProjectRoot(path.join(sb.root, 'work', 'gone-wt')),
    { ok: true, root: path.join(canonicalize(path.join(sb.root, 'work')), 'gone-wt') });
});
test('a symlinked starting directory resolves like the real one', { skip: process.platform === 'win32' }, (t) => {
  const sb = T(t); const repo = mkRepo(sb, 'app'); const link = path.join(sb.root, 'link');
  symlinkSync(repo, link);
  assert.deepEqual(resolveProjectRoot(link), ok(repo));
});
test('projectSlug is base name plus 10 hex of SHA-256; same name, different path, different slug', () => {
  const hex = (s) => createHash('sha256').update(s).digest('hex').slice(0, 10);
  assert.equal(projectSlug('/a/app'), `app-${hex('/a/app')}`);
  assert.notEqual(projectSlug('/a/app'), projectSlug('/b/app'));
  assert.equal(projectSlug('/a/app'), projectSlug('/a/app'));
  assert.equal(projectSlug('/a/My App!'), `My_App_-${hex('/a/My App!')}`);
  assert.match(projectSlug('/'), /^project-[0-9a-f]{10}$/);
  assert.equal(projectSlug('/a/' + 'x'.repeat(100)).length, 64 + 11);
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `node --test test/gitroot.test.mjs` → FAIL, module not found.
- [ ] **Step 3: Implement** `test/helpers/gitfix.mjs` and `lib/gitroot.mjs` as specified.
- [ ] **Step 4: Run to verify it passes.** Run: `node --test test/gitroot.test.mjs` → PASS (9 tests; the symlink test is skipped on Windows).
- [ ] **Step 5: Commit**

```bash
git add lib/gitroot.mjs test/helpers/gitfix.mjs test/gitroot.test.mjs
git commit -m "feat: resolve the project root from a directory without git"
```

---

### Task 8: Start directory and folder-to-project binding

**Files:**
- Create: `lib/binding.mjs`
- Test: `test/binding.test.mjs`

**Interfaces:**
- Consumes: `bindingPath`, `foldersDir`, `isSafeName` (Task 2); `ensureDir`, `readJsonFile`, `writeJsonExclusive` (Task 4); `readLinesFrom` (Task 6); `resolveProjectRoot`, `projectSlug` (Task 7).
- Produces (`lib/binding.mjs`):
  - `firstCwdOf(file: string, maxLines = 200): string | null`: the `cwd` of the first record (within the first `maxLines` non-empty lines) whose `cwd` is a non-empty string; unparsable lines are skipped; a missing file returns `null`.
  - `resolveBinding(opts: { home: string, folder: string, transcriptDir: string, transcriptPath?: string | null, hookCwd?: string | null }): { ok: true, slug: string, root: string, created: boolean } | { ok: false, reason: 'no_start_dir' | 'bad_git_entry' | 'io_error' | 'binding_unreadable' }`. Steps:
    1. Read `bindingPath(home, folder)`. Present and `{ v: 1, folder: <this folder>, root: non-empty string, slug: isSafeName }`: return it with `created: false` (no other input is consulted). Present but unparsable or invalid, or any read error other than `ENOENT`: `binding_unreadable`.
    2. Start directory: `firstCwdOf(transcriptPath)` when `transcriptPath` is given; when it is not, the first non-null `firstCwdOf` over the `*.jsonl` files of `transcriptDir` in name order (a missing folder means none). If none found, `hookCwd` when it is a non-empty string; else `no_start_dir`.
    3. `resolveProjectRoot(startDir)`; a failure returns its `code` as `reason`. `slug = projectSlug(root)`.
    4. `ensureDir(foldersDir(home))`, then `writeJsonExclusive(bindingPath, { v: 1, folder, startDir, root, slug })`. If it returns `false` (another process bound the folder first), go back to step 1 once. Return `created: true`.
  - A failure never writes a binding.

- [ ] **Step 1: Write the failing test** `test/binding.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { makeSandbox, ts, asst, writeTranscript } from './helpers/sandbox.mjs';
import { mkRepo, mkWorktree, slugOf } from './helpers/gitfix.mjs';
import { canonicalize } from '../lib/gitroot.mjs';
import { bindingPath, foldersDir } from '../lib/paths.mjs';
import { firstCwdOf, resolveBinding } from '../lib/binding.mjs';

const T = (t) => { const sb = makeSandbox(); t.after(sb.cleanup); return sb; };
const args = (sb, folder, extra = {}) => ({ home: sb.home, folder, transcriptDir: path.join(sb.claude, 'projects', folder), ...extra });
const rec = (n, cwd) => asst({ uuid: `u${n}`, ts: ts(n), text: 't', cwd });

test('firstCwdOf returns the first cwd, skipping lines without one and unparsable lines', (t) => {
  const sb = T(t);
  const f = writeTranscript(sb, '-a', 's1', [{ type: 'mode' }, '{bad', rec(1, '/a/one'), rec(2, '/b/two')]);
  assert.equal(firstCwdOf(f), '/a/one');
});
test('firstCwdOf gives up after maxLines and returns null for a missing file', (t) => {
  const sb = T(t);
  const f = writeTranscript(sb, '-a', 's1', [...Array.from({ length: 250 }, () => ({ type: 'mode' })), rec(1, '/late')]);
  assert.equal(firstCwdOf(f), null);
  assert.equal(firstCwdOf(path.join(sb.root, 'nope.jsonl')), null);
});
test('the start directory is the first cwd in the session transcript, not the hook cwd', (t) => {
  const sb = T(t); const a = mkRepo(sb, 'a'), b = mkRepo(sb, 'b');
  const f = writeTranscript(sb, '-a', 's1', [{ type: 'mode' }, rec(1, a), rec(2, b)]);
  const r = resolveBinding(args(sb, '-a', { transcriptPath: f, hookCwd: b }));
  assert.deepEqual(r, { ok: true, slug: slugOf(a), root: canonicalize(a), created: true });
  assert.deepEqual(JSON.parse(readFileSync(bindingPath(sb.home, '-a'), 'utf8')),
    { v: 1, folder: '-a', startDir: a, root: canonicalize(a), slug: slugOf(a) });
});
test('the hook cwd is used only when the transcript has no cwd yet (new or missing file)', (t) => {
  const sb = T(t); const a = mkRepo(sb, 'a');
  const missing = path.join(sb.claude, 'projects', '-a', 's1.jsonl');
  assert.equal(resolveBinding(args(sb, '-a', { transcriptPath: missing, hookCwd: a })).slug, slugOf(a));
});
test('without a transcript path, sibling transcripts of the folder supply the start directory', (t) => {
  const sb = T(t); const a = mkRepo(sb, 'a');
  writeTranscript(sb, '-a', 's1', [{ type: 'mode' }, rec(1, a)]);
  assert.equal(resolveBinding(args(sb, '-a')).slug, slugOf(a));
});
test('a bound folder gives the same answer later, whatever the hook cwd or the repo has become', (t) => {
  const sb = T(t); const a = mkRepo(sb, 'a'), b = mkRepo(sb, 'b');
  const first = resolveBinding(args(sb, '-a', { hookCwd: a }));
  const again = resolveBinding(args(sb, '-a', { hookCwd: b }));
  assert.deepEqual(again, { ...first, created: false });
});
test('no start directory, or a malformed .git, fails closed and binds nothing', (t) => {
  const sb = T(t);
  assert.deepEqual(resolveBinding(args(sb, '-x')), { ok: false, reason: 'no_start_dir' });
  const bad = path.join(sb.root, 'work', 'bad'); mkdirSync(bad); writeFileSync(path.join(bad, '.git'), 'nonsense');
  assert.deepEqual(resolveBinding(args(sb, '-y', { hookCwd: bad })), { ok: false, reason: 'bad_git_entry' });
  assert.equal(existsSync(bindingPath(sb.home, '-x')) || existsSync(bindingPath(sb.home, '-y')), false);
});
test('a corrupt or invalid binding file fails closed instead of being replaced', (t) => {
  const sb = T(t); mkdirSync(foldersDir(sb.home), { recursive: true });
  for (const body of ['{nope', '{"v":1,"folder":"-a","root":"/r","slug":"../x"}', '{"v":1,"folder":"-other","root":"/r","slug":"r-0123456789"}']) {
    writeFileSync(bindingPath(sb.home, '-a'), body);
    assert.deepEqual(resolveBinding(args(sb, '-a', { hookCwd: sb.cwd })), { ok: false, reason: 'binding_unreadable' }, body);
    assert.equal(readFileSync(bindingPath(sb.home, '-a'), 'utf8'), body);
  }
});
test('the main checkout and a linked worktree bind to one project; two repos with one name bind to two', (t) => {
  const sb = T(t); const repo = mkRepo(sb, 'app');
  const wt = mkWorktree(path.join(repo, '.git'), path.join(sb.root, 'work', 'app-wt'), 'wt');
  const other = mkRepo(sb, 'x'); const twin = path.join(other, 'app'); mkdirSync(path.join(twin, '.git'), { recursive: true });
  const a = resolveBinding(args(sb, '-app', { hookCwd: repo })), b = resolveBinding(args(sb, '-app-wt', { hookCwd: wt })), c = resolveBinding(args(sb, '-x-app', { hookCwd: twin }));
  assert.equal(a.slug, b.slug); assert.equal(a.root, b.root);
  assert.notEqual(a.slug, c.slug);
  assert.match(c.slug, /^app-[0-9a-f]{10}$/);
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `node --test test/binding.test.mjs` → FAIL, module not found.
- [ ] **Step 3: Implement** `firstCwdOf` and `resolveBinding` in `lib/binding.mjs`.
- [ ] **Step 4: Run to verify it passes.** Run: `node --test test/binding.test.mjs` → PASS (9 tests).
- [ ] **Step 5: Commit**

```bash
git add lib/binding.mjs test/binding.test.mjs
git commit -m "feat: bind each transcript folder to its git-repo project on first sight"
```

---

### Task 9: Archive (local-day partition, dedupe, append)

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
test('createDedupe sees uuids in existing day files and in this run, matching by uuid', (t) => {
  const d = dir(t);
  appendRecords(d, [R('old', '2026-12-03T22:00:00.000Z')], 'UTC');           // file 2026-12-03
  const dd = createDedupe(d);
  assert.equal(dd.has(R('old', '2026-12-03T22:00:00.000Z')), true);
  assert.equal(dd.has(R('old', '2026-12-04T01:00:00.000Z')), true);           // 12-03 is a neighbour day of 12-04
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

### Task 10: Directory lock and cursors

**Files:**
- Create: `lib/lock.mjs`, `lib/cursors.mjs`
- Test: `test/lock.test.mjs`, `test/cursors.test.mjs`

**Interfaces:**
- Consumes: `readJsonFile`, `writeJsonAtomic`, `ensureDir` (Task 4); `ProjectPaths` (Task 2).
- Produces:
  - `lib/lock.mjs`: `withLock<T>(lockDir: string, fn: () => T | Promise<T>, opts?: { timeoutMs = 30000, staleMs = 600000, pollMs = 50 }): Promise<{ acquired: true, value: T } | { acquired: false }>`. Acquire with non-recursive `mkdirSync(lockDir)` (atomic on all three OSes; the parent must exist). On `EEXIST`: if the lock dir's mtime is older than `staleMs`, `rmSync` it and retry at once; otherwise wait `pollMs` and retry until `timeoutMs`, then return `{ acquired: false }`. Always remove the lock in `finally`, also when `fn` throws (the error propagates). Comment: `shortcut: two processes can both clear the same stale lock; the crash-plus-simultaneous-start case is rare, upgrade to pid liveness if it ever bites`.
  - `lib/cursors.mjs`: `loadCursors(paths): Record<string, { offset: number }>` reads `paths.cursors` (`{"v":1,"files":{...}}`), returning `{}` when missing, corrupt, or `v` is not 1 (a full re-scan is safe because of uuid dedupe). `saveCursors(paths, cursors): void` writes `{ v: 1, files: cursors }` with `writeJsonAtomic`. Keys are opaque strings here; the sweep uses `<folder>/<file>.jsonl`.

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

const setup = (t) => { const sb = makeSandbox(); t.after(sb.cleanup); const p = projectPaths(sb.home, 'a-0123456789'); ensureDir(p.state); return p; };

test('round-trips cursors keyed by folder and file', (t) => {
  const p = setup(t);
  assert.deepEqual(loadCursors(p), {});
  saveCursors(p, { '-a/x.jsonl': { offset: 12 }, '-b/x.jsonl': { offset: 3 } });
  assert.deepEqual(loadCursors(p), { '-a/x.jsonl': { offset: 12 }, '-b/x.jsonl': { offset: 3 } });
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

### Task 11: The sweep (collector core)

**Files:**
- Create: `lib/sweep.mjs`
- Test: `test/sweep.test.mjs`

**Interfaces:**
- Consumes: Task 2 (`calligramHome`, `claudeConfigDir`, `projectPaths`, `transcriptDir`, `isSafeName`, `splitTranscriptPath`), Task 3 `logEvent`, Task 4 (`ensureDir`, `loadProject`), Task 5 `parseTranscriptLine`, Task 6 `readLinesFrom`, Task 8 `resolveBinding`, Task 9 (`createDedupe`, `appendRecords`), Task 10 (`withLock`, `loadCursors`, `saveCursors`).
- Produces: `sweep(opts): Promise<SweepResult>` from `lib/sweep.mjs`, where
  - `opts = { transcriptPath?: string, folder?: string, cwd?: string | null, env: Record<string, string | undefined>, homedir?: () => string, tz?: string, now?: () => Date, lock?: { timeoutMs?, staleMs?, pollMs? } }`. Exactly one of `transcriptPath` (absolute path of the triggering session's file; the folder is its `splitTranscriptPath` result, read from its own `dir`) or `folder` (a bare folder name, read from `transcriptDir(claudeConfigDir(env), folder)`) must be given. `cwd` is the hook input's current directory, used only as the last resort for the start directory.
  - `SweepResult = { ok: true, slug: string, root: string, stats: Stats } | { ok: false, reason: 'bad_folder' | 'no_start_dir' | 'bad_git_entry' | 'io_error' | 'binding_unreadable' | 'lock_timeout' | 'project_unreadable' | 'bad_forget_before' | 'error', code?: string }` (`code` only with `error`).
  - `Stats = { files, linesRead, written, duplicates, forgotten, sidechain, synthetic, nonText, empty, ignored, unknown, invalid, partialTail }`, all integers. `ignored` counts every non-assistant record; `unknown` counts only malformed assistant records and non-object lines; `invalid` counts newline-terminated lines that are not JSON; `partialTail` counts unterminated last lines that were not yet valid JSON.
  - Later plans (the worker, the search command, session-start injection) rely on this on-disk contract: day files are append-only and approximately time-ordered (strictly ordered within one sweep); readers that need strict order sort by `ts`. A reader must skip any line that does not parse.

- [ ] **Step 1: Write the failing test** `test/sweep.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, readdirSync, rmSync, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { makeSandbox, FOLDER, ts, asst, userRec, writeTranscript, appendTranscript, readArchive, readLogs } from './helpers/sandbox.mjs';
import { mkRepo, mkWorktree, slugOf } from './helpers/gitfix.mjs';
import { sweep } from '../lib/sweep.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { canonicalize } from '../lib/gitroot.mjs';
import { loadCursors } from '../lib/cursors.mjs';

const T = (t) => { const sb = makeSandbox(); t.after(sb.cleanup); return sb; };
const run = (sb, o = {}) => sweep({ folder: FOLDER, cwd: sb.cwd, env: sb.env, homedir: sb.homedir, tz: 'UTC', ...o });
const rec = (n, text, o = {}) => asst({ uuid: `u${n}`, ts: ts(n), text, ...o });
const pick = (s, ks) => Object.fromEntries(ks.map((k) => [k, s[k]]));
const slug = (sb) => slugOf(sb.cwd);

test('blocks of one message are linked through msg; thinking and tool_use between them are skipped', async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'first', { msg: 'msg_A' }),
    asst({ uuid: 'u2', ts: ts(2), msg: 'msg_A', block: { type: 'thinking', thinking: 'x', signature: 's' } }),
    asst({ uuid: 'u3', ts: ts(3), msg: 'msg_A', block: { type: 'tool_use', id: 't', name: 'Bash', input: {} } }),
    rec(4, 'second', { msg: 'msg_A' }), rec(5, 'third', { msg: 'msg_B' })]);
  const r = await run(sb);
  assert.deepEqual(readArchive(sb, slug(sb)).records.map((x) => [x.uuid, x.msg, x.text]), [['u1', 'msg_A', 'first'], ['u4', 'msg_A', 'second'], ['u5', 'msg_B', 'third']]);
  assert.deepEqual(pick(r.stats, ['written', 'nonText']), { written: 3, nonText: 2 });
});
test('a uuid repeated across two transcript files is archived once', async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'a'), rec(2, 'b')]);
  writeTranscript(sb, FOLDER, 's2', [rec(1, 'a'), rec(3, 'c')]); // resumed copy repeats u1
  const r = await run(sb);
  assert.deepEqual(readArchive(sb, slug(sb)).records.map((x) => x.uuid), ['u1', 'u2', 'u3']);
  assert.deepEqual(pick(r.stats, ['written', 'duplicates']), { written: 3, duplicates: 1 });
});
test('sidechain, user, synthetic and API-error records are skipped', async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'keep'), rec(2, 'agent', { sidechain: true }), userRec({ uuid: 'u3', ts: ts(3), text: 'q' }),
    rec(4, 'API Error', { extra: { isApiErrorMessage: true } })]);
  const r = await run(sb);
  assert.deepEqual(readArchive(sb, slug(sb)).records.map((x) => x.text), ['keep']);
  assert.deepEqual(pick(r.stats, ['sidechain', 'ignored', 'synthetic']), { sidechain: 1, ignored: 1, synthetic: 1 });
});
test('a half-written last line is skipped, then picked up by the next sweep', async (t) => {
  const sb = T(t);
  const full = JSON.stringify(rec(3, 'third'));
  const f = writeTranscript(sb, FOLDER, 's1', [rec(1, 'one'), rec(2, 'two'), full.slice(0, 40)], { finalNewline: false });
  const r1 = await run(sb);
  assert.deepEqual(pick(r1.stats, ['written', 'partialTail', 'invalid']), { written: 2, partialTail: 1, invalid: 0 });
  appendTranscript(f, [full.slice(40)], { finalNewline: true });
  const r2 = await run(sb);
  assert.equal(r2.stats.written, 1);
  assert.deepEqual(readArchive(sb, slug(sb)).records.map((x) => x.uuid), ['u1', 'u2', 'u3']);
});
test('a complete last line that only lacks its newline is accepted once', async (t) => {
  const sb = T(t);
  const f = writeTranscript(sb, FOLDER, 's1', [rec(1, 'one'), rec(2, 'two')], { finalNewline: false });
  assert.equal((await run(sb)).stats.written, 2);
  appendTranscript(f, [], { finalNewline: true }); // the newline arrives late
  assert.equal((await run(sb)).stats.written, 0);
});
test('unknown record shapes are skipped and counted without crashing', async (t) => {
  const sb = T(t);
  const noUuid = rec(9, 'x'); delete noUuid.uuid;
  writeTranscript(sb, FOLDER, 's1', ['42', JSON.stringify(noUuid), JSON.stringify(rec(8, 'x', { extra: { timestamp: 'nope' } })),
    JSON.stringify({ type: 'assistant', uuid: 'c', timestamp: ts(7), message: { content: 'str' } }),
    '{"type":"hologram"}', '{oops', JSON.stringify(rec(1, 'ok'))]);
  const r = await run(sb);
  assert.deepEqual(pick(r.stats, ['unknown', 'invalid', 'ignored', 'written']), { unknown: 4, invalid: 1, ignored: 1, written: 1 });
});
test('days are partitioned by the local calendar day under two time zones', async (t) => {
  const mk = () => { const sb = T(t); writeTranscript(sb, FOLDER, 's1', [asst({ uuid: 'a', ts: '2026-12-03T23:30:00.000Z', text: 'late' }), asst({ uuid: 'b', ts: '2026-12-03T02:00:00.000Z', text: 'early' })]); return sb; };
  const vn = mk(); await run(vn, { tz: 'Asia/Ho_Chi_Minh' });
  assert.deepEqual(readArchive(vn, slug(vn)).files, ['2026-12-03.jsonl', '2026-12-04.jsonl']);
  const la = mk(); await run(la, { tz: 'America/Los_Angeles' });
  assert.deepEqual(readArchive(la, slug(la)).files, ['2026-12-02.jsonl', '2026-12-03.jsonl']);
});
test('running the sweep twice adds nothing and leaves the files byte-identical', async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'a'), rec(2, 'b')]);
  await run(sb);
  const dir = projectPaths(sb.home, slug(sb)).replies;
  const before = readdirSync(dir).map((f) => readFileSync(path.join(dir, f), 'utf8'));
  const r = await run(sb);
  assert.equal(r.stats.written, 0);
  assert.deepEqual(readdirSync(dir).map((f) => readFileSync(path.join(dir, f), 'utf8')), before);
});
test('a reply appended later is archived by the next sweep, once', async (t) => {
  const sb = T(t);
  const f = writeTranscript(sb, FOLDER, 's1', [rec(1, 'a')]);
  await run(sb);
  appendTranscript(f, [rec(2, 'b')]);
  assert.equal((await run(sb)).stats.written, 1);
  assert.equal((await run(sb)).stats.written, 0);
  assert.equal(readArchive(sb, slug(sb)).records.length, 2);
});
test('forgetBefore is honoured, inclusive, even though transcripts still hold older text', async (t) => {
  const sb = T(t);
  const p = projectPaths(sb.home, slug(sb));
  mkdirSync(p.dir, { recursive: true });
  writeFileSync(p.projectJson, JSON.stringify({ v: 1, slug: slug(sb), forgetBefore: ts(2) }));
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'gone'), rec(2, 'gone too (equal)'), rec(3, 'kept')]);
  const r = await run(sb);
  assert.deepEqual(readArchive(sb, slug(sb)).records.map((x) => x.text), ['kept']);
  assert.equal(r.stats.forgotten, 2);
});
test('the first sweep of a newly enabled project imports everything the transcripts hold', async (t) => {
  const sb = T(t);
  const day = (d, n) => asst({ uuid: `d${d}-${n}`, ts: `2026-11-${String(d).padStart(2, '0')}T09:0${n}:00.000Z`, text: `day ${d} reply ${n}` });
  writeTranscript(sb, FOLDER, 'a', [day(8, 1), day(8, 2), day(20, 1)]);
  writeTranscript(sb, FOLDER, 'b', [day(25, 1), day(30, 1)]);
  writeTranscript(sb, FOLDER, 'c', [asst({ uuid: 'dec', ts: '2026-12-03T09:00:00.000Z', text: 'today' }), day(8, 1)]);
  const r = await run(sb);
  assert.deepEqual(pick(r.stats, ['files', 'written', 'duplicates']), { files: 3, written: 6, duplicates: 1 });
  assert.deepEqual(readArchive(sb, slug(sb)).files, ['2026-11-08.jsonl', '2026-11-20.jsonl', '2026-11-25.jsonl', '2026-11-30.jsonl', '2026-12-03.jsonl']);
  assert.deepEqual(JSON.parse(readFileSync(projectPaths(sb.home, slug(sb)).projectJson, 'utf8')),
    { v: 1, slug: slug(sb), path: canonicalize(sb.cwd), name: 'plain', folders: [FOLDER] });
});
test('logs contain counts but never reply text', async (t) => {
  const sb = T(t);
  const SECRET = 'ZEBRA-SECRET-42';
  writeTranscript(sb, FOLDER, 's1', [rec(1, `reply ${SECRET}`), `{"text":"${SECRET}`, JSON.stringify({ type: 'assistant', uuid: 'x', timestamp: ts(2), message: { content: `${SECRET}` } })]);
  await run(sb); await run(sb);
  const logs = readLogs(sb);
  assert.match(logs, /"event":"sweep_done"/);
  assert.equal(logs.includes(SECRET), false);
});
test('transcripts come from CLAUDE_CONFIG_DIR and the archive goes under CALLIGRAM_HOME, nowhere else', async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'a')]);
  await run(sb);
  assert.equal(readArchive(sb, slug(sb)).records.length, 1);
  assert.deepEqual(readdirSync(sb.root).sort(), ['claude', 'home', 'work']);
});
test('two repos with the same name stay apart', async (t) => {
  const sb = T(t);
  const a = mkRepo(sb, 'app'); const other = path.join(sb.root, 'work', 'other'); mkdirSync(path.join(other, 'app', '.git'), { recursive: true });
  const b = path.join(other, 'app');
  writeTranscript(sb, '-a', 's1', [rec(1, 'text of A', { cwd: a })]);
  writeTranscript(sb, '-b', 's2', [rec(2, 'text of B', { cwd: b })]);
  await run(sb, { folder: '-a' });
  assert.deepEqual(readArchive(sb, slugOf(a)).records.map((x) => x.text), ['text of A']);
  assert.deepEqual(readdirSync(path.join(sb.home, 'projects')), [slugOf(a)]);
  await run(sb, { folder: '-b' });
  assert.notEqual(slugOf(a), slugOf(b));
  assert.deepEqual(readArchive(sb, slugOf(b)).records.map((x) => x.text), ['text of B']);
});
test('two worktrees of one repo share one project without duplicates, and a sweep reads only its own folder', async (t) => {
  const sb = T(t);
  const repo = mkRepo(sb, 'app'); const wt = mkWorktree(path.join(repo, '.git'), path.join(sb.root, 'work', 'app-wt'), 'wt');
  writeTranscript(sb, '-app', 's1', [rec(1, 'main one', { cwd: repo }), rec(2, 'shared', { cwd: repo })]);
  writeTranscript(sb, '-app-wt', 's2', [rec(2, 'shared', { cwd: wt }), rec(3, 'worktree three', { cwd: wt })]);
  const ra = await run(sb, { folder: '-app' });
  assert.equal(ra.slug, slugOf(repo));
  assert.deepEqual(readArchive(sb, slugOf(repo)).records.map((x) => x.uuid), ['u1', 'u2']); // the other folder is not read
  const rb = await run(sb, { folder: '-app-wt' });
  assert.equal(rb.slug, slugOf(repo));
  assert.deepEqual(pick(rb.stats, ['written', 'duplicates']), { written: 1, duplicates: 1 });
  assert.deepEqual(readArchive(sb, slugOf(repo)).records.map((x) => x.uuid), ['u1', 'u2', 'u3']);
  assert.deepEqual(readdirSync(path.join(sb.home, 'projects')), [slugOf(repo)]);
  const p = projectPaths(sb.home, slugOf(repo));
  assert.deepEqual(JSON.parse(readFileSync(p.projectJson, 'utf8')).folders, ['-app', '-app-wt']);
  assert.deepEqual(Object.keys(loadCursors(p)).sort(), ['-app-wt/s2.jsonl', '-app/s1.jsonl']); // a later sweep of one folder keeps the other's cursors
});
test('a session whose cwd moved into another repo still archives into its starting directory\'s project', async (t) => {
  const sb = T(t);
  const a = mkRepo(sb, 'a'), b = mkRepo(sb, 'b');
  const f = writeTranscript(sb, '-a', 's1', [{ type: 'mode' }, rec(1, 'in a', { cwd: a }), rec(2, 'moved to b', { cwd: b })]);
  const r = await run(sb, { transcriptPath: f, folder: undefined, cwd: b });
  assert.equal(r.slug, slugOf(a));
  assert.deepEqual(readdirSync(path.join(sb.home, 'projects')), [slugOf(a)]);
  assert.equal(readArchive(sb, slugOf(a)).records.length, 2);
});
test('Vietnamese, emoji and newlines inside a reply are stored verbatim', async (t) => {
  const sb = T(t);
  const text = 'Mình đã sửa lỗi 👋\n\n- dòng một\r\n- dòng hai\t“trích dẫn”\u2028x';
  writeTranscript(sb, FOLDER, 's1', [rec(1, text)]);
  await run(sb);
  assert.equal(readArchive(sb, slug(sb)).records[0].text, text);
});
test('a transcript that shrinks is re-read without duplicates; one that vanishes is dropped from the cursors', async (t) => {
  const sb = T(t);
  const a = writeTranscript(sb, FOLDER, 'a', [rec(1, 'one'), rec(2, 'two'), rec(3, 'three')]);
  const b = writeTranscript(sb, FOLDER, 'b', [rec(4, 'four')]);
  await run(sb);
  writeFileSync(a, JSON.stringify(rec(1, 'one')) + '\n'); // replaced by a shorter file
  rmSync(b);
  const r = await run(sb);
  assert.equal(r.ok, true);
  assert.equal(r.stats.written, 0);
  assert.equal(readArchive(sb, slug(sb)).records.length, 4);
  assert.deepEqual(Object.keys(loadCursors(projectPaths(sb.home, slug(sb)))), [`${FOLDER}/a.jsonl`]);
});
test('fails closed when project.json is unreadable or its forgetBefore is bad', async (t) => {
  for (const [body, reason] of [['{"v":1,"forge', 'project_unreadable'], ['{"forgetBefore":"soon"}', 'bad_forget_before']]) {
    const sb = T(t);
    const p = projectPaths(sb.home, slug(sb));
    mkdirSync(p.dir, { recursive: true }); writeFileSync(p.projectJson, body);
    writeTranscript(sb, FOLDER, 's1', [rec(1, 'a')]);
    assert.deepEqual(await run(sb), { ok: false, reason });
    assert.deepEqual(readArchive(sb, slug(sb)).records, []);
    assert.equal(readFileSync(p.projectJson, 'utf8'), body);
  }
});
test('a malformed .git entry fails closed: nothing archived, nothing bound, the failure logged', async (t) => {
  const sb = T(t);
  const bad = path.join(sb.root, 'work', 'bad'); mkdirSync(bad); writeFileSync(path.join(bad, '.git'), 'nonsense');
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'a', { cwd: bad })]);
  assert.deepEqual(await run(sb), { ok: false, reason: 'bad_git_entry' });
  assert.deepEqual(readdirSync(sb.home).sort(), ['logs']);
  assert.match(readLogs(sb), /sweep_failed/);
});
test('a time-zone change between sweeps does not archive a resumed copy twice', async (t) => {
  const sb = T(t);
  const r0 = asst({ uuid: 'u', ts: '2026-12-03T23:30:00.000Z', text: 'x' });
  writeTranscript(sb, FOLDER, 's1', [r0]);
  await run(sb, { tz: 'America/Los_Angeles' });
  writeTranscript(sb, FOLDER, 's2', [r0]);
  const r = await run(sb, { tz: 'Asia/Ho_Chi_Minh' });
  assert.deepEqual(pick(r.stats, ['written', 'duplicates']), { written: 0, duplicates: 1 });
});
test('an unsafe folder and a missing transcript folder are handled', async (t) => {
  const sb = T(t);
  assert.deepEqual(await run(sb, { folder: '..' }), { ok: false, reason: 'bad_folder' });
  const r = await run(sb); // no transcripts at all
  assert.equal(r.ok, true); assert.equal(r.stats.files, 0);
});
test('archive and state are owner-only on POSIX', { skip: process.platform === 'win32' }, async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'a')]);
  await run(sb);
  const p = projectPaths(sb.home, slug(sb));
  for (const x of [sb.home, path.join(sb.home, 'folders'), p.dir, p.replies, path.join(p.replies, readdirSync(p.replies)[0]), p.projectJson]) assert.equal(statSync(x).mode & 0o077, 0, x);
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `node --test test/sweep.test.mjs` → FAIL, module not found.
- [ ] **Step 3: Implement `sweep` in `lib/sweep.mjs`.** Algorithm (the order matters):
  1. Work out `folder` and the transcript directory `dir` from `transcriptPath` (via `splitTranscriptPath`) or `folder` (via `transcriptDir`); an unsafe or unparsable one returns `bad_folder`. Resolve `home`.
  2. `resolveBinding({ home, folder, transcriptDir: dir, transcriptPath, hookCwd: cwd })`. On failure log `sweep_failed` with `{ folder, reason }` and return that `reason`. Take `slug` and `root` from it.
  3. `ensureDir` for `home`, the project dir, `replies` and `state`. `withLock(paths.lock, body, opts.lock)`; if not acquired, log `lock_timeout` and return that reason.
  4. In `body`: `loadProject(paths, { slug, root, folder })`; map `unreadable` to `project_unreadable`; return the failure before reading any transcript.
  5. List `dir`: regular files ending `.jsonl`, top level only (never `<session>/subagents/`), sorted by name; a missing folder means zero files. `cursors = loadCursors(paths)`; the cursor key of a file is `<folder>/<name>`. For each file: `size = statSync(file).size` (a vanished file is skipped, so its cursor is dropped); start offset = the key's `offset` if `<= size` else `0`; iterate `readLinesFrom(file, offset)`; `fileSession` is the file name without `.jsonl`. For each line: `parseTranscriptLine`, bump the matching stat, `linesRead++`. On `invalid`: if `!terminated`, `partialTail++` and stop reading this file (cursor stays at the end of the previous consumed line); otherwise `invalid++` and consume it. For a `reply`: if `Date.parse(ts) <= forgetBeforeMs` then `forgotten++`; else if `dedupe.has(reply)` then `duplicates++`; else `dedupe.add(reply)` and push to `fresh`. Consuming a line sets the file's new offset to its `end`. A read error other than `ENOENT` on a file: log its `code`, keep that file's old cursor, continue with the next file.
  6. `written = appendRecords(paths.replies, fresh, opts.tz)`; **only after that succeeds** `saveCursors(paths, newCursors)` where `newCursors` = every existing key that does not start with `<folder>/` (other folders feeding this project are untouched) plus this run's keys for this folder. A crash between the two steps just re-reads lines that dedupe then rejects.
  7. `logEvent(home, 'sweep_done', { folder, slug, ...stats, ms })` and return `{ ok: true, slug, root, stats }`. Any thrown error: `logEvent(home, 'sweep_failed', { folder, code: err.code ?? err.name })` and return `{ ok: false, reason: 'error', code }`; the sweep never rejects.
- [ ] **Step 4: Run to verify it passes.** Run: `node --test test/sweep.test.mjs` → PASS (23 tests).
- [ ] **Step 5: Commit**

```bash
git add lib/sweep.mjs test/sweep.test.mjs
git commit -m "feat: collector sweep into repo-level projects with cursors, dedupe and fail-closed loading"
```

---

### Task 12: Sweep CLI, overlap and crash-recovery tests

**Files:**
- Create: `bin/sweep.mjs`
- Test: `test/sweep-cli.test.mjs`

**Interfaces:**
- Consumes: `sweep` (Task 11).
- Produces: `node bin/sweep.mjs <transcript-file-path | folder-name> [--cwd <dir>]`. An argument containing `/` or `\` is a transcript file path (`opts.transcriptPath`); otherwise a bare folder name (`opts.folder`, resolved under `CLAUDE_CONFIG_DIR`). Uses `process.env` and the real `os.homedir`. Prints exactly one line of JSON, the `SweepResult`, to stdout (counts, slug and root path only, never text). Exit code 0 when `ok`, 1 otherwise, 2 on bad usage (no argument). Used by Task 13 (spawned detached), by the tests and by Task 15.

- [ ] **Step 1: Write the failing test** `test/sweep-cli.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, utimesSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeSandbox, FOLDER, ts, asst, writeTranscript, readArchive } from './helpers/sandbox.mjs';
import { slugOf } from './helpers/gitfix.mjs';
import { projectPaths } from '../lib/paths.mjs';

const CLI = fileURLToPath(new URL('../bin/sweep.mjs', import.meta.url));
const runCli = (sb, args) => new Promise((resolve) => {
  const c = spawn(process.execPath, [CLI, ...args], { env: { ...process.env, ...sb.env } });
  let out = ''; c.stdout.on('data', (d) => (out += d));
  c.on('close', (code) => resolve({ code, out }));
});
const fixture = (sb, n) => writeTranscript(sb, FOLDER, 's1', Array.from({ length: n }, (_, i) => asst({ uuid: `u${i}`, ts: ts(i), text: `reply ${i} SECRET-TEXT` })));

test('a bare folder name is read under CLAUDE_CONFIG_DIR; prints one JSON line of counts only and exits 0', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); fixture(sb, 3);
  const { code, out } = await runCli(sb, [FOLDER, '--cwd', sb.cwd]);
  assert.equal(code, 0);
  assert.equal(out.trim().split('\n').length, 1);
  const r = JSON.parse(out);
  assert.equal(r.stats.written, 3); assert.equal(r.slug, slugOf(sb.cwd));
  assert.equal(out.includes('SECRET-TEXT'), false);
});
test('a transcript file path works the same way', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const f = fixture(sb, 2);
  const { code, out } = await runCli(sb, [f, '--cwd', sb.cwd]);
  assert.equal(code, 0); assert.equal(JSON.parse(out).stats.written, 2);
});
test('two sweeps started at the same moment, including the first binding, do not duplicate', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); fixture(sb, 300);
  const results = await Promise.all([runCli(sb, [FOLDER, '--cwd', sb.cwd]), runCli(sb, [FOLDER, '--cwd', sb.cwd])]);
  assert.deepEqual(results.map((r) => r.code), [0, 0]);
  assert.equal(results.reduce((n, r) => n + JSON.parse(r.out).stats.written, 0), 300);
  const { records } = readArchive(sb, slugOf(sb.cwd));
  assert.equal(records.length, 300);
  assert.equal(new Set(records.map((r) => r.uuid)).size, 300);
});
test('a stale lock left by a crashed sweep is recovered and removed', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); fixture(sb, 2);
  const p = projectPaths(sb.home, slugOf(sb.cwd));
  mkdirSync(p.lock, { recursive: true });
  const old = new Date(Date.now() - 3 * 3600_000); utimesSync(p.lock, old, old);
  const { code, out } = await runCli(sb, [FOLDER, '--cwd', sb.cwd]);
  assert.equal(code, 0); assert.equal(JSON.parse(out).stats.written, 2);
  assert.equal(existsSync(p.lock), false);
});
test('no argument is a usage error and creates nothing', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const { code } = await runCli(sb, []);
  assert.equal(code, 2);
  assert.equal(existsSync(sb.home), false);
});
test('an unsafe folder exits 1 with a reason', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const { code, out } = await runCli(sb, ['..']);
  assert.equal(code, 1); assert.equal(JSON.parse(out).reason, 'bad_folder');
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `node --test test/sweep-cli.test.mjs` → FAIL (the script does not exist).
- [ ] **Step 3: Implement `bin/sweep.mjs`**: parse argv (one positional, optional `--cwd <dir>`), call `sweep({ transcriptPath | folder, cwd, env: process.env })`, print `JSON.stringify(result)`, set `process.exitCode`.
- [ ] **Step 4: Run to verify it passes.** Run: `node --test test/sweep-cli.test.mjs` → PASS (6 tests). Then `npm test` → everything so far passes.
- [ ] **Step 5: Commit**

```bash
git add bin/sweep.mjs test/sweep-cli.test.mjs
git commit -m "feat: sweep CLI with overlap and stale-lock tests"
```

---

### Task 13: Notice and hook handler

**Files:**
- Create: `lib/notice.mjs`, `lib/hook.mjs`
- Test: `test/notice.test.mjs`, `test/hook.test.mjs`

**Interfaces:**
- Consumes: Task 2 (`calligramHome`, `projectPaths`, `splitTranscriptPath`), Task 3 `logEvent`, Task 4 (`ensureDir`, `readJsonFile`, `writeJsonAtomic`), Task 8 `resolveBinding`.
- Produces:
  - `lib/notice.mjs`:
    - `NOTICE_VERSION = 1`. Plan 4 raises it when it extends the text, so projects that saw an older notice see the new one.
    - `NOTICE_TEMPLATE: string` (the single exported constant holding the text; contains the literal placeholder `{dir}`): `Calligram is saving Claude's replies for this project (a git repository with all its worktrees, or else the folder itself), word for word, to {dir}. Nothing leaves your machine. To stop, disable the calligram plugin (run /plugin, or set it to false under enabledPlugins in .claude/settings.local.json). Text already saved stays until you delete that folder.`
    - `noticeMessage(replyDir: string): string` replaces `{dir}`.
    - `noticePending(paths: ProjectPaths): boolean` is true unless `paths.notice` holds `{ version: n }` with `n >= NOTICE_VERSION` (missing or corrupt file means pending). `paths` is the **project's**, so the notice is once per repo.
    - `markNoticeShown(paths: ProjectPaths, now: Date): boolean` writes `{ v: 1, version: NOTICE_VERSION, shownAt: now.toISOString() }`; returns `false` instead of throwing when the write fails.
  - `lib/hook.mjs`:
    - `HOOK_EVENTS = ['session-start', 'stop', 'session-end']`.
    - `handleHook({ event, stdinText, env, homedir?, now?, spawnSweep? }): { stdout: string }`. Never throws. Steps: parse `stdinText` as JSON (not an object means bad input); `split = splitTranscriptPath(input.transcript_path)` (null means bad input); on bad input `logEvent(home, 'hook_bad_input', { event })`, return `{ stdout: '' }` and touch nothing else. Then `resolveBinding({ home, folder: split.folder, transcriptDir: split.dir, transcriptPath: input.transcript_path, hookCwd: typeof input.cwd === 'string' ? input.cwd : null })`; a failure logs `hook_bind_failed` with its `reason`, spawns nothing, and returns `{ stdout: '' }`. Otherwise `paths = projectPaths(home, slug)`, `ensureDir(paths.state)`; call `spawnSweep({ transcriptPath: input.transcript_path, cwd: <hook cwd or null>, env })` inside try/catch (failure logs `hook_spawn_failed` with the error code and continues); then, only for `session-start` and `stop` (Claude Code discards SessionEnd output), if `noticePending(paths)` and `markNoticeShown(paths, now)` succeeds, return `{ stdout: JSON.stringify({ systemMessage: noticeMessage(paths.replies) }) }`; else `{ stdout: '' }`. `spawnSweep` defaults to `spawnDetachedSweep`; `now` defaults to `() => new Date()`.
    - `spawnDetachedSweep({ transcriptPath, cwd, env }): void` runs `spawn(process.execPath, [<abs path of ../bin/sweep.mjs>, transcriptPath, ...(cwd ? ['--cwd', cwd] : [])], { detached: true, stdio: 'ignore', windowsHide: true, env })`, attaches an `'error'` listener that logs `hook_spawn_failed`, and calls `.unref()`.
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

const setup = (t) => { const sb = makeSandbox(); t.after(sb.cleanup); const p = projectPaths(sb.home, 'a-0123456789'); ensureDir(p.state); return p; };

test('the notice says where text is saved and how to turn the plugin off', () => {
  const m = noticeMessage('/h/projects/a-0123456789/replies');
  assert.ok(NOTICE_TEMPLATE.includes('{dir}'));
  assert.ok(m.includes('/h/projects/a-0123456789/replies'));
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
import { readdirSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { makeSandbox, FOLDER, ts, asst, writeTranscript, readLogs } from './helpers/sandbox.mjs';
import { mkRepo, mkWorktree, slugOf } from './helpers/gitfix.mjs';
import { handleHook, readStdin, HOOK_EVENTS } from '../lib/hook.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { noticeMessage } from '../lib/notice.mjs';

const tpath = (sb, folder = FOLDER, session = 's1') => path.join(sb.claude, 'projects', folder, `${session}.jsonl`);
const input = (sb, o = {}) => JSON.stringify({ session_id: 's1', cwd: sb.cwd, hook_event_name: 'x', transcript_path: tpath(sb, o.folder, o.session), ...o.extra });
const call = (sb, event, stdinText, spawns = []) => handleHook({ event, stdinText, env: sb.env, homedir: sb.homedir, spawnSweep: (a) => spawns.push(a) });
const rec = (n, cwd) => asst({ uuid: `u${n}`, ts: ts(n), text: 't', cwd });

test('events are session-start, stop, session-end', () => assert.deepEqual(HOOK_EVENTS, ['session-start', 'stop', 'session-end']));

test('session-start spawns one sweep for the session and shows the notice once', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const spawns = [];
  const dir = projectPaths(sb.home, slugOf(sb.cwd)).replies;
  const r1 = call(sb, 'session-start', input(sb), spawns);
  assert.deepEqual(JSON.parse(r1.stdout), { systemMessage: noticeMessage(dir) });
  assert.deepEqual(spawns, [{ transcriptPath: tpath(sb), cwd: sb.cwd, env: sb.env }]);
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
  assert.equal(existsSync(projectPaths(sb.home, slugOf(sb.cwd)).notice), false);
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
  const p = 'C:\\Users\\u\\.claude\\projects\\C--Users-u-app\\abc.jsonl';
  call(sb, 'stop', JSON.stringify({ transcript_path: p, cwd: sb.cwd }), spawns);
  assert.equal(spawns[0].transcriptPath, p);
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
test('a hook cwd that moved into another repo still uses the project of the starting directory', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const spawns = [];
  const a = mkRepo(sb, 'a'), b = mkRepo(sb, 'b');
  writeTranscript(sb, '-a', 's1', [{ type: 'mode' }, rec(1, a), rec(2, b)]);
  const r = call(sb, 'stop', input(sb, { folder: '-a', extra: { cwd: b } }), spawns);
  assert.ok(JSON.parse(r.stdout).systemMessage.includes(slugOf(a)));
  assert.deepEqual(readdirSync(path.join(sb.home, 'projects')), [slugOf(a)]);
  assert.equal(spawns.length, 1);
});
test('the notice is shown once per repo, not once per worktree', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const spawns = [];
  const repo = mkRepo(sb, 'app'); const wt = mkWorktree(path.join(repo, '.git'), path.join(sb.root, 'work', 'app-wt'), 'wt');
  writeTranscript(sb, '-app', 's1', [{ type: 'mode' }, rec(1, repo)]);
  writeTranscript(sb, '-app-wt', 's2', [{ type: 'mode' }, rec(2, wt)]);
  const first = call(sb, 'session-start', input(sb, { folder: '-app', session: 's1', extra: { cwd: repo } }), spawns);
  const second = call(sb, 'session-start', input(sb, { folder: '-app-wt', session: 's2', extra: { cwd: wt } }), spawns);
  assert.match(JSON.parse(first.stdout).systemMessage, /saving Claude's replies/);
  assert.equal(second.stdout, '');
  assert.equal(spawns.length, 2);
  assert.deepEqual(readdirSync(path.join(sb.home, 'projects')), [slugOf(repo)]);
});
test('a malformed .git entry fails closed: nothing spawned, no notice, the failure logged', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const spawns = [];
  const bad = path.join(sb.root, 'work', 'bad'); mkdirSync(bad); writeFileSync(path.join(bad, '.git'), 'nonsense');
  writeTranscript(sb, '-bad', 's1', [{ type: 'mode' }, rec(1, bad)]);
  assert.deepEqual(call(sb, 'session-start', input(sb, { folder: '-bad' }), spawns), { stdout: '' });
  assert.equal(spawns.length, 0);
  assert.equal(existsSync(path.join(sb.home, 'projects')), false);
  assert.match(readLogs(sb), /hook_bind_failed/);
});
```

- [ ] **Step 2: Run to verify they fail.** Run: `node --test test/notice.test.mjs test/hook.test.mjs` → FAIL, modules not found.
- [ ] **Step 3: Implement** `lib/notice.mjs` and `lib/hook.mjs` as specified.
- [ ] **Step 4: Run to verify they pass.** Run: `node --test test/notice.test.mjs test/hook.test.mjs` → PASS (3 + 11 tests).
- [ ] **Step 5: Commit**

```bash
git add lib/notice.mjs lib/hook.mjs test/notice.test.mjs test/hook.test.mjs
git commit -m "feat: hook handler with per-repo notice and detached sweep spawn"
```

---

### Task 14: Hook entry script

**Files:**
- Create: `bin/hook.mjs`
- Test: `test/hook-entry.test.mjs`

**Interfaces:**
- Consumes: `handleHook`, `readStdin`, `HOOK_EVENTS` (Task 13), `bin/sweep.mjs` (Task 12, spawned detached).
- Produces: `node bin/hook.mjs <session-start|stop|session-end>`, the command in `hooks/hooks.json`. Reads the hook JSON on stdin, prints at most one JSON line, always exits 0. The first lines of the file must parse on any Node that supports ES modules and dynamic `import()` (no syntax newer than Node 14, no top-level `await`): they compute `major` from `process.versions.node` (overridable for tests by env `CALLIGRAM_TEST_NODE_MAJOR`); if `major < 22`, print `{"systemMessage":"Calligram needs Node.js 22 or newer, so it is not saving anything. Install it from https://nodejs.org and restart Claude Code."}` for `session-start` only, then stop. Otherwise `import('../lib/hook.mjs')`, read stdin with a 3000 ms limit, call `handleHook({ event: process.argv[2], stdinText, env: process.env })`, write `stdout` if non-empty. An unknown or missing event argument does nothing at all (no sweep, no output). Every failure path is swallowed and leaves exit code 0.

- [ ] **Step 1: Write the failing test** `test/hook-entry.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeSandbox, FOLDER, ts, asst, writeTranscript, readArchive, readLogs, waitFor } from './helpers/sandbox.mjs';
import { slugOf } from './helpers/gitfix.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { noticeMessage } from '../lib/notice.mjs';

const HOOK = fileURLToPath(new URL('../bin/hook.mjs', import.meta.url));
const run = (sb, event, stdin, extraEnv = {}) => new Promise((resolve) => {
  const started = Date.now();
  const c = spawn(process.execPath, [HOOK, event], { env: { ...process.env, ...sb.env, ...extraEnv } });
  let out = ''; c.stdout.on('data', (d) => (out += d)); c.stdin.end(stdin);
  c.on('close', (code) => resolve({ code, out, ms: Date.now() - started }));
});
const payload = (sb) => JSON.stringify({ session_id: 's1', cwd: sb.cwd, hook_event_name: 'x', transcript_path: path.join(sb.claude, 'projects', FOLDER, 's1.jsonl') });
const sweepsDone = (sb) => (readLogs(sb).match(/"event":"sweep_done"/g) ?? []).length;

test('session-start returns at once with the notice, and a detached sweep archives the reply', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  writeTranscript(sb, FOLDER, 's1', [asst({ uuid: 'u1', ts: ts(1), text: 'hello from Claude' })]);
  const r = await run(sb, 'session-start', payload(sb));
  assert.equal(r.code, 0);
  assert.ok(r.ms < 3000, `took ${r.ms} ms`);
  const slug = slugOf(sb.cwd);
  assert.deepEqual(JSON.parse(r.out), { systemMessage: noticeMessage(projectPaths(sb.home, slug).replies) });
  await waitFor(() => readArchive(sb, slug).records.length === 1);
  assert.equal(readArchive(sb, slug).records[0].text, 'hello from Claude');
  await waitFor(() => sweepsDone(sb) === 1);
  const again = await run(sb, 'stop', payload(sb));
  assert.equal(again.out, '');
  await waitFor(() => sweepsDone(sb) === 2);
});
test('garbage stdin and unknown events exit 0 with no output and no project files', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  for (const [event, stdin] of [['session-start', ''], ['session-start', 'not json'], ['stop', '{}'], ['bogus', payload(sb)], ['', payload(sb)]]) {
    const r = await run(sb, event, stdin);
    assert.equal(r.code, 0); assert.equal(r.out, '', `${event} ${stdin}`);
  }
  assert.ok(readdirSync(sb.root).every((d) => ['home', 'claude', 'work'].includes(d)));
  assert.equal(existsSync(path.join(sb.home, 'projects')), false);
});
test('Node older than 22: session-start prints the install message, other events print nothing, exit 0, nothing written', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const old = { CALLIGRAM_TEST_NODE_MAJOR: '18' };
  const a = await run(sb, 'session-start', payload(sb), old);
  assert.equal(a.code, 0); assert.match(JSON.parse(a.out).systemMessage, /Node\.js 22/);
  for (const ev of ['stop', 'session-end']) { const r = await run(sb, ev, payload(sb), old); assert.equal(r.code, 0); assert.equal(r.out, ''); }
  assert.equal(existsSync(sb.home), false);
});
test('session-end on a new project sweeps but prints nothing', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  writeTranscript(sb, FOLDER, 's1', [asst({ uuid: 'u1', ts: ts(1), text: 'last words' })]);
  const r = await run(sb, 'session-end', payload(sb));
  assert.equal(r.code, 0); assert.equal(r.out, '');
  await waitFor(() => readArchive(sb, slugOf(sb.cwd)).records.length === 1);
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

### Task 15: Manual verification (human-visible, counts only)

**Files:** none are committed. Scratch files go in the session scratchpad or `mktemp -d`, never in the repo.

**Interfaces:**
- Consumes: `bin/sweep.mjs` (Task 12) and the finished plugin.
- Produces: a short report with numbers only. Do not print, `cat`, `head` or otherwise display any transcript or archive content; do not read `~/.claude-mem`. Parts A (Steps 1 to 5) are run by the implementer; Part B (Steps 6 and 7) is human-run and the implementer only writes the instructions into its report.

**Part A: the collector on one real project**

- [ ] **Step 1: Pick the folder and get an independent figure.** List `~/.claude/projects` folder names. Write a throwaway script (outside the repo) that, for every folder except `*observer-sessions*`, sums the `length` of `text` blocks of non-sidechain `assistant` records in top-level `*.jsonl` files, deduped by `uuid`, and prints `<folder> <total chars>` lines only. Choose the folder with the largest total. The research brief's figure for the largest non-observer project is **869,591 chars**; that figure also counts subagent text and was taken earlier on 2026-12-03, so the new total should be the same or a little lower for the subagent share and a little higher for text written since.
- [ ] **Step 2: Run the collector into a temporary home.**

```bash
export CALLIGRAM_HOME="$(mktemp -d)"
node bin/sweep.mjs <folder>        # note slug, written, duplicates, unknown, invalid, partialTail, synthetic
node bin/sweep.mjs <folder>        # expect written 0
```
Expected: `ok: true`; the first run's `written` is in the thousands, `unknown` and `invalid` are 0 or tiny (investigate and report any larger number), the second run's `written` is `0`. The project is resolved from the transcripts' own `cwd`, so the slug should be the repo's base name plus 10 hex chars.
- [ ] **Step 3: Compare totals, counts only.** Run a one-off `node -e` that sums `JSON.parse(line).text.length` over `$CALLIGRAM_HOME/projects/<slug>/replies/*.jsonl` and prints only that number, the record count, and the number of day files. Expected: the sum equals the Step 1 independent figure for that folder minus the `synthetic` records' text (a few thousand chars at most), and is within about 5% of 869,591 (or of the Step 1 figure if the project differs). Only this one folder was swept, so text of other folders (worktrees) of the same repo is rightly absent. If it is off by more than 10%, stop and report the numbers; do not adjust the parser.
- [ ] **Step 4: Check binding and permissions.** Print the keys of `$CALLIGRAM_HOME/folders/<folder>.json` and the `root`, `slug` and `folders` values (paths and names only). `ls -ld "$CALLIGRAM_HOME" "$CALLIGRAM_HOME"/projects/<slug>` shows `drwx------` on POSIX; list the sizes of `replies/*.jsonl` with `ls -l` (sizes only).
- [ ] **Step 5: Delete the temporary home.** `rm -rf "$CALLIGRAM_HOME"; unset CALLIGRAM_HOME`. Confirm `~/.calligram` was not created by this check (`ls -d ~/.calligram` should not exist unless the user already had one).

**Part B: human-run live checks (the implementer writes these instructions into its report and does not run them)**

Everything happens in scratch directories with a temp `CALLIGRAM_HOME`, never in a real repo. `claude --plugin-dir` loads a plugin for one session regardless of enablement, so it cannot test per-project enablement; the plugin must be installed from a local marketplace and enabled with `--scope local`. This repo has no marketplace manifest until plan 6, so build a temporary one outside the repo.

- [ ] **Step 6: Setup.**

```bash
S="$(mktemp -d)"; export CALLIGRAM_HOME="$S/home"
mkdir -p "$S/mkt/.claude-plugin"
rsync -a --exclude .git --exclude docs "<path to this repo>/" "$S/mkt/calligram/"
printf '%s' '{"name":"calligram-dev","owner":{"name":"dev"},"plugins":[{"name":"calligram","source":"./calligram"}]}' > "$S/mkt/.claude-plugin/marketplace.json"
claude plugin validate "$S/mkt"        # confirm the marketplace file is accepted before going on
git init "$S/repo" && cd "$S/repo" && git commit --allow-empty -m init
claude plugin marketplace add "$S/mkt"
claude plugin install calligram@calligram-dev --scope local    # run inside $S/repo
claude plugin list                                              # record: enabled in $S/repo?
```
If `source: "./calligram"` is rejected, adjust the temporary manifest only; report what worked. Check that `$S/repo/.claude/settings.local.json` now enables the plugin.

- [ ] **Step 7: The four checks.** For each session, first run `claude plugin list` in that directory and record whether `calligram` shows as enabled there, so a failure of enablement can be told apart from a failure of the collector. Use an interactive `claude` session (the notice is shown to the user; `claude -p` is acceptable for the archive checks only).
  1. **Main checkout.** In `$S/repo`, start a session, get one reply, exit. Expected: the notice appears once; `ls "$CALLIGRAM_HOME/projects"` shows one folder named `repo-<10 hex>`; its `replies/` holds today's file with one line per Claude text reply; `$CALLIGRAM_HOME/folders/` has one binding.
  2. **Linked worktree.** `git -C "$S/repo" worktree add "$S/wt"`; in `$S/wt` start a session, get one reply, exit. Expected: no second notice; `ls "$CALLIGRAM_HOME/projects"` still shows the one folder; the reply is added to the same project's day file; `folders/` now has two bindings; `project.json` lists two entries under `folders`. This depends on Claude Code applying the repo-root `.claude/settings.local.json` to worktree sessions (documented as expected since 2.1.211, never run). If the plugin shows as not enabled in the worktree, nothing will be archived: report that, not a collector bug.
  3. **Subdirectory.** `mkdir "$S/repo/sub"`; in it start a session, get one reply, exit. Expected: same project folder, no notice, three bindings. A subdirectory session reads the repo-root local settings but not the repo-root shared `.claude/settings.json`; local scope was used on purpose.
  4. **Never enabled.** In an unrelated `mkdir "$S/other"` (not a repo, plugin never enabled there), start a session. Expected: nothing is archived, no notice appears, `projects/` and `folders/` are unchanged (counts only).

  Also confirm in step 1 that `systemMessage` renders on SessionStart and Stop, and that the detached sweep survives Claude Code exiting (the archive line exists after exit). Report each expectation that fails; do not change code. A failure of check 2 or 3 means the on/off design has to go back to the user. Clean up: `claude plugin uninstall calligram@calligram-dev --scope local`, `claude plugin marketplace remove calligram-dev`, `git -C "$S/repo" worktree remove --force "$S/wt"`, `rm -rf "$S"; unset CALLIGRAM_HOME`.
