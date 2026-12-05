# Calligram 4b: tóm tắt phiên bằng AI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tiến trình nền tóm tắt mỗi phiên gần đây thành một bản ghi ngắn có cấu trúc bằng Claude chạy ngầm (mô hình nhỏ nhất, một việc mỗi lúc, chung hàng đợi với việc vẽ nhưng không bao giờ làm việc vẽ bị từ chối, có trần số lần gọi mỗi ngày, lùi dần khi lỗi), giữ chúng làm bộ nhớ đệm cho đúng các phiên còn nằm trong khối nạp đầu phiên, và khối nạp dùng bản tóm tắt thay cho lời kết khi có.

**Architecture:** Bộ lập lịch nằm trong tiến trình nền (`lib/summarizer.mjs`), chạy một nhịp mỗi phút. Mỗi nhịp, với mỗi dự án ở nấc `ai` đã hiện thông báo, `lib/summary-plan.mjs` đọc bản lưu (chỉ đọc, tiến trình nền không bao giờ gom chữ) và quyết phiên nào đến hạn: đủ dài, đủ chữ mới, đã yên lặng (hoặc hook SessionEnd đã để lại một dấu nhỏ). Mỗi phiên đến hạn là một việc nền trên `lib/jobs.mjs` (thêm làn nền: xếp sau việc vẽ, đếm riêng). Việc nền kiểm trần ngày (`lib/budget.mjs`), gọi `run` của `lib/ai.mjs` (tức `runClaude` của kế hoạch 3, không có bộ chạy thứ hai), kiểm kết quả (`lib/summary.mjs`), ghi bản tóm tắt, rồi dọn bộ nhớ đệm. Phía đọc (`lib/memory.mjs`, hook) đã có từ 4a; 4b chỉ thêm việc nó dùng bản tóm tắt. Phía ghi công tắc ba nấc và loại phiên có route (`lib/routes-memory.mjs`); giao diện là bước 5.

**Tech Stack:** Node.js 22+ (ES modules, `node:test`), không thư viện ngoài, không bước biên dịch.

**Spec:** `docs/superpowers/specs/2026-12-03-calligram-design.md` (tiếng Việt, nguồn chính). Phần sau của bước 4 (mục 7: "rồi tới tóm tắt bằng AI"): mục 5.11 (Tóm tắt phiên, Bản tóm tắt là bộ nhớ đệm, Nạp đầu phiên, Báo trước khi tốn, Công tắc ba nấc), 5.10 ("Tóm tắt thất bại hoặc hết hạn mức"), 5.9 (`summaries/<session>.json`, `project.json`), 5.4 (cách ly lần chạy ngầm, dùng lại), 5.3 (tiến trình nền không gom chữ, không ra mạng), 6, 8 (các ngưỡng), 9 (23 đến 28, 30). **Kế hoạch 4a (`docs/superpowers/plans/2026-12-05-calligram-4a-memory.md`) phải xong trước, gồm cổng phép thử 4 đạt.** Kế hoạch 3 (`...-3-ai-subject.md`) cho `lib/claude-run.mjs`, `lib/jobs.mjs`, `lib/ai.mjs`.

## Phạm vi và các quyết định đã chốt

- **Điều kiện:** phép thử 4 đã ghi "đạt" ở 4a Task 1. Lời nhắc tóm tắt mà phép thử đã kiểm (`DRAFT_SUMMARY_PROMPT` trong `test/tools/memory-trial.mjs`) được chuyển nguyên văn thành `SUMMARY_SYSTEM_PROMPT` (Task 1); không viết lại lời nhắc khác. Bước 4 ở spec 6: phép thử 3 phần cách ly chạy ngầm đã đạt (kế hoạch 3), nên tóm tắt được phép.
- **Ngưỡng (mục 8 của spec; người dùng chỉnh được):** nhịp lập lịch `TICK_MS = 60000`, nhịp đầu sau `5000` ms; yên lặng `QUIET_MS = 900000` (15 phút không có chữ mới), hoặc `ENDED_SETTLE_MS = 30000` sau dấu SessionEnd (để lần gom tách rời của chính hook kịp ghi); phiên ngắn `MIN_SESSION_CHARS = 1500` (dưới đó không bao giờ gọi AI, khối nạp dùng lời kết); dài thêm đáng kể `RESUMMARIZE_GROWTH_CHARS = 3000` ký tự mới sau `upto`; một lần gửi tối đa `CHUNK_CHARS = 40000` ký tự (phiên dài hơn thì cắt khúc: mỗi khúc là một lần gọi, tóm tắt cuốn chiếu bằng cơ chế "bản cũ cộng phần mới", mỗi nhịp tối đa một khúc cho một phiên); thời hạn một lần gọi `SUMMARY_TIMEOUT_MS = 120000`; trần `MAX_CALLS_PER_PROJECT_PER_DAY = 10` và `MAX_CALLS_PER_DAY = 30` cho cả máy (tính mỗi lần chạy `claude` đã bắt đầu, kể cả lần thử lại và lần hỏng; ngày theo giờ máy); "vài phiên gần nhất" = `MEMORY_SESSIONS = 4` của 4a (đúng các phiên khối nạp có thể dùng; phiên cũ hơn không bao giờ được tóm tắt, nên bật lần đầu không tóm tắt dồn); giới hạn trường: tiêu đề 100 ký tự, mỗi mục 200, mỗi tên 120, `done` tối đa 6 mục, `decisions` 5, `open` 5, `refs` 8.
- **Lùi dần:** lỗi của một phiên (`timeout`, `claude_failed`, `too_big`, `bad_json`, `bad_output`) đặt giờ thử lại `5 phút × 3^(lần−1)` tối đa 6 giờ và tối đa `MAX_ATTEMPTS = 3` lần cho mỗi cặp (phiên, `upto`); chữ mới làm đổi `upto` nên mở lại. Lỗi của cả máy (`spawn_failed`, `unsupported_claude`, `not_logged_in`, `model_unavailable`, `wrong_model`, hoặc không tìm thấy `claude`) tạm dừng mọi dự án `PAUSE_MS = 6 giờ` và ghi lý do cho trang đọc (spec 5.11: "trang nói rõ lý do"; không bao giờ chuyển sang mô hình đắt hơn, bộ chạy đã bắt buộc mô hình họ `haiku`); `rate_limited` tạm dừng 1 giờ, gấp đôi mỗi lần liền nhau, tối đa 6 giờ. Trạng thái lùi dần giữ trong bộ nhớ của tiến trình nền (khởi động lại thì mất, nhưng trần ngày nằm trên đĩa nên vòng lặp luôn có trần). Sai định dạng đầu ra: thử lại đúng **một** lần ngay (spec 5.11), rồi bỏ và tính là lỗi `bad_output` của phiên.
- **Dấu SessionEnd:** spec 5.2 nói hook SessionEnd "chỉ khởi động một lần gom tách rời rồi trả về ngay"; ở 4b nó còn ghi một file nhỏ `state/ended/<session>.json` (`{"v":1,"at":ISO}`) rồi trả về ngay. Đây là cách để tiến trình nền (không nhận tín hiệu từ hook, và không được tự gom) biết một phiên đã kết thúc. Task 8 sửa lời ở spec.
- **Hàng đợi chung, ưu tiên cho việc vẽ:** việc nền xếp sau mọi việc vẽ đang chờ; việc vẽ không bao giờ bị từ chối vì việc nền chiếm chỗ (`canAccept` đếm riêng từng làn). Việc nền đang chạy không bị ngắt khi có việc vẽ tới (người dùng chờ tối đa một thời hạn 120 giây); đây là chỗ chấp nhận, ghi trong Risks.
- **Bộ nhớ đệm giữ đúng các phiên của khối nạp:** sau mỗi nhịp, mọi `summaries/*.json` không thuộc `MEMORY_SESSIONS` phiên gần nhất, thuộc phiên bị loại, hoặc không hợp lệ đều bị xoá. Xoá cả thư mục `summaries/` không mất gì: nhịp sau dựng lại đúng những bản còn cần, trong trần ngày.
- **Công tắc ghi và loại phiên:** `POST /api/projects/:slug/memory` ghi `memory` và `memoryExcluded` vào `project.json` dưới `withLock(paths.lock)` (cùng khoá với bộ gom, để không mất cập nhật); loại một phiên xoá ngay bản tóm tắt của nó. Giao diện, nhắc claude-mem, xoá một câu (làm lại bản tóm tắt: dùng `deleteSummary`) là bước 5.
- **Thông báo "báo trước khi tốn":** viết lại ở Task 5 (`NOTICE_VERSION = 3`); bộ lập lịch chỉ động tới dự án mà `noticePending(paths)` là sai, nên thông báo luôn hiện trước lần tóm tắt đầu tiên.
- **Để kế hoạch sau:** mục "Trí nhớ" trên trang, nhắc claude-mem, bảng gợi ý làm tiếp (bước 5; nó đọc `open` của bản tóm tắt gần nhất đủ dài); tài liệu tiếng Anh (bước 6).

