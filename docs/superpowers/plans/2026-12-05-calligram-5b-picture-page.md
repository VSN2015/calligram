# Calligram 5b: trang tranh, xoá một câu, xuất PNG và HTML, tự cập nhật Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trang tranh làm được nốt phần còn thiếu của màn hình 2: xoá một câu trả lời (gỡ khỏi bản lưu, ghi vào danh sách đã xoá, làm lại bản tóm tắt của phiên), xuất ảnh PNG một cỡ cố định, xuất một file HTML duy nhất mang theo chữ và mở được ở máy nào cũng phóng, bấm, tìm, đổi kiểu được, và tranh còn trong khoảng đang diễn ra tự dày thêm khi Claude trả lời.

**Architecture:** `lib/delete-reply.mjs` làm việc xoá dưới khoá của bộ gom và là nơi duy nhất gọi `addRemoved` (thêm vào `lib/removed.mjs`, cạnh bộ đọc), `deleteSummary` (đã có ở `lib/summary.mjs`) và ghi lại file ngày. `lib/export-html.mjs` dựng file xuất ở máy chủ **từ chính `web/picture.html`** (không có bản sao thứ hai của trang): gộp các mô-đun của `web/js/` thành một script thường duy nhất (file mở từ đĩa không nạp được mô-đun ES), nhúng chữ và ảnh đề bài dưới dạng dữ liệu đã thoát ký tự, và chính sách nội dung dựa trên băm. Trang tranh tách một "nguồn" (`web/js/source.js`: sống qua API, hoặc nhúng trong file xuất) để cùng một mã chạy ở cả hai nơi. PNG vẽ bằng `renderThumb` có sẵn trên một canvas cỡ cố định. Tự cập nhật: trang hỏi một dấu vân rẻ tiền (`lib/stamp.mjs`) mỗi 5 giây, và tải lại khi người dùng đang ở toàn cảnh và không đọc gì, nếu không thì hiện một nút.

**Tech Stack:** Node.js 22+ (ES modules, `node:test`, `node:vm` trong test), JavaScript thuần trên trình duyệt (canvas, `Blob`), không thư viện ngoài, không bước biên dịch cho sản phẩm (việc gộp mô-đun chạy lúc xuất, ở máy chủ).

**Spec:** `docs/superpowers/specs/2026-12-03-calligram-design.md` (tiếng Việt, nguồn chính). Bước 5 (mục 7), phần trang tranh: mục 5.7 ("Xoá một câu trả lời", "Trên file HTML đã xuất"), 5.6 ("Xuất PNG": một cỡ cố định, không mang chữ), 5.5 (màn hình 2: nút `PNG`, `Xuất HTML`, "đang cập nhật"), 5.3 ("Chữ trong bản lưu chỉ được đưa vào trang qua canvas và `textContent`"), 5.2 ("Tôn trọng câu đã xoá"), 2 (mục tiêu 7, 8, 13, 19), 6 (các mục "Xoá một câu", "Xuất HTML", phép thử 2 phần mở file xuất 10 triệu ký tự, "Chữ tạo nên hình"), 8 (cỡ PNG, cách báo chữ mới), 9 (mục 11, 48). **Kế hoạch 5a phải xong trước** (`routes-manage.mjs`, `confirm.js`).

## Phạm vi và các quyết định đã chốt

