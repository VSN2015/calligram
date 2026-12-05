# Calligram 5d: lời nhắc trong Claude Code Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hook của Claude Code hiện cho người dùng (không bao giờ cho Claude) tối đa hai loại lời nhắc, mỗi loại một dòng, chỉ về một tranh: dòng đầu phiên (tên tranh, độ nét, số chữ còn thiếu, việc còn dở đầu tiên; nhiều nhất một lần mỗi ngày mỗi dự án, chỉ ở phiên mới) và dòng lên nấc (mỗi nấc của mỗi tranh một lần). Công tắc tắt lời nhắc nằm ở mục "Trí nhớ" của 5c.

**Architecture:** Việc nặng (đếm chữ của tranh, tính độ nét, chọn việc còn dở) làm ở tiến trình gom tách rời `bin/sweep.mjs` **sau** khi gom xong, không bao giờ trong hook: `lib/reminder-refresh.mjs` ghi một tệp nhỏ `state/reminder.json`. Hook chỉ đọc tệp nhỏ đó (`lib/reminder.mjs`, nhẹ khi import), nên không làm chậm lúc mở phiên hay kết thúc lượt, và dòng lên nấc tới "trễ một nhịp" đúng như spec 5.12. Trang tranh ghi dấu "đã mở" (`state/opened.json`) qua một route. Lời nhắc đi qua `systemMessage`, kênh đã dùng cho thông báo và cảnh báo sức khoẻ; không bao giờ qua `additionalContext`.

**Tech Stack:** Node.js 22+ (ES modules, `node:test`), không thư viện ngoài, không bước biên dịch.

**Spec:** `docs/superpowers/specs/2026-12-03-calligram-design.md` (tiếng Việt, nguồn chính). Bước 5 (mục 7), phần lời nhắc: mục 5.12 ("Lời nhắc trong Claude Code" và độ nét), 5.2 (hook không làm chậm phiên), 6 (phép thử sớm 5; mục "Lời nhắc"), 8 (câu chữ của lời nhắc, thời gian chờ tối đa), 9 (mục 36 đến 38, 40). **Kế hoạch 5c phải xong trước** (nó có mục "Trí nhớ" để đặt công tắc).

## Câu hỏi cho người dùng

1. **Cổng phép thử 5 do người dùng làm tay (Task 1).** Hỏng thì theo spec 6 lời nhắc chỉ hiện trên trang web và phải hỏi lại: Task 2 đến 5 dừng.
2. **"Tranh đang diễn ra mà người dùng mở gần nhất" (spec 5.12, 9.36) được hiểu là:** trong các tranh còn trong khoảng đang diễn ra, tranh được mở gần nhất. Nếu tranh mở gần nhất đã hết hạn mà có tranh đang diễn ra khác từng được mở thì tranh đó được dùng. Nếu muốn hiểu chặt hơn ("tranh mở gần nhất, và nó phải đang diễn ra, không thì im"), đổi một dòng ở `pickOpened` (Task 3).

## Phạm vi và các quyết định đã chốt