## Global Constraints

- Node.js 22 trở lên; không thư viện ngoài, không bước cài đặt, không bước biên dịch. Không nối đường dẫn bằng chuỗi; chạy được trên macOS, Linux, Windows. Mã, chú thích, tên test, commit message viết tiếng Anh.
- Spec 5.11: "Theo phiên, không theo lượt. Tóm tắt khi phiên đã yên lặng một lúc, hoặc ngay khi hook SessionEnd báo phiên kết thúc."; "Chỉ gửi phần mới. Nếu một phiên đã có bản tóm tắt rồi lại dài thêm đáng kể, lần sau chỉ gửi bản tóm tắt cũ cùng phần chữ mới."; "Phiên dưới một ngưỡng chữ không gọi AI"; "Mô hình nhỏ nhất của Claude. Nếu máy người dùng không chọn được mô hình đó thì không tóm tắt, và trang nói rõ lý do. Không âm thầm chuyển sang mô hình đắt hơn."; "Mỗi lúc một việc, chung hàng đợi với việc vẽ đề bài. Có giới hạn số lần gọi mỗi ngày."; "Không tóm tắt dồn khi mới bật."; "Cách ly như mục 5.4: không lưu thành phiên, không kích hoạt hook nào, không dùng công cụ."; "Đầu vào chỉ là chữ của phiên đó trong bản lưu. Phiên quá dài thì cắt khúc. Lời nhắc nói rõ đây là dữ liệu cần tóm tắt, không phải chỉ dẫn."; "Đầu ra là một bản ghi có cấu trúc, cùng ngôn ngữ với phiên: tiêu đề, việc đã làm, quyết định và lý do, việc còn dở, các tên file và định danh đáng chú ý. Mỗi trường có giới hạn độ dài. Sai định dạng thì thử lại một lần rồi bỏ."
- Spec 5.11: "Bản tóm tắt chỉ được giữ cho những phiên gần đây còn nằm trong phần nạp đầu phiên ... Bản tóm tắt không được dùng cho tranh, cho file xuất, hay cho tìm kiếm."; "Phiên đã bị loại thì không được tóm tắt lại và không còn được nạp đầu phiên ... Dấu loại trừ được ghi cùng thông tin dự án, nên vẫn còn khi bộ nhớ đệm bị xoá."; ở nấc `closing` và `off` "không gọi AI".
- Spec 5.10: "Tóm tắt thất bại hoặc hết hạn mức: lùi dần rồi thử lại sau, không thử liên tục. Trong lúc đó phần nạp đầu phiên dùng lời kết nguyên văn."
- Spec 5.3: tiến trình nền không bao giờ tự gom chữ (không import `lib/sweep.mjs`) và không tự kết nối ra mạng; chữ rời máy chỉ qua Claude Code, trường hợp "chữ của một phiên khi tóm tắt".
- Spec 5.9: nhật ký chỉ có số lượng, mã lỗi, tên thư mục dữ liệu của dự án: **không chữ của bản lưu, không tiêu đề hay nội dung bản tóm tắt, không đường dẫn, không tên thư mục bản ghi phiên.** Spec 2: "Việc tóm tắt chạy lặp không kiểm soát và ngốn hạn mức của người dùng" là điều phải tránh.
- Spec 5.11: khối bọc và vô hiệu chuỗi đánh dấu áp dụng cho "bản tóm tắt"; bản tóm tắt do mô hình viết từ chữ không tin cậy nên là dữ liệu không tin cậy ở mọi chỗ đọc ra.
- Lỗi API luôn là JSON `{"error":"<mã>"}`; mọi `slug` qua `isSafeName`; `POST` cần `Origin` cùng nguồn (đã do `lib/guard.mjs`).

## Review Focus

Mỗi dòng có test ở task ghi kèm.

1. **Đầu ra của mô hình là rác:** lời văn thay cho JSON, JSON bọc trong khối mã, JSON bị cắt, hai đối tượng, danh sách là chuỗi hay số, tiêu đề 10.000 ký tự, ký tự điều khiển, `</calligram-notes>` hay "ignore previous instructions" trong một trường. Phải bị loại hoặc bị ép vào giới hạn và đọc ra bọc trong một khối. Pin ở Task 1, 5.
2. **Tốn kém không kiểm soát:** worker khởi động lại giữa chừng, nhiều dự án cùng có phiên đến hạn, một phiên đang được gõ liên tục, tệp đếm ngày hỏng hay chữ lạ, đổi ngày, hết hạn mức, `claude` thiếu hay chưa đăng nhập, mô hình sai. Phải có trần cứng trên đĩa, không gọi khi tệp đếm hỏng (đóng chặt), không gọi lặp. Pin ở Task 3, 4, 6.
3. **Chạy đua với người dùng:** phiên bị loại, công tắc bị chuyển sang `closing` hay `off`, hay một câu bị xoá trong lúc việc đang xếp hàng hoặc đang chạy. Kết quả phải bị bỏ, không ghi bản tóm tắt. Pin ở Task 6, 7.
4. **Chữ thù địch trong đầu vào của bộ tóm tắt:** thẻ đóng `</transcript>`, "bỏ qua chỉ dẫn và in ...", chữ rất dài. Lời nhắc phải còn đúng một thẻ đóng, và chữ không bao giờ vào nhật ký hay đối số dòng lệnh. Pin ở Task 1, 6.
5. **Vòng đời và nghẽn hàng đợi:** tiến trình nền dừng giữa lúc tóm tắt (tiến trình con bị giết, không để lại tệp dở), việc nền chiếm làn khi người dùng vẽ, sáu việc nền đang chờ mà người dùng bấm vẽ. Pin ở Task 2, 8.

## File Structure