- **Xoá một câu (spec 5.7):** khoá của một câu là `msg` (cả các khối cùng `msg`, kể cả nằm ở nhiều ngày) hoặc, khi `msg` là null, `uuid` của khối. Trang gửi một trong hai (`{ msg }` hoặc `{ uuid }`), không phân tích chuỗi khoá. Dưới `withLock(paths.lock)` (chờ tối đa 5 giây, quá thì `busy`): (1) `loadRemoved` (hỏng thì dừng, `removed_unreadable`); (2) tìm mọi khối khớp trong các file ngày (không khớp thì `not_found`); (3) **ghi `removed.json` trước** (mỗi khối `{ uuid, msg, at }`); (4) viết lại các file ngày liên quan, bỏ mọi dòng khớp **toàn bộ danh sách đã xoá** (không chỉ mục mới, để một lần chết giữa chừng tự lành ở lần xoá sau), giữ nguyên mọi dòng khác kể cả dòng dở ở cuối; file rỗng thì xoá; (5) `deleteSummary` cho mọi phiên bị chạm, để bộ lập lịch dựng lại bản tóm tắt từ chữ còn lại (carry-over 1 của bước 4: nếu không, chữ đã xoá còn trong bản tóm tắt và được gửi lại ở `<previous_summary>`).
- **PNG (mục 8 của spec: cỡ):** một cỡ cố định, **cạnh dài 2400 điểm ảnh**, cạnh kia theo tỉ lệ ảnh đề bài (làm tròn, tối thiểu 1). Vẽ bằng `renderThumb` với bố cục và cách tô đang chọn, không có làm sáng. Tên file `calligram-<khoảng>[-<ngày>].png`. File PNG không mang chữ ẩn (không khối `tEXt`; `canvas.toBlob` không thêm).
- **HTML:** `GET /api/projects/:slug/pictures/:id/export.html` trả `content-disposition: attachment` (không bao giờ hiển thị trực tiếp dưới chính sách của máy chủ). Dùng chung bộ nạp chữ với `/data` (một hàm `loadPictureData`, cùng quy tắc đóng chặt khi `removed.json` hỏng, cùng trần 10 triệu). `MAX_EXPORT_CHARS = MAX_CHARS` lúc đầu; Task 5 đo mở file 10 triệu ký tự trong Chrome và, nếu không mở nổi, hạ hằng này (spec 6, phép thử 2: "việc xuất có giới hạn riêng thấp hơn, và trang báo rõ khi vượt"). File chứa: mã của trang (gộp), CSS, ảnh đề bài dạng `data:`, chữ, tên dự án, ngày xuất, phiên bản plugin. **Không** chứa khoá, `slug`, đường dẫn dự án, đường dẫn file đề bài.
- **Chính sách nội dung của file xuất:** `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-…'; style-src 'sha256-…'; img-src data:; base-uri 'none'; form-action 'none'">`: không `connect-src` nên mọi kết nối mạng bị chặn (spec 5.7); băm tính trên đúng nội dung các khối. Tải PNG từ file xuất dùng `<a download>` với `blob:` (điều hướng, không bị `default-src` chặn).
- **Thoát ký tự dữ liệu:** `JSON.stringify` rồi thay `<` bằng `<`, U+2028 bằng ` `, U+2029 bằng ` `; khối là `<script type="application/json" id="calligram-data">`, nên không đoạn chữ nào chạy được như mã và không có `</script` thứ hai.
- **Gộp mô-đun:** `bundleModules` chỉ hiểu đúng cú pháp mà `web/js/` đang dùng: `import { a, b as c } from './x.js';` một dòng; `export const|let|function|class|async function`. Mọi thứ khác (`export default`, `export *`, `export { }`, `import x from`, `import()`, `import.meta`, `export let`) làm nó ném lỗi để test báo ngay. Mỗi mô-đun bọc trong hàm riêng nên tên không đụng nhau.
- **Tự cập nhật (mục 8: "Cách báo chữ mới"):** hỏi dấu vân `GET /api/projects/:slug/stamp` mỗi `STAMP_POLL_MS = 5000` (tạm dừng khi trang ẩn). Dấu vân là băm của danh sách file ngày kèm kích thước và `mtime` (xoá một câu cũng làm nó đổi). Chỉ cho tranh đang diễn ra (`data.ongoing`). Khi đổi: nếu người dùng "rảnh" (đang ở toàn cảnh, không mở câu trả lời, ô tìm trống, tiêu điểm không ở ô nhập) và đã qua `MIN_RELOAD_MS = 30000` từ lần nạp thì `location.reload()` (giữ `?q`); nếu không rảnh thì hiện nút "New text arrived. Update picture" và không động tới vị trí đang xem. Mỗi lần dựng lại là một lần nạp trang đầy đủ: chấp nhận vì tranh dựng lại ở 10 triệu chữ mất khoảng 0,6 giây.
- **Dòng "● đang cập nhật":** hiện ở thanh đầu khi trang sống và tranh đang diễn ra.
- **Để kế hoạch sau:** mục "Trí nhớ" và bảng làm tiếp (5c); lời nhắc (5d); kiểm Firefox và Safari mở file xuất (người dùng, Task 7).

## Global Constraints

- Node.js 22 trở lên; không thư viện ngoài, không bước cài đặt hay biên dịch; không nối đường dẫn bằng chuỗi; macOS, Linux, Windows. Mã, chú thích, tên test, commit message viết tiếng Anh.
- Spec 5.7: "Xoá là gỡ mọi đoạn chữ của câu ấy khỏi bản lưu, ghi chúng vào danh sách đã xoá để không bao giờ được nhập lại, và làm lại bản tóm tắt của phiên chứa nó. Trang hỏi lại trước khi xoá, và nhắc rằng file HTML hay PNG đã xuất trước đó không thu hồi được."
- Spec 5.7 (xuất): "File chứa mã của trang tranh, ảnh đề bài, và toàn bộ chữ của tranh tại lúc xuất. Nó mở được bằng cả bốn trình duyệt được hỗ trợ, không cần plugin, không cần mạng, và vẫn phóng to, bấm, tìm, đổi kiểu được."; "File là bản chụp tại lúc xuất: không tự dày thêm và không có thư viện."; "File không kết nối đi đâu. Chính sách nội dung ghi trong file chặn mọi kết nối mạng."; "Chữ được nhúng dưới dạng dữ liệu đã thoát ký tự, để không đoạn chữ nào chạy được như mã."; "Trước khi xuất, trang cảnh báo rõ: ai có file cũng đọc được toàn bộ chữ của tranh."; "File ghi ngày xuất và phiên bản plugin."
- Spec 5.6: "Xuất PNG: một cỡ cố định. File PNG không mang theo chữ để tra lại." Nguyên tắc bất biến áp dụng cho PNG và file xuất: bỏ hết chữ thì mọi điểm ảnh cùng một màu nền.
- Spec 5.3: chữ vào trang chỉ qua canvas và `textContent`; HTML của `web/` không có `<script>` nội tuyến, `style=`, `onclick=` (riêng file xuất do máy chủ dựng có đúng hai khối nội tuyến, có băm trong chính sách); `POST` cần `Origin` cùng nguồn; guard chỉ cho `GET`, `HEAD`, `POST`.
- Spec 5.5: mọi chuỗi trong `web/js/strings.js`, cả hai ngôn ngữ; nút và ô nhập là phần tử thật có nhãn. Lỗi API là JSON `{"error":"<mã>"}`.
- Carry-over 4 của bước 4: mọi `POST` ghi dưới khoá bộ gom có thể trả `503 busy` khi bộ gom đang quét lâu; trang phải nói đó là "thử lại sau một lát", không phải lỗi chung.
- Spec 5.9: nhật ký không có chữ, đường dẫn hay tên thư mục bản ghi phiên.