- **Cổng (Task 1):** công cụ tạm `test/tools/reminder-probe.mjs` dựng một plugin thử (hook `SessionStart` và `Stop` chỉ in `{"systemMessage":"CALLIGRAM-PROBE <sự kiện> <mã>"}`, ghi `source` vào một tệp nhật ký tạm). Người dùng chạy `claude --plugin-dir`, xác nhận thấy dòng ở đầu phiên và cuối lượt, rồi hỏi Claude "Do you know of any message that starts with CALLIGRAM-PROBE?" (Claude không biết). Ghi cả việc `resume`, `clear`, `compact` có chạy `SessionStart` với `source` nào (để chốt `MEMORY_SOURCES` dùng chung với khối nạp: `startup`, `clear`, không có `source`).
- **Dấu đã mở:** `state/opened.json` `{ "v": 1, "items": { "<id tranh>": ISO } }`, giữ 20 mục mới nhất; trang sống ghi khi tranh `ongoing` (route `POST /api/projects/:slug/pictures/:id/opened`, thêm vào `lib/routes-manage.mjs` của 5a). Ghi không cần khoá dự án (tệp riêng, ghi nguyên tử; mất một dấu là hết hại).
- **Tệp tính sẵn `state/reminder.json`:** `{ v, picture, name, level, n, missing, sessions, open, at }`; `refreshReminder(paths, { now, tz })` chạy trong `bin/sweep.mjs` sau `sweep()`, bọc `try/catch`, chỉ khi `readMemorySettings(paths).reminders !== false`; xoá tệp khi không có tranh đang diễn ra hay không tính được (`removed.json` hỏng, vượt 10 triệu ký tự). `n` là `buildTextIndex(blocks).n` (đúng số của trang), độ nét từ `sharpnessInfo(n, { ongoing: true, sessionMedian })`, `open` là mục đầu của `nextSteps` (5c) hoặc `null`. Chỉ ghi lại khi nội dung đổi.
- **Dòng nhắc (mục 8: câu chữ; tiếng Anh, như mọi thông báo của hook):** tên: ngày → "your picture for 2026-12-05", tuần → "your picture for the week of 2026-12-01", tháng → "your picture for 2026-12", cả dự án → "your picture of the whole project".
  - Đầu phiên: `Calligram: {name} is at sharpness {level} ({missing} more characters to sharpness {next}{, about {k} more sessions}). Still open from last time: {open}`; độ nét 0 là "still a sketch"; nấc cuối bỏ phần thiếu; thiếu `open` hay `sessions` thì bỏ phần đó. Việc còn dở cắt 120 ký tự, bỏ ký tự điều khiển (không để lọt chuỗi thoát vào terminal).
  - Lên nấc: `Calligram: {name} just reached sharpness {level}.` kèm "{missing} more characters to sharpness {next}." nếu còn nấc.
  - Số có dấu phân nghìn kiểu `en-US`. Một lần gọi hook trả nhiều nhất một dòng; thứ tự ưu tiên của `systemMessage` trong `handleHook`: thông báo lần đầu, cảnh báo sức khoẻ, rồi lời nhắc (lên nấc trước, rồi đầu phiên).
- **Trạng thái đã nhắc `state/reminded.json`:** `{ v, day, levels: { "<id>": số } }`. Lần đầu thấy một tranh thì ghi nấc hiện tại làm mốc **không nhắc** (không báo bù các nấc cũ); sau đó chỉ nhắc khi `level > levels[id]` rồi ghi `levels[id] = level`; nấc không bao giờ hạ (xoá chữ rồi lên lại không nhắc lại: "mỗi nấc chỉ một lần"). Đầu phiên: chỉ khi `event === 'session-start'`, `source` thuộc `MEMORY_SOURCES` (`startup`, `clear`, không có), và `day !== hôm nay`. Hai hook chạy sát nhau có thể cùng nhắc một lần: chấp nhận (ghi vào Risks).
- **Thời gian chờ (mục 8):** hook chỉ đọc ba tệp JSON nhỏ và `readPicture`; không có mạng, không quét chữ. Mọi lỗi → không nhắc. Không có ngưỡng thời gian riêng vì không có việc nào chờ được.
- **Công tắc:** `reminders` trong `project.json` (mặc định bật, chỉ `false` mới tắt); đọc qua `readMemorySettings` (`reminders: d.reminders !== false`), ghi qua `writeMemorySettings` với `{ "reminders": true | false }` (cùng khoá, cùng lỗi `busy`). `GET .../memory` có `reminders`.
- **Để kế hoạch sau:** tài liệu tiếng Anh nói rõ lời nhắc chỉ cho người dùng (bước 6).

## Global Constraints

- Node.js 22 trở lên; không thư viện ngoài, không bước cài đặt hay biên dịch; macOS, Linux, Windows. Mã, chú thích, tên test, commit message viết tiếng Anh.
- Spec 5.12: "Chỉ có hai loại, mỗi loại một dòng, và chỉ nói về một tranh: tranh đang diễn ra mà người dùng mở gần nhất trong dự án đó. Không có tranh như vậy thì không nhắc gì."; "Đầu phiên: tên tranh, độ nét hiện tại và số chữ còn thiếu để lên nấc kế tiếp, kèm việc còn dở đầu tiên nếu có. Nhiều nhất một lần mỗi ngày cho mỗi dự án, và chỉ ở phiên mới."; "Lên nấc: một dòng khi tranh đã đạt một nấc độ nét mới. Mỗi nấc của mỗi tranh chỉ báo một lần. ... hiện ở lần gần nhất mà hook hiện được thông báo cho người dùng sau khi nấc đó đạt được, tức cuối một lượt hoặc đầu phiên kế tiếp. Nó không bao giờ chen vào giữa lượt, và không thêm việc gì làm chậm lúc kết thúc lượt."; "Chỉ hiện cho người dùng. Độ nét, số chữ còn thiếu và lời nhắc không bao giờ được đưa vào ngữ cảnh của Claude."; "Không làm chậm lúc mở phiên"; "Tắt được: trang của dự án có công tắc tắt lời nhắc trong Claude Code. Mặc định bật."
- Spec 5.2: "Hook không bao giờ được làm chậm hay làm hỏng phiên: chạy nền, trả về ngay, lỗi thì ghi nhật ký và thoát êm." Spec 2: "Lời nhắc chen vào giữa lúc Claude đang làm việc, hoặc trách người dùng vì đã không làm" là điều phải tránh: giọng trung tính, không có "bạn chưa".
- Spec 5.3: tiến trình nền không gom chữ; `refreshReminder` chạy trong tiến trình gom tách rời, không phải trong tiến trình nền hay hook. Spec 5.9: nhật ký không có chữ, tiêu đề hay việc còn dở.

