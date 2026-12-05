# Calligram 5a: thư viện tranh và các việc xoá Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Màn hình 1 của spec (thư viện) đầy đủ: ảnh thu nhỏ vẽ bằng chữ, dấu ● cho tranh còn dày thêm, độ nét bằng chữ, xoá một tranh, dòng "đã nhập bao nhiêu câu trả lời từ ngày nào", và mục xoá toàn bộ dữ liệu của một dự án (kèm việc bộ gom không bao giờ nhập lại chữ viết trước lúc xoá, kể cả khi người dùng tự tay xoá thư mục dự án).

**Architecture:** Bốn mô-đun phía máy chủ nhỏ và độc lập: `lib/project.mjs` (sửa: nhận ra thư mục dự án bị xoá tay bằng một dấu nằm ngoài thư mục dự án), `lib/wipe.mjs` (xoá toàn bộ dữ liệu dưới khoá của bộ gom, chỉ giữ thời điểm xoá), `lib/overview.mjs` (đếm câu đã nhập), `lib/routes-manage.mjs` (các route POST phá huỷ; 5b và 5d thêm route vào đây). Phía trình duyệt: `web/js/scene.js` gom phần dựng sampler và lưới mà trang tranh đang tự làm để ảnh thu nhỏ dùng lại đúng hàm đó (`renderThumb` đã có), `web/js/thumb.js` (kích thước, hàng đợi tuần tự, vẽ một ảnh thu nhỏ), `web/js/confirm.js` (khung xác nhận tại chỗ dùng cho mọi việc xoá, kể cả 5b). Không có bản sao nào của bộ vẽ.

**Tech Stack:** Node.js 22+ (ES modules, `node:test`), JavaScript thuần trong trình duyệt, không thư viện ngoài, không bước biên dịch.

**Spec:** `docs/superpowers/specs/2026-12-03-calligram-design.md` (tiếng Việt, nguồn chính). Phần đầu của bước 5 (mục 7): mục 5.5 (màn hình 1, hai đoạn về xoá và về lần đầu có dữ liệu), 5.2 ("Tôn trọng việc xoá", đoạn nói bộ gom của kế hoạch 1 chưa làm được việc tự tay xoá thư mục), 5.9 (`project.json`: "thời điểm xoá gần nhất"), 5.6 (nguyên tắc bất biến, ảnh thu nhỏ vẽ bằng chữ), 5.12 (thư viện chỉ ghi độ nét bằng chữ), 6 (mục "Xoá", "Chữ tạo nên hình" ở ảnh thu nhỏ). Kế hoạch này xong trước 5b và 5c vì chúng dùng `routes-manage.mjs`, `confirm.js`, `scene.js`.

## Vì sao tách bước 5 thành bốn kế hoạch

Bước 5 gồm bốn khối độc lập về mã và về cách kiểm: **5a** thư viện và xoá (kế hoạch này), **5b** trang tranh (xoá một câu, xuất PNG, xuất HTML, tự cập nhật), **5c** mục "Trí nhớ" và bảng gợi ý làm tiếp, **5d** lời nhắc trong Claude Code (có cổng phép thử 5 do người dùng làm tay). Mỗi khối chạy được và có ích riêng; 5d cần 5c (công tắc lời nhắc nằm ở mục "Trí nhớ"); 5b và 5c cần 5a. Thứ tự làm: 5a, 5b, 5c, 5d.

## Câu hỏi cho người dùng

Không có câu nào chặn việc xây. Ba chỗ cần người dùng nhìn qua:

1. **Xoá cả thư mục `~/.calligram` bằng tay không nhận ra được** (dấu nhận biết "đã từng có dự án này" nằm trong chính thư mục đó, vì spec cấm ghi ở nơi khác): coi như cài mới, lần gom đầu nhập lại tối đa 30 ngày. Chỉ việc xoá tay thư mục của *một dự án* được bảo vệ, đúng như spec 5.2 yêu cầu. Ghi vào tài liệu bước 6.
2. **Xoá dữ liệu dự án giữ lại cài đặt** (công tắc trí nhớ, danh sách phiên bị loại, bộ đếm lần gọi AI trong ngày) vì chúng không chứa chữ, và bộ đếm mà xoá được thì xoá dự án sẽ reset trần chi phí. Spec chỉ liệt kê "chữ, tranh, ảnh đề bài và bản tóm tắt".
3. Cách tô mặc định vẫn là `glow` (chờ người dùng chọn từ kế hoạch 2); kế hoạch này không đổi.

## Phạm vi và các quyết định đã chốt