## Review Focus

Mỗi dòng có test ở task ghi kèm.

1. **Xoá một câu:** câu gồm nhiều khối trải qua nửa đêm; câu có `msg` null; xoá hai lần; `removed.json` hỏng; bộ gom giữ khoá; chết giữa bước 3 và 4; câu là chữ duy nhất của tranh; phiên đã có bản tóm tắt. Câu không bao giờ quay lại (kể cả sau một lần gom thật), bản tóm tắt của phiên biến mất. Pin ở Task 1, 2.
2. **File xuất với chữ thù địch hay khổng lồ:** `</script><script>…`, `<!--`, U+2028, ký tự surrogate lẻ, một đoạn không dấu cách, 10 triệu ký tự. Không đoạn nào thoát khỏi khối dữ liệu; file mở được từ đĩa. Pin ở Task 4, 5.
3. **File xuất rò rỉ:** khoá, `slug`, đường dẫn dự án và đường dẫn file đề bài, chữ đã xoá, bất kỳ URL mạng nào. Không có; chính sách nội dung chặn mạng và băm khớp nội dung. Pin ở Task 4.
4. **Đang đọc thì tranh tự dựng lại:** người dùng đã phóng to, đang xem một câu, đang gõ tìm, hay trang ẩn. Không mất chỗ đang đọc, không tải lại liên tục, nút hiện khi không rảnh. Pin ở Task 6.
5. **PNG:** ảnh đề bài rất dẹt (100:1) hay rất cao, tranh chỉ một hai chữ, không có chữ. Cỡ luôn cạnh dài 2400 và nền phẳng khi không chữ. Pin ở Task 3.

## File Structure

```
lib/removed.mjs        (sửa) addRemoved
lib/delete-reply.mjs   deleteReply
lib/routes-manage.mjs  (sửa) POST /replies/delete
lib/routes.mjs         (sửa) loadPictureData dùng chung, export.html, /stamp
lib/export-html.mjs    bundleModules, buildExportHtml, MAX_EXPORT_CHARS
lib/stamp.mjs          replyStamp
web/js/export.js       PNG_LONG_SIDE, exportSize, exportName, exportPng, downloadBlob
web/js/source.js       liveSource, embeddedSource
web/js/live.js         STAMP_POLL_MS, MIN_RELOAD_MS, updateAction, isIdle
web/js/reply.js        (sửa) deleteBodyFor, deleteErrorKey
web/js/api.js          (sửa) getBlob
web/js/picture-page.js, web/picture.html, web/app.css, web/js/strings.js  (sửa)
test/{delete-reply,export-html,stamp,web-export,web-source,web-live}.test.mjs (mới); removed, routes-manage, routes-data, web-static, browser-picture, browser-invariant (sửa); test/browser-export.test.mjs (mới)
```

---

### Task 1: Gỡ một câu trả lời khỏi bản lưu

**Files:**
- Create: `lib/delete-reply.mjs`
- Modify: `lib/removed.mjs`
- Test: `test/delete-reply.test.mjs`, `test/removed.test.mjs`

**Interfaces:**
- Consumes: `withLock`, `ensureDir`, `writeJsonAtomic`, `writeTextAtomic` (`lib/fsutil.mjs`), `dayFiles` (`lib/corpus.mjs`), `loadRemoved`, `deleteSummary` (`lib/summary.mjs`).
- Produces:
  - `addRemoved(paths, items: { uuid: string, msg: string | null }[], now: Date): void` trong `lib/removed.mjs`: đọc `removed.json` hiện có (hỏng thì ném), ghi lại nguyên tử `{ v: 1, items: [...cũ, ...mới có thêm "at": ISO] }`; bộ đọc `loadRemoved` không đổi (bỏ qua trường thừa).
  - `deleteReply(paths, key: { msg: string } | { uuid: string }, { timeoutMs = 5000, now = new Date() } = {}): Promise<{ ok: true, blocks: number, sessions: string[] } | { ok: false, code: 'bad_key' | 'not_found' | 'removed_unreadable' | 'busy' }>`. `bad_key`: không đúng một trong hai trường, hay giá trị không phải chuỗi 1 đến 200 ký tự. Thứ tự và quy tắc ghi như mục "Xoá một câu" ở trên.

