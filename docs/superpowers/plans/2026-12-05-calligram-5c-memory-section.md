# Calligram 5c: mục "Trí nhớ" và bảng gợi ý làm tiếp Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trên trang, mỗi dự án có mục "Trí nhớ" (các phiên đang được nạp đầu phiên, nút loại từng phiên và đưa lại, công tắc ba nấc, số lần gọi AI trong ngày kèm lý do khi tạm dừng, dòng nhắc claude-mem), và dưới tranh đang diễn ra có bảng "làm tiếp để vẽ thêm" lấy từ việc còn dở của phiên gần nhất đủ dài, mỗi việc kèm nút chép một lời nhắc soạn sẵn.

**Architecture:** Phía ghi và đọc trí nhớ đã có từ 4a, 4b (`lib/routes-memory.mjs`, `lib/memory-settings.mjs`, `lib/budget.mjs`, `lib/summarizer.mjs`); kế hoạch này chỉ **thêm** vào `GET /api/projects/:slug/memory` các trường trang cần (cờ `trusted`, `claudeMem`, `maxExcluded`, danh sách phiên đang dùng), sửa cách đếm hàng đợi, và thêm `lib/suggest.mjs` cùng route `GET .../next-steps`. Trang: `web/js/memory.js` (thuần: mô hình hiển thị, ánh xạ lỗi), `web/js/memory-section.js` (DOM của mục, nạp từ `index-page.js`), `web/js/steps.js` (thuần: lời nhắc soạn sẵn). Không có bản sao nào của bộ đếm, bộ lập lịch hay bộ chọn phiên.

**Tech Stack:** Node.js 22+ (ES modules, `node:test`), JavaScript thuần trên trình duyệt, không thư viện ngoài, không bước biên dịch.

**Spec:** `docs/superpowers/specs/2026-12-03-calligram-design.md` (tiếng Việt, nguồn chính). Bước 5 (mục 7), phần trí nhớ: mục 5.11 ("Trên trang", "Công tắc trí nhớ có ba nấc", dòng nhắc claude-mem, "Phiên đã bị loại"), 5.12 ("Gợi ý làm tiếp"), 5.10 ("Tóm tắt thất bại hoặc hết hạn mức"), 5.5, 6 (mục "Gợi ý làm tiếp", "Công tắc trí nhớ", "Trí nhớ"), 8 (câu chữ của lời nhắc soạn sẵn, cách nhận biết claude-mem), 9 (mục 23, 25, 27, 39). **Kế hoạch 5a phải xong trước** (thư viện là chỗ đặt mục; `confirm.js` không cần). Công tắc lời nhắc trong Claude Code nằm ở 5d, không phải ở đây.

## Phạm vi và các quyết định đã chốt