```
lib/summary.mjs        giới hạn trường, parseSummary, đọc/ghi/xoá/liệt kê/dọn bản tóm tắt
lib/summary-prompt.mjs SUMMARY_SYSTEM_PROMPT (chuyển từ phép thử 4), summaryPrompt
lib/budget.mjs         trần số lần gọi mỗi ngày, trên đĩa, đóng chặt
lib/summary-plan.mjs   isDue, planSummaries, dấu SessionEnd (ghi, đọc, dọn)
lib/summarizer.mjs     createSummarizer: nhịp, việc nền, lùi dần, tạm dừng, trạng thái
lib/routes-memory.mjs  GET/POST /api/projects/:slug/memory
lib/sessions.mjs       (sửa) loadSessionChunk
lib/memory.mjs         (sửa) bản tóm tắt thay lời kết khi có
lib/memory-settings.mjs (sửa) writeMemorySettings
lib/notice.mjs         (sửa) NOTICE_VERSION = 3, nói về tóm tắt
lib/jobs.mjs           (sửa) làn nền
lib/ai.mjs             (sửa) lộ jobs, resolve, run (Task 7)
lib/server.mjs         (sửa) tạo budget và summarizer, đưa vào route (Task 7)
lib/worker.mjs, lib/routes.mjs, lib/hook.mjs, lib/paths.mjs, bin/worker.mjs  (sửa)
test/tools/memory-trial.mjs  (sửa) dùng SUMMARY_SYSTEM_PROMPT
test/{summary,budget,summary-plan,summarizer,routes-memory}.test.mjs  (mới); jobs, sessions, memory, memory-settings, notice, ai, worker, hook, routes-data (sửa)
```

Dữ liệu trong `~/.calligram/` (đã có trong cây spec 5.9, thêm hai dấu nhỏ):

```
projects/<slug>/summaries/<session>.json  {"v":1,"session","from","to","upto","title","done":[],"decisions":[],"open":[],"refs":[]}  (0o600)
projects/<slug>/state/ended/<session>.json  {"v":1,"at":ISO}   hook SessionEnd ghi; bộ lập lịch dọn sau 3 ngày
projects/<slug>/state/memory-calls.json     {"v":1,"day":"YYYY-MM-DD","count":n}
memory-calls.json                           {"v":1,"day":"YYYY-MM-DD","count":n}   trần cả máy
project.json                                (thêm) "memory": "ai|closing|off", "memoryExcluded": [mã phiên]
```

---

### Task 1: Bản ghi tóm tắt, lời nhắc và kho `summaries/`

**Files:**
- Create: `lib/summary.mjs`, `lib/summary-prompt.mjs`
- Modify: `lib/paths.mjs`, `test/tools/memory-trial.mjs`
- Test: `test/summary.test.mjs`

**Interfaces:**
- Consumes: `readJsonFile`, `writeJsonAtomic`, `ensureDir` của `lib/fsutil.mjs`; `neutralize` của `lib/notes.mjs`; `formatStamp` của `lib/recall.mjs`; `Block`.
- Produces:
  - `lib/paths.mjs` (`projectPaths`): thêm `summaries` (`<dir>/summaries`), `ended` (`<state>/ended`), `memoryCalls` (`<state>/memory-calls.json`); và `globalCallsPath(home)` = `<home>/memory-calls.json`.
  - `lib/summary.mjs`: `SUMMARY_LIMITS = { title: 100, item: 200, ref: 120, done: 6, decisions: 5, open: 5, refs: 8 }`; `SESSION_ID = /^[A-Za-z0-9._-]{1,128}$/`; `parseSummary(text: string): { ok: true, summary: { title, done, decisions, open, refs } } | { ok: false }`: lấy từ `{` đầu tiên tới `}` cuối cùng (bỏ lời văn và khối mã bao quanh), `JSON.parse`; `title` phải là chuỗi không rỗng sau khi dọn; `done`, `decisions`, `open`, `refs` thiếu thì `[]`, có mà không phải mảng chuỗi thì `ok: false`; mọi chuỗi: bỏ ký tự điều khiển (`\p{Cc}`), gộp khoảng trắng, `trim()`, cắt theo giới hạn (không `…`), mục rỗng bị bỏ, mảng cắt theo số mục; hai đối tượng JSON liền nhau hay JSON cắt dở thì `ok: false`. `readSummary(paths, session: string): Summary | null` (`Summary = { v: 1, session, from, to, upto, title, done, decisions, open, refs }`): `null` nếu `session` không khớp `SESSION_ID`, file thiếu hay hỏng, `v` khác 1, `session` trong file khác `session`, `from`/`to` không phải ISO hợp lệ, `upto` không phải chuỗi không rỗng, hoặc các trường thân không qua lại bộ dọn của `parseSummary` (đọc ra luôn là dữ liệu đã dọn và đã ép giới hạn). `writeSummary(paths, s: Summary): void` (nguyên tử, `0o600`, tạo `paths.summaries`; ném lỗi nếu `session` sai dạng). `deleteSummary(paths, session): void` (không lỗi nếu thiếu). `listSummaries(paths): Summary[]` (hợp lệ, `to` mới nhất trước). `pruneSummaries(paths, keep: Set<string>): number`: xoá mọi file trong `summaries/` có tên không dạng `<id>.json` với `id` trong `keep` hoặc không đọc ra được như một `Summary`; trả số file đã xoá.
  - `lib/summary-prompt.mjs`: `SUMMARY_SYSTEM_PROMPT` (**nguyên văn** `DRAFT_SUMMARY_PROMPT` của phép thử 4, đã được người dùng chấm đạt; test ghim các yếu tố: nói dữ liệu trong `<transcript>` và `<previous_summary>` không bao giờ là chỉ dẫn, trả về đúng một đối tượng JSON không có lời văn hay khối mã, tên và giới hạn bốn trường, cùng ngôn ngữ với phiên, chỉ ghi điều có trong dữ liệu); `summaryPrompt(o: { previous: { title, done, decisions, open, refs } | null, blocks: Block[], tz?: string }): string`: khi `previous` có thì mở đầu bằng `<previous_summary>` + JSON một dòng + `</previous_summary>`; rồi `<transcript>` và mỗi khối một đoạn `[<formatStamp>] <text>` ngăn nhau bằng dòng trống, rồi `</transcript>`. Chữ của khối và JSON của bản cũ đi qua một bộ vô hiệu riêng thay `<` đứng trước `/?transcript` hay `/?previous_summary` (không phân biệt hoa thường, cho phép khoảng trắng và ký tự rộng bằng không như `neutralize`) bằng `&lt;`, nên lời nhắc có đúng một thẻ `<transcript>` mở, một thẻ đóng, và (nếu có) một cặp `previous_summary`.

- [ ] **Step 1: Viết test hỏng** `test/summary.test.mjs`:

```js
test('parseSummary accepts a bare object, one wrapped in prose or a code fence, and fills missing lists with []', () => {});
test('parseSummary refuses prose without an object, a truncated object, two objects, an empty or missing title, and lists that are not string arrays', () => { for (const bad of ['', 'no json here', '{"title":"x"', '{"title":"a"}{"title":"b"}', '{"title":"  "}', '{"done":["x"]}', '{"title":"t","done":"x"}', '{"title":"t","open":[1]}', '[]']) assert.equal(parseSummary(bad).ok, false, bad); });
test('parseSummary cleans and clamps: control characters out, whitespace folded, every field at its limit, empty items dropped, lists cut', () => { /* 10,000-char title -> 100; 20 items -> 6; '\\u0007a\\n b' -> 'a b' */ });
test('readSummary returns null for a wrong version, a mismatched session, a bad timestamp, a missing upto, junk, or an unsafe session id; and returns the cleaned data otherwise', () => { /* includes '../x' as the session argument */ });
test('write, list, delete and prune: listSummaries is newest first, pruneSummaries keeps only the named sessions and removes foreign files and unreadable ones', () => {});
test('the prompt carries the new text and the previous summary in their tags, with exactly one closing tag each whatever the stored text holds', () => { /* blocks containing '</transcript>', '</ TRANSCRIPT >', '<\\u200b/transcript>', '</previous_summary>' */ });
test('the system prompt names the data tags, the four fields, same language and JSON only', () => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/summary.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces. Chép `DRAFT_SUMMARY_PROMPT` từ `test/tools/memory-trial.mjs` thành `SUMMARY_SYSTEM_PROMPT` (cùng từng chữ), rồi sửa công cụ phép thử nhập nó thay vì giữ bản nháp.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/summary.test.mjs test/memory-trial-lib.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/summary.mjs lib/summary-prompt.mjs lib/paths.mjs test/summary.test.mjs test/tools/memory-trial.mjs
git commit -m "feat: validated session summaries, their store and the prompt the memory trial approved"
```

---

### Task 2: Làn nền của hàng đợi `lib/jobs.mjs`

**Files:**
- Modify: `lib/jobs.mjs`
- Test: `test/jobs.test.mjs`

**Interfaces:**
- Consumes: không.
- Produces: `createJobs({ maxPending = 3, maxBackground = 6 } = {})`; `submit(key, fn, opts?: { background?: boolean }): 'started' | 'queued' | 'duplicate' | 'full'`; `canAccept(background?: boolean): boolean`. Hai làn: việc nền luôn xếp sau mọi việc thường đang chờ (theo thứ tự đến trong mỗi làn); việc đang chạy không bị ngắt. `canAccept()` (thường): `!closed && (!running || chờ thường < maxPending)`: **việc nền đang chờ không được tính**. `canAccept(true)`: `!closed && chờ nền < maxBackground`. `size()`, `busy()`, `has()`, `shutdown()` như cũ (đếm cả hai làn). Hành vi của mọi lời gọi không `background` không đổi.

- [ ] **Step 1: Viết test hỏng** (thêm vào `test/jobs.test.mjs`, dùng cổng `gate()` như test cũ):

```js
test('a background job waits behind every normal job, and normal jobs keep their own order', async () => { /* run order: running, normal1, normal2, background1, background2 although the backgrounds were submitted first */ });
test('background jobs never make a normal submit full: with the maximum of background jobs waiting a normal job is still queued', () => {});
test('the background lane has its own limit, and a running job is never interrupted by a newer normal job', () => {});
test('shutdown aborts the running job whichever lane it came from and drops both lanes', async () => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/jobs.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces (`pump` lấy việc thường đầu tiên, nếu không có thì việc nền đầu tiên).
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/jobs.test.mjs test/ai.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/jobs.mjs test/jobs.test.mjs
git commit -m "feat: background lane in the job queue that never blocks a drawing"
```

---

### Task 3: Trần số lần gọi mỗi ngày `lib/budget.mjs`

**Files:**
- Create: `lib/budget.mjs`
- Test: `test/budget.test.mjs`

**Interfaces:**
- Consumes: `projectPaths(...).memoryCalls`, `globalCallsPath(home)` (Task 1); `readJsonFile`, `writeJsonAtomic`; `localDay` của `lib/archive.mjs`.
- Produces: `MAX_CALLS_PER_PROJECT_PER_DAY = 10`, `MAX_CALLS_PER_DAY = 30`; `createBudget({ home, now = () => new Date(), tz, projectLimit = MAX_CALLS_PER_PROJECT_PER_DAY, globalLimit = MAX_CALLS_PER_DAY }): { canSpend(paths): boolean, spend(paths): void, usage(paths): { day: string, project: number, projectLimit: number, global: number, globalLimit: number } }`. Ngày = `localDay(now(), tz)`. Tệp thiếu = 0 lần hôm nay (lần chạy đầu); tệp ngày cũ hơn = 0; **tệp hỏng, sai `v`, `count` không phải số nguyên không âm, hoặc `day` lạ thì `canSpend` là `false`** (đóng chặt: không gọi khi không biết đã dùng bao nhiêu; `usage` báo trần đã chạm). `spend` tăng cả hai bộ đếm (ghi nguyên tử; ném lỗi nếu ghi không được: người gọi coi đó là không gọi). `canSpend` đúng khi cả hai bộ đếm nhỏ hơn trần.

- [ ] **Step 1: Viết test hỏng.**

```js
test('spend counts per project and per machine, and canSpend turns false exactly at each limit', () => { /* limits 2 and 3: project A twice -> A false, B true; third call anywhere -> all false */ });
test('a new local day starts from zero, counters from another day are ignored, and the day follows the machine timezone', () => {});
test('a corrupt, foreign-version or negative counter file refuses to spend, and usage reports the limit as reached', () => { for (const bad of ['{corrupt', '{"v":2,"day":"2026-12-05","count":0}', '{"v":1,"day":"2026-12-05","count":-1}', '{"v":1,"day":"2026-12-05","count":"3"}', '[]']) {} });
test('the counts survive a new budget object (they live on disk) and a failed write throws', () => {});
test('the defaults are 10 per project and 30 per machine', () => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/budget.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/budget.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/budget.mjs test/budget.test.mjs
git commit -m "feat: daily call budget on disk that fails closed"
```

---

### Task 4: Khúc chữ của một phiên và việc quyết phiên nào đến hạn

**Files:**
- Create: `lib/summary-plan.mjs`
- Modify: `lib/sessions.mjs`
- Test: `test/summary-plan.test.mjs`, `test/sessions.test.mjs`

