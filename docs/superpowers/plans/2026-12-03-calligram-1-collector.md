# Calligram 1: Collector Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Claude Code plugin skeleton whose hooks archive Claude's visible replies, word for word, per project (a project is a git repository, all its worktrees and subdirectories included), into `~/.calligram/projects/<slug>/replies/YYYY-MM-DD.jsonl`, safely and idempotently, with a one-time notice.

**Architecture:** Three hooks (SessionStart, Stop, SessionEnd) run `bin/hook.mjs`, which resolves which project the session belongs to, starts `bin/sweep.mjs` as a detached child, and exits 0 at once. A project is found from the session's starting directory by walking up to the first `.git` entry with Node only, and the transcript folder is bound to that project the first time it is seen. The sweep reads new bytes of only the triggering session's transcript folder (per-file byte cursors), extracts main-thread assistant `text` blocks, drops duplicates by `uuid`, and appends JSON lines to the repo-level project's day files, all under a per-project directory lock. Secrets are masked in memory before anything is written, replies the user removed are skipped, and a small health file records when capture has silently stopped. Everything is a small ES module in `lib/` that takes `env` and `homedir` as parameters, so tests never touch the real home.

**Tech Stack:** Node.js 22+ (ES modules, built-ins only; no git binary), `node:test`. No npm dependencies, no build step.

**Spec:** `docs/superpowers/specs/2026-12-03-calligram-design.md` (Vietnamese, authoritative). This plan covers sections 5.2 (including secret masking, removed replies and the capture-stopped warning), 5.8 (including "a project is a git repository" and the home-directory rule), the `replies/`, `removed.json`, `project.json`, `state/` and `logs/` parts of 5.9, the collector lines of 5.10, the collector, deletion, masking, delete-one-reply and capture-warning tests of section 6, and the cross-cutting rules of sections 2 and 5.1. Facts about transcripts, hooks and enablement: `docs/agent-work/research/2026-12-03-ai-output-history-sources.md`, `.../2026-12-03-claude-code-plugin-mechanics.md` and `.../2026-12-03-plugin-enablement-in-worktrees.md` (not in git; read them by path from the main checkout if present). Everything this plan needs from them is restated below.

## Global Constraints

- Node.js 22 or newer is the only runtime requirement. Zero npm dependencies, no install step, no build step, no git binary. ES modules, tests with `node:test` run by `node --test`.
- Runs on macOS, Linux and Windows. Never build paths by string concatenation; use `node:path`. Never rely on the shell for anything except the one-line hook command.
- Code, comments, test names and commit messages are in English. The only user-facing texts in this plan are the one-time notice, the capture warning and the two Node.js messages (Node missing from PATH, Node older than 22), all in English.
- Plugin name `calligram`; manifest `defaultEnabled: false`, so right after install the plugin is off everywhere and saves nothing. Per-project enabling is Claude Code's own `enabledPlugins`; there is no switch of our own.
- Data lives in `~/.calligram/` (resolved with `os.homedir()`; env `CALLIGRAM_HOME` overrides), outside every repo, owner-only (dirs `0o700`, files `0o600`). Transcripts are read from `CLAUDE_CONFIG_DIR` if set, else `~/.claude`, in `projects/<folder>/`. Tests must never touch the real home, real transcripts or real repos.
- **A project is a git repository.** Sessions opened in any worktree or subdirectory of a repo merge into the root repo's project; a folder in no repo is its own project; two repos never share a data folder, even with the same name. Terms used below: `folder` is a transcript folder name under `projects/` in the Claude config dir; `slug` is the project's folder name under `~/.calligram/projects/`; `root` is the canonical project path.
- The project is resolved from the session's **starting directory**: the `cwd` of the first transcript record that carries one; the hook input's `cwd` only when the transcript has none yet. From there walk up to the first `.git`: a directory means that folder is the root; a file `gitdir: <path>` with `<gitdir>/commondir` is a linked worktree, whose root is the parent of the common dir when that is named `.git`, else the common dir itself (bare repo); a `.git` file without `commondir` is a submodule and its own project; no `.git` anywhere means the starting directory itself. The root is canonicalized. If the root found is the user's home directory (a dotfiles repo), it counts as no repo and the starting directory itself is the project; the home directory is injectable like the other roots.
- `slug` = sanitized base name of `root` + `-` + first 10 hex chars of the SHA-256 of the canonical root path.
- A `folder` is bound to one project the first time it is seen; the binding is stored and reused whatever the current directory is.
- A sweep is triggered by one session's hook and reads only that session's transcript folder (`dirname(transcript_path)`), never other folders of the same repo, because only a session where the plugin is enabled may cause capture. Lock, `uuid` dedupe, `forgetBefore` and the one-time notice are per project, not per worktree.
- A `.git` entry, binding file, `project.json` or `removed.json` that is unreadable or malformed means fail closed: archive nothing, log a code.
- **Secrets are masked before anything is written.** Strings matching the pattern list of Task 11 are replaced by `*` of exactly the same length (line breaks kept), so the picture layout does not change. Masking is one-way: the original exists nowhere under the data root (logs included) and in no intermediate file. Precision beats recall: commit hashes, UUIDs and other plain hex standing on their own, file paths and ordinary prose and code are never masked; the value assigned to a secret-named variable is masked whatever its shape (spec 5.2). The list is finite and does not catch every secret; the docs (plan 6) must say so.
- A `uuid` (or `msg`) listed in the project's `removed.json` is never archived, even while the transcript still holds it. The delete action itself belongs to plan 5.
- If sweeps keep reading new transcript data without recognising Claude's text, the sweep records it in `projects/<slug>/health.json` (counts only; the file plan 2 shows on the web page). The hook shows one line at most once per local day per project while the state is `degraded` (text is not being saved; Claude Code deletes transcripts after 30 days). It clears itself when text is captured again, and a short session that only ran tools never triggers it.
- Archive record, one JSON line per assistant `text` block, keys in this order: `{"v":1,"uuid","msg","session","ts","text"}`. `ts` keeps the transcript's ISO 8601 UTC string unchanged. Files are `replies/YYYY-MM-DD.jsonl`, partitioned by the machine's **local** calendar day of `ts`.
- Only main-thread assistant `text` blocks are archived. Skip thinking blocks, tool_use blocks, every `isSidechain` record, and the user's own messages. Text is stored verbatim.
- A `uuid` is archived at most once per project, across runs, across transcript files and folders, and also when two sweeps of one project overlap.
- A half-written last transcript line is skipped and read again by the next sweep. Unknown record shapes are skipped and counted, never fatal.
- Deletion is respected: `project.json` may hold `forgetBefore` (ISO timestamp); a block whose `ts` is at or before it is never archived.
- Hooks never slow or break a session: start a detached child, exit 0. All errors go to `~/.calligram/logs/`; logs hold counts, the project slug and error codes only: never reply text, never a transcript folder name (it encodes the full directory path), never a path.
- Files that carry a format get `"v": 1`.
- No network access of any kind, no telemetry, no web server, no AI calls in this plan.

## Review Focus

Failure modes the spec implies but its own test list does not name, most likely first. Each is pinned by a test in the task shown.