- **Danh sách "đang dùng" là phiên, không chỉ bản tóm tắt** (spec nói "danh sách các bản tóm tắt đang được dùng, nút loại từng phiên"): một phiên chưa có bản tóm tắt vẫn nằm trong khối nạp dưới dạng lời kết nên cũng phải loại được. `GET .../memory` thêm `sessions: [{ session, last, title }]` = các phiên mà khối nạp đang dùng (`listRecentSessions`, cùng `MEMORY_SESSIONS`, bỏ phiên bị loại, bỏ chữ đã xoá); `title` là tiêu đề bản tóm tắt chỉ ở nấc `ai` khi bản có, ngược lại `null` (trang ghi "closing reply"). Nấc `off` thì `sessions: []`; `removed.json` hỏng thì `sessions: []`. Trường `summaries` cũ của 4b giữ nguyên (test của 4b không đổi).
- **Carry-over 5 của bước 4:** `summaries` vẫn liệt kê cả ở nấc `closing`/`off` (file còn trên đĩa nhưng không được đọc); trang **chỉ** trình bày tiêu đề như "đang dùng" ở nấc `ai`, và ở hai nấc kia ghi rằng bản tóm tắt không được dùng.
- **Carry-over 3:** `usage()` thêm `trusted: boolean` (`false` khi một trong hai tệp đếm không đọc được; khi đó `project`/`global` đã bằng trần như hiện nay). Trang nói khác nhau: "đã dùng hết hôm nay" và "không đọc được bộ đếm nên Calligram không gọi AI; xoá tệp `memory-calls.json` trong thư mục dữ liệu của Calligram (`~/.calligram`, và `state/` của dự án) để đặt lại".
- **Carry-over 2:** `jobs` thêm `lanes(): { normal, background }` (đếm cả việc đang chạy theo làn của nó); `ai.status().pending` nay là số việc **làn thường** (chờ hoặc chạy), `ai.status().summaryPending` là làn nền. Mọi câu chờ cho một tranh đang vẽ dùng `pending`.
- **Carry-over 4:** `POST .../memory` trả `503 busy` (bộ gom đang quét lâu, chờ 5 giây) và `409 too_many_excluded`. Trang nói: "Calligram is busy saving this project. Try again in a moment." và "You can leave out at most {n} sessions. Put some back first." với `n` lấy từ `maxExcluded` của máy chủ (`MAX_EXCLUDED = 200`), không viết số vào trang.
- **Nhận biết claude-mem (mục 8):** `lib/claude-mem.mjs` `detectClaudeMem({ env, homedir })` đúng khi `<thư mục cấu hình Claude Code>/plugins/installed_plugins.json` có khoá trong `plugins` bắt đầu bằng `claude-mem@`, hoặc thư mục `~/.claude-mem` tồn tại. Chỉ đọc, không bao giờ ném. Dòng nhắc là chữ trên trang: "claude-mem is installed. Two memories at once load notes twice and summarise twice; pick one. Calligram does not turn anything of other plugins off."
- **Bảng làm tiếp (spec 5.12):** `nextSteps(paths, { now, tz })` chỉ ở nấc `ai`; lấy các phiên của `listRecentSessions` (mới trước), chọn **phiên đầu tiên đủ dài** (`loadSessionChunk(...).totalChars >= MIN_SESSION_CHARS = 1500`, tức phiên đủ dài để được tóm tắt); nếu phiên đó chưa có bản tóm tắt hoặc `open` trống thì **không có gì** (không lùi về phiên cũ hơn); ngược lại tối đa `MAX_STEPS = 3` mục đầu của `open`. Phiên bị loại và chữ đã xoá đã bị `listRecentSessions` bỏ. Chỉ trang sống và chỉ tranh đang diễn ra mới hỏi.
- **Lời nhắc soạn sẵn (mục 8):** theo ngôn ngữ giao diện; en: "Let's continue the open item from my last session: {item}" ; vi: "Hãy làm tiếp việc còn dở của phiên trước: {item}". Một câu, không thúc Claude viết dài (spec 2: plugin không khiến Claude viết dài hơn). Nút chép dùng `navigator.clipboard.writeText`; không có hay bị từ chối thì hiện lời nhắc trong một phần tử chọn được để người dùng tự chép. Plugin không tự chạy gì.
- **Để kế hoạch sau:** công tắc lời nhắc trong Claude Code (5d); tài liệu tiếng Anh (bước 6).

## Global Constraints