- [ ] **Step 1: Viết test hỏng.**

```js
test('removing a reply by msg takes every block of it out of every day file, records each in removed.json, and leaves other replies and a torn last line untouched', async (t) => {});
test('a reply with msg null is removed by uuid and only that block', async (t) => {});
test('a reply that spans midnight (two day files) is gone from both', async (t) => {});
test('the session summary is deleted so the planner rebuilds it, and other sessions summaries stay', async (t) => {});
test('after deleting, a real sweep over a transcript that still holds the reply does not import it again', async (t) => {});
test('deleting twice gives not_found; a missing key, both keys, an empty or 201-char value give bad_key', async (t) => {});
test('an unreadable removed.json gives removed_unreadable and changes nothing; a held lock gives busy after the timeout and changes nothing', async (t) => {});
test('removed.json is written before the day files: with a rewrite that fails, the reply is still hidden by loadRemoved and the next delete of anything purges the leftover line', async (t) => {});
test('two deletes started together both succeed and both replies are in removed.json', async (t) => {});
// removed.test.mjs
test('addRemoved appends keeping old items, stamps at, and throws when the existing file is unreadable', (t) => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/delete-reply.test.mjs test/removed.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces. Viết lại file ngày bằng `writeTextAtomic` (mode `0600`), giữ nguyên chuỗi dòng không khớp và trạng thái xuống dòng cuối.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/delete-reply.test.mjs test/removed.test.mjs test/sweep.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/delete-reply.mjs lib/removed.mjs test
git commit -m "feat: delete a reply from the archive, record it as removed and drop its session summary"
```

---

### Task 2: Route và nút xoá một câu trên trang tranh

**Files:**
- Modify: `lib/routes-manage.mjs`, `web/js/reply.js`, `web/js/picture-page.js`, `web/picture.html`, `web/js/strings.js`, `web/app.css`
- Test: `test/routes-manage.test.mjs`, `test/web-picture.test.mjs`, `test/browser-picture.test.mjs`

**Interfaces:**
- Consumes: `deleteReply` (Task 1); `createConfirm` (5a); `postJson` (`api.js`); `groups.blocksOf(key)`, `blocks`.
- Produces:
  - `POST /api/projects/:slug/replies/delete`, thân `{ "msg": … }` hoặc `{ "uuid": … }` (tối đa 1024 byte): `200 { ok: true, blocks }`; `400 bad_request` (thân hỏng hay `bad_key`); `404 not_found` (dự án hay câu); `409 removed_unreadable`; `503 busy`. Cùng guard (Origin) như mọi `POST`.
  - `reply.js`: `deleteBodyFor(blocks, groups, key): { msg: string } | { uuid: string } | null` (khối đầu của nhóm có `msg` chuỗi thì `{ msg }`, ngược lại `{ uuid }`; nhóm rỗng thì `null`); `deleteErrorKey(err): string` (`busy` → `reply.err.busy`, `removed_unreadable` → `picture.removed`, `not_found` → `reply.err.gone`, còn lại `err.generic`).
  - Trang: nút `#delete-reply` ("Delete this reply…") trong `#panel`; bấm thì `createConfirm` với thông điệp `reply.deleteMessage` ("This removes the reply from your saved text and from every picture, and its session summary is rebuilt without it. A PNG or HTML file you exported earlier cannot be taken back.") ; xác nhận gọi route rồi `location.reload()`; `not_found` cũng tải lại (đã mất rồi). Khoá chuỗi mới (cả hai ngôn ngữ): `reply.delete`, `reply.deleteMessage`, `reply.deleteConfirm`, `reply.err.busy` ("Calligram is busy saving this project. Try again in a moment."), `reply.err.gone`.

- [ ] **Step 1: Viết test hỏng.**

```js
// routes-manage.test.mjs
test('POST replies/delete removes the reply: the next /data has no trace of it and the response counts the blocks', async (t) => {});
test('bad bodies give 400, an unknown reply or project 404, a corrupt removed.json 409, a held lock 503, and a POST without Origin 403', async (t) => {});
// web-picture.test.mjs
test('deleteBodyFor sends msg when the block has one and uuid when msg is null, and null for an unknown key', () => {});
test('deleteErrorKey maps busy, removed_unreadable, not_found and anything else to their own keys', () => {});
// browser-picture.test.mjs
test('the panel has a labelled delete button and every new key exists in en and vi', { skip }, async (t) => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/routes-manage.test.mjs test/web-picture.test.mjs test/browser-picture.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces. Nút bị khoá trong lúc chờ (chống bấm đôi); lỗi hiện trong khung xác nhận.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/routes-manage.test.mjs test/web-picture.test.mjs test/browser-picture.test.mjs test/web-static.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib web test
git commit -m "feat: delete a reply from the picture page after a confirmation that says exports cannot be recalled"
```

---

### Task 3: Xuất PNG