1. **Masking that hits ordinary text, or leaks through a side door.** Commit hashes, UUIDs and other plain hex outside an assignment to a secret-named variable, file paths, URLs, kebab-case words, and code such as `token = req.headers.authorization` must never be masked; and the original secret must not survive in logs, the binding, cursors, health file or any partial-line path. Pinned in Task 11 (negative list) and Task 14 (nothing under the data root contains the original).
2. **A session whose directory moves, or that starts in a worktree, a subdirectory or under a dotfiles home**: the hook's `cwd` points into another repo, the starting directory is a linked worktree, or the repo root is the home directory. Capture must go to the project of the starting directory, and later sweeps must give the same answer. Pinned in Task 7, Task 8, Task 14, Task 16.
3. **Garbage hook input** (empty stdin, non-JSON, no `transcript_path`, folder `..`, Windows backslash paths): the hook exits 0, prints nothing, writes nothing outside `CALLIGRAM_HOME`. Pinned in Task 2, Task 16, Task 17.
4. **Unreadable or malformed state that could hide a deletion or mix projects** (malformed `.git` file, corrupt `project.json`, corrupt binding file, corrupt `removed.json`): the sweep fails closed and archives nothing. Pinned in Task 4, Task 7, Task 8, Task 12, Task 14.
5. **Things that vanish or crash mid-way**: a starting directory that no longer exists (a deleted worktree), a transcript that shrinks, is replaced or is deleted, a stale lock, a torn last line in a day file, multi-byte text cut by a read chunk. No crash, no duplicates, no glued records, no corrupted characters. Pinned in Task 6, Task 7, Task 9, Task 10, Task 14.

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
lib/gitroot.mjs                 .git walk without git, home-directory rule, canonical paths, project slug
lib/binding.mjs                 start directory of a session, folder -> project binding
lib/archive.mjs                 local-day partition, uuid dedupe, append to day files
lib/lock.mjs                    directory lock with stale recovery
lib/cursors.mjs                 per-transcript byte cursors
lib/mask.mjs                    same-length masking of well-known secret shapes
lib/removed.mjs                 removed.json reader (replies the user deleted)
lib/health.mjs                  capture-health state, thresholds, daily warning gate
lib/sweep.mjs                   the collector: orchestrates everything above
lib/notice.mjs                  one-time notice text, marker file
lib/hook.mjs                    hook logic: input -> binding, spawn sweep, notice
test/helpers/sandbox.mjs        temp dirs, transcript fixture builders, archive/log readers
test/helpers/gitfix.mjs         synthetic .git structures (no git binary), slugOf
test/*.test.mjs                 one test file per module, named in each task
package.json                    "type":"module", engines, scripts.test
```

Data layout added by this plan (all of it is in the spec's 5.9 tree; `state/health-warned.json` is the "warned today" mark that tree lists under `state/`):

```
~/.calligram/logs/collector-YYYY-MM-DD.log
~/.calligram/folders/<folder>.json                   binding: {"v":1,"folder","startDir","root","slug"}
~/.calligram/projects/<slug>/project.json            {"v":1,"slug","path":<root>,"name","folders":[<folder>,...]} (+ "forgetBefore" set by plan 5)
~/.calligram/projects/<slug>/replies/YYYY-MM-DD.jsonl
~/.calligram/projects/<slug>/removed.json            {"v":1,"items":[{"uuid","msg":string|null,"removedAt":ISO}]} (written by plan 5; read here)
~/.calligram/projects/<slug>/health.json             {"v":1,"status":"ok"|"degraded","reason","since","checkedAt","lastGoodAt","evidence":{...counts}} (written by the sweep; read by plan 2)
~/.calligram/projects/<slug>/state/cursors.json      {"v":1,"files":{"<folder>/<file>.jsonl":{"offset":N}}}
~/.calligram/projects/<slug>/state/notice.json       {"v":1,"version":1,"shownAt":ISO}
~/.calligram/projects/<slug>/state/health-warned.json {"v":1,"day":"YYYY-MM-DD","warnedAt":ISO} (written by the hook only)
~/.calligram/projects/<slug>/state/sweep.lock/       lock directory
```

Anything that writes `project.json`, `removed.json` or the day files later (plan 5: `forgetBefore`, deleting a reply) must hold `state/sweep.lock` while doing so.

Transcript record fields the collector relies on (from the research; the format is undocumented, so every field is checked): an assistant line is `{"type":"assistant","uuid","sessionId","timestamp","cwd","isSidechain","isApiErrorMessage","message":{"id","role","model","content":[ONE block]}}`. Blocks: `{"type":"text","text"}`, `{"type":"thinking","thinking","signature"}`, `{"type":"tool_use","id","name","input"}`. Other record types (`user`, `attachment`, `system`, ...) are ignored. Files end every line with `\n`. Timestamps look like `2026-12-03T07:02:11.123Z`. Real folder names match `^[A-Za-z0-9._-]+$` and equal the session's starting directory with every non-alphanumeric character replaced by `-` (checked on 6,500 transcript files; `cwd` is absent from the first one or two records and appears by the 24th record in all of them; 7 sessions had more than one `cwd` because the session changed directory).

---

### Task 1: Plugin skeleton, manifest, hooks.json, test helpers

**Files:**
- Create: `package.json`, `.claude-plugin/plugin.json`, `hooks/hooks.json`, `test/helpers/sandbox.mjs`
- Test: `test/manifest.test.mjs`

**Interfaces:**
- Consumes: nothing.
- Produces: `test/helpers/sandbox.mjs` exports, used by every later test:
  - `makeSandbox(): { root, home, claude, cwd, userHome, env, homedir, cleanup() }`. `root` is a `mkdtempSync` dir under `os.tmpdir()`; `cwd` = `root/work/plain`, created as a plain directory (a folder in no repo; it is the default starting directory); `home` = `root/home` (the `CALLIGRAM_HOME`) and `claude` = `root/claude` (the `CLAUDE_CONFIG_DIR`) are paths only, created on demand by the code under test or by the fixture builders; `env` = `{ CALLIGRAM_HOME: home, CLAUDE_CONFIG_DIR: claude, CALLIGRAM_NO_WORKER: '1' }` and nothing else (the last keeps tests from starting a real background process); `userHome` = `root/userhome`, created as a directory (a stand-in for the user's home directory for the home-directory rule; never the real one); `homedir` = `() => userHome`; `cleanup()` removes `root` recursively.
  - `FOLDER = '-tmp-proj'` (a transcript folder name).
  - `ts(minutes: number, base = '2026-12-03T07:00:00.000Z'): string` ISO string `base + minutes` (milliseconds kept).
  - `asst({ uuid, ts, text, msg = 'msg_1', session = 's1', block, sidechain = false, cwd, extra = {} }): object` one transcript assistant record in the shape above; `block` overrides the default `{type:'text', text}`; `cwd` is set only when given; `extra` is merged on top of the record.
  - `userRec({ uuid, ts, text }): object`.
  - `writeTranscript(sb, folder, session, lines: Array<object|string>, { finalNewline = true } = {}): string` writes `claude/projects/<folder>/<session>.jsonl` (objects `JSON.stringify`-ed, strings verbatim, joined with `\n`, trailing `\n` unless `finalNewline` is false) and returns the path. `appendTranscript(path, lines: Array<object|string>, { finalNewline = true })` appends the lines serialised exactly as `writeTranscript` does (objects `JSON.stringify`-ed, strings verbatim, joined with `\n`, plus `\n` when `finalNewline`) with no leading newline, so it can complete a half-written line; `lines: []` with `finalNewline: true` appends just `\n`.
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
  - `projectPaths(home, slug): { dir, projectJson, replies, removed, health, state, cursors, notice, healthWarned, lock }`: `dir = join(home,'projects',slug)`, `projectJson = dir/project.json`, `replies = dir/replies`, `removed = dir/removed.json`, `health = dir/health.json`, `state = dir/state`, `cursors = state/cursors.json`, `notice = state/notice.json`, `healthWarned = state/health-warned.json`, `lock = state/sweep.lock`.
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
    removed: path.join(dir, 'removed.json'), health: path.join(dir, 'health.json'),
    state: path.join(dir, 'state'), cursors: path.join(dir, 'state', 'cursors.json'),
    notice: path.join(dir, 'state', 'notice.json'), healthWarned: path.join(dir, 'state', 'health-warned.json'),
    lock: path.join(dir, 'state', 'sweep.lock') });
  assert.equal(logsDir('/h'), path.join('/h', 'logs'));
  assert.equal(foldersDir('/h'), path.join('/h', 'folders'));
  assert.equal(bindingPath('/h', '-a-b'), path.join('/h', 'folders', '-a-b.json'));
  assert.equal(transcriptDir('/c', '-a-b'), path.join('/c', 'projects', '-a-b'));
});
test('isSafeName accepts real folder names and rejects traversal', () => {
  for (const ok of ['-Users-alex-Projects-demo-app', 'C--Users-x', 'app-0123456789']) assert.equal(isSafeName(ok), true, ok);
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
- Produces: `logEvent(home: string, event: string, fields?: Record<string, unknown>, now?: Date): void`. Appends one JSON line `{"ts": <now ISO>, "event": event, ...kept fields}` to `logsDir(home)/collector-YYYY-MM-DD.log` (UTC date of `now`; creates dirs `0o700`, file `0o600`). Keeps only fields whose value is a finite number, a boolean, or a string of at most 80 chars with no newline; everything else is dropped. Never throws (any error is swallowed). Callers pass counts, the project slug and error codes only: never a transcript folder name and never a path. Errors are logged by `err.code ?? err.name`, never by message, because `JSON.parse` messages quote input.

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
- Modify: `lib/log.mjs` (switch its private mkdir to `ensureDir`)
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
  `ParseResult = { kind: 'reply', reply: { uuid, msg: string|null, session, ts, text } } | { kind: 'skip', reason: 'ignored'|'sidechain'|'synthetic'|'nonText'|'empty' } | { kind: 'unknown', assistant: boolean } | { kind: 'invalid' }` (`assistant` is true when the record is assistant-typed but malformed; the health state counts those).
  Rules, applied in this order:
  1. `JSON.parse` throws → `invalid`.
  2. Parsed value is not a plain object → `unknown` with `assistant: false`.
  3. `type !== 'assistant'` → `skip/ignored` (this includes record types the collector has never seen).
  4. `isSidechain === true` → `skip/sidechain`.
  5. `isApiErrorMessage === true` or `message.model === '<synthetic>'` → `skip/synthetic` (Claude Code's own error and placeholder lines, not Claude's words).
  6. `uuid` not a non-empty string, `message` not an object, `message.content` not an array, or `timestamp` not a string that `Date.parse` accepts → `unknown` with `assistant: true`.
  7. Any content block that is not an object, or a `type:'text'` block whose `text` is not a string → `unknown` with `assistant: true`.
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
  const cases = [['42', false], ['null', false], ['[1]', false], [line({ type: 'assistant' }), true], [line(noUuid), true], [line(strContent), true], [line(badTs), true], [line(badBlock), true]];
  for (const [s, assistant] of cases) assert.deepEqual(P(s, 'f'), { kind: 'unknown', assistant }, s);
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
  - `resolveProjectRoot(startDir: string, opts?: { userHome?: string | null }): { ok: true, root: string } | { ok: false, code: 'bad_git_entry' | 'io_error' }`. Algorithm: `start = canonicalize(startDir)`; for `dir` from `start` up to the filesystem root, `statSync(join(dir, '.git'))`:
    - `ENOENT` or `ENOTDIR`: continue to the parent; any other error: `io_error`.
    - a directory: `root = dir`.
    - a file: `g = parseGitdir(contents)`, `null` → `bad_git_entry`; `gitdir = path.resolve(dir, g)` (relative paths are relative to the folder holding the file), not an existing directory → `bad_git_entry`. If `gitdir/commondir` does not exist, it is a submodule: `root = dir`. Otherwise `common = canonicalize(path.resolve(gitdir, <trimmed commondir contents>))`; empty contents or a `common` that is not a directory → `bad_git_entry`; `root = basename(common) === '.git' ? dirname(common) : common` (bare repository).
    - no `.git` found up to the root: `root = start`.
    - Home rule: however a `root` was found (directory, linked worktree, bare repository, submodule), if `opts.userHome` is given and `root` equals `canonicalize(opts.userHome)`, the result is `root = start` instead. A repo at the user's home (a dotfiles repo) is not a project; otherwise every non-repo folder under home would merge into one. A nested repo is found first and still wins. Callers pass `homedir()`, so the home directory is injectable like the other roots.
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
test('a repo whose root is the home directory is treated as no repo, while a nested repo still wins', (t) => {
  const sb = T(t); const home = sb.userHome; mkdirSync(path.join(home, '.git'));
  const notes = dirs(home, 'notes', 'deep'); const proj = dirs(home, 'code', 'app'); mkdirSync(path.join(proj, '.git'));
  assert.deepEqual(resolveProjectRoot(notes, { userHome: home }), ok(notes));       // not merged into home
  assert.deepEqual(resolveProjectRoot(home, { userHome: home }), ok(home));
  assert.deepEqual(resolveProjectRoot(dirs(proj, 'src'), { userHome: home }), ok(proj));
  assert.deepEqual(resolveProjectRoot(notes), ok(home));                            // without the option the dotfiles repo is the root
  const wt = mkWorktree(path.join(home, '.git'), path.join(sb.root, 'work', 'dot-wt'), 'dot');
  assert.deepEqual(resolveProjectRoot(wt, { userHome: home }), ok(wt));             // a worktree of the home repo too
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
- [ ] **Step 4: Run to verify it passes.** Run: `node --test test/gitroot.test.mjs` → PASS (10 tests; the symlink test is skipped on Windows).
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
  - `resolveBinding(opts: { home: string, folder: string, transcriptDir: string, transcriptPath?: string | null, hookCwd?: string | null, userHome?: string | null }): { ok: true, slug: string, root: string, created: boolean } | { ok: false, reason: 'no_start_dir' | 'bad_git_entry' | 'io_error' | 'binding_unreadable' }`. Steps:
    1. Read `bindingPath(home, folder)`. Present and `{ v: 1, folder: <this folder>, root: non-empty string, slug: isSafeName }`: return it with `created: false` (no other input is consulted). Present but unparsable or invalid, or any read error other than `ENOENT`: `binding_unreadable`.
    2. Start directory: `firstCwdOf(transcriptPath)` when `transcriptPath` is given; when it is not, the first non-null `firstCwdOf` over the `*.jsonl` files of `transcriptDir` in name order (a missing folder means none). If none found, `hookCwd` when it is a non-empty string; else `no_start_dir`.
    3. `resolveProjectRoot(startDir, { userHome })`; a failure returns its `code` as `reason`. `slug = projectSlug(root)`.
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
test('a dotfiles repo at the user home does not absorb the folders under it', (t) => {
  const sb = T(t); const home = sb.userHome; mkdirSync(path.join(home, '.git'));
  const a = path.join(home, 'a'); mkdirSync(a);
  const r = resolveBinding({ ...args(sb, '-a', { hookCwd: a }), userHome: home });
  assert.deepEqual([r.slug, r.root], [slugOf(a), canonicalize(a)]);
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
- [ ] **Step 4: Run to verify it passes.** Run: `node --test test/binding.test.mjs` → PASS (10 tests).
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
- Consumes: `ensureDir` from Task 4 (`lib/fsutil.mjs`), used to create the `replies` directory this module is given; nothing else from other tasks.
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

### Task 11: Secret masking

**Files:**
- Create: `lib/mask.mjs`
- Test: `test/mask.test.mjs`

**Interfaces:**
- Consumes: nothing.
- Produces (`lib/mask.mjs`):
  - `MASK_CHAR = '*'`.
  - `maskSecrets(text: string): { text: string, count: number }`. Runs the patterns below in order. Every character of a matched region (the capture group where a pattern has one, else the whole match) becomes `*`, except `\r` and `\n`, which are kept, so the result has exactly the same length and the same line structure. `count` is the number of regions masked. Masking text that is already masked changes nothing and counts nothing (`maskSecrets` is idempotent); see the note on `*` below. Replacement is per UTF-16 unit, so the string length never changes. Nearly every match is ASCII; a non-ASCII character inside a PEM block or a URL password becomes one `*` per unit.
  - Called by Task 14 on a reply's `text` after the skip checks and before the reply is held for writing. The original text must never be stored, logged or written to an intermediate file by any code path: no caller may log a reply, a regex match or an error message that quotes input.
- The pattern list (finite on purpose; precision beats recall; the docs of plan 6 must say it does not catch every secret). All regexes are JavaScript literals; a "mask group" is the capture group that is masked.

| # | Name | Regex | Extra condition |
|---|---|---|---|
| 1 | Anthropic key | `/\bsk-ant-[A-Za-z0-9_-]{20,}/g` | |
| 2 | OpenAI-style key | `/\bsk-(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{32,}/g` | the lookahead demands a digit, so long kebab-case words such as `sk-learn-...` are left alone |
| 3 | GitHub token | `/\bgh[pousr]_[A-Za-z0-9]{36,}/g` | |
| 4 | GitHub fine-grained token | `/\bgithub_pat_[A-Za-z0-9_]{22,}/g` | |
| 5 | GitLab token | `/\bglpat-[A-Za-z0-9_-]{20,}/g` | |
| 6 | Slack tokens | `/\bxox[abprs]-[A-Za-z0-9-]{10,}/g` and `/\bxapp-\d-[A-Za-z0-9-]{10,}/g` | |
| 7 | AWS access key id | `/\b(?:AKIA\|ASIA)[A-Z0-9]{16}\b/g` | |
| 8 | Google API key | `/\bAIza[0-9A-Za-z_-]{35}\b/g` | |
| 9 | Stripe secret and restricted keys | `/\b[sr]k_(?:live\|test)_[A-Za-z0-9]{16,}/g` | publishable `pk_` keys are public and are not masked |
| 10 | npm token | `/\bnpm_[A-Za-z0-9]{36}\b/g` | |
| 11 | SendGrid key | `/\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g` | |
| 12 | Hugging Face token | `/\bhf_[A-Za-z0-9]{30,}/g` | |
| 13 | JSON Web Token | `/\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g` | |
| 14 | PEM private key block | `/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----(?:[\s\S]*?-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----\|\s*(?:[A-Za-z0-9+\/=]{40,}\s*)+)/g` | whole match including header and footer is masked; the second alternative masks an unterminated block (header followed by at least one line of 40+ base64 characters with no spaces); a header alone in prose, public keys and certificates do not match |
| 15 | Bearer credential | `/\bBearer\s+([A-Za-z0-9._~+\/-]{20,}=*)/g` | mask group 1; the value must contain a letter and a digit |
| 16 | Credentials in a URL | `/(?<=:\/\/[^\s\/:@]{1,64}:)([^\s\/@]{4,})(?=@)/g` | mask group 1 (the password part); not when it matches PLACEHOLDER below, and not when it consists only of `*` (already masked) |
| 17 | Assignment to a secret-named variable | given below the table (it contains a backtick) | mask group 1 (the value only; the name, separator and quotes stay); the name must END with the keyword, so `token_count` and `secret_name` do not match; the value must pass `valueLooksSecret` |

  In the table `\|` stands for a plain `|` (markdown table escaping). Pattern 17 exactly:

  ```js
  /(?<![A-Za-z0-9_.-])[A-Za-z0-9_.-]*(?:password|passwd|pwd|secret|token|api[_-]?key|apikey|access[_-]?key|secret[_-]?key|private[_-]?key|encryption[_-]?key|signing[_-]?key|master[_-]?key|auth[_-]?key|client[_-]?secret)["']?[ \t]*[:=][ \t]*["'`]?(?![=])([A-Za-z0-9_\-+\/=.~!@#%^&*]{8,})(?=[\s"'`,;)\]}]|$)/gi
  ```

  `valueLooksSecret(v)` is true only when all hold: `v` contains a letter and a digit; `v` does not match PLACEHOLDER `/^(?:your[-_]?|example|sample|dummy|fake|changeme|placeholder|redacted|x{3,})/i` (plain `|` here: this line is outside the table); `v` is not a dotted identifier path (`/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)+$/`, such as `process.env.API_KEY_2`); `v` does not start with `/`, `.` or `~` or a drive path (`/^[A-Za-z]:[\\/]/`). Values that are `$VAR` or `${VAR}` references, calls such as `getPassword()`, and `==` comparisons never match because the value class excludes `$`, `(`, `)`, `{`, `}` and a leading `=`.
- Known, accepted gaps (state them in the docs): passphrases made only of letters, secrets in plain hex or UUID form that stand outside an assignment to a secret-named variable (hashes and UUIDs in prose are never touched; the same value assigned to `api_key`, `secret` or `token` is masked, as the spec's 5.2 requires), service keys with no recognisable prefix outside an assignment, values assigned to other names that end in `key` (`cache_key`, `sort_key`, `license_key`: the bare word is too common in ordinary code), secrets split across lines.
- Mask character `*`: ASCII and one cell wide in every monospace font. Idempotency does not come for free, because the value classes of patterns 16 and 17 accept `*`: pattern 17 rejects an all-`*` value through `valueLooksSecret` (no letter, no digit), pattern 16 through its extra condition, and a masked PEM block has no header left for pattern 14 to find.

- [ ] **Step 1: Write the failing test** `test/mask.test.mjs`. Fixtures are built at run time from a repeated fake body so that no key-shaped literal is committed (secret scanners and push protection flag such literals).

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { MASK_CHAR, maskSecrets } from '../lib/mask.mjs';

const A = (n, c = 'zQ9') => c.repeat(Math.ceil(n / c.length)).slice(0, n); // fake body: letters outside a-f plus a digit, so it is never plain hex
const stars = (s) => s.replace(/[^\r\n]/g, MASK_CHAR);
const KEYS = [
  ['anthropic', 'sk-ant-' + A(40)], ['openai', 'sk-' + A(48)], ['openai project', 'sk-proj-' + A(60)],
  ['github', 'ghp_' + A(36)], ['github fine-grained', 'github_pat_' + A(40)], ['gitlab', 'glpat-' + A(20)],
  ['slack bot', 'xoxb-' + A(30)], ['slack app', 'xapp-1-' + A(30)], ['aws', 'AKIA' + 'ABCD1234EFGH5678'],
  ['google', 'AIza' + A(35)], ['stripe live', 'sk_live_' + A(24)], ['stripe restricted', 'rk_test_' + A(24)],
  ['npm', 'npm_' + A(36)], ['sendgrid', 'SG.' + A(22) + '.' + A(43)], ['huggingface', 'hf_' + A(34)],
  ['jwt', 'eyJ' + A(20) + '.eyJ' + A(30) + '.' + A(30)],
];

test('each token pattern is masked to the same length and the surrounding text is untouched', () => {
  for (const [name, key] of KEYS) {
    const r = maskSecrets(`Use ${key} now, then stop.`);
    assert.equal(r.text, `Use ${'*'.repeat(key.length)} now, then stop.`, name);
    assert.equal(r.count, 1, name);
  }
});
test('a PEM private key block is masked whole, keeping line breaks; an unterminated block too', () => {
  const body = [A(64), A(64, 'xY7'), A(40, 'qZ9')];
  const pem = ['-----BEGIN RSA PRIVATE KEY-----', ...body, '-----END RSA PRIVATE KEY-----'].join('\n');
  const r = maskSecrets(`before\r\n${pem}\r\nafter`);
  assert.equal(r.text, `before\r\n${stars(pem)}\r\nafter`);
  assert.equal(r.text.split('\n').length, pem.split('\n').length + 2);
  const cut = ['-----BEGIN OPENSSH PRIVATE KEY-----', ...body.slice(0, 2)].join('\n');
  assert.equal(maskSecrets(`x\n${cut}`).text, `x\n${stars(cut)}`);
});
test('public keys, certificates and a bare mention of a private key header are not masked', () => {
  for (const s of [`-----BEGIN PUBLIC KEY-----\n${A(64)}\n-----END PUBLIC KEY-----`, `-----BEGIN CERTIFICATE-----\n${A(64)}\n-----END CERTIFICATE-----`,
    'Look for -----BEGIN PRIVATE KEY----- in the file and then remove the whole block from the repository history.'])
    assert.deepEqual(maskSecrets(s), { text: s, count: 0 });
});
test('only the value of an assignment, bearer header or URL password is masked', () => {
  const cases = [
    ['password = "hunter2hunter2"', `password = "${'*'.repeat(14)}"`],
    ['PASSWORD=S3cr3tP@ssw0rd!', `PASSWORD=${'*'.repeat(15)}`],
    ['api_key: abc123DEF456ghi', `api_key: ${'*'.repeat(15)}`],
    ['{"token": "Zm9vYmFyMTIzNDU2"}', `{"token": "${'*'.repeat(16)}"}`],
    ['AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', `AWS_SECRET_ACCESS_KEY=${'*'.repeat(40)}`],
    ['x-api-key: ' + A(30), 'x-api-key: ' + '*'.repeat(30)],
    ['Authorization: Bearer ' + A(30), 'Authorization: Bearer ' + '*'.repeat(30)],
    ['postgres://admin:S3cretPass99@db.example.com:5432/app', `postgres://admin:${'*'.repeat(12)}@db.example.com:5432/app`],
    // hex and UUID values are left alone in prose, but not when assigned to a secret-named variable
    ['secret = ' + 'ab12'.repeat(8), 'secret = ' + '*'.repeat(32)],
    ['session_token: 7c1e0000-0000-4000-8000-000000000001', 'session_token: ' + '*'.repeat(36)],
    ['ENCRYPTION_KEY=' + 'ab12'.repeat(8), 'ENCRYPTION_KEY=' + '*'.repeat(32)],
  ];
  for (const [input, want] of cases) assert.deepEqual(maskSecrets(input), { text: want, count: 1 }, input);
});
test('ordinary text is never masked: hashes, UUIDs, paths, URLs, prose and code', () => {
  const NOT = [
    'commit 3f2a9c1b7d4e5f60a1b2c3d4e5f60718293a4b5c fixed it', 'git show 3f2a9c1', 'sha256 ' + 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    'session 7c1e0000-0000-4000-8000-000000000001 started',
    '/Users/alex/Projects/demo-app/lib/mask.mjs', 'C:\\Users\\alex\\.claude\\projects\\C--Users-alex-app\\0fb0e58a.jsonl',
    'https://github.com/anthropics/claude-code/tree/main/docs', 'See sk-learn-pipeline-with-cross-validation-and-grid-search-demo for details',
    'const token = req.headers.authorization;', 'password = getPassword()', 'token: string', 'if (token == "abc12345") return',
    'apiKey = process.env.API_KEY_2', 'tokenizer = AutoTokenizer.from_pretrained("bert-base-uncased")',
    '{"token_count": 12345678}', 'secret_name: "my-db-credentials-v2"', 'max_tokens: 4096',
    'password: "your-password-here1"', 'sort_key: createdAt2024', 'primary_key = user_id_2',
    'Bearer authentication is used by the API', 'Authorization: Bearer ${TOKEN}', 'The token budget is 4000 tokens for this reply.',
    'sk-ant-', 'AKIA is the prefix', 'password: /run/secrets/db_password_1', 'key = value', 'Mình đã sửa lỗi 👋 trong lib/mask.mjs',
  ];
  for (const s of NOT) assert.deepEqual(maskSecrets(s), { text: s, count: 0 }, s);
});
test('masking is idempotent, keeps the length and counts every region', () => {
  const text = 'Mình dùng ' + KEYS.map(([, k]) => k).join(' và ') + '\npassword=hunter2hunter2\npostgres://admin:S3cretPass99@db.example.com/app\nxong 👋';
  const once = maskSecrets(text);
  assert.equal(once.text.length, text.length);
  assert.equal(once.count, KEYS.length + 2);
  assert.deepEqual(maskSecrets(once.text), { text: once.text, count: 0 });
  assert.equal(once.text.startsWith('Mình dùng '), true);
  assert.equal(once.text.endsWith('\nxong 👋'), true);
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `node --test test/mask.test.mjs` → FAIL, module not found.
- [ ] **Step 3: Implement** `MASK_CHAR`, `maskSecrets`, and the table above in `lib/mask.mjs` (a private `PATTERNS` array of `{ re, group?, accept? }`; use `String.prototype.replace` with a function so the region is replaced in one pass per pattern).
- [ ] **Step 4: Run to verify it passes.** Run: `node --test test/mask.test.mjs` → PASS (6 tests). If a "not masked" line is masked, tighten the pattern; do not delete the line.
- [ ] **Step 5: Commit**

```bash
git add lib/mask.mjs test/mask.test.mjs
git commit -m "feat: same-length masking of well-known secret shapes"
```

---

### Task 12: removed.json reader

**Files:**
- Create: `lib/removed.mjs`
- Test: `test/removed.test.mjs`

**Interfaces:**
- Consumes: `projectPaths` (Task 2, key `removed`), `readJsonFile` (Task 4).
- Produces (`lib/removed.mjs`):
  - File `projects/<slug>/removed.json` (spec 5.9): `{ "v": 1, "items": [ { "uuid": string, "msg": string | null, "removedAt": ISO string } ] }`. One item per text block the user removed (plan 5 adds an item for every block of a deleted reply, in the same step that removes the lines from the day files, while holding `state/sweep.lock`). Extra fields on the top level or on items are ignored so plan 5 can extend the file; the collector only needs `uuid` and `msg`.
  - `loadRemoved(paths: ProjectPaths): { ok: true, uuids: Set<string>, msgs: Set<string> } | { ok: false, reason: 'unreadable' }`. A missing file is `ok` with empty sets. Unreadable means: not valid JSON, not a plain object, `v` is not `1`, `items` is not an array, or any item is not an object with a non-empty string `uuid`. `msgs` holds the non-null string `msg` values.
  - `isRemoved(removed: { uuids, msgs }, reply: { uuid: string, msg: string | null }): boolean`: true when `reply.uuid` is in `uuids`, or `reply.msg` is a string in `msgs` (a late block of an already deleted reply stays deleted).
  - This plan does not implement the delete action, the button, or any writer.

- [ ] **Step 1: Write the failing test** `test/removed.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { makeSandbox } from './helpers/sandbox.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { ensureDir } from '../lib/fsutil.mjs';
import { loadRemoved, isRemoved } from '../lib/removed.mjs';

const mk = (t) => { const sb = makeSandbox(); t.after(sb.cleanup); const p = projectPaths(sb.home, 'a-0123456789'); ensureDir(p.dir); return p; };
const item = (uuid, msg = null) => ({ uuid, msg, removedAt: '2026-12-03T07:00:00.000Z' });

test('a missing file means nothing is removed', (t) => {
  const r = loadRemoved(mk(t));
  assert.equal(r.ok, true); assert.equal(r.uuids.size, 0); assert.equal(r.msgs.size, 0);
});
test('reads uuids and msgs, ignores extra fields, and matches by uuid or by msg', (t) => {
  const p = mk(t);
  writeFileSync(p.removed, JSON.stringify({ v: 1, note: 'x', items: [{ ...item('u1', 'msg_A'), extra: 1 }, item('u2')] }));
  const r = loadRemoved(p);
  assert.deepEqual([r.ok, [...r.uuids], [...r.msgs]], [true, ['u1', 'u2'], ['msg_A']]);
  assert.equal(isRemoved(r, { uuid: 'u2', msg: 'msg_Z' }), true);
  assert.equal(isRemoved(r, { uuid: 'u9', msg: 'msg_A' }), true);   // a late block of a deleted reply
  assert.equal(isRemoved(r, { uuid: 'u9', msg: null }), false);
  assert.equal(isRemoved(r, { uuid: 'u9', msg: 'msg_B' }), false);
});
test('fails closed on anything unreadable', (t) => {
  const p = mk(t);
  for (const body of ['{nope', '[]', '{"v":2,"items":[]}', '{"v":1,"items":"x"}', '{"v":1}', JSON.stringify({ v: 1, items: [{ msg: 'm' }] }), JSON.stringify({ v: 1, items: [{ uuid: '' }] })]) {
    writeFileSync(p.removed, body);
    assert.deepEqual(loadRemoved(p), { ok: false, reason: 'unreadable' }, body);
  }
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `node --test test/removed.test.mjs` → FAIL, module not found.
- [ ] **Step 3: Implement** `loadRemoved` and `isRemoved` in `lib/removed.mjs`.
- [ ] **Step 4: Run to verify it passes.** Run: `node --test test/removed.test.mjs` → PASS (3 tests).
- [ ] **Step 5: Commit**

```bash
git add lib/removed.mjs test/removed.test.mjs
git commit -m "feat: removed.json reader so deleted replies are never archived again"
```

---

### Task 13: Capture-health state and warning

**Files:**
- Create: `lib/health.mjs`
- Test: `test/health.test.mjs`

**Interfaces:**
- Consumes: `projectPaths` (Task 2, keys `health` and `healthWarned`), `readJsonFile`, `writeJsonAtomic` (Task 4).
- Produces (`lib/health.mjs`):
  - `THRESHOLDS = { minSweeps: 2, noAssistantLines: 200, unknownAssistant: 20, noTextRecords: 100 }`.
  - `HEALTH_WARNING: string` (the one exported text): `Calligram is not saving Claude's replies for this project: recent transcript data was read but no replies could be recognised, so Claude Code may have changed its transcript format. Claude Code deletes transcripts after 30 days, so text that is not saved before then is lost.`
  - `Observation = { lines: number, recognised: number, unknownAssistant: number, replies: number }`: what one sweep saw in the **new** transcript lines it read. `lines` is the number of non-empty lines consumed; `recognised` is assistant-typed records whose shape was understood (replies, tool-only or thinking-only records, empty text, sidechain, synthetic); `unknownAssistant` is assistant-typed records of unknown shape; `replies` is records that parsed as a reply, whether or not they were then written (duplicates, removed and forgotten replies still prove the format is understood).
  - `HealthState = { v: 1, status: 'ok' | 'degraded', reason: null | 'no_assistant' | 'unknown_shape' | 'no_text', since: ISO | null, checkedAt: ISO, lastGoodAt: ISO | null, evidence: { sweeps, lines, recognised, unknownAssistant, replies } }`. Counts only, never text. **This is the file plan 2 reads for the web page:** `projects/<slug>/health.json`, owned by the sweep; a missing file means no problem known.
  - `evaluateHealth(prev: HealthState | null, obs: Observation, now: Date): HealthState`, pure. Rules:
    1. `obs.replies >= 1`: the format is understood and text is being captured: return `status: 'ok'`, `reason: null`, `since: null`, `lastGoodAt: now`, evidence all zero.
    2. Otherwise add `obs` to `prev.evidence` (and `sweeps + 1`) and look for a reason, only when `evidence.sweeps >= THRESHOLDS.minSweeps` (one sweep can be a freak, for example a big tool-only burst caught mid-turn; two separate sweeps with new data and still nothing is a pattern):
       - `no_assistant`: `recognised + unknownAssistant === 0` and `lines >= 200`. A brand-new session has about 5 to 25 lines before its first answer and a session of only local commands stays far below 200, while a real format break shows hundreds of lines with no assistant record at all.
       - `unknown_shape`: `unknownAssistant >= 20` and `unknownAssistant > recognised` (most assistant-typed records are of unknown shape; 20 is about one real turn's worth).
       - `no_text`: `recognised >= 100` and no reply at all (assistant records keep arriving and are understood, none carries text; this catches a renamed text block type). A short tool-only session has far fewer than 100 records and never reaches this; a long one ends its turn with text at the Stop sweep, which clears the evidence.
    3. A reason found: `status: 'degraded'`, `reason`, `since` = `prev.since ?? now`. No reason found and `prev` was degraded: stay degraded with the previous reason and `since` (only a reply clears it). Otherwise `status: 'ok'`. `checkedAt` is always `now`; `lastGoodAt` is carried over.
  - `readHealth(paths): HealthState | null` (`null` when missing or unreadable).
  - `updateHealth(paths, obs, now): HealthState | null`: does nothing and returns the current state when `obs.lines === 0`; otherwise `evaluateHealth` and `writeJsonAtomic(paths.health, state)`. Called by Task 14 under the project lock.
  - `healthWarningDue(paths, day: string): boolean`: `readHealth(paths)?.status === 'degraded'` and `state/health-warned.json` (owned by the hook alone) does not hold `{ day }` for this `day` (a `YYYY-MM-DD` local day). `markHealthWarned(paths, day, now): boolean` writes `{ v: 1, day, warnedAt }` and returns `false` instead of throwing. It does not create parent directories (the hook creates `state/` before calling it).
  - Used by Task 16: the hook prints `HEALTH_WARNING` at most once per local day per project while degraded; the state clears itself when a sweep sees a reply.

- [ ] **Step 1: Write the failing test** `test/health.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { makeSandbox } from './helpers/sandbox.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { ensureDir, readJsonFile } from '../lib/fsutil.mjs';
import { THRESHOLDS, HEALTH_WARNING, evaluateHealth, readHealth, updateHealth, healthWarningDue, markHealthWarned } from '../lib/health.mjs';

const now = (m = 0) => new Date(Date.parse('2026-12-03T07:00:00.000Z') + m * 60000);
const obs = (o = {}) => ({ lines: 0, recognised: 0, unknownAssistant: 0, replies: 0, ...o });
const run = (steps) => steps.reduce((s, o, i) => evaluateHealth(s, obs(o), now(i)), null);

test('a brand-new short session or a quiet start is not a problem', () => {
  assert.equal(run([{ lines: 30 }, { lines: 40 }]).status, 'ok');            // below 200 lines
  assert.equal(run([{ lines: 500 }]).status, 'ok');                           // one sweep is never enough
});
test('a short tool-only session never degrades, however many sweeps see it', () => {
  const s = run([{ lines: 60, recognised: 30 }, { lines: 60, recognised: 30 }, { lines: 60, recognised: 30 }]);
  assert.equal(s.status, 'ok');                                               // 90 < 100 recognised records
});
test('no assistant record in 200+ lines over two sweeps degrades with no_assistant', () => {
  const s = run([{ lines: 120 }, { lines: 120 }]);
  assert.deepEqual([s.status, s.reason, s.since], ['degraded', 'no_assistant', now(1).toISOString()]);
});
test('mostly unknown assistant shapes degrade with unknown_shape; a minority does not', () => {
  assert.equal(run([{ lines: 80, recognised: 2, unknownAssistant: 15 }, { lines: 80, unknownAssistant: 10 }]).reason, 'unknown_shape');
  assert.equal(run([{ lines: 80, recognised: 40, unknownAssistant: 15 }, { lines: 80, recognised: 40, unknownAssistant: 10 }]).status, 'ok');
});
test('understood assistant records that never carry text degrade with no_text', () => {
  assert.equal(run([{ lines: 90, recognised: 60 }, { lines: 90, recognised: 50 }]).reason, 'no_text');
});
test('a reply clears the state and the evidence, and a quiet sweep keeps a degraded state', () => {
  const bad = run([{ lines: 120 }, { lines: 120 }]);
  assert.equal(evaluateHealth(bad, obs({ lines: 1, recognised: 1 }), now(5)).status, 'degraded');
  const good = evaluateHealth(bad, obs({ lines: 4, recognised: 3, replies: 1 }), now(9));
  assert.deepEqual(good, { v: 1, status: 'ok', reason: null, since: null, checkedAt: now(9).toISOString(), lastGoodAt: now(9).toISOString(),
    evidence: { sweeps: 0, lines: 0, recognised: 0, unknownAssistant: 0, replies: 0 } });
});
test('THRESHOLDS are the documented values', () => {
  assert.deepEqual(THRESHOLDS, { minSweeps: 2, noAssistantLines: 200, unknownAssistant: 20, noTextRecords: 100 });
});
test('updateHealth writes health.json only when there was new data, and it holds counts only', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const p = projectPaths(sb.home, 'a-0123456789'); ensureDir(p.dir);
  assert.equal(updateHealth(p, obs(), now()), null);
  assert.equal(readHealth(p), null);
  updateHealth(p, obs({ lines: 120 }), now(1)); updateHealth(p, obs({ lines: 120 }), now(2));
  const s = readJsonFile(p.health).value;
  assert.equal(s.status, 'degraded');
  assert.deepEqual(Object.keys(s).sort(), ['checkedAt', 'evidence', 'lastGoodAt', 'reason', 'since', 'status', 'v']);
  writeFileSync(p.health, '{corrupt'); assert.equal(readHealth(p), null);
});
test('the warning is due once per local day while degraded, and never when healthy', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const p = projectPaths(sb.home, 'a-0123456789'); ensureDir(p.state);
  assert.equal(healthWarningDue(p, '2026-12-03'), false);                    // no health file
  writeFileSync(p.health, JSON.stringify({ v: 1, status: 'degraded', reason: 'no_text', since: now().toISOString(), checkedAt: now().toISOString(), lastGoodAt: null, evidence: {} }));
  assert.equal(healthWarningDue(p, '2026-12-03'), true);
  assert.equal(markHealthWarned(p, '2026-12-03', now()), true);
  assert.equal(healthWarningDue(p, '2026-12-03'), false);
  assert.equal(healthWarningDue(p, '2026-12-04'), true);
  writeFileSync(p.health, JSON.stringify({ v: 1, status: 'ok' }));
  assert.equal(healthWarningDue(p, '2026-12-04'), false);
  assert.match(HEALTH_WARNING, /not saving/); assert.match(HEALTH_WARNING, /30 days/);
  assert.equal(markHealthWarned({ ...p, healthWarned: '/nonexistent-dir/x/w.json' }, '2026-12-03', now()), false);
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `node --test test/health.test.mjs` → FAIL, module not found.
- [ ] **Step 3: Implement** the exports above in `lib/health.mjs`.
- [ ] **Step 4: Run to verify it passes.** Run: `node --test test/health.test.mjs` → PASS (9 tests).
- [ ] **Step 5: Commit**

```bash
git add lib/health.mjs test/health.test.mjs
git commit -m "feat: capture-health state with thresholds and a daily warning gate"
```

---

### Task 14: The sweep (collector core)

**Files:**
- Create: `lib/sweep.mjs`
- Test: `test/sweep.test.mjs`

**Interfaces:**
- Consumes: Task 2 (`calligramHome`, `claudeConfigDir`, `projectPaths`, `transcriptDir`, `isSafeName`, `splitTranscriptPath`), Task 3 `logEvent`, Task 4 (`ensureDir`, `loadProject`), Task 5 `parseTranscriptLine`, Task 6 `readLinesFrom`, Task 8 `resolveBinding`, Task 9 (`createDedupe`, `appendRecords`), Task 10 (`withLock`, `loadCursors`, `saveCursors`), Task 11 `maskSecrets`, Task 12 (`loadRemoved`, `isRemoved`), Task 13 `updateHealth`.
- Produces: `sweep(opts): Promise<SweepResult>` from `lib/sweep.mjs`, where
  - `opts = { transcriptPath?: string, folder?: string, cwd?: string | null, env: Record<string, string | undefined>, homedir?: () => string, tz?: string, now?: () => Date, lock?: { timeoutMs?, staleMs?, pollMs? } }`. Exactly one of `transcriptPath` (absolute path of the triggering session's file; the folder is its `splitTranscriptPath` result, read from its own `dir`) or `folder` (a bare folder name, read from `transcriptDir(claudeConfigDir(env), folder)`) must be given. `cwd` is the hook input's current directory, used only as the last resort for the start directory. `now` is a function and defaults to `() => new Date()`; call it (`now()`) wherever a `Date` is needed.
  - `SweepResult = { ok: true, slug: string, root: string, stats: Stats } | { ok: false, reason: 'bad_folder' | 'no_start_dir' | 'bad_git_entry' | 'io_error' | 'binding_unreadable' | 'lock_timeout' | 'project_unreadable' | 'removed_unreadable' | 'bad_forget_before' | 'error', code?: string }` (`code` only with `error`).
  - `Stats = { files, linesRead, repliesSeen, written, duplicates, forgotten, removed, masked, sidechain, synthetic, nonText, empty, ignored, unknown, unknownAssistant, invalid, partialTail }`, all integers. `repliesSeen` counts records that parsed as replies, before any skip; `removed` counts replies skipped because of `removed.json`; `masked` counts written replies in which at least one secret was masked; `ignored` counts every non-assistant record; `unknown` counts malformed assistant records and non-object lines, of which `unknownAssistant` are the assistant-typed ones; `invalid` counts newline-terminated lines that are not JSON; `partialTail` counts unterminated last lines that were not yet valid JSON.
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
import { readJsonFile } from '../lib/fsutil.mjs';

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
  assert.deepEqual(readdirSync(sb.root).sort(), ['claude', 'home', 'userhome', 'work']);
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
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

test('secrets are masked to the same length before writing, and the original exists nowhere under the data root', async (t) => {
  const sb = T(t);
  const SECRET = 'ghp_' + 'zQ9'.repeat(12); // 40 characters, built at run time
  const partial = '{"type":"assistant","uuid":"u9","message":{"content":[{"type":"text","text":"' + SECRET; // half-written tail
  writeTranscript(sb, FOLDER, 's1', [rec(1, `token: ${SECRET} ok`), `{"text":"${SECRET}`,
    JSON.stringify({ type: 'assistant', uuid: 'x', timestamp: ts(2), message: { content: SECRET } }), partial], { finalNewline: false });
  const r = await run(sb); await run(sb);
  assert.equal(r.stats.masked, 1);
  assert.equal(readArchive(sb, slug(sb)).records[0].text, `token: ${'*'.repeat(40)} ok`);
  for (const f of walk(sb.home)) assert.equal(readFileSync(f).includes(SECRET), false, f); // archive, logs, binding, cursors, health
});
test('replies listed in removed.json are never archived, by uuid or by msg, while the transcript still holds them', async (t) => {
  const sb = T(t); const p = projectPaths(sb.home, slug(sb)); mkdirSync(p.dir, { recursive: true });
  writeFileSync(p.removed, JSON.stringify({ v: 1, items: [{ uuid: 'u2', msg: null, removedAt: ts(0) }, { uuid: 'u3', msg: 'msg_B', removedAt: ts(0) }] }));
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'keep', { msg: 'msg_A' }), rec(2, 'gone by uuid', { msg: 'msg_A' }), rec(3, 'gone', { msg: 'msg_B' }),
    rec(4, 'late block of the deleted reply', { msg: 'msg_B' }), rec(5, 'keep too', { msg: 'msg_C' })]);
  const r = await run(sb);
  assert.deepEqual(readArchive(sb, slug(sb)).records.map((x) => x.uuid), ['u1', 'u5']);
  assert.equal(r.stats.removed, 3);
  assert.equal((await run(sb)).stats.written, 0);
});
test('fails closed when removed.json is unreadable', async (t) => {
  const sb = T(t); const p = projectPaths(sb.home, slug(sb)); mkdirSync(p.dir, { recursive: true });
  writeFileSync(p.removed, '{nope');
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'a')]);
  assert.deepEqual(await run(sb), { ok: false, reason: 'removed_unreadable' });
  assert.deepEqual(readArchive(sb, slug(sb)).records, []);
});
test('a sweep that reads lots of data but recognises no assistant record degrades health after two sweeps, and clears when a reply appears', async (t) => {
  const sb = T(t); const p = projectPaths(sb.home, slug(sb));
  const junk = (n) => Array.from({ length: n }, () => ({ type: 'attachment', x: 1 }));
  const f = writeTranscript(sb, FOLDER, 's1', junk(120));
  await run(sb); assert.equal(readJsonFile(p.health).value.status, 'ok');
  appendTranscript(f, junk(120)); await run(sb);
  assert.deepEqual(pick(readJsonFile(p.health).value, ['status', 'reason']), { status: 'degraded', reason: 'no_assistant' });
  appendTranscript(f, [rec(1, 'back')]); await run(sb);
  assert.deepEqual(pick(readJsonFile(p.health).value, ['status', 'reason']), { status: 'ok', reason: null });
});
test('a short session that only ran tools never degrades health', async (t) => {
  const sb = T(t); const p = projectPaths(sb.home, slug(sb));
  const tool = (n) => asst({ uuid: `t${n}`, ts: ts(n), block: { type: 'tool_use', id: `x${n}`, name: 'Bash', input: {} } });
  const f = writeTranscript(sb, FOLDER, 's1', Array.from({ length: 15 }, (_, i) => tool(i)));
  await run(sb);
  appendTranscript(f, Array.from({ length: 15 }, (_, i) => tool(100 + i))); await run(sb);
  assert.equal(readJsonFile(p.health).value.status, 'ok');
});
test('a dotfiles repo at the home directory does not merge the folders under it into one project', async (t) => {
  const sb = T(t); mkdirSync(path.join(sb.userHome, '.git'));
  const a = path.join(sb.userHome, 'a'), b = path.join(sb.userHome, 'b'); mkdirSync(a); mkdirSync(b);
  writeTranscript(sb, '-a', 's1', [rec(1, 'in a', { cwd: a })]); writeTranscript(sb, '-b', 's2', [rec(2, 'in b', { cwd: b })]);
  const ra = await run(sb, { folder: '-a' }), rb = await run(sb, { folder: '-b' });
  assert.deepEqual([ra.slug, rb.slug], [slugOf(a), slugOf(b)]);
  assert.notEqual(ra.slug, rb.slug);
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
  2. `resolveBinding({ home, folder, transcriptDir: dir, transcriptPath, hookCwd: cwd, userHome: (opts.homedir ?? os.homedir)() })`. On failure log `sweep_failed` with `{ reason }` (never the folder name) and return that `reason`. Take `slug` and `root` from it.
  3. `ensureDir` for `home`, the project dir, `replies` and `state`. `withLock(paths.lock, body, opts.lock)`; if not acquired, log `lock_timeout` and return that reason.
  4. In `body`: `loadProject(paths, { slug, root, folder })`; map `unreadable` to `project_unreadable`; return the failure before reading any transcript. Then `loadRemoved(paths)`; `unreadable` returns `removed_unreadable` (fail closed, same rule).
  5. List `dir`: regular files ending `.jsonl`, top level only (never `<session>/subagents/`), sorted by name; a missing folder means zero files. `cursors = loadCursors(paths)`; the cursor key of a file is `<folder>/<name>`. `dedupe = createDedupe(paths.replies)`, created once per sweep, here inside the lock. For each file: `size = statSync(file).size` (a vanished file is skipped, so its cursor is dropped); start offset = the key's `offset` when it is a non-negative integer not larger than `size`, else `0` (a cursor entry of any other shape is ignored); iterate `readLinesFrom(file, offset)`; `fileSession` is the file name without `.jsonl`. For each line: `parseTranscriptLine`, bump the matching stat, `linesRead++`. On `invalid`: if `!terminated`, `partialTail++` and stop reading this file (cursor stays at the end of the previous consumed line); otherwise `invalid++` and consume it. For a `reply`: `repliesSeen++`; if `Date.parse(ts) <= forgetBeforeMs` then `forgotten++`; else if `isRemoved(removed, reply)` then `removed++`; else if `dedupe.has(reply)` then `duplicates++`; else `dedupe.add(reply)`, `m = maskSecrets(reply.text)`, `masked++` when `m.count > 0`, and push `{ ...reply, text: m.text }` to `fresh` (the unmasked text is never kept past this point and never logged). An `unknown` result with `assistant: true` also bumps `unknownAssistant`. Consuming a line sets the file's new offset to its `end`. A read error other than `ENOENT` on a file: log its `code`, keep that file's old cursor, continue with the next file. `dedupe.has` throws when a day file cannot be read; handle that the same way (log the code, keep this file's old cursor, go on to the next file) and never count such a reply as new.
  6. `written = appendRecords(paths.replies, fresh, opts.tz)`; **only after that succeeds** `saveCursors(paths, newCursors)` where `newCursors` = every existing key that does not start with `<folder>/` (other folders feeding this project are untouched) plus this run's keys for this folder. A crash between the two steps just re-reads lines that dedupe then rejects. Then `updateHealth(paths, { lines: linesRead - partialTail, recognised: repliesSeen + nonText + empty + sidechain + synthetic, unknownAssistant, replies: repliesSeen }, now())` in its own try/catch: a failure logs `health_write_failed` with the error code and does not fail the sweep.
  7. `logEvent(home, 'sweep_done', { slug, ...stats, ms })` and return `{ ok: true, slug, root, stats }`. Any thrown error: `logEvent(home, 'sweep_failed', { slug, code: err.code ?? err.name })` (`slug` is simply absent when the failure came before the binding) and return `{ ok: false, reason: 'error', code }`; the sweep never rejects.
- [ ] **Step 4: Run to verify it passes.** Run: `node --test test/sweep.test.mjs` → PASS (29 tests).
- [ ] **Step 5: Commit**

```bash
git add lib/sweep.mjs test/sweep.test.mjs
git commit -m "feat: collector sweep into repo-level projects with cursors, dedupe and fail-closed loading"
```

---

### Task 15: Sweep CLI, overlap and crash-recovery tests

**Files:**
- Create: `bin/sweep.mjs`
- Test: `test/sweep-cli.test.mjs`

**Interfaces:**
- Consumes: `sweep` (Task 14).
- Produces: `node bin/sweep.mjs <transcript-file-path | folder-name> [--cwd <dir>]`. An argument containing `/` or `\` is a transcript file path (`opts.transcriptPath`); otherwise a bare folder name (`opts.folder`, resolved under `CLAUDE_CONFIG_DIR`). Uses `process.env` and the real `os.homedir`. Prints exactly one line of JSON, the `SweepResult`, to stdout (counts, slug and root path only, never text). Exit code 0 when `ok`, 1 otherwise, 2 on bad usage (no argument). Used by Task 16 (spawned detached), by the tests and by Task 18.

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

### Task 16: Notice and hook handler

**Files:**
- Create: `lib/notice.mjs`, `lib/hook.mjs`
- Test: `test/notice.test.mjs`, `test/hook.test.mjs`

**Interfaces:**
- Consumes: Task 2 (`calligramHome`, `projectPaths`, `splitTranscriptPath`), Task 3 `logEvent`, Task 4 (`ensureDir`, `readJsonFile`, `writeJsonAtomic`), Task 8 `resolveBinding`, Task 9 `localDay`, Task 13 (`HEALTH_WARNING`, `healthWarningDue`, `markHealthWarned`).
- Produces:
  - `lib/notice.mjs`:
    - `NOTICE_VERSION = 1`. Plan 4 raises it when it extends the text, so projects that saw an older notice see the new one.
    - `NOTICE_TEMPLATE: string` (the single exported constant holding the text; contains the literal placeholder `{dir}`): `Calligram is saving Claude's replies for this project (a git repository with all its worktrees, or else the folder itself), word for word, to {dir}. Nothing leaves your machine. To stop, disable the calligram plugin (run /plugin, or set it to false under enabledPlugins in .claude/settings.local.json). Text already saved stays until you delete that folder.`
    - `noticeMessage(replyDir: string): string` replaces `{dir}`.
    - `noticePending(paths: ProjectPaths): boolean` is true unless `paths.notice` holds `{ version: n }` with `n >= NOTICE_VERSION` (missing or corrupt file means pending). `paths` is the **project's**, so the notice is once per repo.
    - `markNoticeShown(paths: ProjectPaths, now: Date): boolean` writes `{ v: 1, version: NOTICE_VERSION, shownAt: now.toISOString() }`; returns `false` instead of throwing when the write fails. It does not create parent directories (`handleHook` creates `state/` first).
  - `lib/hook.mjs`:
    - `HOOK_EVENTS = ['session-start', 'stop', 'session-end']`.
    - `handleHook({ event, stdinText, env, homedir?, now?, tz?, spawnSweep? }): { stdout: string }`. Never throws. `now` is a function, default `() => new Date()`. Steps: parse `stdinText` as JSON (not an object means bad input); `split = splitTranscriptPath(input.transcript_path)` (null means bad input); on bad input `logEvent(home, 'hook_bad_input', { hook: event })` (in every hook log line the hook's event name goes in a field called `hook`, because a field called `event` would collide with the log line's own `event` key), return `{ stdout: '' }` and touch nothing else. Then `resolveBinding({ home, folder: split.folder, transcriptDir: split.dir, transcriptPath: input.transcript_path, hookCwd: typeof input.cwd === 'string' ? input.cwd : null, userHome: (homedir ?? os.homedir)() })`; a failure logs `hook_bind_failed` with its `reason`, spawns nothing, and returns `{ stdout: '' }`. Otherwise `paths = projectPaths(home, slug)`, `ensureDir(paths.state)`; call `spawnSweep({ transcriptPath: input.transcript_path, cwd: <hook cwd or null>, env })` inside try/catch (failure logs `hook_spawn_failed` with the error code and continues); then, only for `session-start` and `stop` (Claude Code discards SessionEnd output), if `noticePending(paths)` and `markNoticeShown(paths, now())` succeeds, return the notice `{ stdout: JSON.stringify({ systemMessage: noticeMessage(paths.replies) }) }`; otherwise, if `healthWarningDue(paths, day)` with `day = localDay(now().toISOString(), tz)` and `markHealthWarned(paths, day, now())` succeeds, return `{ stdout: JSON.stringify({ systemMessage: HEALTH_WARNING }) }`; else `{ stdout: '' }`. One message per call, the notice first, so the capture warning appears at most once per local day per project and never on SessionEnd. `spawnSweep` defaults to `spawnDetachedSweep`; `now` defaults to `() => new Date()`.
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
import { ensureDir, writeJsonAtomic } from '../lib/fsutil.mjs';
import { HEALTH_WARNING } from '../lib/health.mjs';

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
test('a degraded project shows the capture warning once per local day, never at session-end, and not once healthy again', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const p = projectPaths(sb.home, slugOf(sb.cwd));
  const at = (iso, event = 'stop') => handleHook({ event, stdinText: input(sb), env: sb.env, homedir: sb.homedir, now: () => new Date(iso), tz: 'UTC', spawnSweep: () => {} });
  const state = (status) => ({ v: 1, status, reason: status === 'ok' ? null : 'no_text', since: null, checkedAt: '2026-12-03T07:00:00.000Z', lastGoodAt: null, evidence: {} });
  at('2026-12-03T08:00:00.000Z');                                    // consumes the one-time notice
  writeJsonAtomic(p.health, state('degraded'));
  assert.deepEqual(JSON.parse(at('2026-12-03T09:00:00.000Z').stdout), { systemMessage: HEALTH_WARNING });
  assert.equal(at('2026-12-03T10:00:00.000Z').stdout, '');            // same local day
  assert.equal(at('2026-12-03T11:00:00.000Z', 'session-end').stdout, '');
  assert.deepEqual(JSON.parse(at('2026-12-04T09:00:00.000Z', 'session-start').stdout), { systemMessage: HEALTH_WARNING }); // next day
  writeJsonAtomic(p.health, state('ok'));
  assert.equal(at('2026-12-05T09:00:00.000Z').stdout, '');            // cleared by itself
});
test('the one-time notice goes first; the capture warning waits for the next hook', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const p = projectPaths(sb.home, slugOf(sb.cwd)); ensureDir(p.dir);
  writeJsonAtomic(p.health, { v: 1, status: 'degraded', reason: 'no_text', since: null, checkedAt: '2026-12-03T07:00:00.000Z', lastGoodAt: null, evidence: {} });
  const at = (iso) => handleHook({ event: 'stop', stdinText: input(sb), env: sb.env, homedir: sb.homedir, now: () => new Date(iso), tz: 'UTC', spawnSweep: () => {} });
  assert.match(JSON.parse(at('2026-12-03T08:00:00.000Z').stdout).systemMessage, /saving Claude's replies/);
  assert.deepEqual(JSON.parse(at('2026-12-03T08:05:00.000Z').stdout), { systemMessage: HEALTH_WARNING });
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
- [ ] **Step 4: Run to verify they pass.** Run: `node --test test/notice.test.mjs test/hook.test.mjs` → PASS (3 + 13 tests).
- [ ] **Step 5: Commit**

```bash
git add lib/notice.mjs lib/hook.mjs test/notice.test.mjs test/hook.test.mjs
git commit -m "feat: hook handler with per-repo notice and detached sweep spawn"
```

---

### Task 17: Hook entry script

**Files:**
- Create: `bin/hook.mjs`
- Test: `test/hook-entry.test.mjs`

**Interfaces:**
- Consumes: `handleHook`, `readStdin`, `HOOK_EVENTS` (Task 16), `bin/sweep.mjs` (Task 15, spawned detached).
- Produces: `node bin/hook.mjs <session-start|stop|session-end>`, the command in `hooks/hooks.json`. Reads the hook JSON on stdin, prints at most one JSON line, always exits 0. The first lines of the file must parse on any Node that supports ES modules and dynamic `import()` (no syntax newer than Node 14, no top-level `await`): they compute `major` from `process.versions.node` (overridable for tests by env `CALLIGRAM_TEST_NODE_MAJOR`); if `major < 22`, print `{"systemMessage":"Calligram needs Node.js 22 or newer, so it is not saving anything. Install it from https://nodejs.org and restart Claude Code."}` for `session-start` only, then stop. Otherwise `import('../lib/hook.mjs')`, read stdin with a 1000 ms limit (the SessionEnd hook is killed after 2 s, so a slow stdin must not use that up), call `handleHook({ event: process.argv[2], stdinText, env: process.env })`, write `stdout` if non-empty. An unknown or missing event argument does nothing at all (no sweep, no output). Every failure path is swallowed and leaves exit code 0.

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
  assert.ok(readdirSync(sb.root).every((d) => ['home', 'claude', 'userhome', 'work'].includes(d)));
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

### Task 18: Manual verification (human-visible, counts only)

**Files:** none are committed. Scratch files go in the session scratchpad or `mktemp -d`, never in the repo.

**Interfaces:**
- Consumes: `bin/sweep.mjs` (Task 15) and the finished plugin.
- Produces: a short report with numbers only. Do not print, `cat`, `head` or otherwise display any transcript or archive content; do not read `~/.claude-mem`. Parts A (Steps 1 to 5) are run by the implementer; Part B (Steps 6 and 7) is human-run and the implementer only writes the instructions into its report.

**Part A: the collector on one real project**

- [ ] **Step 1: Pick the folder and get an independent figure.** List `~/.claude/projects` folder names. Write a throwaway script (outside the repo) that, for every folder except `*observer-sessions*`, sums the `length` of `text` blocks of non-sidechain `assistant` records in top-level `*.jsonl` files, deduped by `uuid`, and prints `<folder> <total chars>` lines only. Choose the folder with the largest total. The research brief's figure for the largest non-observer project is **869,591 chars**; that figure also counts subagent text and was taken earlier on 2026-12-03, so the new total should be the same or a little lower for the subagent share and a little higher for text written since.
- [ ] **Step 2: Run the collector into a temporary home.**

```bash
export CALLIGRAM_HOME="$(mktemp -d)"
node bin/sweep.mjs <folder>        # note slug, written, duplicates, unknown, invalid, partialTail, synthetic, masked, removed
node bin/sweep.mjs <folder>        # expect written 0
```
Expected: `ok: true`; the first run's `written` is in the thousands, `unknown` and `invalid` are 0 or tiny (investigate and report any larger number), the second run's `written` is `0`. The project is resolved from the transcripts' own `cwd`, so the slug should be the repo's base name plus 10 hex chars.
- [ ] **Step 3: Compare totals, counts only.** Run a one-off `node -e` that sums `JSON.parse(line).text.length` over `$CALLIGRAM_HOME/projects/<slug>/replies/*.jsonl` and prints only that number, the record count, and the number of day files. Expected: the sum equals the Step 1 independent figure for that folder minus the `synthetic` records' text (a few thousand chars at most), and is within about 5% of 869,591 (or of the Step 1 figure if the project differs). Only this one folder was swept, so text of other folders (worktrees) of the same repo is rightly absent. Masking keeps every length, so it does not change this total. If it is off by more than 10%, stop and report the numbers; do not adjust the parser.
- [ ] **Step 4: Check binding and permissions.** Print the keys of `$CALLIGRAM_HOME/folders/<folder>.json` and the `root`, `slug` and `folders` values (paths and names only). `ls -ld "$CALLIGRAM_HOME" "$CALLIGRAM_HOME"/projects/<slug>` shows `drwx------` on POSIX; list the sizes of `replies/*.jsonl` with `ls -l` (sizes only). Confirm the printed `root` is not the user's home directory. Print `projects/<slug>/health.json` (status, reason and evidence counts only; expect `status: ok`). Then run a one-off `node -e` that imports `lib/mask.mjs` and prints only two numbers: the number of archived records for which `maskSecrets(text).count > 0` (expect `0`, nothing mask-able survived) and the sweep's `masked` count. A large `masked` count suggests a false-positive pattern: report the count, never print the matches.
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

---

## Amendments after the final review

The whole-branch code review and the security review ran after Task 18. Their fixes were built in one wave (commits 46903f7 to 6b6d51d). Where a task above says otherwise, this section wins.

- **Transcript folders are not unique per directory (Tasks 8 and 14).** Claude Code replaces every character that is not an ASCII letter or digit with `-`, so two directories can share one folder. `resolveBinding` returns the binding's `startDir`; the sweep reads a transcript file only when its first `cwd` equals that start directory (or it has no `cwd` yet), marks it `startOk` in its cursor entry, and marks any other file `{"offset":0,"foreign":true}` and never opens it again. New stat `foreignStart`. Cursor entries are now `{"offset":N}`, `{"offset":N,"startOk":true}` or `{"offset":0,"foreign":true}`.
- **Data root (Tasks 2, 4, 14 and 16).** A `CALLIGRAM_HOME` that is not an absolute path is ignored. `ensurePrivateRoot(home)` in `lib/fsutil.mjs` creates the root, refuses one that is not a directory owned by the current user (POSIX) and removes group and other permission bits. On refusal the hook does nothing and the sweep returns `unsafe_home`.
- **`.git` entries (Task 7).** A `.git` or `commondir` entry that is neither a directory nor a regular file of at most 4096 bytes, and a dangling `.git` symlink, are `bad_git_entry`.
- **Masking (Task 11).** Pattern 2 is `/\bsk-[A-Za-z0-9_-]{32,}/g` plus a digit check. In pattern 17 the value is taken atomically and is at most 4096 characters long; `&` ends a value; `$` is allowed inside a value but not as its first character. Pattern 14 also matches `PGP PRIVATE KEY BLOCK`. Two more known gaps for the docs: a secret-named assignment longer than 4096 characters is not masked, and a password containing `&` is masked only up to it.
- **Lock (Task 10).** The lock directory is created `0o700` and holds an `owner` token; only the owner removes it on release; no path waits without checking the deadline.
- **Sweep errors (Task 14).** An exception without a string `code` on one line counts the line as `invalid`, logs `line_failed` and moves on; errors with a string `code` keep the file's old cursor.
- **Hook (Tasks 16 and 17).** Stdin is decoded once over all bytes; `bin/hook.mjs` ignores stdout errors; a test pins the stdin time limit. Log lines are built as `{ ...fields, ts, event }`, so a caller's field can never replace `ts` or `event`.

Left for later plans (also recorded in the spec):

- Plan 2: show on the web page when the collector has stopped itself because project.json, removed.json, a binding or a `.git` entry is unreadable. Today only a log code records it.
- Plan 5: deleting a project's data folder by hand while the plugin is on must count as a deletion; today the next sweep re-imports up to 30 days. Plan 5 must hold `state/sweep.lock` for every write it makes.
- Plan 6 (docs): the masking gaps above and in Task 11; worktrees of a submodule or of a separate-git-dir repo become a second project; a second directory whose transcript folder name collides with a bound one is not captured; Windows was never run.