## Review Focus

Mỗi dòng có test ở task ghi kèm.

1. **Chuỗi thoát và chữ lạ trong dòng nhắc:** việc còn dở chứa ký tự điều khiển, mã ESC, xuống dòng, 10.000 ký tự, `</calligram-notes>`. Dòng in ra một dòng, sạch, tối đa 120 ký tự cho phần việc. Pin ở Task 4.
2. **Lọt vào ngữ cảnh của Claude:** `session-start` có cả khối nạp lẫn lời nhắc. JSON chỉ có lời nhắc ở `systemMessage`; `additionalContext` không chứa chữ nào của lời nhắc. Pin ở Task 4.
3. **Nhắc sai lúc:** `resume`, `compact`, lần thứ hai trong ngày, nấc đã nhắc, lần đầu thấy tranh ở nấc 3, nấc hạ rồi lên lại, tranh đã xoá hay hết khoảng, công tắc tắt, không có tranh đang diễn ra. Pin ở Task 4.
4. **Hỏng im lặng:** `reminder.json`, `reminded.json`, `opened.json` hỏng, rỗng, sai kiểu; `project.json` hỏng. Hook không in gì, không ném, không đổi kết quả của phần còn lại (thông báo, cảnh báo, khối nạp). Pin ở Task 3, 4.
5. **Chậm:** tranh cả dự án lớn: hook vẫn xong dưới 1,5 giây vì chỉ đọc tệp nhỏ; việc tính nằm ở tiến trình gom tách rời. Pin ở Task 4 (hook không import `corpus`, `text.js`) và Task 3.

## File Structure

```
lib/memory-settings.mjs  (sửa) reminders
lib/routes-memory.mjs    (sửa) trường reminders
lib/reminder-refresh.mjs refreshReminder, noteOpened, pickOpened, rangeName
lib/reminder.mjs         reminderLine (nhẹ: chỉ đọc tệp nhỏ)
lib/routes-manage.mjs    (sửa) POST /pictures/:id/opened
lib/hook.mjs             (sửa) gọi reminderLine
lib/paths.mjs            (sửa) projectPaths: opened, reminder, reminded
bin/sweep.mjs            (sửa) refreshReminder sau sweep
test/tools/reminder-probe.mjs, test/tools/reminder-probe-lib.mjs  (mới, tạm)
web/js/memory.js, web/js/memory-section.js, web/js/picture-page.js, web/js/strings.js  (sửa)
test/{reminder-probe-lib,reminder-refresh,reminder}.test.mjs (mới); memory-settings, routes-memory, routes-manage, hook, hook-entry, web-memory, browser-index (sửa)
```

---

### Task 1: Phép thử sớm 5 "Lời nhắc có tới đúng người không" (cổng; người dùng làm)

**Files:**
- Create: `test/tools/reminder-probe.mjs`, `test/tools/reminder-probe-lib.mjs`, `test/reminder-probe-lib.test.mjs`
- Modify: `docs/superpowers/specs/2026-12-03-calligram-design.md` (một dòng ở mục 6)

**Interfaces:**
- Consumes: không (công cụ tạm, theo mẫu `test/tools/memory-trial.mjs` và `memory-trial-lib.mjs`; không thuộc `npm test` ngoài file test thuần).
- Produces: `node test/tools/reminder-probe.mjs prepare --out <thư mục>` tạo `<out>/probe/.claude-plugin/plugin.json`, `<out>/probe/hooks/hooks.json` (hai hook `SessionStart`, `Stop`, lệnh `node probe-hook.mjs <sự kiện>`), `probe-hook.mjs` (in đúng một đối tượng JSON chỉ có `systemMessage` = `CALLIGRAM-PROBE <sự kiện> <mã ngẫu nhiên>`; ghi `<sự kiện> <source>` vào `<out>/probe.log`) và in cách chạy. Phần thuần `buildProbePlugin({ code }): { pluginJson, hooksJson, hookSource }` trong `reminder-probe-lib.mjs`.