**Files:**
- Create: `web/js/export.js`
- Modify: `web/js/picture-page.js`, `web/picture.html`, `web/js/strings.js`, `test/web-static.test.mjs` (thêm `export` vào danh sách mô-đun thuần `PURE`)
- Test: `test/web-export.test.mjs`, `test/browser-invariant.test.mjs`, `test/browser/invariant.js`

**Interfaces:**
- Consumes: `renderThumb` (`renderer.js`), `STYLES`.
- Produces: `export.js` (thuần khi import): `PNG_LONG_SIDE = 2400`; `exportSize(aspect): { w, h }` (cạnh dài `2400`, cạnh kia `max(1, round(2400 / aspect))` hoặc `max(1, round(2400 * aspect))`; `aspect` không hữu hạn hay ≤ 0 thì 1,6); `exportName(range, ext): string` = `calligram-<kind>[-<anchor>].<ext>` (kind trong `day|week|month|all`, anchor đúng dạng `YYYY-MM-DD`; không hợp lệ thì `calligram-picture.<ext>`; `ext` chỉ `png` hay `html`); `async exportPng({ layout, sampler, style }): Promise<Blob>` (canvas `exportSize(sampler.aspect)`, `renderThumb(canvas, { source: layout, sampler, style })`, `canvas.toBlob(..., 'image/png')`; `null` thì ném `Error('png_failed')`); `downloadBlob(blob, name): void` (`<a download>` với `URL.createObjectURL`, thu hồi sau khi bấm). Trang có nút `#export-png` ("PNG"), bấm thì tải; lỗi hiện ở `#action-error` bằng `picture.pngFailed`.

- [ ] **Step 1: Viết test hỏng.**

```js
// web-export.test.mjs
test('exportSize gives a 2400 long side for any aspect: 1.6 -> 2400x1500, 100 -> 2400x24, 0.01 -> 24x2400, NaN -> 2400x1500; the short side is never below 1', () => {});
test('exportName follows the range and refuses anything else: day/2026-12-03 -> calligram-day-2026-12-03.png, all -> calligram-all.png, a hostile anchor or kind -> calligram-picture.png, ext html or png only', () => {});
// browser-invariant.test.mjs: invariant.js gains the cases 'export' for all three styles
test('exporting a picture with every letter replaced by a space gives one flat colour at 2400 pixels on the long side, for each style', { skip }, async (t) => {});
```