- Node.js 22 trở lên; không thư viện ngoài, không bước cài đặt hay biên dịch; macOS, Linux, Windows. Mã, chú thích, tên test, commit message viết tiếng Anh.
- Spec 5.11: "Mỗi dự án có mục "Trí nhớ": danh sách các bản tóm tắt đang được dùng, nút loại từng phiên khỏi trí nhớ, công tắc trí nhớ ba nấc, và số lần gọi AI trong ngày. Phiên đã bị loại thì không được tóm tắt lại và không còn được nạp đầu phiên, kể cả dưới dạng lời kết."; ba nấc: "Tóm tắt bằng AI ... nấc mặc định", "Chỉ lời kết nguyên văn: không gọi AI; đầu phiên nạp lời kết của các phiên gần nhất", "Tắt hẳn: không tóm tắt và không nạp gì đầu phiên. Lệnh `recall` vẫn dùng được."; "Khi máy có claude-mem, mục "Trí nhớ" hiện một dòng nhắc: hai bộ nhớ cùng chạy sẽ nạp hai lần và tóm tắt hai lần, người dùng nên chọn một. Calligram không tự tắt gì của plugin khác."; "Nếu máy người dùng không chọn được mô hình đó thì không tóm tắt, và trang nói rõ lý do."
- Spec 5.12: "Dưới tranh đang diễn ra có bảng "làm tiếp để vẽ thêm": tối đa ba việc, lấy từ mục việc còn dở trong bản tóm tắt của phiên gần nhất đủ dài để được tóm tắt. Nếu phiên đó chưa có bản tóm tắt, hoặc bản tóm tắt của nó không còn việc dở, bảng không hiện; plugin không lùi về việc còn dở của các phiên cũ hơn, vì chúng có thể đã xong. Mỗi việc có nút chép một lời nhắc soạn sẵn để người dùng tự dán vào Claude Code; plugin không tự chạy gì. Khi không có bản tóm tắt nào, vì công tắc trí nhớ không ở nấc tóm tắt bằng AI hoặc vì chưa kịp tóm tắt, bảng này không hiện."
- Spec 2 ("Điều phải tránh"): bản tóm tắt và việc còn dở do mô hình viết từ chữ không tin cậy: trên trang chỉ vào qua `textContent`; không bao giờ vào ngữ cảnh của Claude qua kế hoạch này (lời nhắc soạn sẵn do người dùng tự dán).
- Spec 5.3: `POST` cần `Origin` cùng nguồn; chữ vào trang chỉ qua canvas và `textContent`; HTML của `web/` không có `<script>` nội tuyến, `style=`, `onclick=`. Spec 5.5: mọi chuỗi trong `web/js/strings.js`, cả hai ngôn ngữ; nút và ô nhập là phần tử thật có nhãn.
- Spec 5.9: nhật ký không có chữ của bản lưu, tiêu đề hay nội dung bản tóm tắt.

## Review Focus

Mỗi dòng có test ở task ghi kèm.

1. **Nấc `closing` hay `off` mà `summaries/` còn file:** trang không được nói các tiêu đề đó "đang dùng", và bảng làm tiếp không hiện. Pin ở Task 2, 3.
2. **Bộ đếm hỏng và hết ngày:** tệp đếm hỏng, ngày từ tương lai, ngày mới, hết trần. Hai thông điệp khác nhau; không thông điệp nào đòi gọi AI. Pin ở Task 1, 2.
3. **Ghi bị từ chối:** `503 busy`, `409 too_many_excluded` ở 200 phiên, `409 project_unreadable`, mất mạng (`status 0`). Câu chữ "thử lại" hay giới hạn rõ ràng, nút mở lại, không hiện mã thô. Pin ở Task 2.
4. **Chữ lạ trong tiêu đề và việc còn dở:** `<img onerror=...>`, 200 ký tự, ký tự điều khiển, `</calligram-notes>`, một việc trùng chữ với một việc khác. Chỉ là chữ trên trang, lời nhắc soạn sẵn chứa nguyên chữ việc. Pin ở Task 2, 4.
5. **Gợi ý cũ hay sai phiên:** phiên mới nhất ngắn (bỏ qua), phiên mới nhất đủ dài chưa có bản tóm tắt trong khi phiên cũ hơn có việc dở (không có gì), bản tóm tắt của phiên vừa bị loại hay vừa bị xoá một câu (đã bị xoá, nên không có gì), nấc đổi sang `closing`. Pin ở Task 3.

## File Structure

```
lib/budget.mjs         (sửa) usage().trusted
lib/jobs.mjs           (sửa) lanes()
lib/ai.mjs             (sửa) status(): pending theo làn thường, summaryPending
lib/claude-mem.mjs     detectClaudeMem
lib/routes-memory.mjs  (sửa) trường mới của GET, route next-steps
lib/server.mjs         (sửa) ctx.claudeMem
lib/suggest.mjs        nextSteps, MAX_STEPS
web/js/memory.js       memoryView, memoryErrorKey
web/js/memory-section.js  mục "Trí nhớ" (DOM)
web/js/steps.js        nextStepPrompt
web/index.html, web/picture.html, web/js/index-page.js, web/js/picture-page.js, web/js/strings.js, web/app.css  (sửa)
test/{claude-mem,suggest,web-memory}.test.mjs (mới); budget, jobs, ai, routes-memory, web-static, browser-index, browser-picture (sửa)
```