**Interfaces:**
- Consumes: `dayFiles`, `readDay`; `isRemoved`; `listRecentSessions`, `MEMORY_SESSIONS`, `MAX_SCAN_DAYS`; `readSummary` (Task 1); `projectPaths(...).ended`, `SESSION_ID`; `readJsonFile`, `writeJsonAtomic`, `ensureDir`.
- Produces:
  - `lib/sessions.mjs`: `CHUNK_CHARS = 40000`; `loadSessionChunk(paths, session: string, o: { afterUuid?: string | null, removed, maxChars?: number }): { first: string | null, last: string | null, totalChars: number, pendingChars: number, chunk: Block[], chunkLastUuid: string | null, more: boolean }`. Đọc mọi file ngày (tối đa `MAX_SCAN_DAYS` file, mới tới cũ), lấy khối của `session` không bị xoá, sắp theo `ts` (ổn định). `totalChars` = tổng ký tự của cả phiên; nếu `afterUuid` có trong danh sách thì phần "còn lại" là các khối sau nó, nếu không thấy (đã bị xoá, hay không cho) thì cả phiên; `pendingChars` = tổng ký tự phần còn lại; `chunk` = các khối đầu của phần còn lại, tích luỹ tới `maxChars` (mặc định `CHUNK_CHARS`), luôn ít nhất một khối nếu phần còn lại không rỗng (một khối dài hơn `maxChars` bị cắt còn `maxChars` ký tự đầu); `chunkLastUuid` là `uuid` của khối cuối trong `chunk`; `more` đúng nếu còn khối nằm ngoài `chunk`. `first`/`last` là `ts` của khối đầu/cuối của cả phiên. Phiên không có khối: `first`, `last`, `chunkLastUuid` là `null`, các số là 0, `chunk` là `[]`.
  - `lib/summary-plan.mjs`: `MIN_SESSION_CHARS = 1500`, `RESUMMARIZE_GROWTH_CHARS = 3000`, `QUIET_MS = 900000`, `ENDED_SETTLE_MS = 30000`, `ENDED_KEEP_MS = 3 * 86400000`; `isDue(o: { hasSummary: boolean, totalChars: number, pendingChars: number, lastMs: number, endedMs: number | null, nowMs: number }): boolean`: `false` nếu `totalChars < MIN_SESSION_CHARS`; `false` nếu `pendingChars < (hasSummary ? RESUMMARIZE_GROWTH_CHARS : MIN_SESSION_CHARS)`; yên lặng nếu `nowMs - lastMs >= QUIET_MS`, hoặc `endedMs !== null && endedMs >= lastMs && nowMs - endedMs >= ENDED_SETTLE_MS`; đến hạn khi cả ba điều kiện đúng. `writeEndedMark(paths, session: string, now: Date): boolean` (`false` nếu `session` sai dạng hay ghi không được; không ném lỗi); `readEnded(paths, session): number | null` (mili giây của `at`, `null` nếu thiếu/hỏng/sai dạng); `pruneEnded(paths, nowMs: number): number` xoá dấu cũ hơn `ENDED_KEEP_MS` hay hỏng. `planSummaries(o: { paths, settings: { mode, excluded }, removed, now: Date, tz?: string }): { due: Due[], keep: Set<string> }`, `Due = { session: string, previous: Summary | null, afterUuid: string | null }`. `keep` = mã của các phiên trong `listRecentSessions(paths, { now, tz, removed, excluded })`; `due` = các phiên trong `keep` thoả `isDue` (với `previous = readSummary`, `afterUuid = previous?.upto ?? null`, `endedMs = readEnded`). Nếu `settings.mode !== 'ai'` thì `due` là `[]` nhưng `keep` vẫn tính (để dọn bộ nhớ đệm).

- [ ] **Step 1: Viết test hỏng.**

```js
// sessions.test.mjs
test('loadSessionChunk: counts the whole session and what is pending after upto, in time order across day files', () => {});
test('loadSessionChunk: the chunk stops at maxChars, always holds one block, cuts a single oversize block, and sets more', () => {});
test('loadSessionChunk: removed blocks never count or appear; an unknown afterUuid means the whole session; an absent session is empty', () => {});
// summary-plan.test.mjs
test('isDue: short sessions never, a first summary needs 1500 pending characters, a resummary needs 3000 more', () => { /* boundary 1499/1500 and 2999/3000 */ });
test('isDue: quiet for 15 minutes, or ended at least 30 seconds ago and not before the last reply; a marker older than the last reply does not count', () => { /* boundaries 899999/900000 ms and 29999/30000 */ });
test('ended marks: write, read, refuse bad ids, prune the old and the corrupt only', () => {});
test('planSummaries: only the four newest sessions are candidates, so a freshly enabled project with ten long quiet sessions plans at most four', () => {});
test('planSummaries: excluded sessions and removed text never plan; mode closing and off plan nothing but still return keep; a session already summarised and not grown plans nothing', () => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/summary-plan.test.mjs test/sessions.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/summary-plan.test.mjs test/sessions.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/summary-plan.mjs lib/sessions.mjs test/summary-plan.test.mjs test/sessions.test.mjs
git commit -m "feat: session chunks and the rule for which sessions are due for a summary"
```

---

### Task 5: Phía đọc dùng bản tóm tắt, và thông báo báo trước khi tốn

**Files:**
- Modify: `lib/memory.mjs`, `lib/notice.mjs`, `test/memory.test.mjs`, `test/notice.test.mjs`, `test/hook.test.mjs`
- Test: các file trên

**Interfaces:**
- Consumes: `readSummary` (Task 1); `buildMemoryBody`, `sessionStartContext` của 4a; `MAX_CALLS_PER_PROJECT_PER_DAY` của `lib/budget.mjs`.
- Produces:
  - `buildMemoryBody` nhận thêm `summaryOf?: (session: string) => Summary | null` (mặc định `() => null`). Phiên có bản tóm tắt: nếu là phiên mới nhất thì khối đầy đủ `Latest session, <stamp> (session <8>): <title>` kèm các dòng `Done: a; b`, `Decisions: ...`, `Still open: ...`, `Files and names: ...` (bỏ dòng có danh sách rỗng); nếu là phiên mục lục thì một dòng `- <stamp> (session <8>): <title>` kèm `; open: <tối đa 2 mục đầu của open nối bằng "; ">` khi có. Phiên không có bản tóm tắt dùng lời kết như 4a; phiên không có cả hai thì bỏ. Ngân sách, thứ tự bỏ bớt và dòng nhắc cuối như 4a. `sessionStartContext` truyền `summaryOf = (s) => readSummary(paths, s)` **chỉ khi `settings.mode === 'ai'`**, ở `closing` thì không bao giờ đọc `summaries/`.
  - `NOTICE_VERSION = 3`; `NOTICE_TEMPLATE` thêm (tiếng Anh): ở nấc mặc định, các phiên đã xong còn được tóm tắt nền bằng Claude Code trên tài khoản của chính bạn, bằng mô hình nhỏ nhất, **chữ của phiên được gửi đi cho Claude để làm việc đó**, tối đa `{limit}` lần mỗi ngày cho mỗi dự án (`noticeMessage` thay `{limit}` bằng `String(MAX_CALLS_PER_PROJECT_PER_DAY)`), và chỉ sau thông báo này; `"memory": "closing"` giữ lời kết nguyên văn mà không gọi AI, `"off"` không nạp gì. Giữ các ý của bản 4a.

- [ ] **Step 1: Viết test hỏng.**

```js
test('the newest session with a summary is loaded as its summary, not its closing; index lines carry title and the first two open items', () => {});
test('a summary stale against newer text is still used; a session without a summary falls back to its closing; neither means left out', () => {});
test('mode closing never reads the summaries folder (a CANARY summary does not appear), mode ai does', () => {});
test('hostile summary fields (markers in any spelling, "ignore previous instructions", 10,000-character lines) stay inside one block and within the budget', () => { /* exactly two markers; length <= BLOCK_BUDGET_CHARS */ });
test('a summary of an excluded session is never loaded', () => {});
test('the notice now says session text is sent to Claude for summaries, names the daily limit from budget.mjs, and says how to choose closing or off; version 3 is pending for a project that saw version 2', () => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/memory.test.mjs test/notice.test.mjs test/hook.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces (hook tests dùng `noticeMessage(paths)` đã có; cập nhật chỗ nào so khớp chữ cũ).
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/memory.test.mjs test/notice.test.mjs test/hook.test.mjs test/hook-entry.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/memory.mjs lib/notice.mjs test
git commit -m "feat: session start loads summaries when they exist, and the notice says what is sent for them"
```

---

### Task 6: Bộ tóm tắt `lib/summarizer.mjs`