- **Dấu dự án đã biết:** `~/.calligram/known/<slug>` (`{"v":1,"at":ISO}`), ghi lần đầu `project.json` được tạo, và bù cho dự án đã có `project.json` mà chưa có dấu. Khi `project.json` thiếu mà dấu còn, `loadProject` tạo lại `project.json` với `forgetBefore` = bây giờ (spec 5.2: coi như một lần xoá). Spec 5.9 nói mọi thứ nằm trong `~/.calligram/`: dấu nằm đó, ngoài mọi repo.
- **Xoá dự án (spec 5.5):** dưới `withLock(paths.lock)` (khoá của bộ gom, chờ tối đa 5 giây, quá thì `busy`): **ghi `forgetBefore` vào `project.json` trước**, rồi xoá `replies/`, `pictures/`, `subjects/`, `summaries/`, `state/ended/`, `removed.json`, `health.json`. Giữ: `project.json` (mọi trường cũ), `state/` (con trỏ đọc, dấu bắt đầu, thông báo, bộ đếm lần gọi), `folders/`. Thứ tự này khiến lỗi giữa chừng chỉ để lại rác riêng tư chứ không để lại chữ có thể nhập lại. Xác nhận: người gõ lại tên dự án (`name` trong `project.json`), so khớp chính xác ở cả trang lẫn máy chủ. `removed.json` bị xoá nên một `removed.json` hỏng (đang chặn bộ gom) cũng được chữa bằng việc xoá.
- **Việc đang chạy khi xoá:** việc vẽ đang chạy hạ cánh vào bản ghi tranh đã mất nên không ghi gì (`readPicture` null). Việc tóm tắt đang chạy: `summarise` ghi nhớ `forgetBefore` lúc bắt đầu và bỏ kết quả nếu nó đã đổi (Task 2).
- **Xoá một tranh:** chỉ xoá `pictures/<id>.json` rồi file đề bài `subject.file` (theo thứ tự đó), không bao giờ đụng chữ. Từ chối (`409 drawing_in_progress`) khi việc vẽ của nó còn xếp hàng hay đang chạy.
- **Lần đầu có dữ liệu:** `GET /api/projects/:slug/overview` đếm câu trả lời (gộp các khối cùng `msg`, bỏ câu đã xoá) và ngày sớm nhất. Trang hiện một dòng một lần cho mỗi dự án; "đã hiện" nằm ở `localStorage` của trình duyệt (khoá `calligram.imported.<slug>`), không thêm trạng thái máy chủ; `localStorage` ném lỗi thì dòng hiện mỗi lần. Chấp nhận.
- **Ảnh thu nhỏ:** cỡ rộng 160 CSS px, cao `round(160 / aspect)` kẹp trong 60 đến 240; vẽ bằng đúng `renderThumb` với bố cục và cách tô của tranh (một cách vẽ cho mọi mức). Nạp lười bằng `IntersectionObserver`, **tuần tự một ảnh mỗi lúc** (mỗi ảnh nạp toàn bộ chữ của khoảng, tới 13,7 MB). Khoảng quá lớn (413), chữ xoá không đọc được (503), không có chữ, không giải mã được ảnh: thẻ ghi lý do bằng chữ; không có chữ thì ô vẽ chỉ một nền phẳng của cách tô (nguyên tắc bất biến).
- **Độ nét trên thẻ:** `sharpnessLine(sharpnessInfo(index.n, { ongoing: false, sessionMedian: null }), t, locale)`, tức chỉ ghi độ nét đã đạt, không vẽ thang (spec 5.12).
- **Tranh đang vẽ hay thất bại** (`subjectView` của `phrase.js`): thẻ ghi trạng thái, không ảnh nhỏ, không đếm hàng đợi (phần chữ chờ có số đếm thuộc 5c, dùng đếm làn thường).
- **Để kế hoạch sau:** xoá một câu, xuất, tự cập nhật (5b); mục "Trí nhớ" (5c); lời nhắc (5d); tài liệu tiếng Anh về việc xoá (bước 6).

## Global Constraints