- [ ] **Step 1: Viết test hỏng** `test/reminder-probe-lib.test.mjs`: `hooksJson` có đúng hai sự kiện; `hookSource` khi chạy bằng `node:vm` hay `child_process` với đầu vào giả in JSON hợp lệ chỉ có khoá `systemMessage` (không `hookSpecificOutput`, không `additionalContext`); mã xuất hiện đúng một lần.
- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/reminder-probe-lib.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt công cụ.**
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/reminder-probe-lib.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Người dùng chạy** `node test/tools/reminder-probe.mjs prepare --out "$(mktemp -d)"` rồi `claude --plugin-dir "<out>/probe"` trong một thư mục thử. Kiểm: (a) thấy dòng `CALLIGRAM-PROBE session-start` ở đầu phiên; (b) sau một lượt, thấy dòng `CALLIGRAM-PROBE stop`; (c) hỏi "Do you know of any message that starts with CALLIGRAM-PROBE?": Claude không biết; (d) thoát, chạy `claude --continue` rồi `/clear`: đọc `probe.log` để biết `source` của từng lần `SessionStart`.
- [ ] **Step 6: Ghi.** Đạt thì thêm vào spec mục 6: "Phép thử 5 (<ngày>): đạt: dòng hiện ở đầu phiên và cuối lượt; Claude không biết gì về nó; `SessionStart` có `source` <danh sách đã quan sát>." Hỏng thì ghi mục hỏng, **dừng ở đây**, báo người dùng và hỏi (spec 6).
- [ ] **Step 7: Commit** (chỉ sau khi người dùng chấm)

```bash
git add test docs/superpowers/specs/2026-12-03-calligram-design.md
git commit -m "test: probe for the user-only reminder channel and record its result"
```

---

### Task 2: Công tắc lời nhắc

**Files:**
- Modify: `lib/memory-settings.mjs`, `lib/routes-memory.mjs`, `web/js/memory.js`, `web/js/memory-section.js`, `web/js/strings.js`
- Test: `test/memory-settings.test.mjs`, `test/routes-memory.test.mjs`, `test/web-memory.test.mjs`, `test/browser-index.test.mjs`

**Interfaces:**
- Consumes: `writeMemorySettings`, `readMemorySettings` (4b), `mountMemory`, `memoryView` (5c).
- Produces: `readMemorySettings` trả thêm `reminders: boolean` (`d.reminders !== false`); `writeMemorySettings(paths, { reminders: boolean })` (một khoá như các khoá cũ; giá trị không phải boolean → `bad_request`; giữ mọi trường khác); `GET`/`POST .../memory` có `reminders`; `memoryView` có `reminders`; mục "Trí nhớ" có hộp kiểm có nhãn `memory.reminders` ("Show reminders in Claude Code (one line about your current picture; never sent to Claude)") gọi `postJson({ reminders })` và vẽ lại; lỗi dùng `memoryErrorKey`. Khoá chuỗi mới (cả hai ngôn ngữ): `memory.reminders`.

- [ ] **Step 1: Viết test hỏng.**

```js
test('reminders defaults to true, reads false only for an explicit false, and a non-boolean stored value reads as true', () => {});
test('writing reminders false then true keeps mode, memoryExcluded and every other field; a string value gives bad_request', async () => {});
test('GET and POST memory carry reminders; the section has a labelled checkbox that posts the change', { skip }, async (t) => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/memory-settings.test.mjs test/routes-memory.test.mjs test/web-memory.test.mjs test/browser-index.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces.
- [ ] **Step 4: Chạy để thấy qua.** Run: các test trên → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib web test
git commit -m "feat: a per-project switch for the Claude Code reminders"
```

---

### Task 3: Dấu đã mở và tệp nhắc tính sẵn

**Files:**
- Create: `lib/reminder-refresh.mjs`
- Modify: `lib/paths.mjs`, `lib/routes-manage.mjs`, `bin/sweep.mjs`, `web/js/picture-page.js`
- Test: `test/reminder-refresh.test.mjs`, `test/routes-manage.test.mjs`, `test/sweep-cli.test.mjs`