---

### Task 1: Trạng thái máy chủ cho mục "Trí nhớ"

**Files:**
- Create: `lib/claude-mem.mjs`
- Modify: `lib/budget.mjs`, `lib/jobs.mjs`, `lib/ai.mjs`, `lib/routes-memory.mjs`, `lib/server.mjs`
- Test: `test/budget.test.mjs`, `test/jobs.test.mjs`, `test/ai.test.mjs`, `test/claude-mem.test.mjs`, `test/routes-memory.test.mjs`

**Interfaces:**
- Consumes: `listRecentSessions` (`lib/sessions.mjs`), `readSummary`, `loadRemoved`, `MAX_EXCLUDED` (`lib/memory-settings.mjs`), `claudeConfigDir` (`lib/paths.mjs`).
- Produces:
  - `budget.usage(paths)` trả thêm `trusted: boolean`.
  - `createJobs(...).lanes(): { normal: number, background: number }` (đếm việc đang chạy và đang chờ theo làn). `ai.status()` thêm `summaryPending` và đổi `pending` thành `lanes().normal`.
  - `detectClaudeMem({ env, homedir = os.homedir }): boolean`.
  - `server.mjs`: `ctx.claudeMem = () => detectClaudeMem({ env, homedir })`.
  - `GET` (và phản hồi của `POST`) `/api/projects/:slug/memory` thêm: `claudeMem: boolean`, `maxExcluded: number`, `sessions: { session: string, last: string, title: string | null }[]`; `calls` có `trusted`.

- [ ] **Step 1: Viết test hỏng.**

```js
// budget.test.mjs
test('usage reports trusted true for a missing file, a used-up day and a stale day; false for a corrupt file or a day from the future, whose counts then equal the limits', () => {});
// jobs.test.mjs, ai.test.mjs
test('lanes counts a running background job and waiting jobs by lane', async () => {});
test('status().pending counts normal-lane jobs only: a running summary and five waiting summaries leave pending at 0 and summaryPending at 6', async () => {});
// claude-mem.test.mjs
test('detects claude-mem from installed_plugins.json or from ~/.claude-mem, and answers false for corrupt, empty, array and missing files and for a file where the directory should be', () => {});
// routes-memory.test.mjs
test('GET memory carries claudeMem, maxExcluded 200, trusted, and the sessions the memory block would use, with a title only in mode ai', async (t) => {});
test('sessions are empty in mode off and when removed.json is unreadable, skip excluded sessions and removed text, and the old summaries field is unchanged', async (t) => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/budget.test.mjs test/jobs.test.mjs test/ai.test.mjs test/claude-mem.test.mjs test/routes-memory.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces (`jobs` ghi nhớ làn của việc đang chạy).
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/budget.test.mjs test/jobs.test.mjs test/ai.test.mjs test/claude-mem.test.mjs test/routes-memory.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib test
git commit -m "feat: memory state for the page: trusted counter, claude-mem hint, sessions in use and a normal-lane count"
```

---

### Task 2: Mục "Trí nhớ" trên trang

**Files:**
- Create: `web/js/memory.js`, `web/js/memory-section.js`
- Modify: `web/index.html`, `web/js/index-page.js`, `web/js/strings.js`, `web/app.css`, `test/web-static.test.mjs` (thêm `memory`, `steps` vào `PURE`)
- Test: `test/web-memory.test.mjs`, `test/browser-index.test.mjs`