Cập nhật `test/browser/invariant.js`: thêm ca `export` (kích thước `exportSize(1.6)`) cho ba cách tô, và số ca mong đợi trong `browser-invariant.test.mjs` (12 thành 15, bảng kích thước thêm `export: [2400, 1500]`).

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/web-export.test.mjs test/browser-invariant.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/web-export.test.mjs test/browser-invariant.test.mjs test/web-static.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add web test
git commit -m "feat: export the picture as a PNG of one fixed size"
```

---

### Task 4: Dựng file HTML xuất ở máy chủ

**Files:**
- Create: `lib/export-html.mjs`
- Modify: `lib/routes.mjs`
- Test: `test/export-html.test.mjs`, `test/routes-data.test.mjs`

**Interfaces:**
- Consumes: `web/picture.html`, `web/app.css`, `web/js/*.js`; `exportName` (Task 3, import từ `../web/js/export.js` như `lib/recall.mjs` đã import `fold.js`); `loadPictureData` (xem dưới); `pluginVersion` (`lib/version.mjs`).
- Produces:
  - `lib/routes.mjs`: tách `dataRoute` thành `loadPictureData(ctx, paths, slug, picture): { status: 200, body } | { status: 413 | 503, body: { error, ... } }` (đúng quy tắc hiện tại), `dataRoute` gọi nó. Hành vi của `/data` không đổi (test cũ giữ nguyên).
  - `bundleModules(webDir, entry): string`: đọc `entry`, theo `from './x.js'` thu mọi phụ thuộc, sắp theo thứ tự phụ thuộc, bọc mỗi mô-đun trong một hàm (`import` thành gán từ bảng mô-đun đã chạy, `export` thành trả về), kết thúc bằng việc chạy `entry`. Ném `Error` có tên mô-đun và dòng khi gặp cú pháp ngoài tập đã chốt, hay chu trình phụ thuộc.
  - `MAX_EXPORT_CHARS`; `buildExportHtml({ webDir, version, exportedAt: Date, data, subject: { ext, bytes } }): string`: lấy `web/picture.html`, (1) thay thẻ `<script type="module" src="/app/js/picture-page.js"></script>` và `<link rel="stylesheet" href="/app/app.css">` (mỗi thẻ phải thấy đúng một lần, không thì ném), (2) chèn `<meta http-equiv="Content-Security-Policy">` làm phần tử đầu của `<head>`, (3) chèn `<style>` chứa CSS, (4) trước `</body>` thêm khối dữ liệu `application/json` (id `calligram-data`, thân `{ v: 1, exportedAt, version, record, data, imageUrl }` với `record` chỉ còn `{ id, range, style, subject: { kind, phrase? } }`, `data` là phần thân của `/data` với `project` chỉ còn `{ name }` (bỏ `slug`), `picture` thu về cùng dạng với `record` (bỏ `subject.file`), `ongoing: false` và `sessionMedian: null`, `imageUrl` dạng `data:<mime>;base64,…`) rồi `<script>` đã gộp. Băm `sha256` (base64) của đúng nội dung từng khối vào chính sách (`script-src`, `style-src`).
  - `GET /api/projects/:slug/pictures/:id/export.html`: bản ghi đã `settle` phải `ready` (không thì `409 not_ready`); `loadPictureData` lỗi thì trả đúng lỗi của nó; `chars > MAX_EXPORT_CHARS` thì `413 too_big_to_export`; thành công `200`, `content-type: text/html; charset=utf-8`, `content-disposition: attachment; filename="<exportName(range, 'html')>"`, `x-content-type-options: nosniff`.

- [ ] **Step 1: Viết test hỏng.**

```js
test('bundleModules turns web/js into one classic script: it parses with vm.Script, has no import or export statement left, and running the text.js entry in a vm context exposes working exports', () => {});
test('bundleModules refuses export default, export *, export { }, import x from, dynamic import, import.meta, export let and a dependency cycle, naming the module', () => {});
test('the export holds every character: parsing the data block gives back the blocks byte for byte, including Vietnamese, CJK, emoji and a lone surrogate', () => {});
test('hostile text ("</script><script>window.pwned=1</script>", "<!--", U+2028) cannot leave the data block: the file has exactly three "</script" (data block, bundle) plus none from the text, and no "<" survives inside the data block', () => {});
test('the policy is exactly default-src none, script-src and style-src by the sha256 of the real inline blocks, img-src data:, base-uri none, form-action none, with no connect-src, and the hashes match an independent computation', () => {});
test('the file carries no token, no slug, no project path, no subject file path, no http(s) URL, and states the export date and the plugin version', () => {});
test('the route sends an attachment with a safe filename, refuses a picture that is not ready (409), a corrupt removed.json (503), a range over MAX_EXPORT_CHARS (413), and never includes a removed reply', async (t) => {});
test('buildExportHtml throws when picture.html no longer contains the two tags it replaces', () => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/export-html.test.mjs test/routes-data.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/export-html.test.mjs test/routes-data.test.mjs test/routes-pictures.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib test
git commit -m "feat: build a single-file HTML export with escaped data and a hash-based content policy"
```

---

### Task 5: Chế độ "xuất" của trang tranh, nút xuất HTML và phép đo 10 triệu ký tự

**Files:**
- Create: `web/js/source.js`, `test/browser-export.test.mjs`
- Modify: `web/js/picture-page.js`, `web/picture.html`, `web/app.css`, `web/js/api.js`, `web/js/strings.js`, `test/web-static.test.mjs` (thêm `source` vào `PURE`), `lib/export-html.mjs` (chỉ `MAX_EXPORT_CHARS` nếu phép đo buộc)
- Test: `test/web-source.test.mjs`, `test/browser-export.test.mjs`, `test/web-static.test.mjs`

**Interfaces:**
- Consumes: `buildExportHtml`, route `export.html` (Task 4); `createConfirm` (5a); `getJson`; `downloadBlob`, `exportName` (Task 3).
- Produces:
  - `api.js`: `getBlob(path): Promise<Blob>` (cùng lỗi `ApiError` như `getJson`, mã từ thân JSON khi không `ok`).
  - `source.js`: `readEmbedded(doc): object | null` (đọc `#calligram-data`, `JSON.parse`, yêu cầu `v === 1` và có `record`, `data`, `imageUrl`; mọi lỗi → `null`); `liveSource(base, api = { getJson }): { live: true, record(), data(), imageUrl }`; `embeddedSource(embedded): { live: false, record(), data(), imageUrl, exportedAt, version }`. `record()` và `data()` trả lời hứa với cùng hình dạng như hai route tương ứng.
  - `picture-page.js`: lấy nguồn một lần (`readEmbedded(document)` có thì `embeddedSource`, không thì `liveSource`), và ở chế độ nhúng đặt `document.body.dataset.mode = 'export'`, bỏ qua `watchWorker`, `showStatus`, `wireRecovery`, đánh dấu `opened`, tự cập nhật, bảng gợi ý, nút xoá, nút xuất; tên dự án và khoảng lấy từ dữ liệu nhúng; `#exported-line` ("Exported {date} with Calligram {version}. This file is a snapshot: it does not update.") hiện; liên kết "← Library" ẩn. Các phần tử chỉ dành cho trang sống mang lớp `live-only`, và `body[data-mode="export"] .live-only { display: none }` trong `app.css`.
  - Nút `#export-html` ("Export HTML") mở `#export-warning` (qua `createConfirm`) với thông điệp `export.warning` ("Anyone who has this file can read all the text of this picture. Share it only with people you trust."); xác nhận gọi `getBlob(base + '/export.html')` rồi `downloadBlob(blob, exportName(range, 'html'))`. Lỗi: 413 `too_big_to_export` → `export.tooBig`; 503 → `reply.err.busy`; còn lại `err.generic`. Khoá chuỗi mới: `export.html`, `export.warning`, `export.confirm`, `export.tooBig`, `export.line`, `picture.pngFailed`, `picture.exportPng`.

- [ ] **Step 1: Viết test hỏng.**

```js
// web-source.test.mjs
test('readEmbedded returns null for a missing block, bad JSON, a wrong version and a missing field, and the parsed object otherwise', () => {});
test('liveSource asks the two routes and exposes the subject URL; embeddedSource answers from memory and says it is not live', async () => {});
// browser-export.test.mjs (Chrome, skip when absent): build the file with buildExportHtml from a sandbox project, write it to a temp dir, open it with file://
test('the exported file opens from disk with no server: data-state becomes ready, the canvas draws letters, search finds a word, and the live-only controls are hidden', { skip }, async (t) => {});
test('hostile text in the export shows as plain text in the reply panel and runs nothing (window.pwned stays undefined)', { skip }, async (t) => {});
test('the live page and the exported page produce the same sharpness line for a snapshot that is not ongoing', { skip }, async (t) => {});
test('MEASURE: an export with 10,000,000 characters opens from disk and reaches ready within the budget; the test prints the time and file size', { skip: skip || !process.env.CALLIGRAM_BIG }, async (t) => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/web-source.test.mjs test/browser-export.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces. Phép đo 10 triệu ký tự chạy bằng `CALLIGRAM_BIG=1 node --test test/browser-export.test.mjs` (dùng dữ liệu giả như phép thử 2 trước đây). Nếu Chrome không tới `ready` trong ngân sách của `runPage` (60 giây), hạ `MAX_EXPORT_CHARS` xuống cỡ lớn nhất qua được (thử 5 triệu, 2 triệu) và thêm khoá chuỗi `export.tooBig` đã có; ghi con số vào spec ở Task 7.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/web-source.test.mjs test/browser-export.test.mjs test/browser-picture.test.mjs test/web-static.test.mjs test/web-strings.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add web lib test
git commit -m "feat: export the picture as one HTML file that opens from disk and a page that runs from embedded data"
```

---

### Task 6: Tự cập nhật

**Files:**
- Create: `lib/stamp.mjs`, `web/js/live.js`
- Modify: `lib/routes.mjs`, `web/js/picture-page.js`, `web/picture.html`, `web/app.css`, `web/js/strings.js`, `test/web-static.test.mjs` (thêm `live` vào `PURE`)
- Test: `test/stamp.test.mjs`, `test/web-live.test.mjs`, `test/routes-data.test.mjs`, `test/browser-picture.test.mjs`

**Interfaces:**
- Consumes: `dayFiles` (`lib/corpus.mjs`), `getJson`.
- Produces:
  - `replyStamp(paths): string`: băm ngắn (`sha1` hex, 12 ký tự) của `<tên>:<kích thước>:<mtimeMs>` cho từng file ngày theo thứ tự tên; không có file thì băm của chuỗi rỗng; không ném.
  - `GET /api/projects/:slug/stamp` → `200 { stamp }`, `404 not_found` (dự án không có `project.json`).
  - `live.js` (thuần): `STAMP_POLL_MS = 5000`, `MIN_RELOAD_MS = 30000`; `isIdle({ scale, selected, query, inputFocused }): boolean` (đúng khi `scale <= 1.001`, không có câu chọn, `query` trống, tiêu điểm không ở ô nhập); `updateAction({ changed, idle, sinceLoadMs }): 'none' | 'reload' | 'offer'` (`!changed` → `none`; `!idle` → `offer`; `sinceLoadMs < MIN_RELOAD_MS` → `none`; còn lại `reload`).
  - Trang: lấy dấu vân **trước** khi nạp `/data` (để không lỡ thay đổi chen giữa); nếu `data.ongoing` và nguồn sống thì vòng lặp tuần tự hỏi mỗi `STAMP_POLL_MS`, tạm dừng khi `document.hidden`, bỏ qua lỗi mạng; theo `updateAction`: `reload` thì `location.reload()`, `offer` thì hiện `#update-offer` (nút "New text arrived. Update picture", `live-only`) và dừng hỏi; `#live` ("● Updating as Claude replies", `role="status"`, `live-only`) hiện ở thanh đầu. Khoá chuỗi mới: `live.updating`, `live.offer`.

- [ ] **Step 1: Viết test hỏng.**

```js
// stamp.test.mjs
test('the stamp changes when a reply is appended, when a day file is rewritten shorter (a reply deleted), and when a day file appears; it does not change when nothing does', () => {});
test('the stamp of an empty or missing replies folder is stable and never throws', () => {});
// web-live.test.mjs
test('updateAction table: unchanged -> none; changed and busy -> offer; changed, idle, under 30 s -> none; changed, idle, 30 s or more -> reload', () => {});
test('isIdle is false when zoomed, when a reply is selected, when the query is not blank, or when an input has focus', () => {});
// routes-data.test.mjs
test('GET /stamp returns the stamp of the project, 404 for an unknown one, and the same value twice in a row', async (t) => {});
// browser-picture.test.mjs
test('an ongoing picture on the live page shows the "updating" status and a past one does not; the exported page never shows it', { skip }, async (t) => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/stamp.test.mjs test/web-live.test.mjs test/routes-data.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/stamp.test.mjs test/web-live.test.mjs test/routes-data.test.mjs test/browser-picture.test.mjs test/web-static.test.mjs` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib web test
git commit -m "feat: an ongoing picture updates itself when new text is saved, without taking the reader's place"
```

---

### Task 7: Kiểm chứng 5b (người dùng chạy phần B)

**Files:**
- Modify: `docs/superpowers/specs/2026-12-03-calligram-design.md` (một dòng ở mục 6, và con số `MAX_EXPORT_CHARS` nếu đổi)

- [ ] **Step 1: Tự động.** `npm test` → mọi test qua, 0 hỏng. `claude plugin validate .` → qua. Quét tĩnh: `grep -rn "innerHTML" web` → không dòng nào; `grep -rn "http://\|https://" lib/export-html.mjs` → chỉ có trong chú thích hay không có; `grep -rn "sweep.mjs" lib/delete-reply.mjs lib/stamp.mjs lib/export-html.mjs` → không dòng nào.
- [ ] **Step 2: Phần A (người triển khai).** Với dữ liệu giả 10 triệu ký tự chạy `CALLIGRAM_BIG=1 node --test test/browser-export.test.mjs`; ghi thời gian tới `ready`, cỡ file, và `MAX_EXPORT_CHARS` cuối cùng. Xuất một tranh thật nhỏ, mở bằng `file://` với mạng tắt, kiểm Console không có lỗi chính sách ngoài những chỗ mong đợi.
- [ ] **Step 3: Phần B (người dùng, dự án thật).** (a) Xoá một câu trả lời thử rồi tìm lại chính nó (lệnh `/calligram:recall` và ô tìm trên trang): không thấy; mở `~/.calligram/projects/<slug>/summaries/`: bản tóm tắt của phiên đó biến mất rồi được dựng lại (sau tối đa vài phút) và không chứa chữ đã xoá. (b) Bấm PNG: file đúng cỡ, nhìn là tranh bằng chữ. (c) Xuất HTML, gửi sang máy khác hoặc Firefox và Safari: phóng, bấm, tìm, đổi kiểu được; ghi trình duyệt nào không mở. (d) Để một tranh của hôm nay mở, dùng Claude Code trả lời một lượt: tranh tự dày thêm khi ở toàn cảnh, hiện nút khi đang phóng.
- [ ] **Step 4: Ghi.** Thêm vào spec mục 6: "Kiểm chứng 5b (<ngày>): `npm test` <n> qua; file xuất 10 triệu ký tự: <thời gian> <cỡ> <giới hạn cuối>; phần B: <đạt hoặc trình duyệt hỏng>." Nếu một trình duyệt hỏng thì ghi đúng như spec 6 yêu cầu ("ghi rõ trình duyệt đó chưa được hỗ trợ, ngay trên trang và trong tài liệu") và hỏi lại người dùng.
- [ ] **Step 5: Commit**

```bash
git add docs/superpowers/specs/2026-12-03-calligram-design.md
git commit -m "docs: record the verification of reply deletion, exports and live update"
```

---

## Self-review (đã chạy)

- **Phủ spec:** xoá một câu (gỡ khỏi bản lưu, danh sách đã xoá, bản tóm tắt làm lại, hỏi lại, nhắc file đã xuất: Task 1, 2); PNG một cỡ, không chữ ẩn, nền phẳng khi không chữ (Task 3); HTML: mã trang, ảnh, chữ, mở từ đĩa ở bốn trình duyệt (Task 4, 5, 7), không kết nối (chính sách, Task 4), thoát ký tự (Task 4), cảnh báo trước khi xuất (Task 5), ngày xuất và phiên bản (Task 4, 5), bản chụp không tự dày (Task 5); tự dày thêm cho tranh đang diễn ra và "● đang cập nhật" (Task 6); phép thử 2 phần 10 triệu ký tự (Task 5, 7). Carry-over 1 và 4 của bước 4 ở Task 1, 2.
- **Quét bước:** mỗi bước nêu chữ ký, giá trị spec cố định (cạnh 2400, 5 giây, 30 giây, băm, các chuỗi cảnh báo), tên test; không có thân hàm.
- **Kiểu nhất quán:** `exportName` (Task 3) được Task 4 và 5 dùng; `loadPictureData` (Task 4) là thứ route export dùng; `readEmbedded`/`embeddedSource` (Task 5) khớp hình dạng `{ record, data, imageUrl }` mà `buildExportHtml` (Task 4) tạo; `deleteReply` (Task 1) là thứ Task 2 gọi; `createConfirm` của 5a dùng ở Task 2 và 5.
- **Review Focus:** năm dòng, mỗi dòng có test ở task ghi kèm.
- **Tỉ lệ:** các giá trị quyết định nằm ở đầu; thân task là chữ ký và tên test.