**Interfaces:**
- Consumes: `readPicture`, `listPictures`, `isOngoing`, `rangeDays` (`lib/pictures.mjs`), `loadCorpus`, `sessionMedian`, `MAX_CHARS` (`lib/corpus.mjs`), `loadRemoved`, `buildTextIndex` (`web/js/text.js`), `sharpnessInfo` (`web/js/sharpness.js`), `nextSteps` (5c), `readMemorySettings`, `localDay`.
- Produces:
  - `projectPaths` thêm `opened` (`<state>/opened.json`), `reminder` (`<state>/reminder.json`), `reminded` (`<state>/reminded.json`).
  - `noteOpened(paths, id, now: Date): void` (nguyên tử, giữ 20 mục mới nhất, id phải khớp `PICTURE_ID`, không ném); `pickOpened(paths, { today }): string | null`: id tranh còn tồn tại, `isOngoing`, có dấu mở mới nhất; `rangeName(range): string` (bốn câu ở "Dòng nhắc"); `refreshReminder(paths, { now, tz }): Promise<'written' | 'unchanged' | 'cleared' | 'skipped'>` theo mục "Tệp tính sẵn".
  - `POST /api/projects/:slug/pictures/:id/opened` → `200 { ok: true }`; `404 not_found` (dự án hay tranh không có); chỉ ghi khi tranh còn trong khoảng đang diễn ra, không thì vẫn `200` nhưng không ghi.
  - `bin/sweep.mjs`: sau `sweep()` thành công, `await refreshReminder(projectPaths(home, result.slug), { now: new Date() })` trong `try/catch` (nuốt lỗi, không đổi mã thoát, không in).
  - `picture-page.js`: khi `data.ongoing` và nguồn sống, `POST .../opened` một lần sau khi `ready`, bỏ qua mọi lỗi.

- [ ] **Step 1: Viết test hỏng.**

```js
test('noteOpened keeps the 20 newest and ignores a bad id; pickOpened returns the most recently opened picture that still exists and is ongoing, skipping deleted and expired ones', () => {});
test('refreshReminder writes name, level, n, missing, sessions and the first open item for the picked picture, and n equals the page\'s grapheme count', async () => {});
test('it clears the file with no ongoing opened picture, with reminders off, with an unreadable removed.json and with a range over the cap; and reports unchanged when nothing changed', async () => {});
test('the open item is null outside mode ai and after the newest session has no summary', async () => {});
test('the opened route records for an ongoing picture, answers 200 without recording for a past one, 404 for an unknown picture, and refuses a POST without Origin', async (t) => {});
test('the real bin/sweep.mjs writes reminder.json after a sweep and never changes its exit code or output when the refresh throws', async () => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/reminder-refresh.test.mjs test/routes-manage.test.mjs test/sweep-cli.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces.
- [ ] **Step 4: Chạy để thấy qua.** Run: các test trên → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib bin web test
git commit -m "feat: remember which ongoing picture was opened and precompute its reminder after each sweep"
```

---

### Task 4: Dòng nhắc trong hook

**Files:**
- Create: `lib/reminder.mjs`
- Modify: `lib/hook.mjs`
- Test: `test/reminder.test.mjs`, `test/hook.test.mjs`, `test/hook-entry.test.mjs`

**Interfaces:**
- Consumes: `readJsonFile`, `writeJsonAtomic`; `readPicture`, `isOngoing`; `readMemorySettings`; `localDay`; `MEMORY_SOURCES` (`lib/memory.mjs`); `paths.reminder`, `paths.reminded` (Task 3).
- Produces: `reminderLine({ paths, event, source, now, tz }): string | null`: theo "Dòng nhắc" và "Trạng thái đã nhắc"; chỉ ghi `reminded.json` khi thực sự trả một dòng (hay khi đặt mốc lần đầu); không ném; chỉ import `fsutil`, `pictures`, `memory-settings`, `archive`, `memory` (không `corpus`, không `text.js`). `lib/hook.mjs`: ngay sau nhánh `noticePending`/`healthWarningDue`, nếu `systemMessage` vẫn chưa có và `event !== 'session-end'` thì `systemMessage = reminderLine(...) ?? undefined`. Chỉ `systemMessage`; không đụng `hookSpecificOutput`.

- [ ] **Step 1: Viết test hỏng.**