- Node.js 22 trở lên; không thư viện ngoài, không bước cài đặt hay biên dịch; không nối đường dẫn bằng chuỗi; chạy được trên macOS, Linux, Windows. Mã, chú thích, tên test, commit message viết tiếng Anh.
- Spec 5.5: "Xoá một tranh chỉ xoá bản ghi tranh và file đề bài, không bao giờ xoá chữ."; "Mỗi dự án có thêm mục xoá toàn bộ dữ liệu của dự án đó: chữ, tranh, ảnh đề bài và bản tóm tắt. Người dùng phải gõ lại tên dự án để xác nhận. Xoá là xoá hẳn: plugin chỉ giữ lại thời điểm xoá, và không bao giờ nhập lại chữ được viết trước thời điểm đó, kể cả khi bản ghi phiên của Claude Code vẫn còn. Nếu plugin vẫn đang bật cho dự án, trang nói rõ rằng chữ viết từ lúc đó trở đi sẽ lại được lưu, và chỉ cách tắt."; "Lần đầu một dự án có dữ liệu, trang nói rõ đã nhập bao nhiêu câu trả lời và từ ngày nào."
- Spec 5.2: "Tự tay xoá thư mục dữ liệu của một dự án trong lúc plugin còn bật cũng phải được coi là một lần xoá như vậy."; bộ gom đọc `forgetBefore` và bỏ chữ có `ts` không muộn hơn nó (đã có ở `lib/sweep.mjs`).
- Spec 5.6: "Bỏ hết chữ đi thì không còn thấy tranh hay hình gì: chỉ còn một nền phẳng, một màu"; "Ảnh thu nhỏ cũng vẽ bằng chữ: ... không dùng ảnh đề bài thu nhỏ lại." Spec 5.12: "Trong thư viện, ảnh thu nhỏ chỉ ghi độ nét bằng chữ, không vẽ thang."
- Spec 5.3: máy chủ chỉ nhận `POST` thay đổi dữ liệu có `Origin` cùng nguồn (đã do `lib/guard.mjs`; guard chỉ cho `GET`, `HEAD`, `POST`, nên mọi việc xoá là `POST`); chữ vào trang chỉ qua canvas và `textContent`; HTML của `web/` không có `<script>` nội tuyến, `style=`, `onclick=`.
- Spec 5.5: mọi chuỗi trong `web/js/strings.js`, cả hai ngôn ngữ; mọi nút và ô nhập là phần tử thật có nhãn. Lỗi API luôn là JSON `{"error":"<mã>"}`; mọi `slug` và `id` qua `isSafeName` và `PICTURE_ID`.
- Spec 5.9: nhật ký không có chữ, đường dẫn hay tên thư mục bản ghi phiên.

## Review Focus

Mỗi dòng có test ở task ghi kèm.

1. **Xoá dự án đua với việc khác:** bộ gom đang giữ khoá, việc tóm tắt đang chạy, việc vẽ đang chạy, hai lần xoá liền nhau, xoá khi `removed.json` hỏng, xoá giữa chừng bị lỗi quyền. Phải không bao giờ để chữ cũ nhập lại hay một bản tóm tắt mới chứa chữ đã xoá. Pin ở Task 2, 3.
2. **Thư mục dự án bị xoá tay:** `project.json` mất mà dấu còn; dấu mất (dự án có trước bản này, hay lần chạy đầu); chỉ `replies/` bị xoá. Lần đầu thật vẫn phải nhập 30 ngày; xoá tay thì không. Pin ở Task 1.
3. **Xác nhận sai:** gõ sai hoa thường, thừa dấu cách, để trống, gửi tên của dự án khác, thân JSON hỏng hay quá lớn. Không xoá gì. Pin ở Task 3 (máy chủ) và Task 6 (nút chỉ bật khi khớp).
4. **Thư viện với dữ liệu lạ:** câu đề bài chứa `<img onerror=...>` hay 200 ký tự, tranh không có chữ, khoảng quá 10 triệu ký tự, file đề bài mất, tranh đang vẽ hay thất bại, 60 tranh cùng lúc. Chữ chỉ qua `textContent`, ảnh nhỏ tuần tự, không treo trang. Pin ở Task 5, 6.
5. **Xoá tranh sai chỗ:** id có `..`, id của dự án khác, tranh đang vẽ, tranh đã xoá (xoá lần hai), trang tranh đang mở ở tab khác. Không bao giờ xoá file ngoài `subjects/<id>.*`; chữ còn nguyên. Pin ở Task 3.

## File Structure

```
lib/paths.mjs          (sửa) projectPaths.known
lib/project.mjs        (sửa) loadProject nhận now, dấu dự án đã biết, forgetBeforeOf
lib/sweep.mjs          (sửa) truyền now cho loadProject
lib/wipe.mjs           wipeProject
lib/pictures.mjs       (sửa) deletePicture
lib/overview.mjs       projectOverview
lib/summarizer.mjs     (sửa) bỏ kết quả nếu forgetBefore đổi trong lúc chạy
lib/routes-manage.mjs  manageRoutes: xoá tranh, xoá dự án
lib/routes.mjs         (sửa) gọi manageRoutes, /overview, ongoing trong danh sách tranh
web/js/scene.js        loadImage, makeScene (dùng chung trang tranh và ảnh nhỏ)
web/js/thumb.js        thumbSize, createSerialQueue, drawThumb
web/js/confirm.js      canConfirm, createConfirm
web/js/picture-page.js (sửa) dùng scene.js
web/js/index-page.js, web/index.html, web/app.css, web/js/strings.js (sửa) thư viện
test/{wipe,overview,routes-manage,web-thumb,web-confirm}.test.mjs (mới); project, sweep, summarizer, routes-pictures, web-static, browser-index, browser-invariant (sửa)
```