**Interfaces:**
- Consumes: `GET`/`POST /api/projects/:slug/memory` (Task 1 và 4b), `getJson`, `postJson`, `ApiError`; `PAUSE_CODES` của `lib/summarizer.mjs` (chỉ trong test).
- Produces:
  - `memory.js` (thuần): `memoryView(state): { mode, listKind: 'summaries' | 'closings' | 'none', sessions: { session, short, last, title }[], excluded: { session, short }[], canExclude: boolean, calls: { show, project, projectLimit, global, globalLimit, trusted, exhausted } , pauseKey: string | null, pausedUntil: string | null, noClaude: boolean, claudeMem: boolean }`. `listKind`: `ai` → `summaries`, `closing` → `closings`, `off` → `none`; `sessions` rỗng khi `none`; `short` là 8 ký tự đầu mã phiên; `canExclude = excluded.length < maxExcluded`; `calls.show` chỉ ở nấc `ai`; `exhausted = trusted && (project >= projectLimit || global >= globalLimit)`; `pauseKey` = `memory.pause.<code>` cho `paused` thuộc `spawn_failed | unsupported_claude | not_logged_in | model_unavailable | wrong_model | rate_limited`, mã lạ thì `memory.pause.unknown`; `noClaude = state.available === false`. `memoryErrorKey(err): { key: string, n?: number }` (`busy` → `memory.err.busy`; `too_many_excluded` → `memory.err.tooMany`; `project_unreadable` → `memory.err.unreadable`; còn lại `err.generic`).
  - `memory-section.js`: `mountMemory(root, { slug, t, locale })` nạp trạng thái, vẽ vào `<section id="memory">`: nhóm ba nút radio có nhãn (`memory.mode.ai` "AI summaries (default)", `memory.mode.closing` "Closing replies only", `memory.mode.off` "Off"), mỗi nấc kèm một câu mô tả; danh sách phiên (ngày giờ, 8 ký tự mã, tiêu đề qua `textContent` hoặc "closing reply") mỗi dòng có nút "Leave out of memory"; danh sách "Left out" với nút "Put back"; dòng lần gọi AI (`memory.calls`: "AI calls today: {project} of {projectLimit} for this project, {global} of {globalLimit} on this computer.", hoặc `memory.calls.exhausted`, hoặc `memory.calls.untrusted` khi `!trusted`, hoặc `memory.calls.none` khi nấc không phải `ai`); dòng tạm dừng hay `memory.noClaude`; dòng claude-mem; một `role="alert"` cho lỗi. Mọi thay đổi gọi `postJson` và vẽ lại từ phản hồi; nút khoá trong lúc chờ.
  - Trong `index.html`: `<section id="memory">` đặt sau phần "New picture"; `index-page.js` gọi `mountMemory` mỗi lần đổi dự án (bỏ kết quả cũ, như `stale()`).
  - Khoá chuỗi mới (cả `en` và `vi`): `memory.title`, `memory.mode.ai|closing|off`, `memory.mode.ai.desc|closing.desc|off.desc`, `memory.list.summaries` ("Sessions Claude is told about at the start of a new session"), `memory.list.closings`, `memory.list.none` ("Nothing is loaded at the start of a session in this setting. The /calligram:recall command still works."), `memory.list.unused` ("Saved summaries are not used in this setting."), `memory.session` ("Session {id}"), `memory.closingReply`, `memory.exclude`, `memory.excluded`, `memory.include`, `memory.calls`, `memory.calls.exhausted`, `memory.calls.untrusted`, `memory.calls.none`, `memory.pause.spawn_failed|unsupported_claude|not_logged_in|model_unavailable|wrong_model|rate_limited|unknown`, `memory.noClaude`, `memory.claudeMem`, `memory.err.busy`, `memory.err.tooMany`, `memory.err.unreadable`.

- [ ] **Step 1: Viết test hỏng.**

```js
// web-memory.test.mjs
test('memoryView: mode ai lists sessions as summaries, closing as closings, off as none with no sessions even if summaries exist on disk', () => {});
test('memoryView: calls are shown only in ai; an untrusted counter is not "exhausted"; a trusted full counter is', () => {});
test('memoryView: canExclude turns false at maxExcluded; short is the first 8 characters; every PAUSE_CODES entry and rate_limited maps to an existing memory.pause key and an unknown code to memory.pause.unknown', () => {});
test('memoryErrorKey maps busy, too_many_excluded and project_unreadable and falls back to err.generic for status 0 and unknown codes', () => {});
// browser-index.test.mjs (Chrome, skip when absent)
test('the section shows three labelled mode radios with the stored one checked, and changing it posts and redraws', { skip }, async (t) => {});
test('in mode closing the old summary titles are not shown as in use; hostile titles and session ids appear as text only', { skip }, async (t) => {});
test('a busy answer shows the "try again" text and a 200-session limit shows the server number, with the buttons enabled again', { skip }, async (t) => {});
test('the claude-mem line shows only when the server says it is installed; the paused and no-claude lines say why', { skip }, async (t) => {});
test('every new key exists in en and vi', () => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/web-memory.test.mjs test/browser-index.test.mjs test/web-static.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/web-memory.test.mjs test/browser-index.test.mjs test/web-static.test.mjs test/web-strings.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add web test
git commit -m "feat: the memory section: sessions in use, leave out and put back, three-way switch, AI call count and the claude-mem hint"
```