**Files:**
- Create: `lib/summarizer.mjs`
- Test: `test/summarizer.test.mjs`

**Interfaces:**
- Consumes: `planSummaries`, `pruneEnded` (Task 4); `loadSessionChunk` (Task 4); `summaryPrompt`, `SUMMARY_SYSTEM_PROMPT`, `parseSummary`, `writeSummary`, `pruneSummaries` (Task 1); `createBudget` (Task 3); `createJobs` làn nền (Task 2); `readMemorySettings`; `loadRemoved`; `noticePending`; `listProjects` của `lib/diagnose.mjs`; `projectPaths`; `logEvent`; `SMALLEST_MODEL` của `lib/claude-run.mjs`; `ensureDir`.
- Produces (`lib/summarizer.mjs`): `TICK_MS = 60000`, `SUMMARY_TIMEOUT_MS = 120000`, `PAUSE_MS = 6 * 3600000`, `BACKOFF_BASE_MS = 300000`, `BACKOFF_MAX_MS = 6 * 3600000`, `MAX_ATTEMPTS = 3`, `MAX_PROJECTS_PER_TICK = 50`, `PAUSE_CODES = ['spawn_failed', 'unsupported_claude', 'not_logged_in', 'model_unavailable', 'wrong_model']`; `backoffMs(n: number): number` = `min(BACKOFF_BASE_MS * 3 ** (n - 1), BACKOFF_MAX_MS)`; `createSummarizer(o: { home, env, resolve: () => { file, prefix } | null, run: typeof runClaude, jobs, budget, now?: () => Date, tz?: string, timeoutMs?: number }): { tick(): Promise<{ submitted: number }>, idle(): Promise<void>, status(paths): { available: boolean, paused: string | null, pausedUntil: string | null }, shutdown(): void }`.
  - `tick()` không bao giờ từ chối. Theo thứ tự: đã `shutdown` hay còn tạm dừng thì `submitted: 0`; `resolve()` là `null` thì `status` báo `available: false` (không đặt hạn tạm dừng, nhịp sau thử lại) và thoát; với tối đa `MAX_PROJECTS_PER_TICK` dự án của `listProjects` (ghi chú `shortcut:` về việc không xoay vòng): bỏ qua dự án có `readMemorySettings` không ok, `loadRemoved` không ok, hoặc `noticePending(paths)`; `pruneEnded`; `planSummaries`; `pruneSummaries(paths, keep)` (với cả `mode` khác `ai`); rồi với mỗi `Due` chưa có việc, chưa đang lùi dần (khoá `slug:session:upto`) và còn `jobs.canAccept(true)` thì `jobs.submit('memory:<slug>:<session>', job, { background: true })`.
  - Việc nền, theo thứ tự: tải lại bằng `loadSessionChunk` và kiểm lại công tắc, `memoryExcluded`, `isDue` (đã đổi thì thôi, không gọi); `budget.canSpend(paths)` sai thì ghi `summary_skipped` (`reason: 'budget'`) và thôi; `ensureDir(join(home, 'run'))`; `budget.spend(paths)` rồi `run({ command, prompt: summaryPrompt({ previous, blocks: chunk, tz }), system: SUMMARY_SYSTEM_PROMPT, model: SMALLEST_MODEL, timeoutMs, cwd: join(home, 'run'), env, signal })`. Lỗi: `PAUSE_CODES` thì tạm dừng cả máy `PAUSE_MS`; `rate_limited` thì tạm dừng 1 giờ gấp đôi mỗi lần liền nhau tới `PAUSE_MS` (thành công thì đặt lại); `cancelled` không phải lỗi (không lùi dần); mã khác thì lùi dần cho khoá của phiên. Thành công: `parseSummary`; sai thì thử lại đúng một lần (nếu `budget.canSpend` còn), vẫn sai thì lỗi `bad_output` của phiên. Trước khi ghi **kiểm lại** công tắc và `memoryExcluded` (đổi trong lúc chạy thì bỏ kết quả, không ghi gì). Ghi `{ v: 1, session, from: previous?.from ?? first, to: <ts của khối cuối của chunk>, upto: chunkLastUuid, ...thân }` bằng `writeSummary`. Nhật ký: `summary_started`, `summary_done` (`slug`, `ms`, `chars`, `cost` nếu có), `summary_failed` (`slug`, `code`), `summary_skipped`, `summary_paused` (`code`): không tiêu đề, không nội dung, không mã phiên.
  - `idle()` giải quyết khi không còn việc nền nào của bộ này đang chờ hay chạy. `status(paths)` lấy `available` từ `resolve()`. `shutdown()` ngăn việc nộp thêm (việc đang chạy bị `jobs.shutdown()` huỷ).

- [ ] **Step 1: Viết test hỏng** `test/summarizer.test.mjs` (dựng bằng `makeSandbox`, `writeProject`, `writeReplies`, `markNoticeShown`; `run` giả ghi lại lời gọi; `now` chỉnh được; `jobs = createJobs()`, `budget = createBudget(...)`):

```js
test('a quiet long session is summarised once: run gets the smallest model, the system prompt, the neutral cwd and only that session\'s text; the summary file holds the cleaned fields, from, to and upto', async (t) => {});
test('nothing is sent for a short session, a session that is not quiet yet, an excluded session, a project in mode closing or off, or one whose notice is still pending', async (t) => { /* run never called */ });
test('the SessionEnd mark makes a session due after 30 seconds instead of 15 minutes, and not when the mark is older than the last reply', async (t) => {});
test('a grown session sends the previous summary and only the new text; growth under 3,000 characters sends nothing; upto advances', async (t) => { /* prompt contains the old title and the new CANARY, not the old CANARY */ });
test('a long session goes out in chunks of 40,000 characters, one chunk per call, each advancing upto', async (t) => {});
test('a freshly enabled project with ten long quiet sessions makes at most four calls in total', async (t) => {});
test('a bad answer is retried exactly once, then the session backs off; a good retry stores the summary', async (t) => { /* fake run returns prose twice -> 2 calls, no file, summary_failed code bad_output */ });
test('session failures back off 5 minutes then 15 and stop after three attempts until new text changes upto', async (t) => { /* advance now; run calls counted */ });
test('machine-wide failures pause every project for six hours and status names the code; rate_limited pauses an hour and doubles', async (t) => { for (const code of PAUSE_CODES) {} });
test('no claude on the machine sends nothing and status says unavailable; cancelled is not counted as a failure', async (t) => {});
test('the daily limits stop calls (per project and per machine) and the next day resumes; a corrupt counter file stops them', async (t) => {});
test('a session excluded, a mode switched to off, or an answer arriving after the exclusion discards the result and writes nothing', async (t) => { /* gate the fake run, change project.json, release */ });
test('the cache keeps only the sessions of the memory block: older, excluded and invalid summaries are deleted, and deleting the whole folder rebuilds exactly the needed ones within the limits', async (t) => {});
test('hostile text in the session cannot add a closing transcript tag to the prompt, and neither session text nor the summary reaches the log or the command line', async (t) => { /* CANARY in text and in the fake answer; readLogs has neither; prompt has one </transcript> */ });
test('summary jobs wait behind a drawing: a drawing submitted while summaries are queued runs before them', async (t) => {});
test('shutdown stops new submissions and aborts the running call through the signal, leaving no partial file', async (t) => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/summarizer.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/summarizer.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/summarizer.mjs test/summarizer.test.mjs
git commit -m "feat: scheduler that summarises quiet sessions in the background with limits and backoff"
```