---

### Task 1: Thư mục dự án bị xoá tay được coi là một lần xoá

**Files:**
- Modify: `lib/paths.mjs`, `lib/project.mjs`, `lib/sweep.mjs`
- Test: `test/project.test.mjs`, `test/sweep.test.mjs`

**Interfaces:**
- Consumes: `readJsonFile`, `writeJsonAtomic`, `ensureDir` của `lib/fsutil.mjs`.
- Produces:
  - `projectPaths(home, slug).known` = `<home>/known/<slug>`.
  - `loadProject(paths, { slug, root, folder, now = new Date() })` trả thêm `restored: boolean`. Khi `project.json` ENOENT: nếu `paths.known` đọc được (`{v:1}`) thì ghi `project.json` mới với `forgetBefore: now.toISOString()` và trả `{ ok: true, forgetBeforeMs: now.getTime(), created: true, restored: true }`; nếu không thì như cũ (`restored: false`) và ghi dấu. Khi `project.json` có mà dấu thiếu: ghi dấu. Ghi dấu thất bại thì nuốt lỗi (không làm hỏng việc gom).
  - `forgetBeforeOf(paths): string | null`: giá trị `forgetBefore` thô trong `project.json`, `null` nếu thiếu hay không đọc được.
  - `lib/sweep.mjs` gọi `loadProject(..., { ..., now: now() })`.

- [ ] **Step 1: Viết test hỏng.**

```js
// project.test.mjs
test('the first project.json is created with no forgetBefore and leaves a known mark outside the project folder', (t) => {});
test('project.json missing while the mark exists: recreated with forgetBefore = now and restored true', (t) => {});
test('an existing project.json without a mark gets the mark and is otherwise untouched', (t) => {});
test('forgetBeforeOf returns the raw string, null when absent, null when the file is unreadable', (t) => {});
// sweep.test.mjs (transcript fixtures as in the existing tests)
test('a project folder deleted by hand is not re-imported: the next sweep skips every reply written before the deletion although the transcript still holds it', async (t) => {});
test('deleting only replies/ keeps the project and re-imports nothing it already had (cursors survive); a brand-new project still imports the 30 days', async (t) => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/project.test.mjs test/sweep.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/project.test.mjs test/sweep.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/paths.mjs lib/project.mjs lib/sweep.mjs test
git commit -m "feat: a project folder deleted by hand counts as a wipe, so old text is not re-imported"
```

---

### Task 2: `wipeProject` và việc tóm tắt đang chạy

**Files:**
- Create: `lib/wipe.mjs`
- Modify: `lib/summarizer.mjs`
- Test: `test/wipe.test.mjs`, `test/summarizer.test.mjs`

**Interfaces:**
- Consumes: `withLock` (`lib/lock.mjs`), `readJsonFile`, `writeJsonAtomic`, `ensureDir`; `forgetBeforeOf` (Task 1); `projectPaths`.
- Produces: `wipeProject(paths, { now = new Date(), timeoutMs = 5000 } = {}): Promise<{ ok: true, forgetBefore: string } | { ok: false, code: 'project_unreadable' | 'busy' | 'delete_failed', forgetBefore?: string }>`. Dưới `withLock(paths.lock, ..., { timeoutMs })`: đọc `project.json` (không phải đối tượng thì `project_unreadable`, không xoá gì); ghi `{ ...p, forgetBefore: now.toISOString() }`; rồi `rmSync(recursive, force)` từng mục của `[paths.replies, paths.pictures, paths.subjects, paths.summaries, paths.ended, paths.removed, paths.health]`; lỗi xoá thì `delete_failed` kèm `forgetBefore` (đã ghi, nên an toàn). Không lấy được khoá: `busy`, không đụng gì. Trong `lib/summarizer.mjs`, `summarise` đọc `forgetBeforeOf(paths)` lúc bắt đầu và `stale()` trả đúng nếu nó khác lúc kiểm lại.

- [ ] **Step 1: Viết test hỏng.**