---

### Task 3: Việc làm tiếp từ bản tóm tắt gần nhất

**Files:**
- Create: `lib/suggest.mjs`
- Modify: `lib/routes-memory.mjs`
- Test: `test/suggest.test.mjs`, `test/routes-memory.test.mjs`

**Interfaces:**
- Consumes: `readMemorySettings`, `loadRemoved`, `listRecentSessions`, `loadSessionChunk` (`lib/sessions.mjs`), `MIN_SESSION_CHARS` (`lib/summary-plan.mjs`), `readSummary`.
- Produces:
  - `MAX_STEPS = 3`; `nextSteps(paths, { now, tz }): string[]`: rỗng khi `readMemorySettings` không `ok`, nấc khác `ai`, `removed.json` không đọc được, không có phiên đủ dài, phiên đủ dài đầu tiên (mới nhất) chưa có bản tóm tắt hay `open` trống; ngược lại `open.slice(0, 3)`. Không bao giờ ném.
  - `GET /api/projects/:slug/next-steps` → `200 { items: string[] }`; `404 not_found`. `memoryRoutes` nhận thêm `seg[3] === 'next-steps'` (chỉ `GET`); `POST` vào đó trả `404`.

- [ ] **Step 1: Viết test hỏng.**

```js
test('returns the first three open items of the newest session that is long enough to be summarised', () => {});
test('a newest session that is too short is skipped and the next long one is used', () => {});
test('the newest long session without a summary gives nothing even when an older session has open items', () => {});
test('a summary with no open items gives nothing and does not fall back to an older session', () => {});
test('an excluded session and a session whose text was deleted (summary gone) give nothing; modes closing and off give nothing; an unreadable removed.json gives nothing', () => {});
test('items keep the cleaned model text as is (control characters already stripped) and the route answers 404 for an unknown project and for POST', async (t) => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/suggest.test.mjs test/routes-memory.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/suggest.test.mjs test/routes-memory.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib test
git commit -m "feat: next steps from the open items of the newest session long enough to be summarised"
```

---

### Task 4: Bảng "làm tiếp để vẽ thêm" trên trang tranh

**Files:**
- Create: `web/js/steps.js`
- Modify: `web/picture.html`, `web/js/picture-page.js`, `web/js/strings.js`, `web/app.css`
- Test: `test/web-memory.test.mjs`, `test/browser-picture.test.mjs`

**Interfaces:**
- Consumes: `GET /api/projects/:slug/next-steps` (Task 3), `data.ongoing`, `source.live` (5b; nếu 5b chưa xong thì điều kiện là "trang sống": không có khối `#calligram-data`).
- Produces:
  - `steps.js` (thuần): `nextStepPrompt(item, locale): string` (`vi` → "Hãy làm tiếp việc còn dở của phiên trước: {item}", mọi ngôn ngữ khác → "Let's continue the open item from my last session: {item}"; `item` giữ nguyên chữ); `shouldAskSteps({ ongoing, live }): boolean`.
  - `picture.html`: `<section id="next-steps" class="live-only" hidden>` dưới `#sharpness-line`, gồm `<h2 data-i18n="steps.title">` ("Keep going to draw more"), `<ul id="steps">`, `<p id="steps-status" role="status">`. Mỗi `<li>` có chữ việc (`textContent`) và nút "Copy prompt" (`steps.copy`); chép được thì `#steps-status` ghi `steps.copied`; không chép được thì hiện lời nhắc trong một phần tử `<code>` có thể chọn kèm `steps.manual`. Bảng chỉ hiện khi `items.length > 0`; lỗi mạng hay lỗi khác thì bảng vẫn ẩn, không báo lỗi. Hỏi một lần sau khi trang `ready`, không hỏi lại.
  - Khoá chuỗi mới (cả hai ngôn ngữ): `steps.title`, `steps.copy`, `steps.copied`, `steps.manual`.