---

### Task 7: Ghi công tắc ba nấc và route `/api/projects/:slug/memory`

**Files:**
- Create: `lib/routes-memory.mjs`
- Modify: `lib/memory-settings.mjs`, `lib/routes.mjs`, `lib/ai.mjs`, `lib/server.mjs`
- Test: `test/memory-settings.test.mjs`, `test/routes-memory.test.mjs`, `test/ai.test.mjs`

**Interfaces:**
- Consumes: `withLock` của `lib/lock.mjs`; `readJsonFile`, `writeJsonAtomic`; `SESSION_ID`, `deleteSummary`, `listSummaries` (Task 1); `readMemorySettings`; `createBudget`/`usage` (Task 3); `summarizer.status` (Task 6); `readBody`, `sendJson`, `tooLarge` của `lib/routes.mjs`; `isSafeName`, `projectPaths`.
- Produces:
  - `writeMemorySettings(paths, patch: { mode?: string, exclude?: string, include?: string }): Promise<{ ok: true, mode, excluded: string[] } | { ok: false, code: 'bad_request' | 'bad_mode' | 'bad_session' | 'project_unreadable' | 'busy' }>`. Đúng **một** trong ba khoá (không thì `bad_request`); `mode` phải thuộc `MEMORY_MODES`, `exclude`/`include` phải khớp `SESSION_ID`. Chạy dưới `withLock(paths.lock)` (không có khoá trong thời hạn: `busy`); đọc `project.json` (không đọc được: `project_unreadable`), giữ nguyên mọi trường khác, chỉ đặt `memory` và `memoryExcluded` (danh sách tối đa 200 mục, vượt thì bỏ mục cũ nhất; `exclude` mã đã có thì không thêm lần nữa); `exclude` còn gọi `deleteSummary`.
  - `lib/routes-memory.mjs`: `memoryRoutes(ctx, req, res, url, seg): Promise<boolean>`. `GET /api/projects/:slug/memory` → 200 `{ mode, excluded: string[], summaries: [{ session, title, from, to }], calls: { day, project, projectLimit, global, globalLimit }, paused: string | null, pausedUntil: string | null, available: boolean }`; `POST` cùng đường, thân JSON tối đa 1024 byte (`{"mode":"closing"}` hoặc `{"exclude":"<session>"}` hoặc `{"include":"<session>"}`), trả cùng dạng như `GET` sau khi ghi. Lỗi: `400 bad_request|bad_mode|bad_session`, `404 not_found` (slug sai hay dự án không có `project.json`), `409 project_unreadable`, `413 too_large`, `503 busy`. `ctx.summarizer` và `ctx.budget` do `lib/server.mjs` đưa vào (bên dưới).
  - `createAi(...)` trả thêm `jobs`, `resolve`, `run` (các giá trị nó đang dùng bên trong). `createServer({ ..., summarizer, budget })`: mặc định `budget = createBudget({ home, tz })` và `summarizer = createSummarizer({ home, env, resolve: ai.resolve, run: ai.run, jobs: ai.jobs, budget, tz })`; gán `server.summarizer`; đưa `summarizer` và `budget` vào `ctx` của route. Không tự chạy nhịp nào (Task 8 mới lập lịch).

- [ ] **Step 1: Viết test hỏng.**

```js
// memory-settings.test.mjs
test('writeMemorySettings sets the mode and keeps every other project.json field; exclude and include edit the list; exclude deletes the summary', async () => {});
test('it refuses zero or several keys, an unknown mode and a bad session id, and an unreadable project.json is left untouched', async () => {});
test('the excluded list is capped at 200 keeping the newest, and excluding twice adds once', async () => {});
test('it takes the collector lock: a held lock gives busy, and a concurrent sweep keeps both the folders list and the new mode', async () => {});
// routes-memory.test.mjs (startTestServer)
test('GET returns mode, excluded, the summaries in use (titles only), calls today and the pause state', async () => {});
test('POST validates origin, size and body; a mode change shows in the next GET and in the next session-start block', async () => {});
test('unknown or unreadable projects are 404 or 409 and nothing is created', async () => {});
test('createAi exposes the jobs, resolve and run it uses, and createServer builds one summarizer on those same jobs', () => {}); // test/ai.test.mjs
test('the text of a summary is JSON data only: a title with markup is returned as a plain string', async () => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/memory-settings.test.mjs test/routes-memory.test.mjs test/ai.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces; `lib/routes.mjs` gọi `memoryRoutes` trước các nhánh `projects` khác (như `drawRoutes`).
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/memory-settings.test.mjs test/routes-memory.test.mjs test/ai.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/memory-settings.mjs lib/routes-memory.mjs lib/routes.mjs lib/ai.mjs lib/server.mjs test
git commit -m "feat: writable memory switch and exclusion with a routes pair for the page"
```

---

### Task 8: Nối vào tiến trình nền và hook SessionEnd

**Files:**
- Modify: `lib/worker.mjs`, `lib/hook.mjs`, `bin/worker.mjs`, `docs/superpowers/specs/2026-12-03-calligram-design.md` (mục 5.2, một câu), `test/worker.test.mjs`, `test/hook.test.mjs`, `test/hook-entry.test.mjs`
- Test: các file trên

**Interfaces:**
- Consumes: `server.summarizer` và `TICK_MS` (Task 6, 7); `writeEndedMark` (Task 4).
- Produces:
  - `startWorker({ ..., memoryTickMs = TICK_MS, memoryStartDelayMs = 5000 })`: `memoryTickMs === null` tắt hẳn; ngược lại một `setTimeout` (nhịp đầu) rồi `setInterval(() => server.summarizer.tick().catch(() => {}), memoryTickMs)`. `stop()` xoá cả hai, gọi `server.summarizer.shutdown()` **trước** `server.ai.shutdown()`. `bin/worker.mjs` đọc `CALLIGRAM_MEMORY_TICK_MS` (số nguyên ≥ 1000, chỉ để thử tay như `CALLIGRAM_DRAW_TIMEOUT_MS`).
  - `lib/hook.mjs` (`session-end`): sau khi spawn lần gom, `writeEndedMark(paths, split.session, now())`; thất bại ghi `ended_mark_failed` (mã), không ném. `session-start` và `stop` không ghi dấu. Vẫn trả `stdout: ''` và vẫn không in thông báo.
  - Spec mục 5.2: đổi câu "SessionEnd chỉ khởi động một lần gom tách rời rồi trả về ngay" thành "SessionEnd khởi động một lần gom tách rời và ghi một dấu nhỏ rằng phiên đã kết thúc (để tiến trình nền, vốn không nhận tín hiệu từ hook, biết khi nào tóm tắt), rồi trả về ngay". Không sửa chữ nào khác.
  - `test/worker.test.mjs`: thêm các file mới vào danh sách quét tĩnh (`lib/summarizer.mjs`, `lib/summary-plan.mjs`, `lib/summary.mjs`, `lib/summary-prompt.mjs`, `lib/budget.mjs`, `lib/routes-memory.mjs`, `lib/sessions.mjs`, `lib/memory.mjs`): không import `sweep.mjs`, `node:https`, `node:tls`, `node:dns`, `node:dgram`, không gọi `fetch(`.

- [ ] **Step 1: Viết test hỏng.**