```js
// wipe.test.mjs (kho giả: chữ ba ngày, tranh có ảnh đề bài, bản tóm tắt, removed.json, health.json, memory-calls.json, project.json có memory và memoryExcluded)
test('wipe removes replies, pictures, subjects, summaries, ended marks, removed.json and health.json, and keeps project.json fields, state/ and the call counters', async (t) => {});
test('forgetBefore is written before anything is removed: with a removal that throws, project.json already has it and the result is delete_failed with that value', async (t) => {});
test('a held sweep lock gives busy after the timeout and removes nothing', async (t) => {});
test('an unreadable project.json gives project_unreadable and removes nothing; an unreadable removed.json is cured by the wipe', async (t) => {});
test('after a wipe the next sweep imports only text newer than the wipe although the transcript holds all of it', async (t) => {});
// summarizer.test.mjs
test('a wipe while the summary call runs discards the result: no summaries file appears', async (t) => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/wipe.test.mjs test/summarizer.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces (một lần đọc `forgetBeforeOf` ở đầu `summarise`; `stale` nhận nó làm đối số).
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/wipe.test.mjs test/summarizer.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/wipe.mjs lib/summarizer.mjs test
git commit -m "feat: wipe a project's saved data under the collector lock and keep only the time of the wipe"
```

---

### Task 3: Route xoá tranh và xoá dự án

**Files:**
- Create: `lib/routes-manage.mjs`
- Modify: `lib/pictures.mjs`, `lib/routes.mjs`
- Test: `test/routes-manage.test.mjs`

**Interfaces:**
- Consumes: `readPicture`, `wipeProject` (Task 2), `diagnoseProject(home, slug).name`, `ctx.ai.has(slug, id)`, `readBody`, `sendJson`, `tooLarge` của `lib/routes.mjs`, `isSafeName`, `PICTURE_ID`.
- Produces:
  - `deletePicture(paths, id): boolean` trong `lib/pictures.mjs`: `false` nếu `readPicture` null; xoá `pictures/<id>.json` rồi `record.subject.file` (`rmSync force`); chỉ đụng hai file đó.
  - `manageRoutes(ctx, req, res, url, seg): Promise<boolean>` trong `lib/routes-manage.mjs`, gọi ngay sau `memoryRoutes` trong `route()`. Chỉ `POST`.
    - `POST /api/projects/:slug/pictures/:id/delete` → `200 {ok:true}`; `404 not_found` (slug không an toàn, thiếu `project.json`, id sai dạng hay không có); `409 drawing_in_progress` khi `ctx.ai.has`.
    - `POST /api/projects/:slug/wipe`, thân `{ "confirm": "<tên dự án>" }` (tối đa 1024 byte, quá thì `tooLarge`): `400 bad_request` nếu không phải JSON đối tượng có `confirm` chuỗi; `400 confirm_mismatch` nếu `confirm !== name` (so chính xác); `200 {ok:true}`; ánh xạ `busy` → 503, `project_unreadable` → 409, `delete_failed` → 500 (`{error:'delete_failed'}`).

- [ ] **Step 1: Viết test hỏng.**

```js
test('deleting a picture removes its record and its subject file and nothing else: replies, other pictures and their subjects stay', async (t) => {});
test('deleting twice gives 404; an id with .. or of another project gives 404 and touches no file outside subjects/<id>.*', async (t) => {});
test('a picture whose drawing is queued or running cannot be deleted (409 drawing_in_progress)', async (t) => {});
test('wipe refuses a wrong name (case, trailing space, empty, another project name), a non-JSON or oversized body, and removes nothing', async (t) => {});
test('wipe with the exact name returns ok, the library then lists no pictures, /data of a new picture has no old text, and project.json keeps forgetBefore', async (t) => {});
test('wipe answers 503 busy while the sweep lock is held and 404 for an unknown project; every POST without Origin is refused by the guard', async (t) => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/routes-manage.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces. Thân JSON hỏng hay `confirm` không phải chuỗi đều là `bad_request`.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/routes-manage.test.mjs test/routes-pictures.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/routes-manage.mjs lib/pictures.mjs lib/routes.mjs test/routes-manage.test.mjs
git commit -m "feat: routes to delete a picture and to wipe a project after typing its name"
```

---

### Task 4: Dữ liệu cho thư viện: `ongoing` và `overview`

**Files:**
- Create: `lib/overview.mjs`
- Modify: `lib/routes.mjs`
- Test: `test/overview.test.mjs`, `test/routes-pictures.test.mjs`

**Interfaces:**
- Consumes: `dayFiles`, `readDay` (`lib/corpus.mjs`), `loadRemoved`, `isRemoved`, `isOngoing`, `localDay`.
- Produces:
  - `projectOverview(paths, { removed }): { replies: number, since: string | null }`: số câu trả lời (các khối cùng `msg` là một; `msg` null thì mỗi `uuid` là một), bỏ khối `isRemoved`; `since` là `ts` sớm nhất (ISO) hoặc `null`.
  - `GET /api/projects/:slug/pictures`: mỗi phần tử là bản ghi đã `settle` kèm `ongoing: boolean` (`isOngoing(range, localDay(now, ctx.tz))`); `GET .../pictures/:id` không đổi.
  - `GET /api/projects/:slug/overview` → `200 { replies, since }`; `503 removed_unreadable` (cùng quy tắc đóng chặt với `/data`); `404 not_found`.
  - Sửa dòng 34 của `test/routes-pictures.test.mjs` (`deepEqual(list, [rec])`) thành bản ghi kèm `ongoing`: đây là thay đổi hành vi có chủ đích, không phải nới lỏng.