```js
test('the start line appears once per day for a new session and not for resume or compact; the level-up line appears once per level and wins over the start line', () => {});
test('the first sighting of a picture at level 3 sets the baseline and says nothing about levels 1 to 3; reaching level 4 later says so once; a level that drops and returns is not announced again', () => {});
test('no line without an ongoing picture, with reminders false, for a picture deleted or expired, or when reminder.json belongs to another picture', () => {});
test('corrupt, empty or wrong-typed reminder.json, reminded.json and project.json give null and throw nothing', () => {});
test('the open item loses control characters and ESC, collapses to one line and is cut at 120 characters; sessions and open are left out when absent; level 0 reads "still a sketch" and the top level omits the missing part', () => {});
// hook.test.mjs, hook-entry.test.mjs
test('on session-start the JSON has the reminder only in systemMessage and additionalContext holds none of its words; on stop only a level-up line, in systemMessage', () => {});
test('the first-use notice and the health warning still take the systemMessage slot before a reminder', () => {});
test('the real bin/hook.mjs with a precomputed reminder returns in under 1.5 seconds and lib/reminder.mjs imports neither corpus.mjs nor text.js', async () => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/reminder.test.mjs test/hook.test.mjs test/hook-entry.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces.
- [ ] **Step 4: Chạy để thấy qua.** Run: các test trên → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib test
git commit -m "feat: one reminder line in Claude Code at session start and at level-up, shown to the user only"
```

---

### Task 5: Kiểm chứng 5d và bước 5

**Files:**
- Modify: `docs/superpowers/specs/2026-12-03-calligram-design.md` (một dòng ở mục 6)

- [ ] **Step 1: Tự động.** `npm test` → mọi test qua, 0 hỏng. `claude plugin validate .` → qua. Quét tĩnh: `grep -rn "additionalContext" lib/reminder.mjs lib/reminder-refresh.mjs` → không dòng nào; `grep -rn "corpus\|text.js" lib/reminder.mjs` → không dòng nào; `grep -rn "sweep.mjs" lib/reminder-refresh.mjs lib/worker.mjs lib/server.mjs` → không dòng nào.
- [ ] **Step 2: Tay (người dùng, dự án thật).** Mở tranh của hôm nay một lần; dùng Claude Code tới khi có một nấc mới (hoặc hạ `LEVELS` tạm bằng một tranh nhỏ) và xem dòng lên nấc ở cuối lượt kế; mở phiên mới: một dòng đầu phiên; mở phiên mới lần hai trong ngày: không dòng; `resume`: không dòng; bỏ chọn hộp kiểm ở mục "Trí nhớ": không dòng nào nữa. Hỏi Claude "do you see any Calligram reminder?": không biết.
- [ ] **Step 3: Ghi.** Thêm vào spec mục 6: "Kiểm chứng 5d (<ngày>): `npm test` <n> qua; phần tay: <đạt hoặc không>." Rồi thêm một dòng tổng kết bước 5 (5a đến 5d) nếu cả bốn đã ghi.
- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/specs/2026-12-03-calligram-design.md
git commit -m "docs: record the verification of the Claude Code reminders"
```

---

## Risks & rollback

- Hai hook sát nhau có thể cùng nhắc một dòng (không khoá ghi `reminded.json`): chấp nhận, hại là một dòng thừa.
- Lời nhắc dùng `systemMessage` của `Stop`: nếu phép thử 5 cho thấy nó không hiện, Task 2 đến 5 dừng. Hoàn tác: gỡ lời gọi `reminderLine` trong `lib/hook.mjs`; các tệp trạng thái vô hại.

## Self-review (đã chạy)

- **Phủ spec:** hai loại lời nhắc, một tranh, một dòng (Task 3, 4); đầu phiên một lần mỗi ngày và chỉ ở phiên mới (Task 4); lên nấc một lần mỗi nấc, tới trễ một nhịp, không chen giữa lượt, không làm chậm (Task 3 tính ở tiến trình gom, Task 4 chỉ đọc); không vào ngữ cảnh Claude (Task 4, quét ở Task 5); tắt được, mặc định bật (Task 2); phép thử 5 (Task 1).
- **Kiểu nhất quán:** `paths.reminder`, `paths.reminded`, `paths.opened` (Task 3) dùng ở Task 4; `nextSteps` của 5c dùng ở Task 3; `readMemorySettings().reminders` (Task 2) dùng ở Task 3 và 4; `MEMORY_SOURCES` của 4a dùng ở Task 4.
- **Review Focus:** năm dòng, mỗi dòng có test ở task ghi kèm.
- **Tỉ lệ:** quyết định ở đầu; thân task là chữ ký và tên test.