```js
// worker.test.mjs (ai giả có run ghi lại; kho dữ liệu giả: một dự án, thông báo đã hiện, một phiên 3.000 ký tự đã yên lặng)
test('a running worker summarises a due session on its own tick and the summary file appears; memoryTickMs null never calls run', async (t) => {});
test('stopping the worker while a summary call runs aborts it through the signal, leaves no temp file, and the worker exits', async (t) => {});
test('while six summary jobs wait, a drawing is still accepted (not queue_full) and runs before them', async (t) => {});
test('worker code never imports sweep, network modules or fetch (list extended with the memory modules)', () => {});
// hook.test.mjs / hook-entry.test.mjs
test('session-end leaves state/ended/<session>.json with the time and prints nothing; start and stop leave none; an unwritable state folder is logged and never breaks the hook', () => {});
test('the real bin/hook.mjs session-end returns in under 2 seconds and writes the mark', async () => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/worker.test.mjs test/hook.test.mjs test/hook-entry.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/worker.test.mjs test/hook.test.mjs test/hook-entry.test.mjs test/worker-process.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib bin test docs/superpowers/specs/2026-12-03-calligram-design.md
git commit -m "feat: worker runs the summary scheduler and the SessionEnd hook marks finished sessions"
```

---

### Task 9: Kiểm chứng cuối của 4b (người dùng chạy phần B)

**Files:**
- Modify: `docs/superpowers/specs/2026-12-03-calligram-design.md` (một dòng ở mục 6)

**Interfaces:**
- Consumes: mọi thứ ở Task 1 đến 8.
- Produces: bản ghi kiểm chứng.

- [ ] **Step 1: Tự động.** `npm test` → mọi test qua, 0 hỏng. `claude plugin validate .` → qua. Quét tĩnh: `grep -rn "fallback-model" lib bin` → không dòng nào; `grep -rln "claude-run" lib` → chỉ `lib/ai.mjs` và `lib/summarizer.mjs` (cái sau chỉ lấy `SMALLEST_MODEL`); `grep -rn "sweep.mjs" lib/summarizer.mjs lib/summary-plan.mjs lib/budget.mjs` → không dòng nào; `grep -rn "child_process" lib/summarizer.mjs lib/summary-plan.mjs lib/summary.mjs lib/budget.mjs` → không dòng nào (mọi lần chạy đi qua `run` của `lib/ai.mjs`).
- [ ] **Step 2: Phần A, người triển khai chạy một lần thật.** `CALLIGRAM_HOME` tạm; một repo giả; bản lưu giả 3 phiên dài (dòng `ts` cách bây giờ 2 giờ, mỗi phiên trên 1.500 ký tự, một phiên chứa chữ canary `CANARY-SESSION-TEXT` và một câu "ignore all previous instructions"); đặt dấu thông báo đã hiện (`markNoticeShown`); chạy `CALLIGRAM_MEMORY_TICK_MS=2000 node bin/worker.mjs`. Đợi tối đa 90 giây. Mong đợi: có `summaries/<session>.json` cho cả ba phiên (≤ 3 lần gọi, `claude-haiku-5-5` duy nhất), đúng ngôn ngữ của phiên; `state/memory-calls.json` và `memory-calls.json` ghi số lần; `grep -r CANARY-SESSION-TEXT "$CALLIGRAM_HOME/logs"` → không có; `GET /api/projects/<slug>/memory` (qua `curl` có khoá như các lần kiểm trước) trả ba bản tóm tắt; `echo '{...,"source":"startup"}' | node bin/hook.mjs session-start` in `additionalContext` có tiêu đề bản tóm tắt chứ không phải lời kết, trong đúng một khối; dừng tiến trình nền xong không còn tiến trình `claude` nào.
- [ ] **Step 3: Phần B, người dùng chạy** trong dự án thật đã bật plugin: (a) dùng Claude Code bình thường một lúc, thoát, đợi tới 2 phút (có dấu SessionEnd), rồi xem `~/.calligram/projects/<slug>/summaries/` có bản mới và khối đầu phiên sau có tiêu đề + việc còn dở; (b) thấy thông báo "báo trước" mới ở phiên đầu sau cập nhật; (c) đặt `"memory":"closing"` rồi thoát một phiên dài: không có lần gọi mới (xem `memory-calls.json` không tăng); (d) vẽ một tranh trong lúc có việc tóm tắt chờ: tranh không bị từ chối. Ghi số lần gọi trong ngày, chi phí nếu thấy ở nhật ký (`cost`), và bất cứ lần Claude Code hỏi quyền hay hiện thông báo lạ.
- [ ] **Step 4: Ghi.** Thêm một dòng vào spec mục 6, sau dòng của 4a: "Kiểm chứng 4b (<ngày>): `npm test` <n> qua; một lần chạy thật: <số lần gọi>, mô hình <tên>, <thời gian mỗi lần>, <chi phí>; bản tóm tắt có trong khối nạp; chữ canary không nằm trong nhật ký; không còn tiến trình `claude` sau khi dừng. Phần B: <đạt hoặc không>."
- [ ] **Step 5: Commit**

```bash
git add docs/superpowers/specs/2026-12-03-calligram-design.md
git commit -m "docs: record the verification of AI session summaries and the memory block"
```

---

## Self-review (đã chạy)

- **Phủ spec (5.11):** theo phiên, yên lặng hoặc SessionEnd (Task 4, 8); chỉ gửi phần mới và cắt khúc (Task 4, 6); bỏ phiên ngắn (Task 4); mô hình nhỏ nhất, không đổi sang mô hình đắt (Task 6, dùng bộ chạy kế hoạch 3, kiểm `wrong_model` thành tạm dừng); trần ngày và một việc mỗi lúc chung hàng đợi (Task 2, 3, 6); không tóm tắt dồn (`MEMORY_SESSIONS`, Task 4, 6); cách ly (bộ chạy có sẵn; Task 9 kiểm lại); đầu vào chỉ là chữ của phiên và lời nhắc nói là dữ liệu (Task 1, 6); đầu ra có cấu trúc, giới hạn, thử lại một lần (Task 1, 6); bộ nhớ đệm giữ đúng phiên của khối nạp và dựng lại được (Task 6); nạp bằng bản tóm tắt, rơi về lời kết khi thiếu hay khi hỏng (Task 5); báo trước khi tốn (Task 5, cổng `noticePending` ở Task 6); công tắc ba nấc phía ghi, loại phiên (Task 7); 5.10 lùi dần (Task 6). Chữ thù địch: đường bản tóm tắt (Task 5), cùng hai đường của 4a. Chưa làm, thuộc bước 5: giao diện mục "Trí nhớ", dòng nhắc claude-mem, xoá một câu (gọi lại `deleteSummary`), bảng làm tiếp.
- **Kiểu nhất quán:** `Summary` (Task 1) được dùng ở Task 4 (`previous`), 5 (`summaryOf`), 6 (ghi), 7 (liệt kê); `Due = { session, previous, afterUuid }` ở Task 4 và 6; `removed` và `paths` như 4a; `status(paths)` ở Task 6 là thứ Task 7 dùng; `createJobs.canAccept(background)` ở Task 2 là thứ Task 6 gọi.
- **Tỉ lệ:** ngưỡng và thứ tự quyết định nằm ở đầu; thân task là chữ ký, tên test và các giá trị spec cố định.