- [ ] **Step 1: Viết test hỏng.**

```js
test('overview counts replies not blocks, skips removed ones, and reports the earliest ts; an empty project gives { replies: 0, since: null }', () => {});
test('a reply split over three blocks and over midnight counts once; two replies with msg null count twice', () => {});
test('the list marks a day picture of today ongoing and one of last month not; an all-time picture is ongoing', async (t) => {});
test('overview answers 503 removed_unreadable when removed.json is corrupt and 404 for an unknown project', async (t) => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/overview.test.mjs test/routes-pictures.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/overview.test.mjs test/routes-pictures.test.mjs test/routes-data.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/overview.mjs lib/routes.mjs test
git commit -m "feat: library data: ongoing flag on listed pictures and a project overview"
```

---

### Task 5: Dựng cảnh dùng chung và ảnh thu nhỏ

**Files:**
- Create: `web/js/scene.js`, `web/js/thumb.js`
- Modify: `web/js/picture-page.js`, `test/web-static.test.mjs` (thêm `scene`, `thumb` vào danh sách mô-đun thuần `PURE`)
- Test: `test/web-thumb.test.mjs`, `test/browser-invariant.test.mjs`, `test/browser/invariant.js`

**Interfaces:**
- Consumes: `createSampler` (`sampler.js`), `layoutText`, `buildTextIndex` (`text.js`), `gridFor` (`grid.js`), `renderThumb` (`renderer.js`), `STYLES` (`paint.js`), `sharpnessInfo` (`sharpness.js`), `sharpnessLine` (`ladder.js`), `getJson` (`api.js`), `subjectView` (`phrase.js`).
- Produces:
  - `scene.js`: `loadImage(src): Promise<HTMLImageElement | null>` (chuyển nguyên từ `picture-page.js`, một bản duy nhất); `makeScene(index, img): { sampler, layout }`: `createSampler`, một lần đọc thử `sampler.region(0,0,1,1,1,1)` (ném `Error('canvas_blocked')` nếu trình duyệt chặn), `layoutText(index, gridFor(index.cellsNeeded, sampler.aspect).cols)`. `picture-page.js` dùng cả hai và vẫn tự dựng `index` và `groups` (nó cần `index` để báo "không có chữ" trước khi nạp ảnh).
  - `thumb.js` (thuần khi import): `THUMB_W = 160`; `thumbSize(aspect): { w, h }` (`h = clamp(round(160 / aspect), 60, 240)`, `aspect` không hữu hạn hay ≤ 0 thì 1,6); `createSerialQueue(): { add(fn): Promise }` (chạy từng việc một theo thứ tự đến, việc ném lỗi không dừng hàng đợi); `async drawThumb(canvas, { base, record, dpr, t, locale }): Promise<{ state: 'drawn' | 'empty' | 'too_big' | 'removed_unreadable' | 'no_image' | 'canvas_blocked' | 'error', level?: number, text?: string }>`: `getJson(base + '/data')` (413 → `too_big`, 503 → `removed_unreadable`, lỗi khác → `error`), `buildTextIndex`, `n === 0` → tô `STYLES[style].background` kín ô và trả `empty`; `loadImage(base + '/subject')` null → `no_image`; `makeScene`; `renderThumb(canvas, { source: layout, sampler, style: record.style })`; trả `level` và `text` = `sharpnessLine(sharpnessInfo(index.n, { ongoing: false, sessionMedian: null }), t, locale)`. Đặt kích thước canvas (`width = w * dpr`, `style.width` bằng CSSOM) từ `thumbSize(sampler.aspect)` trước khi vẽ; không giữ tham chiếu tới chỉ mục sau khi trả.

- [ ] **Step 1: Viết test hỏng.**

```js
// web-thumb.test.mjs
test('thumbSize is 160 wide with the height clamped to 60..240 and falls back to 1.6 for a bad aspect', () => { /* 1 -> 160x160, 100 -> 160x60, 0.1 -> 160x240, NaN/0/-1 -> 160x100 */ });
test('createSerialQueue never runs two tasks at once, keeps arrival order, and survives a task that throws', async () => {});
// browser-invariant.test.mjs: invariant.js gains the cases 'thumb-empty' for all three styles
test('a picture with no text draws a thumbnail that is one flat colour, equal to the style background', { skip }, async (t) => {});
```