- [ ] **Step 1: Viết test hỏng.**

```js
// web-memory.test.mjs
test('nextStepPrompt wraps the item verbatim, in Vietnamese for vi and English otherwise, as one sentence', () => {});
test('shouldAskSteps is true only for an ongoing picture on a live page', () => {});
// browser-picture.test.mjs
test('an ongoing picture with a summary that has open items shows the panel with one button per item, and hostile item text stays text', { skip }, async (t) => {});
test('no panel for a past picture, for mode closing, for a summary without open items, and on an exported page', { skip }, async (t) => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/web-memory.test.mjs test/browser-picture.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/web-memory.test.mjs test/browser-picture.test.mjs test/web-static.test.mjs test/web-strings.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add web test
git commit -m "feat: the keep-going panel under an ongoing picture with a prompt to copy"
```

---

### Task 5: Kiểm chứng 5c

**Files:**
- Modify: `docs/superpowers/specs/2026-12-03-calligram-design.md` (một dòng ở mục 6)

- [ ] **Step 1: Tự động.** `npm test` → mọi test qua, 0 hỏng. `claude plugin validate .` → qua. Quét tĩnh: `grep -rn "innerHTML" web` → không dòng nào; `grep -rn "sweep.mjs" lib/suggest.mjs lib/claude-mem.mjs` → không dòng nào.
- [ ] **Step 2: Tay (người dùng, dự án thật, máy có claude-mem).** Mở mục "Trí nhớ": thấy dòng claude-mem; đổi ba nấc và mở phiên Claude Code mới sau mỗi nấc (ai: khối có tiêu đề; closing: khối có lời kết; off: không khối), loại một phiên rồi mở phiên mới (phiên đó vắng mặt), đưa lại. Mở tranh của hôm nay sau một phiên đã được tóm tắt có việc còn dở: bảng hiện, nút chép dán vào Claude Code ra đúng câu. Ghi mọi chỗ câu chữ khó hiểu.
- [ ] **Step 3: Ghi.** Thêm vào spec mục 6: "Kiểm chứng 5c (<ngày>): `npm test` <n> qua; phần tay: <đạt hoặc không>."
- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/specs/2026-12-03-calligram-design.md
git commit -m "docs: record the verification of the memory section and the keep-going panel"
```

---

## Self-review (đã chạy)

- **Phủ spec:** mục "Trí nhớ": phiên đang dùng, loại và đưa lại, ba nấc, số lần gọi trong ngày, lý do tạm dừng hay không có mô hình, dòng claude-mem (Task 1, 2); bảng làm tiếp: tối đa ba, phiên gần nhất đủ dài, không lùi, không hiện khi không có bản tóm tắt hay nấc khác `ai`, nút chép (Task 3, 4); carry-over 2 đến 5 của bước 4 (Task 1, 2, Review Focus). Chưa có ở 5c và có ở 5d: công tắc lời nhắc và lời nhắc trong Claude Code.
- **Quét bước:** mỗi bước nêu chữ ký, giá trị spec (3 việc, 1500 ký tự, 200 phiên, chuỗi nhắc), tên test; không có thân hàm.
- **Kiểu nhất quán:** `memoryView` và `memoryErrorKey` (Task 2) dùng trường `trusted`, `claudeMem`, `maxExcluded`, `sessions` mà Task 1 thêm; `nextSteps` (Task 3) là thứ route và Task 4 dùng; `nextStepPrompt` (Task 4) dùng `locale`.
- **Review Focus:** năm dòng, mỗi dòng có test ở task ghi kèm; việc nhận biết claude-mem hỏng có test riêng ở Task 1.
- **Tỉ lệ:** các quyết định nằm ở đầu; thân task là chữ ký và tên test.