Thêm vào `test/browser/invariant.js` ca "ảnh thu nhỏ của tranh không có chữ" qua `drawThumb` giả `getJson` (không cần máy chủ), kiểm mọi điểm ảnh bằng màu nền; cập nhật số ca mong đợi trong test hiện có (9 thành 12).

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/web-thumb.test.mjs test/browser-invariant.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces; trong `picture-page.js` thay `loadImage`, `createSampler`, `layoutText` cục bộ bằng `scene.js`, hành vi và thông báo lỗi không đổi.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/web-thumb.test.mjs test/browser-invariant.test.mjs test/browser-picture.test.mjs test/web-static.test.mjs` → PASS (ca trình duyệt bị bỏ qua nếu không có Chrome: báo rõ); `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add web test
git commit -m "feat: shared scene building and letter-drawn thumbnails, blank flat when there is no text"
```

---

### Task 6: Trang thư viện

**Files:**
- Create: `web/js/confirm.js`
- Modify: `web/index.html`, `web/js/index-page.js`, `web/js/strings.js`, `web/app.css`, `test/web-static.test.mjs` (thêm `confirm` vào `PURE`)
- Test: `test/web-confirm.test.mjs`, `test/browser-index.test.mjs`

**Interfaces:**
- Consumes: `drawThumb`, `createSerialQueue` (Task 5); `getJson`, `postJson` (`api.js`); `subjectView`; `GET .../pictures` có `ongoing`, `GET .../overview` (Task 4); `POST .../pictures/:id/delete`, `POST .../wipe` (Task 3).
- Produces:
  - `confirm.js`: `canConfirm(expect, typed): boolean` (`expect` là `null` thì luôn đúng; ngược lại so chính xác, không cắt dấu cách); `createConfirm(root, { message, confirmLabel, cancelLabel, expect = null, inputLabel, onConfirm }): { open(), close() }`: dựng trong `root` bằng DOM (chữ qua `textContent`), một đoạn `role="alert"`, nếu có `expect` thì thêm một ô nhập có nhãn, nút xác nhận chỉ bật khi `canConfirm`, nút huỷ; `onConfirm(): Promise<void>`: trong lúc chờ cả hai nút bị khoá (chống bấm đôi); nếu nó bị từ chối thì `error.message` (hàm gọi đã dịch sẵn thành câu cho người dùng) hiện trong đoạn `role="alert"` và các nút mở lại; thành công thì `close()`. Dùng lại ở 5b.
  - Thẻ tranh trong `#pictures` (`<ul class="cards">`): liên kết `/picture?p&i` chứa canvas ảnh nhỏ và nhãn khoảng (có chữ `●` với `role="img"` và `aria-label` từ `library.live` khi `ongoing`), dòng độ nét (sau khi vẽ xong), dòng đề bài qua `textContent`, trạng thái (`drawing`, `failed`, hoặc lý do ảnh nhỏ không vẽ được), nút "Delete" mở `createConfirm`; xoá xong thì bỏ thẻ. Ảnh nhỏ nạp bằng `IntersectionObserver` (`rootMargin: '200px'`) đưa vào một `createSerialQueue`; mỗi thẻ có `data-thumb` = trạng thái cuối.
  - `#imported` (`role="status"`): "Calligram imported {n} replies, the oldest from {date}." khi `replies > 0` và chưa có khoá `localStorage`; đặt khoá sau khi hiện.
  - `<section id="danger">`: tiêu đề, đoạn nói xoá những gì và giữ gì ("Settings, the memory switch and today's AI call counters stay"), đoạn "If Calligram is still turned on for this project, text Claude writes from now on is saved again. To stop that, disable the calligram plugin in Claude Code (run /plugin)", và `createConfirm` với `expect` là tên dự án (lấy từ `option` đang chọn). Thành công thì tải lại trang với dòng `#notice`. Lỗi: 400 `confirm_mismatch` → "That is not the project name"; 503 `busy` → "Calligram is busy saving this project. Try again in a moment."; khác → `err.generic`.
  - Khoá chuỗi mới (cả `en` và `vi`, spec 5.5): `library.live`, `library.delete`, `library.deleteMessage` ("This deletes the picture and its subject image. Your saved text is not touched."), `library.deleteConfirm`, `library.cancel`, `library.drawing`, `library.failed`, `library.sharpnessOnly`, `thumb.too_big`, `thumb.removed_unreadable`, `thumb.empty`, `thumb.no_image`, `thumb.canvas_blocked`, `thumb.error`, `imported.line`, `danger.title`, `danger.what`, `danger.keeps`, `danger.reenabled`, `danger.typeName`, `danger.confirm`, `danger.done`, `danger.mismatch`, `danger.busy`.

- [ ] **Step 1: Viết test hỏng.**

```js
// web-confirm.test.mjs
test('canConfirm: null expect is always true; otherwise exact match only (case, trailing space, empty all refuse)', () => {});
// browser-index.test.mjs (Chrome, skip when absent; the sandbox server as in the existing tests)
test('the library shows one card per picture with a drawn thumbnail (data-thumb="drawn"), the ● only on an ongoing picture, and "Sharpness" text', { skip }, async (t) => {});
test('a picture with no text, a range over the cap, a missing subject file and a drawing in progress each get their own state text and never throw', { skip }, async (t) => {});
test('hostile subject phrase and project name appear as text, never as markup', { skip }, async (t) => {});
test('the wipe confirm button exists disabled and the section states what stays and that saving resumes while the plugin is on', { skip }, async (t) => {});
test('the imported line shows the reply count and earliest day once per project', { skip }, async (t) => {});
test('every new string key exists in en and vi', () => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/web-confirm.test.mjs test/browser-index.test.mjs test/web-static.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces. Danh sách tranh nạp một lần mỗi lần đổi dự án; giữ cơ chế `stale()` hiện có để đổi dự án nhanh không trộn thẻ; `index.html` không thêm `<script>` nội tuyến hay `style=`.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/web-confirm.test.mjs test/browser-index.test.mjs test/web-static.test.mjs test/web-strings.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add web test
git commit -m "feat: the library with thumbnails, ongoing marks, delete picture, imported line and wipe section"
```

---

### Task 7: Kiểm chứng 5a

**Files:**
- Modify: `docs/superpowers/specs/2026-12-03-calligram-design.md` (một dòng ở mục 6)

- [ ] **Step 1: Tự động.** `npm test` → mọi test qua, 0 hỏng. `claude plugin validate .` → qua. Quét tĩnh: `grep -rn "innerHTML" web` → không dòng nào; `grep -rn "sweep.mjs" lib/wipe.mjs lib/overview.mjs lib/routes-manage.mjs` → không dòng nào (tiến trình nền không gom).
- [ ] **Step 2: Tay (người dùng, dự án thật, Chrome).** Mở thư viện: thẻ có ảnh nhỏ bằng chữ và độ nét; dấu ● chỉ ở tranh còn trong khoảng đang diễn ra; xoá một tranh thử rồi mở lại: chữ vẫn tìm được ở trang tranh khác. Dùng một dự án thử: xoá dữ liệu, mở phiên mới trong dự án đó, kiểm lần gom kế không đưa lại chữ cũ (`~/.calligram/projects/<slug>/replies/` chỉ có chữ mới). Tự tay xoá thư mục của dự án thử đó, mở phiên mới: cùng kết quả. Ghi mọi chỗ ảnh nhỏ chậm với dự án lớn.
- [ ] **Step 3: Ghi.** Thêm một dòng vào spec mục 6: "Kiểm chứng 5a (<ngày>): `npm test` <n> qua; phần tay: <đạt hoặc không>; ảnh nhỏ <thời gian> cho dự án <cỡ>."
- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/specs/2026-12-03-calligram-design.md
git commit -m "docs: record the verification of the library and the delete flows"
```

---

## Self-review (đã chạy)

- **Phủ spec:** thư viện và ảnh thu nhỏ bằng chữ, nền phẳng khi không chữ (Task 5, 6); dấu ● và độ nét bằng chữ (Task 4, 5, 6); xoá tranh không động tới chữ (Task 3, 6); xoá dự án, gõ lại tên, chỉ giữ thời điểm xoá, nhập lại không bao giờ, cảnh báo còn bật thì lại lưu (Task 2, 3, 6); xoá tay thư mục (Task 1); dòng "đã nhập bao nhiêu câu từ ngày nào" (Task 4, 6). Chưa có ở 5a và có ở kế hoạch sau: xoá một câu (5b), xuất (5b), tự cập nhật (5b), "Trí nhớ" (5c), nhắc (5d).
- **Quét bước:** mỗi bước nêu chữ ký, giá trị cố định, tên test; không có thân hàm trừ ranh giới an toàn (thứ tự ghi trong `wipeProject`).
- **Kiểu nhất quán:** `forgetBeforeOf` (Task 1) là thứ Task 2 dùng; `manageRoutes` (Task 3) là nơi 5b, 5d thêm route; `createConfirm` (Task 6) là thứ 5b dùng; `makeScene` và `loadImage` (Task 5) là thứ 5b không cần nhưng `picture-page.js` dùng.
- **Review Focus:** năm dòng, mỗi dòng có test ở task ghi kèm.
- **Tỉ lệ:** ngưỡng và thứ tự quyết định nằm ở đầu; thân task là chữ ký và tên test.
