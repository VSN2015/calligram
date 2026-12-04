# Calligram 2: Tiến trình nền và trang tranh Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Một tiến trình nền cục bộ (chỉ nghe `127.0.0.1`, có khoá bí mật) do hook SessionStart bật, phục vụ một trang web nơi người dùng tải một ảnh lên, tạo tranh ghép chữ từ chữ đã lưu của một dự án, rồi xem tranh: phóng to thu nhỏ từ toàn cảnh tới đọc được chữ, bấm vào chữ để thấy nguyên văn câu trả lời, tìm (không phân biệt hoa thường và dấu), đổi ba cách tô, và có dòng cùng thang độ nét.

**Architecture:** `lib/server.mjs` là một máy chủ `node:http` nhỏ: mọi yêu cầu qua `lib/guard.mjs` (Host, Origin, khoá), rồi tới `lib/routes.mjs` (API đọc bản lưu và nhận ảnh) hoặc file tĩnh trong `web/`. `lib/worker.mjs` giữ đúng một bản tiến trình chạy (khoá khởi động, `worker.json`, tự thoát khi mã bị gỡ); `bin/worker.mjs` là điểm vào, được hook và `bin/open.mjs` bật tách rời. Tiến trình nền không bao giờ import bộ gom. Trình duyệt nhận toàn bộ chữ của một tranh một lần; `web/js/` gồm các mô-đun thuần (tách ký tự, lưới ô, phóng thu, tìm, độ nét: chạy được trong Node để kiểm thử) và các mô-đun vẽ canvas theo bản mẫu đã duyệt (một cách vẽ cho mọi mức phóng, chữ đại diện cho khối chữ khi nhìn xa, dùng lại hình cũ khi đang kéo).

**Tech Stack:** Node.js 22+ (ES modules, chỉ dùng thư viện có sẵn của Node), JavaScript thuần trong trình duyệt (module ES, canvas 2D, `Intl.Segmenter`), `node:test`. Không thư viện ngoài, không bước biên dịch.

**Spec:** `docs/superpowers/specs/2026-12-03-calligram-design.md` (tiếng Việt, là nguồn chính). Kế hoạch này làm bước 2 của mục 7, gồm: mục 5.3 (tiến trình nền, bảo mật), 5.4 phần tải ảnh lên, 5.5 màn hình 2 (cùng một trang khởi đầu tối giản để tạo tranh), 5.6 (dựng tranh, gồm nguyên tắc bất biến "chữ tạo nên hình"), 5.7 phần "Trên tranh", 5.9 (`worker.json`, `token`, `pictures/`, `subjects/`), 5.10 (tiến trình nền không chạy, bộ gom tự dừng vì dữ liệu hỏng), 5.12 phần độ nét và thang, các dòng tương ứng của mục 6, và phép thử sớm 2. Kế hoạch 1 (bộ gom chữ, đã merge) nằm ở `docs/superpowers/plans/2026-12-03-calligram-1-collector.md`; các mô-đun của nó được dùng lại, không viết lại. Bản mẫu tham khảo (không phải mã sản phẩm), cùng ở `docs/superpowers/specs/`: `2026-12-04-calligram-mockup-text-only.html` (ba cách tô, phép thử "Bỏ hết chữ"), `2026-12-03-calligram-mockup-zoom.html`, `2026-12-03-calligram-mockup.html` (hàm `cells()`), `2026-12-03-calligram-mockup-sharpness-ladder.html`.

## Phạm vi và các quyết định đã chốt

- **Ba cách tô trên lưới ô:** chữ phát sáng (`glow`, `paintGlow`), chữ đậm lấp ô (`fill`, `paintFill`) và chữ mực trên giấy (`paper`, `paintPaper`). Cách tô thứ tư "chữ chạy theo nét" (`2026-12-04-calligram-mockup-flow.html`, phông Amatic SC) **không** nằm trong kế hoạch này vì phóng xa với chữ đại diện và bấm để xem nguyên văn của nó chưa được thiết kế.
- **Cách tô mặc định (CHỜ NGƯỜI DÙNG QUYẾT):** spec chưa chọn. Kế hoạch này dùng `glow`. Chỗ đổi nằm ở một dòng: `DEFAULT_STYLE` trong `lib/pictures.mjs` (Task 7); máy chủ dùng giá trị này khi trang không chọn cách tô (ô chọn của trang khởi đầu có lựa chọn "mặc định"), nên không có chỗ nào khác phải sửa.
- **Chỉ dùng ảnh tải lên.** Claude chạy ngầm để vẽ đề bài (mục 5.4) là bước 3; cột `subject.kind` chỉ nhận `upload` ở kế hoạch này.
- **Trang khởi đầu tối giản.** Thư viện đầy đủ (ảnh thu nhỏ, dấu ●, xoá tranh, xoá dữ liệu dự án, thông báo "đã nhập bao nhiêu câu") là bước 5. Kế hoạch này chỉ làm một trang có ô chọn dự án, ô tải ảnh cùng khoảng thời gian và cách tô, và danh sách tranh dạng liên kết, để bước 2 dùng được thật.
- **Chữ mới không tự đổ vào trang đang mở** (tự cập nhật là bước 5); trang nạp chữ một lần khi mở.
- **Ảnh thu nhỏ** chỉ có trên thang độ nét (mục 5.12), vẽ bằng chính chữ của tranh và qua cùng phép thử bất biến. Ảnh thu nhỏ của thư viện dùng lại hàm này ở bước 5.
- **Để kế hoạch sau:** cách tô "chữ chạy theo nét" cùng chữ đại diện và bấm-xem-nguyên-văn của nó; xoá một câu và xoá dữ liệu dự án; xuất PNG và HTML; bảng gợi ý làm tiếp và lời nhắc trong Claude Code; Claude chạy ngầm và lọc SVG (bước 3); lệnh tìm, lệnh đọc, `recall`, trí nhớ (bước 4); đóng gói, tài liệu, kiểm thử ba hệ điều hành (bước 6).

## Global Constraints

- Node.js 22 trở lên là yêu cầu duy nhất ngoài Claude Code. Không thư viện ngoài, không bước cài đặt, không bước biên dịch (spec 5.1). Mã trình duyệt là JavaScript thuần; các file `web/js/*.js` không có `import` nào ngoài chính chúng, và những file "thuần" không đụng `document` hay `window` khi được import, để `node --test` nạp được.
- macOS, Linux, Windows: không nối đường dẫn bằng chuỗi, dùng `node:path`. Trình duyệt hỗ trợ: Chrome, Edge, Firefox, Safari (bản hiện hành); không có trình duyệt điện thoại.
- Mã, chú thích, tên test và commit message viết tiếng Anh. Giao diện có tiếng Anh (mặc định) và tiếng Việt, chọn theo ngôn ngữ trình duyệt; mọi chuỗi hiển thị nằm trong một bảng chuỗi duy nhất `web/js/strings.js` (spec 5.5).
- Mọi nút và ô nhập là phần tử thật có nhãn, dùng được bằng bàn phím. Chữ trong bảng câu trả lời chọn và chép được.
- **Tiến trình nền chỉ nghe `127.0.0.1`.** Mọi yêu cầu phải mang khoá bí mật; khoá tạo ở lần chạy đầu, lưu ở `~/.calligram/token` (chỉ chủ máy đọc được); trình duyệt nhận khoá qua đường dẫn mở lần đầu rồi giữ bằng cookie `HttpOnly`, `SameSite=Strict`. Từ chối yêu cầu có `Host` không phải địa chỉ cục bộ của chính nó. Yêu cầu thay đổi dữ liệu phải có `Origin` cùng nguồn. Không bật CORS.
- Mọi trang kèm chính sách nội dung chặt: chỉ nạp script và style từ chính máy chủ này, không script viết thẳng trong trang, không cho trang khác nhúng vào khung (chuỗi chính xác ở Task 3). Vì vậy HTML của `web/` không có `<script>` nội tuyến, thuộc tính `style=` hay `onclick=`; kích thước động đặt bằng CSSOM trong JS.
- Tên file do máy chủ tự sinh; không dùng tên file hay đường dẫn do trình duyệt gửi lên. Ảnh tải lên: PNG, JPEG, WebP, GIF, nhận diện bằng nội dung file chứ không bằng đuôi hay `Content-Type`; không nhận SVG; giới hạn dung lượng 10 MiB (`MAX_UPLOAD_BYTES`); khi phục vụ lại gửi đúng kiểu nội dung và `X-Content-Type-Options: nosniff`.
- Chữ trong bản lưu chỉ được đưa vào trang qua canvas và `textContent`, không bao giờ qua `innerHTML`.
- **Tiến trình nền không bao giờ tự gom chữ** (spec 5.2): không module nào của nó import `lib/sweep.mjs`. Nó không kết nối tới máy nào khác ngoài `127.0.0.1` của chính nó, không số liệu sử dụng.
- Khoá không bao giờ xuất hiện trong lời Claude: `bin/open.mjs` chỉ in một dòng báo đã mở, không in địa chỉ. Nhật ký chỉ ghi số lượng, tên thư mục dữ liệu của dự án và mã lỗi (quy tắc của kế hoạch 1): không ghi khoá, đường dẫn hay chữ.
- **Chữ tạo nên hình** (spec 5.6, đứng trên mọi lựa chọn thẩm mỹ): bỏ hết chữ thì mọi điểm ảnh cùng một màu nền, ở toàn cảnh, ở mức phóng gần và ở ảnh thu nhỏ; màu chỉ nằm ở màu của chữ; không ô màu, khối mực, vệt màu hay ảnh mờ phía sau; hiệu ứng chỉ dựng từ chính các nét chữ đã vẽ (quầng sáng của chữ phát sáng). Làm sáng một câu trả lời hay chỗ tìm thấy cũng chỉ bằng cách đổi màu của chính các chữ đó.
- **Một cách vẽ cho mọi mức phóng** (spec 5.6): luôn vẽ bằng chữ, cùng một bảng màu; khi chữ thật nhỏ hơn 5 điểm ảnh CSS, mỗi chữ trên màn hình đại diện cho một khối `k x k` chữ thật và lấy chữ đầu khối. Chỉ vẽ phần đang thấy; lúc kéo hay cuộn dùng lại hình vừa vẽ, vẽ nét lại sau 140 ms yên.
- **Không sót chữ:** lưới ô chứa đủ mọi ký tự của khoảng thời gian (hàm `cells()` của bản mẫu làm tròn xuống và bỏ chữ cuối: phải dùng `ceil` cho số hàng). Chữ tách theo cụm ký tự hiển thị (`Intl.Segmenter`); ký tự rộng (Trung, Nhật, Hàn, emoji) chiếm hai ô; khoảng trắng liền nhau gộp thành một dấu cách; chữ giữ nguyên, không chuẩn hoá NFC, kể cả ký hiệu Markdown.
- Sức chứa: toàn bộ chữ của một tranh được nạp một lần; `MAX_CHARS = 10_000_000` ký tự; vượt thì trang báo rõ và đề nghị khoảng hẹp hơn.
- Độ nét: các nấc `LEVELS = [2000, 8000, 32000, 128000, 512000, 2000000, 8000000]` chữ; dưới 2.000 là "bản phác"; độ nét không đổi cách vẽ; thang chỉ hiện tới hai nấc trên chỗ đang đứng; chỉ nấc đang ở và nấc kế tiếp có ảnh nhỏ; thang và bảng câu trả lời dùng chung cột phải, thang nhường chỗ khi bảng mở. Tranh của khoảng đã qua chỉ ghi độ nét đã đạt.
- Tìm không phân biệt hoa thường và dấu ("sua loi" khớp "sửa lỗi"); hàm gấp chuỗi `foldText` ở `web/js/fold.js` là chỗ duy nhất định nghĩa việc so khớp này, để lệnh tìm ở kế hoạch 4 import lại.
- Tuần từ thứ Hai tới Chủ nhật, ngày và tháng theo lịch của máy; khoảng của tranh cố định từ lúc tạo.

## Review Focus

Những tình huống spec ngụ ý nhưng danh sách kiểm thử của nó không gọi tên, dễ gây hại nhất đứng trước. Mỗi dòng có test ở task ghi kèm.

1. **Chữ lưu sẵn có nội dung thù địch hoặc quái đi vào trang:** `</script>`, `<img src=x onerror=...>`, một đoạn rất dài không có khoảng trắng, một `msg` tên `__proto__` hoặc `constructor`, ký tự surrogate lẻ, ký tự điều khiển. Phải hiện như chữ thường (canvas và `textContent`), không làm hỏng việc gom nhóm câu trả lời. Pin ở Task 7 (`msg` lạ qua API), Task 9 (`groupReplies`, ký tự lạ), Task 13 (quét tĩnh không có `innerHTML`).
2. **Ô và chữ lệch nhau ở mép:** ký tự rộng nằm ở cột cuối của một hàng, cụm emoji nối bằng ZWJ, dấu tổ hợp, hàng cuối chỉ đầy một phần, tranh chỉ một hai chữ, ảnh đề bài rất dẹt hay rất cao. Hậu quả: bấm nhầm câu trả lời, mất chữ cuối, tranh trống. Pin ở Task 9, Task 10.
3. **Ảnh tải lên lạ:** ảnh một điểm ảnh, ảnh PNG có nền trong suốt, GIF động, file bị cắt cụt, file `.png` thực ra là HTML hay SVG, ảnh không đọc được. Không được tạo tranh hỏng im lặng; phải báo rõ. Pin ở Task 7 (nhận diện bằng nội dung), Task 14 (nền trong suốt đọc ra màu trắng), Task 16 (ảnh không giải mã được).
4. **Bản lưu đổi trong lúc đọc, hoặc rỗng:** dòng cuối đang ghi dở, một file ngày biến mất, khoảng không có chữ nào, khoảng vắt qua tháng và năm, tuần mà ngày mốc là Chủ nhật, chữ của dự án khác. Pin ở Task 7 (khoảng), Task 8 (nạp chữ), Task 16 (trạng thái rỗng).
5. **Trạng thái tiến trình nền lạ:** `worker.json` cũ trỏ tới mã tiến trình đã chết, hoặc đã bị hệ điều hành cấp cho chương trình khác; hai phiên Claude Code bật cùng lúc; bản cũ của plugin còn chạy; cổng mặc định bị chương trình khác giữ; thư mục plugin bị gỡ. Không được có hai bản chạy, không được giết tiến trình lạ, hook không được chờ. Pin ở Task 5, Task 6.

## File Structure

```
.claude-plugin/plugin.json       không đổi (skills/ được nạp theo quy ước thư mục)
skills/open/SKILL.md             skill /calligram:open: chạy bin/open.mjs, chỉ báo "đã mở"
bin/worker.mjs                   điểm vào của tiến trình nền (do hook và open bật tách rời)
bin/open.mjs                     bật tiến trình nền nếu cần, mở trình duyệt, in một dòng
lib/paths.mjs                    (sửa) tokenPath, workerJsonPath, workerLockPath, projectPaths.pictures/.subjects
lib/binding.mjs                  (sửa) export readBinding
lib/hook.mjs                     (sửa) SessionStart bật tiến trình nền khi chưa chạy
lib/token.mjs                    khoá bí mật: tạo, đọc, so sánh an toàn
lib/version.mjs                  phiên bản plugin đọc từ .claude-plugin/plugin.json
lib/guard.mjs                    luật yêu cầu (Host, Origin, khoá), cookie, chính sách nội dung
lib/server.mjs                   máy chủ node:http: guard, file tĩnh, trao khoá, listen 127.0.0.1
lib/routes.mjs                   các đường API
lib/worker.mjs                   một bản duy nhất, worker.json, tự thoát, bật tách rời
lib/open.mjs                     runOpen, formatOpenResult, openUrl
lib/images.mjs                   nhận diện ảnh bằng nội dung, giới hạn dung lượng
lib/pictures.mjs                 khoảng thời gian, bản ghi tranh, ảnh đề bài
lib/corpus.mjs                   nạp chữ của một khoảng, trần 10 triệu, số chữ một phiên thường
lib/diagnose.mjs                 danh sách dự án, tình trạng "chữ không được lưu"
web/index.html, web/picture.html, web/app.css
web/js/fold.js                   gấp chuỗi cho việc tìm (không hoa thường, không dấu)
web/js/text.js                   cụm ký tự, độ rộng ô, chỉ mục chữ, đặt chữ vào lưới, nhóm câu trả lời
web/js/grid.js                   hằng ô và kích thước lưới
web/js/view.js                   phóng thu, khối đại diện, ô dưới con trỏ, mức đọc được, dòng nhắc
web/js/search.js                 tìm trên chỉ mục, tập đoạn để làm sáng
web/js/sharpness.js              các nấc, dòng độ nét, mô hình thang, cột phải
web/js/strings.js                bảng chuỗi en/vi, chọn ngôn ngữ, gán chuỗi vào DOM
web/js/sampler.js                lấy màu ảnh đề bài theo vùng (kim tự tháp thu nhỏ một nửa)
web/js/paint.js                  ba cách tô, bảng hằng số
web/js/renderer.js               canvas: một cách vẽ cho mọi mức phóng, ảnh thu nhỏ, làm sáng
web/js/api.js                    gọi API
web/js/index-page.js             trang khởi đầu
web/js/picture-page.js           trang tranh
web/js/ladder.js                 thang độ nét (DOM)
test/helpers/server.mjs          dựng máy chủ thử, gửi yêu cầu có/không khoá
test/helpers/fakeproject.mjs     dựng dự án giả: project.json, file ngày, ảnh PNG nhỏ
test/helpers/browser.mjs         tìm Chrome/Edge, chạy một trang không giao diện và lấy DOM
test/browser/*.html, *.js        trang thử chạy trong trình duyệt (phép thử bất biến)
test/*.test.mjs                  một file kiểm thử cho mỗi mô-đun, ghi trong từng task
```

Dữ liệu mới trong `~/.calligram/` (đều có trong cây ở spec 5.9):

```
token                            64 ký tự hex, 0o600
worker.json                      {"v":1,"pid","port","version","startedAt"}
worker.lock/                     khoá thư mục, chỉ giữ trong lúc khởi động
projects/<slug>/pictures/<id>.json   {"v":1,"id","range":{"kind","anchor"},"style":"glow|fill|paper","subject":{"kind":"upload","file":"subjects/<id>.<ext>","status":"ready"},"created":ISO}
projects/<slug>/subjects/<id>.png|jpg|webp|gif
```

`<id>` có dạng `p-YYYYMMDD-HHMMSS-xxxx` (giờ máy, `xxxx` là bốn ký tự `[a-z0-9]`). Mẫu ở spec 5.9 ghi `"style":"A"`; chữ A và B đã bị thay bằng ba cách tô nên trường này nay là `glow`, `fill` hoặc `paper`.

Các đường API (mọi đường cần khoá; `slug` phải qua `isSafeName`, `id` phải khớp `PICTURE_ID`):

```
GET  /                              web/index.html        (cũng nhận ?k=<khoá> để trao cookie)
GET  /picture                       web/picture.html      (?p=<slug>&i=<id>; cũng nhận ?k=)
GET  /app/<đường dẫn>.js|.css       file trong web/
GET  /api/ping                      {ok:true, version, pid}
GET  /api/projects                  [{slug, name}]
GET  /api/projects/:slug/status     {name, health, blocked:[mã]}
GET  /api/projects/:slug/pictures   [bản ghi tranh], mới nhất trước
POST /api/projects/:slug/pictures?range=<kind>&anchor=<YYYY-MM-DD>&style=<tên>   thân = byte của ảnh; trả 201 bản ghi
GET  /api/projects/:slug/pictures/:id           bản ghi
GET  /api/projects/:slug/pictures/:id/subject   ảnh
GET  /api/projects/:slug/pictures/:id/data      {v:1, project, picture, ongoing, sessionMedian, chars, blocks:[{uuid,msg,session,ts,text}]}
```

Lỗi luôn là JSON `{"error":"<mã>"}`, không bao giờ kèm đường dẫn, khoá hay chữ.

---

### Task 1: Phép thử sớm 2 trên bản mẫu (người chạy, trước khi viết bộ vẽ)

Spec mục 6 đặt phép thử 2 ở đầu bước 2, trước phần nó quyết định: bộ vẽ (Task 14). Các Task 2 tới 13 không phụ thuộc vào kết quả này và có thể làm song song; Task 14 trở đi chỉ bắt đầu khi kết quả đã được ghi.

**Files:** không có file mã. Bản sao tạm của bản mẫu nằm ở thư mục scratchpad, không vào repo. Kết quả ghi thành một dòng vào spec mục 6, như kế hoạch 1 đã ghi kết quả thử thật vào mục 5.8.

**Interfaces:**
- Consumes: `docs/superpowers/specs/2026-12-04-calligram-mockup-text-only.html` (có sẵn các nút cỡ 856 nghìn và 8 triệu chữ, các hàm `window.__zoomTo(k, fx, fy)` và `window.__tune`).
- Produces: bảng số đo và một quyết định "đi tiếp" hoặc "dừng và hỏi người dùng". Người triển khai chuẩn bị bản sao và lời hướng dẫn; **người dùng chạy các bước 2 tới 4** (Safari và Firefox không tự động hoá được).

- [ ] **Step 1: Chuẩn bị bản sao.** Chép file bản mẫu vào scratchpad thành `capacity.html`, thêm dòng đầu `<!doctype html><meta charset="utf-8"><body>` và dòng cuối `</body>` (bản mẫu là một mảnh HTML dùng trong lúc bàn thiết kế, không có khung trang). Không sửa gì khác.
- [ ] **Step 2: Đo thời gian vẽ.** Mở `capacity.html` trong Chrome, Firefox và Safari. Với từng cỡ (856 nghìn, 8 triệu chữ) và cách tô `Chữ phát sáng` rồi `Chữ mực trên giấy`: chạy trong console `const t=performance.now(); window.__zoomTo(1); performance.now()-t` ở toàn cảnh, rồi `window.__zoomTo(40)` (gần tới mức đọc được); ghi số mili giây. Kéo tranh bằng chuột nửa phút và ghi có thấy giật không.
- [ ] **Step 3: Đo mức 10 triệu.** Spec đặt trần 10 triệu chữ; bản mẫu có sẵn nút 8 triệu. Ghi thêm xem tab dùng bao nhiêu bộ nhớ (Chrome: Task Manager, Safari: Web Inspector, Timelines) ở cỡ 8 triệu; nếu quá 1,5 GB ở trình duyệt nào thì ghi rõ.
- [ ] **Step 4: Quyết định.** Ngưỡng do người lập kế hoạch chọn (người dùng chỉnh được): vẽ nét đầu tiên không quá 1,5 giây ở 856 nghìn chữ và không quá 3 giây ở 8 triệu chữ trên Chrome và Safari, Firefox không quá gấp đôi; kéo không đứng hình quá 100 ms mỗi khung nhờ hình dùng lại. Đạt thì ghi một dòng "Phép thử 2 phần bản mẫu: đạt, <các số>" vào spec mục 6 rồi đi tiếp. Không đạt trên một trình duyệt thì ghi rõ trình duyệt đó chưa được hỗ trợ (spec 6) và **dừng để hỏi người dùng**, không tự đổi hướng.
- [ ] **Step 5: Phần chưa thuộc kế hoạch này.** Ghi vào cùng dòng rằng việc vẽ SVG lên canvas rồi đọc điểm ảnh thuộc bước 3 (ảnh tải lên là ảnh raster cùng nguồn nên không bị chặn), và việc mở file HTML đã xuất chứa 10 triệu ký tự thuộc bước 5. Phép thử 2 được lặp lại bằng bộ vẽ thật ở Task 19.
- [ ] **Step 6: Commit** (chỉ sau khi người dùng đưa số)

```bash
git add docs/superpowers/specs/2026-12-03-calligram-design.md
git commit -m "docs: record the browser capacity check on the mockup"
```

---

### Task 2: Đường dẫn mới, khoá bí mật, phiên bản plugin

**Files:**
- Modify: `lib/paths.mjs`, `test/paths.test.mjs`, `test/helpers/sandbox.mjs`
- Create: `lib/token.mjs`, `lib/version.mjs`
- Test: `test/paths.test.mjs`, `test/token.test.mjs`, `test/version.test.mjs`

**Interfaces:**
- Consumes: `ensureDir`, `writeJsonAtomic` từ `lib/fsutil.mjs`; `ensurePrivateRoot` (người gọi gọi trước).
- Produces:
  - `lib/paths.mjs`: `tokenPath(home) = join(home,'token')`, `workerJsonPath(home) = join(home,'worker.json')`, `workerLockPath(home) = join(home,'worker.lock')`; `projectPaths` thêm hai khoá `pictures = dir/pictures` và `subjects = dir/subjects`.
  - `lib/token.mjs`: `ensureToken(home: string): string` (đọc `token`; nếu thiếu hoặc không khớp `^[0-9a-f]{64}$` thì tạo mới từ `crypto.randomBytes(32).toString('hex')`, ghi qua file tạm rồi đổi tên, mode `0o600`); `readToken(home): string | null`; `tokenEquals(a: unknown, b: unknown): boolean` so sánh thời gian không đổi, không ném lỗi khi độ dài khác hoặc không phải chuỗi.
  - `lib/version.mjs`: `pluginVersion(): string` đọc trường `version` của `.claude-plugin/plugin.json` (đường dẫn theo `import.meta.url`), `'unknown'` nếu đọc lỗi.
  - `test/helpers/sandbox.mjs`: `makeSandbox().env` có thêm `CALLIGRAM_NO_WORKER: '1'` để không test nào của kế hoạch 1 vô tình bật một tiến trình nền thật (Task 6 đọc biến này). Cập nhật câu mô tả "và không gì khác" của kế hoạch 1.

- [ ] **Step 1: Viết test hỏng.** Trong `test/paths.test.mjs`: sửa phép so `assert.deepEqual(p, {...})` của test "project, binding, log and transcript paths lay out the tree" để có thêm `pictures: join(dir,'pictures')` và `subjects: join(dir,'subjects')`, và thêm một test: `tokenPath('/h') === join('/h','token')`, `workerJsonPath('/h') === join('/h','worker.json')`, `workerLockPath('/h') === join('/h','worker.lock')`. File `test/token.test.mjs`:

```js
test('ensureToken creates a 64-hex token once and returns the same one afterwards', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); ensureDir(sb.home);
  const a = ensureToken(sb.home);
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(ensureToken(sb.home), a);
  assert.equal(readToken(sb.home), a);
});
test('the token file is owner-only on POSIX', { skip: process.platform === 'win32' }, (t) => { /* statSync(tokenPath).mode & 0o077 === 0 */ });
test('a malformed token file is replaced, never reused', (t) => { /* write "short", ensureToken returns a valid 64-hex value and the file now holds it */ });
test('readToken returns null when there is no file', (t) => { /* ... */ });
test('tokenEquals is true only for equal strings and never throws', () => {
  assert.equal(tokenEquals('ab', 'ab'), true);
  for (const [a, b] of [['ab', 'abc'], ['ab', undefined], [null, 'ab'], [1, 1], ['', '']]) assert.equal(tokenEquals(a, b), false);
});
```

`test/version.test.mjs`: `pluginVersion()` bằng đúng `version` trong `.claude-plugin/plugin.json` (đọc lại bằng `JSON.parse`) và khớp `^\d+\.\d+\.\d+`.

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/paths.test.mjs test/token.test.mjs test/version.test.mjs` → FAIL (hàm chưa có).
- [ ] **Step 3: Cài đặt** các hàm trong Interfaces, và thêm `CALLIGRAM_NO_WORKER: '1'` vào `env` của `makeSandbox`.
- [ ] **Step 4: Chạy để thấy qua.** Run: `npm test` → toàn bộ PASS (các test của kế hoạch 1 không đổi hành vi).
- [ ] **Step 5: Commit**

```bash
git add lib/paths.mjs lib/token.mjs lib/version.mjs test
git commit -m "feat: token, worker and picture paths, plugin version"
```

---

### Task 3: Luật yêu cầu (Host, Origin, khoá) và chính sách nội dung

**Files:**
- Create: `lib/guard.mjs`
- Test: `test/guard.test.mjs`

**Interfaces:**
- Consumes: `tokenEquals` (Task 2).
- Produces (`lib/guard.mjs`), tất cả thuần:
  - `TOKEN_COOKIE = 'calligram_token'`, `TOKEN_HEADER = 'x-calligram-token'`.
  - `checkRequest(req: { method: string, url: string, headers: Record<string,string|undefined> }, ctx: { port: number, token: string }): { ok: true, via: 'header' | 'cookie' | 'query' } | { ok: false, status: 401 | 403 | 405, code: 'bad_host' | 'bad_method' | 'bad_origin' | 'no_token' | 'bad_token' }`. Thứ tự: (1) `Host` phải đúng `127.0.0.1:<port>` hoặc `localhost:<port>`, ngược lại 403 `bad_host` (thiếu `Host` cũng vậy); (2) phương thức chỉ `GET`, `HEAD`, `POST`, ngược lại 405 `bad_method` (gồm `OPTIONS`); (3) `POST` phải có `Origin` đúng bằng `http://<Host>`, ngược lại 403 `bad_origin` (`Origin: null` cũng bị từ chối); (4) khoá lấy từ tiêu đề `x-calligram-token`, rồi cookie `calligram_token`, rồi tham số `k` của đường dẫn **chỉ khi** phương thức `GET` và đường dẫn đúng `/` hoặc `/picture`; không có thì 401 `no_token`, sai thì 401 `bad_token`.
  - `cookieHeader(token: string): string` = `calligram_token=<token>; HttpOnly; SameSite=Strict; Path=/`.
  - `CSP: string` đúng bằng `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`.
  - `SECURITY_HEADERS: Record<string,string>` = `{ 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' }`.

- [ ] **Step 1: Viết test hỏng** `test/guard.test.mjs`

```js
const ctx = { port: 47615, token: 'a'.repeat(64) };
const req = (o = {}) => ({ method: 'GET', url: '/api/ping', ...o, headers: { host: '127.0.0.1:47615', 'x-calligram-token': ctx.token, ...o.headers } });

test('a good request passes and reports how it was authorised', () => {
  assert.deepEqual(checkRequest(req(), ctx), { ok: true, via: 'header' });
  assert.deepEqual(checkRequest(req({ headers: { host: 'localhost:47615', 'x-calligram-token': undefined, cookie: `x=1; calligram_token=${ctx.token}` } }), ctx), { ok: true, via: 'cookie' });
});
test('a wrong or missing Host is refused whatever the token', () => {
  for (const host of ['evil.example', '127.0.0.1:1', '127.0.0.1', undefined, 'localhost:47615.evil.example'])
    assert.deepEqual(checkRequest(req({ headers: { host } }), ctx), { ok: false, status: 403, code: 'bad_host' }, String(host));
});
test('only GET, HEAD and POST; OPTIONS gets 405', () => {
  for (const method of ['OPTIONS', 'PUT', 'DELETE', 'PATCH']) assert.equal(checkRequest(req({ method }), ctx).status, 405);
});
test('POST needs an Origin equal to http://<Host>', () => {
  const post = (origin) => checkRequest(req({ method: 'POST', headers: { origin } }), ctx);
  assert.equal(post('http://127.0.0.1:47615').ok, true);
  for (const o of [undefined, 'null', 'http://evil.example', 'http://127.0.0.1:1', 'https://127.0.0.1:47615']) assert.equal(post(o).code, 'bad_origin', String(o));
});
test('no token is 401 no_token, a wrong one 401 bad_token (also for a wrong same-length token)', () => { /* header absent; 'b'.repeat(64); 'short' */ });
test('the k query parameter is honoured only for GET / and GET /picture', () => {
  const q = (url, method = 'GET') => checkRequest({ method, url, headers: { host: '127.0.0.1:47615', origin: 'http://127.0.0.1:47615' } }, ctx);
  assert.deepEqual(q(`/?k=${ctx.token}`), { ok: true, via: 'query' });
  assert.equal(q(`/picture?p=x&k=${ctx.token}`).ok, true);
  for (const bad of [`/api/ping?k=${ctx.token}`, `/app/js/a.js?k=${ctx.token}`]) assert.equal(q(bad).code, 'no_token');
  assert.equal(q(`/?k=${ctx.token}`, 'POST').code, 'no_token');
});
test('the cookie is HttpOnly, SameSite=Strict and the CSP forbids inline script, remote loads and framing', () => {
  assert.match(cookieHeader('t'), /; HttpOnly; SameSite=Strict; Path=\/$/);
  assert.match(CSP, /script-src 'self'(;|$)/); assert.doesNotMatch(CSP, /unsafe-inline|unsafe-eval|https?:/);
  assert.match(CSP, /frame-ancestors 'none'/);
});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/guard.test.mjs` → FAIL, module chưa có.
- [ ] **Step 3: Cài đặt** `lib/guard.mjs` theo Interfaces. Cookie đọc bằng tách `;` và `=` thủ công (không thư viện).
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/guard.test.mjs` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/guard.mjs test/guard.test.mjs
git commit -m "feat: request guard for host, origin and token, with content security policy"
```

---

### Task 4: Máy chủ: file tĩnh, trao khoá, nghe 127.0.0.1

**Files:**
- Create: `lib/server.mjs`, `lib/routes.mjs`, `test/helpers/server.mjs`
- Test: `test/server.test.mjs`

**Interfaces:**
- Consumes: Task 3 (`checkRequest`, `cookieHeader`, `SECURITY_HEADERS`, `TOKEN_COOKIE`, `TOKEN_HEADER`); `logEvent`.
- Produces:
  - `lib/server.mjs`: `DEFAULT_WEB_DIR: string` (thư mục `web/` cạnh `lib/`); `createServer(opts: { home: string, token: string, version: string, webDir?: string, tz?: string }): http.Server` (chưa nghe); `listenLocal(server: http.Server, port: number, tries = 20): Promise<number>` nghe `127.0.0.1`, nếu `EADDRINUSE` thì thử cổng kế tiếp tối đa `tries` lần, `port = 0` nghĩa là để hệ điều hành chọn (không thử lại); trả cổng thật; hết lượt thì reject với mã `EADDRINUSE`.
  - `lib/routes.mjs`: `route(ctx: { home, version, tz, port }, req, res, url: URL): Promise<boolean>` trả `true` nếu đã xử lý đường `/api/*`. Task này chỉ có `GET /api/ping` → `{ ok: true, version, pid: process.pid }`; các task sau thêm đường. Đường `/api/*` lạ trả 404 `{"error":"not_found"}`.
  - Hành vi của `createServer`: mỗi yêu cầu đi qua `checkRequest` (từ chối bằng JSON `{"error":code}` cùng status); `GET /` và `GET /picture` có `?k=` đúng thì trả 302 về chính đường dẫn đó với các tham số còn lại, bỏ `k`, kèm `Set-Cookie: cookieHeader(token)`; `GET /` phục vụ `<webDir>/index.html`, `GET /picture` phục vụ `<webDir>/picture.html`; `GET|HEAD /app/<rel>` phục vụ `<webDir>/<rel>` chỉ khi `rel` là các đoạn khớp `^[A-Za-z0-9._-]+$` (không `.` `..`), phần mở rộng `.js` hoặc `.css`, và file có thật; mọi lỗi tìm file trả 404, không bao giờ 500 kèm đường dẫn. Kiểu nội dung `text/html; charset=utf-8`, `text/javascript; charset=utf-8`, `text/css; charset=utf-8`. Mọi phản hồi mang `SECURITY_HEADERS`; phản hồi `/api/*` thêm `cache-control: no-store`. Không bao giờ đặt tiêu đề `access-control-*`.
  - `test/helpers/server.mjs`: `startTestServer(sb, { webDir?, token? } = {}): Promise<{ port: number, token: string, server, close(): Promise<void>, req(o: { method?: string, path?: string, headers?: object, body?: Buffer|string, auth?: boolean }): Promise<{ status: number, headers: object, body: Buffer, text: string, json(): any }> }>`. Dùng `node:http` `request` (không dùng `fetch`, vì `fetch` không cho đặt `Host`); mặc định `Host: 127.0.0.1:<port>`, thêm `x-calligram-token` trừ khi `auth: false`, thêm `Origin` cùng nguồn cho `POST`; mọi tiêu đề trong `headers` ghi đè mặc định (đặt giá trị `undefined` để bỏ). Tạo `home` và `token` trong sandbox, nghe cổng 0.

- [ ] **Step 1: Viết test hỏng** `test/server.test.mjs` (dùng `webDir` tạm có `index.html`, `picture.html`, `js/a.js` chứa chuỗi `A_JS`, `app.css`, và một file `secret.txt` ngoài `webDir`)

```js
test('without a token every path is refused, even static files', async (t) => {
  const s = await up(t);
  for (const p of ['/', '/picture', '/api/ping', '/app/js/a.js']) assert.equal((await s.req({ path: p, auth: false })).status, 401, p);
});
test('a wrong Host is refused even with the right token; localhost:<port> is accepted', async (t) => {
  const s = await up(t);
  assert.equal((await s.req({ path: '/api/ping', headers: { host: 'evil.example' } })).status, 403);
  assert.equal((await s.req({ path: '/api/ping', headers: { host: `localhost:${s.port}` } })).status, 200);
});
test('POST from another origin or without one is refused; OPTIONS is 405 and nothing carries CORS headers', async (t) => {
  const s = await up(t);
  for (const origin of [undefined, 'http://evil.example']) assert.equal((await s.req({ method: 'POST', path: '/api/ping', headers: { origin } })).status, 403);
  const o = await s.req({ method: 'OPTIONS', path: '/api/ping' });
  assert.equal(o.status, 405);
  const ok = await s.req({ path: '/api/ping' });
  for (const r of [o, ok]) assert.ok(!Object.keys(r.headers).some((h) => h.startsWith('access-control-')));
});
test('?k= trades a valid token for an HttpOnly cookie and redirects without the token', async (t) => {
  const s = await up(t);
  const r = await s.req({ path: `/picture?p=a&i=b&k=${s.token}`, auth: false });
  assert.equal(r.status, 302); assert.equal(r.headers.location, '/picture?p=a&i=b');
  assert.match(r.headers['set-cookie'][0], /HttpOnly; SameSite=Strict/);
  const cookie = r.headers['set-cookie'][0].split(';')[0];
  assert.equal((await s.req({ path: '/api/ping', auth: false, headers: { cookie } })).status, 200);
  const bad = await s.req({ path: `/?k=${'0'.repeat(64)}`, auth: false });
  assert.equal(bad.status, 401); assert.equal(bad.headers['set-cookie'], undefined);
});
test('pages carry the security headers; the token never appears in a body', async (t) => { /* GET / → content-security-policy === CSP, nosniff, x-frame-options DENY; every response text excludes s.token */ });
test('static serving: content types, and no way out of webDir', async (t) => {
  const s = await up(t);
  assert.equal((await s.req({ path: '/app/js/a.js' })).headers['content-type'], 'text/javascript; charset=utf-8');
  for (const p of ['/app/../secret.txt', '/app/%2e%2e/secret.txt', '/app/js/..%2f..%2fsecret.txt', '/app//etc/passwd', '/app/js/a.js%00.css', '/app/js/', '/app/js/a.txt', '/app/js\\..\\..\\secret.txt']) {
    const r = await s.req({ path: p }); assert.ok(r.status === 404 || r.status === 400, p); assert.doesNotMatch(r.text, /A_JS|SECRET/, p);
  }
});
test('it listens on loopback only; a busy port moves to the next one; port 0 works', async (t) => {
  const s = await up(t); assert.equal(s.server.address().address, '127.0.0.1');
  /* occupy a port P with net.createServer on 127.0.0.1; listenLocal(createServer(..), P) resolves P+1 (or a later one) */
});
test('ping reports the version and pid; an unknown /api path is a JSON 404 without paths', async (t) => { /* ... */ });
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/server.test.mjs` → FAIL, module chưa có.
- [ ] **Step 3: Cài đặt** `lib/server.mjs`, `lib/routes.mjs` và `test/helpers/server.mjs`. File tĩnh đọc bằng `readFile` rồi gửi (file nhỏ). Tên file trong URL chỉ dùng để tra trong `webDir`, kiểm tra từng đoạn trước khi `join`, và kiểm tra thêm `resolve(...)` bắt đầu bằng `webDir + sep`. `%` trong đường dẫn giải mã một lần bằng `decodeURIComponent` (lỗi giải mã → 404) trước khi tách đoạn, nên `%2e%2e` và `%2f` đều bị chặn ở bước kiểm tra đoạn.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/server.test.mjs` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/server.mjs lib/routes.mjs test/server.test.mjs test/helpers/server.mjs
git commit -m "feat: loopback web server with token cookie, static files and security headers"
```

---

### Task 5: Tiến trình nền: một bản duy nhất, tự thoát, sống sau tiến trình mẹ

**Files:**
- Create: `lib/worker.mjs`, `bin/worker.mjs`
- Test: `test/worker.test.mjs`, `test/worker-process.test.mjs`

**Interfaces:**
- Consumes: Task 2 (`ensureToken`, `pluginVersion`, `workerJsonPath`, `workerLockPath`, `tokenPath`), Task 4 (`createServer`, `listenLocal`), `withLock` (`lib/lock.mjs`), `ensurePrivateRoot`, `writeJsonAtomic`, `readJsonFile`, `logEvent`.
- Produces (`lib/worker.mjs`):
  - `DEFAULT_PORT = 47615`.
  - `readWorkerInfo(home): { pid: number, port: number, version: string, startedAt: string } | null` (thiếu hoặc hỏng → `null`).
  - `workerLooksAlive(home, version): boolean`: `worker.json` có `version` bằng `version` và `process.kill(pid, 0)` không báo `ESRCH` (`EPERM` coi là còn sống). Không dùng mạng; hook gọi hàm này.
  - `pingWorker({ port, token, timeoutMs = 800 }): Promise<{ pid: number, version: string } | null>`: `GET http://127.0.0.1:<port>/api/ping` với tiêu đề khoá; mọi lỗi hay quá hạn → `null`. Đây là chỗ duy nhất của tiến trình nền gọi `http.request`, và chỉ tới `127.0.0.1`.
  - `startWorker(opts: { home, env, version, codeFile: string, port?: number, codeCheckMs?: number, homedir?, tz? }): Promise<{ ok: true, port: number, stopped: Promise<void>, stop(): Promise<void> } | { ok: false, reason: 'already_running' | 'unsafe_home' | 'no_port' }>`. Trình tự, tất cả trong `withLock(workerLockPath(home), ...)` (khoá chỉ giữ tới khi `worker.json` đã ghi): kiểm `ensurePrivateRoot`; đọc `worker.json`; nếu có và `pingWorker` trả cùng `version` thì `already_running`; nếu `pingWorker` trả `version` khác **và** `pid` trả về bằng `pid` trong `worker.json` thì gửi `SIGTERM` tới đúng `pid` đó rồi chờ tối đa 3 giây tới khi `pingWorker` thất bại (bản cũ đã thay); nếu `pingWorker` không trả lời thì coi `worker.json` là cũ và **không gửi tín hiệu nào** (mã tiến trình có thể đã thuộc về chương trình khác). Sau đó `createServer` với `ensureToken(home)`, `listenLocal(server, port ?? DEFAULT_PORT)`, ghi `worker.json` bằng `writeJsonAtomic`, ghi nhật ký `worker_started` (cổng, phiên bản). `codeFile` được kiểm bằng `existsSync` mỗi `codeCheckMs` (mặc định 30000); khi không còn thì dừng (`worker_stopped` với `reason: 'code_removed'`). `stop()` đóng máy chủ, xoá `worker.json` **chỉ khi** `pid` trong đó bằng `process.pid`, rồi resolve `stopped`.
- `bin/worker.mjs` (điểm vào; giữ cú pháp tương thích như `bin/hook.mjs` ở đầu file để Node cũ không nổ im lặng, nhưng không cần in thông báo): nếu Node dưới 22 thì thoát 0 ngay. Đọc `CALLIGRAM_PORT` (số nguyên `>= 0`, mặc định `DEFAULT_PORT`) và `CALLIGRAM_TEST_VERSION` (chỉ cho kiểm thử, mặc định `pluginVersion()`); gọi `startWorker`; khi `ok` thì chờ `stopped`; xử lý `SIGTERM` và `SIGINT` bằng `stop()`; luôn thoát 0 và không in gì.

- [ ] **Step 1: Viết test hỏng** `test/worker.test.mjs` (trong tiến trình, cổng 0, `codeFile` là một file tạm)

```js
test('startWorker listens on loopback, writes worker.json and answers an authorised ping', async (t) => {
  const { sb, w } = await up(t);              // helper: startWorker({ home: sb.home, env: sb.env, version: '1.0.0', codeFile, port: 0 })
  const info = readWorkerInfo(sb.home);
  assert.deepEqual([info.pid, info.port, info.version], [process.pid, w.port, '1.0.0']);
  assert.deepEqual(await pingWorker({ port: w.port, token: readToken(sb.home) }), { pid: process.pid, version: '1.0.0' });
  assert.equal(await pingWorker({ port: w.port, token: 'f'.repeat(64) }), null);
});
test('a second start in the same home is refused, also when two start at once', async (t) => {
  const r = await Promise.all([start(sb), start(sb)]);
  assert.deepEqual(r.map((x) => x.ok).sort(), [false, true]);
  assert.equal(r.find((x) => !x.ok).reason, 'already_running');
});
test('a stale worker.json (dead pid) is replaced and nobody is signalled', async (t) => { /* worker.json with pid of an exited child → start ok, worker.json now ours */ });
test('worker.json naming a live foreign process that does not answer is replaced and that process is NOT killed', async (t) => {
  /* spawn a node child that sleeps; write its pid and a free port into worker.json; startWorker ok; child.exitCode === null and process.kill(child.pid, 0) works; kill the child in t.after */
});
test('a busy default port moves to the next one', async (t) => { /* a net server holds P; startWorker({ port: P }) → port > P */ });
test('it stops by itself when its code file disappears and removes only its own worker.json', async (t) => {
  /* codeCheckMs: 20; rmSync(codeFile); await w.stopped (race against a 3 s timer); worker.json gone; log has worker_stopped */
});
test('stop() leaves a worker.json that belongs to another pid alone', async (t) => { /* overwrite worker.json with pid+1, stop(), file still there */ });
test('worker modules never import the collector or any network client', () => {
  // later tasks add lib/pictures.mjs, images.mjs, corpus.mjs and diagnose.mjs; each is checked as soon as it exists
  for (const f of ['lib/worker.mjs', 'lib/server.mjs', 'lib/routes.mjs', 'lib/guard.mjs', 'lib/pictures.mjs', 'lib/corpus.mjs', 'lib/diagnose.mjs', 'lib/images.mjs'].filter((f) => existsSync(new URL(`../${f}`, import.meta.url)))) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /sweep\.mjs|node:https|node:tls|node:dns|node:dgram|\bfetch\(/, f);
  }
});
```

`test/worker-process.test.mjs` (tiến trình thật; `env` của sandbox bỏ `CALLIGRAM_NO_WORKER`, đặt `CALLIGRAM_PORT=0`):

```js
test('a worker started detached keeps running after its parent exits', async (t) => {
  /* run `node -e` as a parent that spawns bin/worker.mjs with { detached: true, stdio: 'ignore' }, unrefs it and exits;
     await parent exit; waitFor(worker.json exists); ping answers; t.after: process.kill(info.pid) and waitFor it to be gone */
});
test('a worker of another version is replaced by the new one; the old one exits', async (t) => {
  /* start bin/worker.mjs with CALLIGRAM_TEST_VERSION=0.0.1, wait for worker.json; start another with the real version;
     waitFor(worker.json.version === real); the first pid no longer exists */
});
test('a second bin/worker.mjs of the same version exits at once and leaves the first running', async (t) => { /* ... */ });
test('bin/worker.mjs prints nothing', async (t) => { /* stdout and stderr of a short run are empty */ });
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/worker.test.mjs test/worker-process.test.mjs` → FAIL, module chưa có.
- [ ] **Step 3: Cài đặt** `lib/worker.mjs` và `bin/worker.mjs`. Hai điều không được sai: (a) việc quyết định "đã có bản chạy" dùng `pingWorker` có khoá, không dùng mỗi `process.kill(pid, 0)`; (b) tín hiệu chỉ gửi khi `pingWorker` xác nhận chính tiến trình đó là tiến trình nền (cùng `pid` với `worker.json`).
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/worker.test.mjs test/worker-process.test.mjs` → PASS (không test nào bị bỏ qua trừ khi ghi rõ). Sau test, `ps` không còn tiến trình `bin/worker.mjs` nào của sandbox.
- [ ] **Step 5: Commit**

```bash
git add lib/worker.mjs bin/worker.mjs test/worker.test.mjs test/worker-process.test.mjs
git commit -m "feat: single detached background worker that replaces old versions and exits when its code is gone"
```

---

### Task 6: Hook bật tiến trình nền, `bin/open.mjs` và skill `open`

**Files:**
- Modify: `lib/hook.mjs`, `test/hook.test.mjs`
- Create: `lib/open.mjs`, `bin/open.mjs`, `skills/open/SKILL.md`
- Test: `test/hook.test.mjs`, `test/open.test.mjs`

**Interfaces:**
- Consumes: Task 5 (`workerLooksAlive`, `readWorkerInfo`, `pingWorker`, `DEFAULT_PORT`), Task 2 (`ensureToken`, `pluginVersion`, `workerJsonPath`), `resolveProjectRoot` và `projectSlug` (`lib/gitroot.mjs`), `ensurePrivateRoot`.
- Produces:
  - `lib/worker.mjs` thêm `spawnDetachedWorker({ env }): void` chạy `process.execPath [bin/worker.mjs]` với `detached: true, stdio: 'ignore', windowsHide: true`, `child.unref()`, lỗi `spawn` ghi nhật ký `worker_spawn_failed` kèm mã.
  - `lib/hook.mjs`: `handleHook({ ..., spawnWorker = spawnDetachedWorker, workerAlive = workerLooksAlive })`. Chỉ ở sự kiện `session-start`, sau khi `resolveBinding` thành công và sau khi đã tạo `spawnSweep`: nếu `env.CALLIGRAM_NO_WORKER` không đặt và `!workerAlive(home, pluginVersion())` thì `spawnWorker({ env })`. Ngoại lệ ném ra được bắt, ghi `worker_spawn_failed` (mã), và hook vẫn trả kết quả như thường. Không `await`, không chờ.
  - `lib/open.mjs`: `runOpen(opts: { env, homedir?, cwd: string, openBrowser: (url: string) => void, spawnWorker?: (a: { env }) => void, waitMs?: number }): Promise<{ ok: true, url: string } | { ok: false, reason: 'unsafe_home' | 'worker_unavailable' | 'browser_failed' }>`: `ensurePrivateRoot`, `ensureToken`; tìm cổng: nếu `readWorkerInfo` có `port` và `pingWorker` trả lời thì dùng, nếu không thì `spawnWorker({ env })` (mặc định `spawnDetachedWorker`) rồi chờ tối đa `waitMs` (mặc định 5000) tới khi `worker.json` mới và `pingWorker` trả lời, hết hạn thì `worker_unavailable`; slug của dự án hiện tại = `projectSlug(root)` với `root` từ `resolveProjectRoot(cwd, { userHome })`, chỉ dùng khi `projects/<slug>/project.json` tồn tại; URL = `http://127.0.0.1:<port>/?k=<khoá>` kèm `&p=<slug>` khi có; gọi `openBrowser(url)`. `formatOpenResult(r): string`: `ok` → `Calligram is open in your browser.`; lỗi → một câu tiếng Anh theo `reason`; **không bao giờ chứa địa chỉ hay khoá**. `openUrl(url): void`: darwin `open <url>`, win32 `rundll32 url.dll,FileProtocolHandler <url>` (không qua `cmd`, vì `&` trong địa chỉ), còn lại `xdg-open <url>`; tách rời, `stdio: 'ignore'`.
  - `bin/open.mjs`: gọi `runOpen` với `process.cwd()`, `process.env`, `openBrowser: openUrl`, in `formatOpenResult(...)` và thoát 0 khi `ok`, 1 khi không.
  - `skills/open/SKILL.md`: front matter `name: open`, `description` một câu, `disable-model-invocation: true`; thân: chạy `node "${CLAUDE_PLUGIN_ROOT}/bin/open.mjs"` bằng công cụ Bash, rồi nói với người dùng đúng kết quả trong một câu và **không** in lại bất kỳ địa chỉ nào hay nội dung nào khác của đầu ra.

- [ ] **Step 1: Viết test hỏng.** Trong `test/hook.test.mjs` (mọi `call` hiện có giữ nguyên; thêm tham số `spawnWorker` và `workerAlive` cho test mới):

```js
test('session-start starts the worker once when none is alive, and only then', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const started = [];
  const run = (event, alive) => handleHook({ event, stdinText: input(sb), env: { ...sb.env, CALLIGRAM_NO_WORKER: undefined }, homedir: sb.homedir,
    spawnSweep: () => {}, spawnWorker: (a) => started.push(a), workerAlive: () => alive });
  run('session-start', false); assert.equal(started.length, 1);
  run('session-start', true);  assert.equal(started.length, 1);   // already running
  run('stop', false); run('session-end', false); assert.equal(started.length, 1);
});
test('no worker is started for bad input, a failed binding, or when CALLIGRAM_NO_WORKER is set', (t) => { /* three calls, spawnWorker never called */ });
test('a worker that cannot be spawned is logged and never breaks the hook', (t) => {
  /* spawnWorker throws {code:'EACCES'}; result still has the notice; readLogs contains "worker_spawn_failed" and "EACCES" */
});
```

`test/open.test.mjs`:

```js
test('runOpen starts the worker when none answers, then opens the URL with the token and the current project', async (t) => { /* injected spawnWorker starts an in-process startWorker on port 0; openBrowser records the url; url === `http://127.0.0.1:${port}/?k=${token}&p=${slug}` */ });
test('runOpen skips the project when the current directory has no saved text', async (t) => { /* url has no &p= */ });
test('runOpen reports worker_unavailable instead of hanging when nothing ever starts', async (t) => { /* waitMs: 100, spawnWorker no-op → {ok:false, reason:'worker_unavailable'} within 1 s */ });
test('formatOpenResult never contains the token or an address', () => {
  for (const r of [{ ok: true, url: `http://127.0.0.1:1/?k=${'a'.repeat(64)}` }, { ok: false, reason: 'worker_unavailable' }]) assert.doesNotMatch(formatOpenResult(r), /a{8}|127\.0\.0\.1|http/);
});
test('the open skill runs bin/open.mjs, is user-only and tells Claude not to repeat the output', () => { /* SKILL.md has name: open, disable-model-invocation: true, ${CLAUDE_PLUGIN_ROOT}/bin/open.mjs */ });
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/hook.test.mjs test/open.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces.
- [ ] **Step 4: Chạy để thấy qua.** Run: `npm test` → PASS. Run: `claude plugin validate .` → `Validation passed` (skill mới được nhận; cảnh báo về author, README, license, icon là bình thường). Nếu Claude Code không có sẵn thì ghi "chưa chạy" trong báo cáo, không bỏ qua im lặng.
- [ ] **Step 5: Commit**

```bash
git add lib/hook.mjs lib/worker.mjs lib/open.mjs bin/open.mjs skills test
git commit -m "feat: session start launches the background worker; /calligram:open opens the page"
```

---

### Task 7: Khoảng thời gian, bản ghi tranh, nhận diện ảnh, tải ảnh lên

**Files:**
- Create: `lib/pictures.mjs`, `lib/images.mjs`, `test/helpers/fakeproject.mjs`
- Modify: `lib/routes.mjs`
- Test: `test/pictures.test.mjs`, `test/images.test.mjs`, `test/routes-pictures.test.mjs`

**Interfaces:**
- Consumes: Task 2 (`projectPaths` với `pictures`, `subjects`), Task 4 (`route`), `isSafeName`, `ensureDir`, `writeJsonExclusive`, `readJsonFile`.
- Produces:
  - `test/helpers/fakeproject.mjs` (Task 8 thêm các hàm ghi chữ): `writeProject(sb, slug, { name = slug, path = '/x', folders = [] }): void` ghi `projects/<slug>/project.json` (`{v:1, slug, path, name, folders}`); `PNG_1PX: Buffer` (một PNG hợp lệ 1x1); `makePng(w: number, h: number): Buffer` (PNG đơn sắc hợp lệ dựng bằng `zlib.deflateSync` và CRC32 tự tính, đủ để trình duyệt giải mã).
  - `lib/images.mjs`: `MAX_UPLOAD_BYTES = 10 * 1024 * 1024`; `sniffImage(buf: Buffer): { mime: string, ext: 'png' | 'jpg' | 'webp' | 'gif' } | null` theo byte đầu: PNG `89 50 4E 47 0D 0A 1A 0A`, JPEG `FF D8 FF`, GIF `GIF87a` hoặc `GIF89a`, WebP `RIFF` + 4 byte + `WEBP`. Mọi thứ khác (gồm SVG, HTML, rỗng, quá ngắn) là `null`.
  - `lib/pictures.mjs`: `RANGE_KINDS = ['day','week','month','all']`; `STYLES = ['glow','fill','paper']`; `DEFAULT_STYLE = 'glow'` (**chờ người dùng chọn cách tô mặc định**); `PICTURE_ID = /^p-\d{8}-\d{6}-[a-z0-9]{4}$/`; `rangeDays(range: { kind: string, anchor?: string }): { from: string | null, to: string | null } | null` (ngày `YYYY-MM-DD` theo lịch, tính bằng `Date.UTC` trên chính chuỗi ngày, không phụ thuộc múi giờ; `all` trả `{ from: null, to: null }`; kind lạ hoặc `anchor` không phải một ngày có thật, ví dụ `2026-02-30`, trả `null`); `isOngoing(range, today: string): boolean`; `newPictureId(now: Date): string` (giờ máy); `createPicture(paths, { range, style, image: { ext: string, bytes: Buffer }, now?: Date }): record` (với `all`, `range` trong bản ghi chỉ có `kind`) ném `{ code: 'bad_range' | 'bad_style' }` khi sai (ghi file ảnh trước, mode `0o600`, rồi bản ghi bằng `writeJsonExclusive`; lỗi giữa chừng thì xoá file ảnh vừa ghi); `readPicture(paths, id): record | null` (id sai dạng, JSON hỏng, `v !== 1`, hay `subject.file` không đúng `^subjects/<id>\.(png|jpg|webp|gif)$` đều trả `null`); `listPictures(paths): record[]` mới nhất trước, bỏ qua bản ghi đọc lỗi.
  - Đường mới trong `routes.mjs`: `POST /api/projects/:slug/pictures?range&anchor&style` (201 + bản ghi; thân đọc theo luồng và dừng ở `MAX_UPLOAD_BYTES + 1` → 413 `too_large`, không ghi gì; thân rỗng → 400 `empty`; không nhận diện được → 415 `unsupported_type`; `range`/`anchor`/`style` sai → 400 `bad_range`/`bad_style`; `style` vắng thì dùng `DEFAULT_STYLE`; dự án không có `project.json` đọc được → 404 `not_found`), `GET .../pictures` (danh sách), `GET .../pictures/:id` (bản ghi), `GET .../pictures/:id/subject` (byte của ảnh, `content-type` theo đuôi đã lưu, `x-content-type-options: nosniff`; đọc từ `join(paths.dir, record.subject.file)` chỉ sau khi `readPicture` đã kiểm `subject.file`).

- [ ] **Step 1: Viết test hỏng.** `test/pictures.test.mjs`:

```js
test('rangeDays: day, week (Monday to Sunday), month, all', () => {
  assert.deepEqual(rangeDays({ kind: 'day', anchor: '2026-12-03' }), { from: '2026-12-03', to: '2026-12-03' });
  assert.deepEqual(rangeDays({ kind: 'week', anchor: '2026-12-06' }), { from: '2026-11-30', to: '2026-12-06' });   // a Sunday anchor stays in the week that ends on it
  assert.deepEqual(rangeDays({ kind: 'week', anchor: '2026-11-30' }), { from: '2026-11-30', to: '2026-12-06' });
  assert.deepEqual(rangeDays({ kind: 'week', anchor: '2027-01-01' }), { from: '2026-12-28', to: '2027-01-03' });   // across the year
  assert.deepEqual(rangeDays({ kind: 'month', anchor: '2026-02-10' }), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(rangeDays({ kind: 'month', anchor: '2028-02-15' }), { from: '2028-02-01', to: '2028-02-29' });
  assert.deepEqual(rangeDays({ kind: 'all' }), { from: null, to: null });
});
test('rangeDays rejects what is not a real calendar day or a known kind', () => {
  for (const r of [{ kind: 'day', anchor: '2026-02-30' }, { kind: 'day', anchor: '2026-13-01' }, { kind: 'day', anchor: 'x' }, { kind: 'day' }, { kind: 'year', anchor: '2026-01-01' }, null]) assert.equal(rangeDays(r), null);
});
test('isOngoing: a range that holds today, and always for all', () => {
  assert.equal(isOngoing({ kind: 'day', anchor: '2026-12-03' }, '2026-12-03'), true);
  assert.equal(isOngoing({ kind: 'day', anchor: '2026-12-03' }, '2026-12-04'), false);
  assert.equal(isOngoing({ kind: 'week', anchor: '2026-12-03' }, '2026-12-04'), true);
  assert.equal(isOngoing({ kind: 'all' }, '2030-01-01'), true);
});
test('newPictureId uses local time and matches PICTURE_ID', () => {
  const id = newPictureId(new Date(2026, 11, 3, 14, 5, 0));
  assert.match(id, PICTURE_ID); assert.ok(id.startsWith('p-20261203-140500-'));
});
test('createPicture writes the image then the record; a record with a tampered subject.file reads as null', (t) => { /* record keys in order v,id,range,style,subject,created; image file mode 0600; tamper subject.file to '../../token' → readPicture null */ });
test('createPicture with a bad range or style throws a coded error and writes nothing', (t) => { /* subjects/ and pictures/ empty or absent */ });
test('listPictures is newest first and skips a corrupt record', (t) => { /* ... */ });
```

`test/images.test.mjs`: byte tối thiểu cho mỗi định dạng (`PNG` 8 byte, `JPEG` `FF D8 FF E0`, `GIF89a`, `RIFF....WEBP`) được nhận đúng `ext`; `Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')`, `'<html>'`, `Buffer.alloc(0)`, `Buffer.from([0x89, 0x50])`, một file bắt đầu bằng `\xEF\xBB\xBF<svg` đều `null`; một PNG có thêm `<script>` phía sau vẫn là PNG (kiểu nội dung chỉ để hiển thị ảnh và có `nosniff`).

`test/routes-pictures.test.mjs` (dùng `startTestServer` và `writeProject` để có một dự án; ảnh thử là `PNG_1PX`):

```js
test('uploading a PNG creates a picture whose subject is served back byte for byte with nosniff', async (t) => { /* POST 201; GET subject: bytes equal, content-type image/png, x-content-type-options nosniff */ });
test('without a style the picture gets DEFAULT_STYLE', async (t) => { /* POST without style → 201 and record.style === DEFAULT_STYLE */ });
test('the type comes from the content, not from the header or the name', async (t) => {
  /* SVG body with content-type: image/png → 415 unsupported_type; PNG body with content-type: text/plain → 201 */
});
test('too large, empty, bad range, bad anchor, bad style, unknown project are refused and leave no files', async (t) => {
  /* body of MAX_UPLOAD_BYTES + 1 bytes → 413 (connection may close); '' → 400; range=year → 400; anchor=2026-02-30 → 400; style=A → 400; slug=nope → 404; readdir(subjects) empty */
});
test('slug and id are validated: traversal gives 404, never a file', async (t) => {
  for (const p of ['/api/projects/..%2f..%2ftoken/pictures', '/api/projects/a/pictures/..%2f..%2ftoken', '/api/projects/a/pictures/p-1/subject']) /* status 400 or 404 */;
});
test('a record whose subject.file was edited to point outside the project is never served', async (t) => { /* edit the JSON; GET subject → 404 and the body does not contain the token */ });
test('a slug that looks like a prototype key is just an unknown project', async (t) => { /* slug "__proto__" is isSafeName-valid but absent → 404 JSON */ });
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/pictures.test.mjs test/images.test.mjs test/routes-pictures.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces. Ngày trong `rangeDays` đi qua `Date.UTC(y, m-1, d)` và kiểm `getUTCMonth()/getUTCDate()` khớp lại để loại ngày không có thật. Việc đọc thân yêu cầu đếm byte khi chunk tới, vượt trần thì trả 413 kèm `Connection: close` rồi huỷ socket; không dồn cả thân vào bộ nhớ trước khi kiểm.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/pictures.test.mjs test/images.test.mjs test/routes-pictures.test.mjs` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/pictures.mjs lib/images.mjs lib/routes.mjs test
git commit -m "feat: picture records, ranges and image upload with content sniffing"
```

---

### Task 8: Nạp chữ của một khoảng, danh sách dự án, tình trạng "chữ không được lưu"

**Files:**
- Create: `lib/corpus.mjs`, `lib/diagnose.mjs`
- Modify: `lib/binding.mjs` (export `readBinding`), `lib/routes.mjs`, `lib/server.mjs`, `test/helpers/fakeproject.mjs`, `test/helpers/server.mjs`
- Test: `test/corpus.test.mjs`, `test/diagnose.test.mjs`, `test/routes-data.test.mjs`

**Interfaces:**
- Consumes: Task 7 (`rangeDays`, `isOngoing`, `readPicture`), `projectPaths`, `readJsonFile`, `loadRemoved` (`lib/removed.mjs`), `readHealth` (`lib/health.mjs`), `resolveProjectRoot` (`lib/gitroot.mjs`), `localDay` (`lib/archive.mjs`).
- Produces:
  - `lib/corpus.mjs`: `MAX_CHARS = 10_000_000`; `loadCorpus(paths, range, opts?: { maxChars?: number }): { ok: true, blocks: Block[], chars: number } | { ok: false, reason: 'too_big', chars: number }` với `Block = { uuid, msg, session, ts, text }`. Đọc các file `replies/YYYY-MM-DD.jsonl` theo **tên file** nằm trong `rangeDays(range)` (`all` đọc mọi file tên đúng dạng ngày), tăng dần; bỏ dòng không đọc được hay dòng cuối đang ghi dở, bỏ bản ghi không có `v === 1`, `uuid`, `ts` và `text` là chuỗi, `msg` không phải chuỗi thì đặt `null`; sắp ổn định theo `Date.parse(ts)`; `chars` là tổng `text.length`; vượt `maxChars` (mặc định `MAX_CHARS`) thì dừng đọc và trả `too_big`. Thiếu thư mục `replies/` thì `blocks: []`. `sessionMedian(paths): number | null`: tổng ký tự mỗi `session` trên **toàn bộ** file ngày của dự án; dưới 3 phiên thì `null`; trung vị là phần tử `sorted[Math.floor(n / 2)]`.
  - `lib/binding.mjs`: `export` hàm `readBinding(home, folder)` có sẵn (không đổi hành vi).
  - `lib/diagnose.mjs`: `listProjects(home): { slug: string, name: string }[]` (thư mục con của `projects/` có tên qua `isSafeName`; `name` lấy từ `project.json` nếu đọc được, không thì chính `slug`; sắp theo `name`); `diagnoseProject(home, slug, opts?: { userHome?: string }): { exists: boolean, name: string, blocked: string[], health: { status: 'ok' | 'degraded', reason: string | null, since: string | null } | null }`. `exists` là thư mục dự án có tồn tại. `blocked` gồm, theo đúng các mã của bộ gom (spec 5.10): `project_unreadable` (`project.json` hỏng hoặc không phải đối tượng), `bad_forget_before`, `removed_unreadable` (`loadRemoved` lỗi), `binding_unreadable` (một `folder` hợp lệ trong `project.folders` có `readBinding` trả `ok: false`), `bad_git_entry` (`resolveProjectRoot(project.path, { userHome })` trả `code === 'bad_git_entry'`); thiếu `project.json` thì không báo gì (dự án chưa có chữ).
  - `test/helpers/fakeproject.mjs` (thêm vào file của Task 7): `writeReplies(sb, slug, day: string, items: Array<string | { text: string, uuid?: string, msg?: string | null, session?: string, ts?: string }>): void` ghi `replies/<day>.jsonl` đúng định dạng bản lưu (`{"v":1,"uuid","msg","session","ts","text"}`; chuỗi trần là một khối với `uuid` tự sinh, `msg` riêng, `ts` tăng dần trong ngày); `writeFakeBulk(sb, slug, { chars: number, days: number }): void` ghi văn bản giả tiếng Việt cho các phép đo lớn ở Task 19. `test/helpers/server.mjs` nhận thêm tuỳ chọn `maxChars` và chuyển cho `createServer`.
  - Đường mới trong `routes.mjs`: `GET /api/projects` → `listProjects`; `GET /api/projects/:slug/status` → `{ name, health, blocked }` (404 nếu `!exists`); `GET /api/projects/:slug/pictures/:id/data` → `{ v: 1, project: { slug, name }, picture, ongoing, sessionMedian, chars, blocks }` với `ongoing = isOngoing(picture.range, localDay(new Date().toISOString(), tz))`, `sessionMedian` chỉ tính khi `ongoing` (không thì `null`); `too_big` → 413 `{ error: 'too_big', chars }`.

- [ ] **Step 1: Viết test hỏng.** `test/corpus.test.mjs`:

```js
test('a day range reads only that day file; a week reads its seven; all reads every day file', (t) => { /* three files: 2026-12-02, 12-03, 12-04 */ });
test('blocks come back in time order across sessions and files, stable on equal times', (t) => { /* two sessions interleaved by ts */ });
test('a torn last line, foreign records and records without text are skipped, the rest kept', (t) => {
  /* file text: good line, '{"v":1,"uuid":"x","ts":"2026-12-03T07:00:00.000Z","te' (no newline), {"v":2,...}, {"v":1,"uuid":"y","ts":"..."} (no text) */
});
test('another project’s text never appears', (t) => { /* projects a and b, each with a distinct word; corpus of a contains only a's */ });
test('an empty range, a missing replies folder and a range with no files give no blocks', (t) => { /* ok:true, blocks:[], chars:0 */ });
test('chars counts text length, and a range over the cap is too_big instead of being loaded', (t) => { /* maxChars: 10 */ });
test('sessionMedian: three sessions of 10, 20 and 30 chars give 20; fewer than three give null', (t) => { /* ... */ });
```

`test/diagnose.test.mjs`: dự án khoẻ → `blocked: []`, `health: null`; `project.json` chứa `{nope` → `project_unreadable`; `forgetBefore: 'not a date'` → `bad_forget_before`; `removed.json` hỏng → `removed_unreadable`; một `folders/<folder>.json` hỏng cho folder liệt kê trong `project.folders` → `binding_unreadable`; một `.git` là file 5000 byte tại `project.path` → `bad_git_entry`; `health.json` `degraded` → `health.status === 'degraded'`; slug lạ → `exists: false`; `listProjects` bỏ qua thư mục tên không an toàn và vẫn liệt kê dự án có `project.json` hỏng bằng tên `slug`.

`test/routes-data.test.mjs`:

```js
test('data returns the corpus, the picture, ongoing and the session median for an ongoing picture', async (t) => { /* picture of kind day = today (local) → ongoing true; sessionMedian number|null */ });
test('a picture of a past day is not ongoing and carries no session median', async (t) => { /* ... */ });
test('a hostile reply is returned as inert data', async (t) => {
  /* text '</script><img src=x onerror=alert(1)>', msg '__proto__', msg 'constructor', text with lone surrogate and \u0000:
     response is 200 JSON, blocks[i].text equal the stored text, content-type application/json */
});
test('too_big maps to 413 with the char count and no text', async (t) => { /* startTestServer(sb, { maxChars: 100 }) and a 150-char day */ });
test('status reports blocked reasons and the health state; an unknown project is 404', async (t) => { /* corrupt removed.json → blocked ['removed_unreadable'] */ });
```

Với `too_big`: để kiểm thử mà không phải ghi 10 triệu ký tự, `routes.mjs` đọc trần từ `ctx.maxChars ?? MAX_CHARS` và `createServer` nhận `opts.maxChars` (chỉ để thử; mặc định không đặt).

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/corpus.test.mjs test/diagnose.test.mjs test/routes-data.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces. Đọc file ngày bằng `readFileSync` rồi tách dòng (một ngày đủ nhỏ; ghi chú `// shortcut: reads whole day files, upgrade to streaming if one day ever passes ~100 MB`).
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/corpus.test.mjs test/diagnose.test.mjs test/routes-data.test.mjs` → PASS; rồi `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/corpus.mjs lib/diagnose.mjs lib/binding.mjs lib/routes.mjs lib/server.mjs test
git commit -m "feat: load a picture's text, list projects and surface when capture is blocked"
```

---

### Task 9: Mô hình chữ: cụm ký tự, độ rộng ô, chỉ mục, đặt chữ vào lưới

**Files:**
- Create: `web/js/fold.js`, `web/js/text.js`
- Test: `test/web-text.test.mjs`

**Interfaces:**
- Consumes: không (JavaScript thuần, không import).
- Produces:
  - `web/js/fold.js`: `foldGrapheme(g: string): string` và `foldText(s: string): string`: `NFD`, bỏ mọi dấu tổ hợp (`\p{M}`), `đ`/`Đ` thành `d`, rồi hạ chữ thường; `foldText` bằng ghép `foldGrapheme` của từng cụm (cùng kết quả).
  - `web/js/text.js`:
    - `splitGraphemes(s: string): string[]`: kết quả bằng `Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s), x => x.segment)`; có đường nhanh cho đoạn chỉ gồm ký tự dựng sẵn thường gặp (mã `0x20`-`0x2FF` và `0x1E00`-`0x1EFF`, không ký tự kế tiếp nào là dấu tổ hợp, `ZWJ`, bộ chọn biến thể hay surrogate) để đủ nhanh ở 10 triệu ký tự; kết quả của hai đường phải trùng nhau.
    - `cellWidth(g: string): 1 | 2`: 2 cho ký tự rộng theo bảng khoảng cố định ghi trong code (Hangul Jamo `1100-115F`, `2E80-A4CF` trừ `303F`, Hangul `AC00-D7A3`, `F900-FAFF`, `FE30-FE6F`, toàn chiều rộng `FF00-FF60` và `FFE0-FFE6`, `20000-3FFFD`), cho cụm bắt đầu bằng ký tự `\p{Extended_Pictographic}` hay `\p{Emoji_Presentation}`, và cho cặp cờ (regional indicator); còn lại 1 (kể cả chữ bán rộng `ｱ`, dấu tổ hợp, ký tự điều khiển).
    - `buildTextIndex(blocks: { text: string }[]): TextIndex`: mỗi khối được chuẩn hoá bằng `text.replace(/\s+/g, ' ').trim()`; khối rỗng sau bước đó bị bỏ qua; các khối còn lại nối bằng đúng một dấu cách (dấu cách nối thuộc khối đứng trước). `TextIndex = { text: string, n: number, wide: Uint8Array (n), unitOf: Uint32Array (n + 1, vị trí đơn vị mã của từng cụm, phần tử cuối là text.length), cellsNeeded: number (tổng độ rộng), graphemeAt(g: number): string, blockOf(g: number): number (chỉ số khối gốc trong mảng đầu vào, -1 nếu g ngoài khoảng), blockRange(b: number): [number, number] | null (khoảng cụm [g0, g1) của khối gốc b; null nếu khối bị bỏ qua) }`.
    - `layoutText(index: TextIndex, cols: number): Layout`: đặt các cụm lần lượt vào ô theo hàng; cụm rộng 2 mà bắt đầu ở cột cuối của một hàng thì chừa một ô trống để bắt đầu ở hàng sau; khi `cols < 2` thì mọi cụm coi như rộng 1. `Layout = { index, cols, rows: number (= ceil(total / cols), tối thiểu 1), total: number (số ô kể cả ô chừa), cellOf: Uint32Array (n, ô bắt đầu của từng cụm), graphemeAtCell(cell: number): number (chỉ số cụm bao phủ ô đó, kể cả ô thứ hai của ký tự rộng; -1 với ô chừa, ô ngoài chữ, hay ô ngoài lưới), charAtCell(cell: number, startOnly: boolean): string ('' khi không có; khi startOnly thì chỉ trả chữ ở ô bắt đầu của nó, ô thứ hai của ký tự rộng trả '') }`.
    - `groupReplies(blocks: { uuid: string, msg: string | null }[]): { keyOf(b: number): string, blocksOf(key: string): number[] }`: khoá là `msg` nếu là chuỗi, không thì `uuid:<uuid>`; dùng `Map`, nên `__proto__` hay `constructor` chỉ là khoá bình thường.

- [ ] **Step 1: Viết test hỏng** `test/web-text.test.mjs`

```js
const REF = (s) => Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s), (x) => x.segment);

test('splitGraphemes equals Intl.Segmenter on Vietnamese (NFC and NFD), emoji, flags, Hangul, CJK, controls and lone surrogates', () => {
  for (const s of ['Việt Nam', 'Việt', '👨‍👩‍👧x', '🇻🇳🇯🇵', 'é', '한국어', '日本語テスト', 'a​b', '\ud83dx', 'tab\there', 'ａｂｃ', '']) assert.deepEqual(splitGraphemes(s), REF(s), JSON.stringify(s));
  assert.equal(splitGraphemes('Việt').length, 4);
  assert.equal(splitGraphemes('👨‍👩‍👧x').length, 2);
});
test('cellWidth: Vietnamese and combining marks are 1; CJK, Hangul, emoji, ZWJ emoji, flags and fullwidth are 2', () => {
  for (const g of ['a', 'ế', 'é', 'ｱ', '​']) assert.equal(cellWidth(g), 1, g);
  for (const g of ['中', '한', '😀', '👨‍👩‍👧', '🇻🇳', 'Ａ']) assert.equal(cellWidth(g), 2, g);
});
test('buildTextIndex collapses whitespace, joins blocks with one space, skips empty blocks and keeps the text verbatim', () => {
  const ix = buildTextIndex([{ text: 'Hello  \n world' }, { text: '  \t ' }, { text: 'Xin chào' }, { text: 'é' }]);
  assert.equal(ix.text, 'Hello world Xin chào é');
  assert.equal(ix.n, 22);
  assert.deepEqual([ix.blockOf(0), ix.blockOf(10), ix.blockOf(11), ix.blockOf(12), ix.blockOf(21)], [0, 0, 0, 2, 3]);
  assert.deepEqual([ix.blockRange(0), ix.blockRange(1), ix.blockRange(2)], [[0, 11], null, [12, 20]]);
  assert.equal(ix.graphemeAt(21), 'é');
});
test('layoutText: one cell per narrow grapheme, rows round up so no character is dropped', () => {
  const lay = layoutText(buildTextIndex([{ text: 'abcdefg' }]), 3);
  assert.deepEqual([lay.cols, lay.rows, lay.total], [3, 3, 7]);
  assert.equal(lay.charAtCell(6, true), 'g'); assert.equal(lay.charAtCell(7, true), ''); assert.equal(lay.graphemeAtCell(8), -1);
});
test('a wide character at the last column moves to the next row and leaves a spare cell', () => {
  const lay = layoutText(buildTextIndex([{ text: 'ab中c' }]), 3);
  assert.deepEqual(Array.from(lay.cellOf), [0, 1, 3, 5]);
  assert.equal(lay.total, 6);
  assert.equal(lay.graphemeAtCell(2), -1);                              // the spare cell
  assert.equal(lay.graphemeAtCell(4), 2);                               // second half of 中
  assert.equal(lay.charAtCell(4, true), ''); assert.equal(lay.charAtCell(4, false), '中');
});
test('cols = 1 treats wide characters as one cell; every grapheme gets a distinct, increasing cell', () => {
  const ix = buildTextIndex([{ text: '中a😀b' }]);
  assert.deepEqual(Array.from(layoutText(ix, 1).cellOf), [0, 1, 2, 3]);
  const lay = layoutText(buildTextIndex([{ text: 'Mình 中文 😀 đã đọc'.repeat(50) }]), 7);
  for (let g = 1; g < lay.index.n; g++) assert.ok(lay.cellOf[g] > lay.cellOf[g - 1]);
  assert.ok(lay.cellOf[lay.index.n - 1] < lay.rows * lay.cols);
});
test('the cell count of mixed text is the sum of widths', () => {
  const ix = buildTextIndex([{ text: 'Việt 中文 😀' }]);
  assert.equal(ix.cellsNeeded, 5 + 4 + 1 + 2);                           // "Việt " + "中文" + " " + emoji
});
test('groupReplies groups by msg, falls back to uuid, and survives prototype-like ids', () => {
  const g = groupReplies([{ uuid: 'u1', msg: 'm1' }, { uuid: 'u2', msg: 'm1' }, { uuid: 'u3', msg: null }, { uuid: 'u4', msg: '__proto__' }, { uuid: 'u5', msg: 'constructor' }]);
  assert.deepEqual(g.blocksOf(g.keyOf(1)), [0, 1]); assert.deepEqual(g.blocksOf(g.keyOf(2)), [2]);
  assert.deepEqual(g.blocksOf('__proto__'), [3]); assert.deepEqual(g.blocksOf('constructor'), [4]);
});
test('fold: case, accents and đ go away, in NFC and NFD alike', () => {
  assert.equal(foldText('Sửa lỗi Đà Nẵng'), 'sua loi da nang');
  assert.equal(foldText('Sủa lõi'), 'sua loi');
  assert.equal(foldGrapheme('ế'), 'e');
});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/web-text.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces. Dùng mảng có kiểu (`Uint32Array`, `Uint8Array`) cho `unitOf`, `wide`, `cellOf` để 10 triệu ký tự không thành 10 triệu đối tượng; `graphemeAtCell` bằng tìm nhị phân trên `cellOf`.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/web-text.test.mjs` → PASS.
- [ ] **Step 5: Commit**

```bash
git add web/js/fold.js web/js/text.js test/web-text.test.mjs
git commit -m "feat: text model for the picture: graphemes, cell widths, index and grid layout"
```

---

### Task 10: Hình học: lưới, phóng thu, khối đại diện, bấm vào ô

**Files:**
- Create: `web/js/grid.js`, `web/js/view.js`
- Test: `test/web-view.test.mjs`

**Interfaces:**
- Consumes: không.
- Produces:
  - `web/js/grid.js`: `CW = 0.6` (một ô rộng 0,6 và cao 1 đơn vị); `gridFor(cells: number, aspect: number): { cols: number, rows: number }`: `cols = clamp(round(sqrt(cells * aspect / CW)), 1, max(1, cells))`, `rows = ceil(cells / cols)` (`aspect` là rộng/cao của ảnh đề bài; khác hữu hạn hoặc không dương thì dùng 1,6). Số ô thật sau khi chừa ô cho ký tự rộng có thể lớn hơn `cells`; bộ vẽ lấy `layout.rows` từ `layoutText`, không lấy `rows` của hàm này.
  - `web/js/view.js` (đơn vị: `s` là điểm ảnh canvas cho một đơn vị chiều cao ô; `px` là `devicePixelRatio`):
    - `REP_CSS_PX = 5`, `READ_CSS_PX = 15`, `MAX_CSS_PX = 30` (chiều cao chữ nhỏ nhất của chữ đại diện, mức đọc được, mức phóng tối đa, theo điểm ảnh CSS).
    - `fitView(cw, ch, cols, rows): { s0: number, view: View }` với `View = { s, ox, oy }`; `s0 = min(cw / (cols*CW), ch / rows)`, tranh nằm giữa khung.
    - `clampView(view, cw, ch, cols, rows): View` (tranh nhỏ hơn khung thì ở giữa; lớn hơn thì không để lộ ra ngoài mép).
    - `zoomView(view, x, y, factor, lim: { cw, ch, cols, rows, s0, px }): View`: giữ nguyên điểm dưới con trỏ `(x, y)`; `s` kẹp trong `[s0, max(s0, MAX_CSS_PX * px)]`; rồi `clampView`.
    - `readingView(view, x, y, lim): View`: đưa `s` tới `max(view.s, clamp(READ_CSS_PX * px, s0, max(s0, MAX_CSS_PX*px)))` quanh điểm `(x, y)` trong một lần, tức không bao giờ thu nhỏ một khung đã đọc được (dùng cho nút "tới mức đọc được" và nhấp đúp).
    - `blockPlan(view, g: { cw, ch, px, cols, rows }): { k, bw, bh, c0, c1, r0, r1 }`: `k = max(1, ceil(max(5, REP_CSS_PX * px) / s))`, `bw = k*CW*s`, `bh = k*s`, các khối thấy được `c0..c1`, `r0..r1` (nửa mở) bị kẹp vào khung nhìn và vào lưới (`ceil(cols/k)`, `ceil(rows/k)`).
    - `blockCell(cols, k, bc, br): number = br * k * cols + bc * k` (ô đầu của khối, nghĩa là chữ đại diện của khối).
    - `cellAt(view, x, y, g: { cols, rows }): number`: ô dưới điểm ảnh `(x, y)` của canvas, `-1` nếu ngoài tranh.
    - `hintFor(plan, s, px): { kind: 'represent', perBlock: number, zoomMore: number } | { kind: 'almost' } | null`: `k > 1` → `represent` với `perBlock = k*k`, `zoomMore = k`; `k === 1` và `s / px < 10` → `almost`; còn lại `null`.

- [ ] **Step 1: Viết test hỏng** `test/web-view.test.mjs`

```js
test('gridFor holds every cell and keeps the frame close to the image shape', () => {
  assert.deepEqual(gridFor(2000, 1.6), { cols: 73, rows: 28 });
  assert.deepEqual(gridFor(8000, 1.6), { cols: 146, rows: 55 });
  assert.deepEqual(gridFor(10_000_000, 1.6), { cols: 5164, rows: 1937 });
  assert.deepEqual(gridFor(1, 1.6), { cols: 1, rows: 1 });
  for (const n of [1, 2, 3, 7, 99, 2000, 12345]) for (const a of [0.2, 1, 1.6, 5, NaN, -1]) {
    const { cols, rows } = gridFor(n, a);
    assert.ok(cols >= 1 && rows >= 1 && cols * rows >= n && cols * rows - n < cols, `${n} ${a}`);   // no cell is lost; only the last row may be partial
  }
});
test('fitView puts the whole picture inside the frame, centred', () => {
  const { s0, view } = fitView(1000, 600, 73, 28);
  assert.ok(73 * CW * s0 <= 1000 + 1e-9 && 28 * s0 <= 600 + 1e-9);
  assert.ok(Math.abs(view.ox - (1000 - 73 * CW * s0) / 2) < 1e-9);
});
test('zoomView keeps the point under the cursor still and stays inside the limits', () => {
  const lim = { cw: 1000, ch: 600, cols: 5164, rows: 1937, px: 1 }; const { s0, view } = fitView(1000, 600, 5164, 1937); lim.s0 = s0;
  const z = zoomView(view, 400, 300, 8, lim);
  const unit = (v) => [(400 - v.ox) / v.s, (300 - v.oy) / v.s];
  assert.ok(Math.abs(unit(view)[0] - unit(z)[0]) < 1e-6 && Math.abs(unit(view)[1] - unit(z)[1]) < 1e-6);
  assert.equal(zoomView(view, 0, 0, 1e9, lim).s, 30);                       // MAX_CSS_PX * px
  assert.equal(zoomView(view, 0, 0, 1e-9, lim).s, s0);
});
test('a tiny picture whose fit is already bigger than the maximum can still be viewed', () => {
  const { s0, view } = fitView(1000, 600, 1, 1);
  assert.ok(s0 > 30);
  assert.equal(zoomView(view, 500, 300, 3, { cw: 1000, ch: 600, cols: 1, rows: 1, s0, px: 1 }).s, s0);
});
test('blockPlan: k grows as the picture shrinks; blocks are clipped to what is visible', () => {
  const g = { cw: 1000, ch: 600, px: 1, cols: 5164, rows: 1937 };
  const { view } = fitView(1000, 600, 5164, 1937);
  const p = blockPlan(view, g);
  assert.equal(p.k, Math.ceil(5 / view.s));
  assert.ok(p.c1 <= Math.ceil(5164 / p.k) && p.r1 <= Math.ceil(1937 / p.k) && p.c0 === 0 && p.r0 === 0);
  assert.equal(blockPlan({ s: 15, ox: 0, oy: 0 }, g).k, 1);
  assert.equal(blockPlan({ s: 3, ox: 0, oy: 0 }, g).k, 2);
});
test('the representative character of a block is its first cell', () => {
  assert.equal(blockCell(10, 3, 2, 1), 36);                                  // row 3, column 6
  assert.equal(blockCell(10, 1, 4, 2), 24);
});
test('cellAt maps a pixel to a cell and rejects points outside the picture', () => {
  const view = { s: 10, ox: 20, oy: 5 };                                     // cell width 6 px, height 10 px
  assert.equal(cellAt(view, 20 + 6 * 3 + 1, 5 + 10 * 2 + 1, { cols: 8, rows: 4 }), 2 * 8 + 3);
  for (const [x, y] of [[19, 10], [20, 4], [20 + 6 * 8, 10], [25, 5 + 10 * 4]]) assert.equal(cellAt(view, x, y, { cols: 8, rows: 4 }), -1);
});
test('one reading step takes any zoom level to readable text; an already readable view is not shrunk', () => {
  const lim = { cw: 1000, ch: 600, cols: 5164, rows: 1937, px: 2 }; const { s0, view } = fitView(1000 * 2, 600 * 2, 5164, 1937); lim.s0 = s0; lim.cw = 2000; lim.ch = 1200;
  const r = readingView(view, 800, 500, lim);
  assert.equal(r.s, 15 * 2);
  assert.equal(blockPlan(r, { cw: 2000, ch: 1200, px: 2, cols: 5164, rows: 1937 }).k, 1);
  assert.equal(readingView(r, 800, 500, lim).s, 30);                          // already there: unchanged
  assert.equal(readingView({ ...r, s: 45 }, 800, 500, lim).s, 45);            // already bigger: never shrunk
});
test('hintFor says how many characters each letter stands for, then nudges, then is silent', () => {
  assert.deepEqual(hintFor({ k: 4 }, 1.2, 1), { kind: 'represent', perBlock: 16, zoomMore: 4 });
  assert.deepEqual(hintFor({ k: 1 }, 7, 1), { kind: 'almost' });
  assert.equal(hintFor({ k: 1 }, 15, 1), null);
});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/web-view.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces; công thức theo `setSize`, `resize`, `clamp`, `zoomAt`, `crisp` của bản mẫu `2026-12-04-calligram-mockup-text-only.html`, với hai sửa: số hàng dùng `ceil` (không bỏ chữ), và giới hạn phóng không thấp hơn `s0` (tranh rất nhỏ).
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/web-view.test.mjs` → PASS. (Nếu một con số ở `gridFor` lệch một đơn vị do làm tròn, sửa test cho khớp công thức đã nêu, không đổi công thức.)
- [ ] **Step 5: Commit**

```bash
git add web/js/grid.js web/js/view.js test/web-view.test.mjs
git commit -m "feat: grid sizing and zoom geometry that never drops a character"
```

---

### Task 11: Tìm kiếm và tập đoạn để làm sáng

**Files:**
- Create: `web/js/search.js`
- Test: `test/web-search.test.mjs`

**Interfaces:**
- Consumes: Task 9 (`TextIndex`, `Layout`, `foldGrapheme`, `foldText`).
- Produces (`web/js/search.js`):
  - `buildSearchIndex(index: TextIndex): SearchIndex`: ghép `foldGrapheme` của từng cụm thành một chuỗi `folded`, giữ `foldOff: Uint32Array (n + 1)` là vị trí đầu của từng cụm trong `folded`. Dựng lười (chỉ khi lần tìm đầu tiên), vì tốn bộ nhớ ở 10 triệu chữ.
  - `findMatches(si: SearchIndex, query: string, opts?: { limit?: number }): { ranges: Array<[number, number]>, truncated: boolean }`: `query` được `foldText`, gộp khoảng trắng liền nhau thành một dấu cách và `trim`; rỗng thì không có kết quả; tìm bằng `indexOf` (ký tự đặc biệt như `.`, `(`, `*` là chữ thường, không phải biểu thức chính quy); các chỗ khớp không chồng nhau, theo thứ tự; mỗi chỗ là khoảng cụm `[g0, g1)` (nửa mở, bao phủ trọn mọi cụm bị chạm vào); `limit` mặc định 100000, quá thì `truncated: true`.
  - `makeRangeSet(ranges: Array<[number, number]>): { intersects(a: number, b: number): boolean, count: number }`: `ranges` đã sắp tăng và không chồng; `intersects(a, b)` đúng khi có đoạn nào giao với `[a, b)`; tìm nhị phân.
  - `toCellRanges(layout: Layout, ranges: Array<[number, number]>): Array<[number, number]>`: đổi khoảng cụm sang khoảng ô `[cellOf[g0], cellOf[g1 - 1] + độ rộng(g1 - 1))`.

- [ ] **Step 1: Viết test hỏng** `test/web-search.test.mjs`

```js
const si = (t) => buildSearchIndex(buildTextIndex([{ text: t }]));
test('"sua loi" finds "Sửa lỗi" in NFC and NFD, any case, and reports whole graphemes', () => {
  assert.deepEqual(findMatches(si('xin Sửa lỗi nhé'), 'sua loi').ranges, [[4, 11]]);
  assert.deepEqual(findMatches(si('xin Sủa lõi nhé'), 'SỬA LỖI').ranges, [[4, 11]]);
  assert.deepEqual(findMatches(si('Đường đi'), 'duong di').ranges, [[0, 8]]);
});
test('an empty or blank query finds nothing; spaces in the query are collapsed', () => {
  for (const q of ['', '   ', '\n']) assert.deepEqual(findMatches(si('abc'), q), { ranges: [], truncated: false });
  assert.equal(findMatches(si('lỗi  nặng'), 'loi    nang').ranges.length, 1);
});
test('special characters are literal text, not a pattern', () => {
  const s = si('a.b a+b (x) *');
  assert.equal(findMatches(s, 'a.b').ranges.length, 1); assert.equal(findMatches(s, '(x)').ranges.length, 1);
  assert.equal(findMatches(s, '*').ranges.length, 1); assert.equal(findMatches(s, 'a+b').ranges.length, 1);
});
test('matches do not overlap, are ordered, work across emoji, and are cut off at the limit', () => {
  assert.deepEqual(findMatches(si('aaaa'), 'aa').ranges, [[0, 2], [2, 4]]);
  assert.deepEqual(findMatches(si('😀 loi 😀'), 'loi').ranges, [[2, 5]]);
  const r = findMatches(si('ab '.repeat(10)), 'ab', { limit: 3 }); assert.equal(r.ranges.length, 3); assert.equal(r.truncated, true);
});
test('a match may span the space that joins two blocks', () => {
  const ix = buildTextIndex([{ text: 'sửa' }, { text: 'lỗi' }]);
  assert.deepEqual(findMatches(buildSearchIndex(ix), 'sua loi').ranges, [[0, 7]]);
});
test('makeRangeSet answers "does anything in [a, b) light up" and counts', () => {
  const set = makeRangeSet([[2, 4], [10, 12], [20, 21]]);
  assert.deepEqual([[0, 2], [0, 3], [4, 10], [3, 11], [11, 30], [21, 99]].map(([a, b]) => set.intersects(a, b)), [false, true, false, true, true, false]);
  assert.equal(set.count, 3); assert.equal(makeRangeSet([]).intersects(0, 100), false);
});
test('toCellRanges maps grapheme ranges to cell ranges, counting wide characters as two cells', () => {
  const lay = layoutText(buildTextIndex([{ text: 'ab中cd' }]), 10);
  assert.deepEqual(toCellRanges(lay, [[1, 3], [3, 5]]), [[1, 4], [4, 6]]);
});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/web-search.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces. Đổi vị trí trong `folded` về cụm bằng tìm nhị phân trên `foldOff`: `g0` là cụm lớn nhất có `foldOff[g] <= a`, `g1` là cụm nhỏ nhất có `foldOff[g] >= b`.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/web-search.test.mjs` → PASS.
- [ ] **Step 5: Commit**

```bash
git add web/js/search.js test/web-search.test.mjs
git commit -m "feat: accent- and case-insensitive search over the picture text"
```

---

### Task 12: Độ nét: các nấc, dòng độ nét, mô hình thang

**Files:**
- Create: `web/js/sharpness.js`
- Test: `test/web-sharpness.test.mjs`

**Interfaces:**
- Consumes: không.
- Produces (`web/js/sharpness.js`):
  - `LEVELS = [2000, 8000, 32000, 128000, 512000, 2000000, 8000000]`.
  - `sharpnessInfo(n: number, o: { ongoing: boolean, sessionMedian: number | null }): { level: number, next: number | null, missing: number | null, sessions: number | null }`: `level` là số nấc `<= n` (0 là bản phác). Khi `ongoing` và `level < 7`: `next = level + 1`, `missing = LEVELS[level] - n`, `sessions = ceil(missing / sessionMedian)` nếu `sessionMedian > 0`, không thì `null`. Khi không `ongoing` hay `level === 7`: `next`, `missing`, `sessions` đều `null`.
  - `ladderModel(n: number): { level: number, shown: number, fill: number, rungs: Array<{ index: number, level: number, cap: number, state: 'reached' | 'current' | 'next' | 'upcoming', thumb: boolean }> }`: `shown = min(7, level + 2)` nấc từ dưới lên (`rungs[i].level = i + 1`, `cap = LEVELS[i]`); `state`: `i < level - 1` là `reached`, `i === level - 1` là `current`, `i === level` là `next`, `i === level + 1` là `upcoming`; `thumb` đúng với `current` và `next`. `centre(i) = (i + 0.5) / shown`. `fill` (tỉ lệ chiều cao thang, từ dưới lên): `level 0` → `centre(0) * n / LEVELS[0]`; `1..6` → `centre(level-1) + (centre(level) - centre(level-1)) * ln(n / LEVELS[level-1]) / ln(LEVELS[level] / LEVELS[level-1])`; `level 7` → `centre(6)`.
  - `rightColumnFor(selectedReplyKey: string | null): 'panel' | 'ladder'`.

- [ ] **Step 1: Viết test hỏng** `test/web-sharpness.test.mjs`

```js
const on = { ongoing: true, sessionMedian: null };
test('exactly 2000 characters is level 1; each next level is four times the last', () => {
  assert.equal(sharpnessInfo(1999, on).level, 0); assert.equal(sharpnessInfo(2000, on).level, 1);
  for (let i = 1; i < LEVELS.length; i++) assert.equal(LEVELS[i], LEVELS[i - 1] * 4);
  for (let i = 0; i < 7; i++) { assert.equal(sharpnessInfo(LEVELS[i], on).level, i + 1); assert.equal(sharpnessInfo(LEVELS[i] - 1, on).level, i); }
});
test('the line says how many characters are missing, and how many sessions that is, when the project has history', () => {
  assert.deepEqual(sharpnessInfo(1999, { ongoing: true, sessionMedian: 500 }), { level: 0, next: 1, missing: 1, sessions: 1 });
  assert.deepEqual(sharpnessInfo(2000, { ongoing: true, sessionMedian: 4000 }), { level: 1, next: 2, missing: 6000, sessions: 2 });
  assert.deepEqual(sharpnessInfo(2000, on), { level: 1, next: 2, missing: 6000, sessions: null });
  assert.equal(sharpnessInfo(0, on).missing, 2000);
});
test('the last level has no next level, and a finished range only states the level it reached', () => {
  assert.deepEqual(sharpnessInfo(8_000_000, on), { level: 7, next: null, missing: null, sessions: null });
  assert.deepEqual(sharpnessInfo(9_999_999, on).next, null);
  assert.deepEqual(sharpnessInfo(3000, { ongoing: false, sessionMedian: 10 }), { level: 1, next: null, missing: null, sessions: null });
});
test('the ladder shows only up to two rungs above where the picture stands', () => {
  for (const [n, shown] of [[0, 2], [1999, 2], [2000, 3], [8000, 4], [128000, 6], [512000, 7], [8_000_000, 7]]) assert.equal(ladderModel(n).shown, shown, String(n));
  assert.equal(ladderModel(8_000_000).rungs.length, 7);
});
test('current and next are marked and only they carry a thumbnail', () => {
  const m = ladderModel(40000);                                              // level 3
  assert.deepEqual(m.rungs.map((r) => r.state), ['reached', 'reached', 'current', 'next', 'upcoming']);
  assert.deepEqual(m.rungs.map((r) => r.thumb), [false, false, true, true, false]);
  assert.deepEqual(ladderModel(100).rungs.map((r) => r.state), ['next', 'upcoming']);   // a sketch: no current rung
});
test('the coloured column touches the centre of a rung exactly when the picture reaches that level', () => {
  for (let i = 0; i < 7; i++) { const m = ladderModel(LEVELS[i]); assert.ok(Math.abs(m.fill - (i + 0.5) / m.shown) < 1e-12, `level ${i + 1}`); }
  assert.ok(Math.abs(ladderModel(1000).fill - 0.25 * 0.5) < 1e-12);          // half way to level 1, two rungs shown
  const a = ladderModel(3000).fill, b = ladderModel(7000).fill; assert.ok(a < b && b < 1);
});
test('opening a reply makes the panel take the right column, closing it brings the ladder back', () => {
  assert.equal(rightColumnFor('msg_1'), 'panel'); assert.equal(rightColumnFor(null), 'ladder');
});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/web-sharpness.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces (công thức `fill` theo hàm `update()` của bản mẫu thang độ nét).
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/web-sharpness.test.mjs` → PASS.
- [ ] **Step 5: Commit**

```bash
git add web/js/sharpness.js test/web-sharpness.test.mjs
git commit -m "feat: sharpness levels, the sharpness line and the ladder model"
```

---

### Task 13: Bảng chuỗi hai ngôn ngữ và các luật tĩnh cho `web/`

**Files:**
- Create: `web/js/strings.js`, `test/web-static.test.mjs`
- Test: `test/web-strings.test.mjs`, `test/web-static.test.mjs`

**Interfaces:**
- Consumes: không.
- Produces (`web/js/strings.js`):
  - `STRINGS: { en: Record<string,string>, vi: Record<string,string> }`: mọi chuỗi hiển thị của giao diện. Khoá dạng `nhom.ten`; chỗ thay đổi dùng `{ten}`. Task này đưa vào các khoá mà một trang rỗng cần (tên ứng dụng, nhãn "Thư viện"); **mỗi task trang (15 tới 18) thêm đúng các khoá nó dùng, vào cả hai ngôn ngữ, trong cùng commit** (test dưới bảo đảm).
  - `pickLocale(languages: readonly string[] | undefined): 'en' | 'vi'`: ngôn ngữ đầu tiên có dạng `vi` hoặc `vi-*` thì `vi`, không thì `en`.
  - `makeT(locale: 'en' | 'vi'): (key: string, params?: Record<string, string | number>) => string`: thiếu khoá thì trả chính khoá (để thấy ngay khi chạy), thay `{ten}` bằng giá trị.
  - `applyStrings(root: ParentNode, t): void`: với mỗi phần tử có `data-i18n` đặt `textContent`; `data-i18n-label` đặt `aria-label`; `data-i18n-placeholder` đặt `placeholder`; `data-i18n-title` đặt `title`. Không dùng `innerHTML`.

- [ ] **Step 1: Viết test hỏng.** `test/web-strings.test.mjs`:

```js
test('pickLocale: Vietnamese when the first matching language is vi, English otherwise or when unknown', () => {
  assert.equal(pickLocale(['vi-VN', 'en']), 'vi'); assert.equal(pickLocale(['en-US', 'vi']), 'vi');
  for (const l of [undefined, [], ['fr'], ['en']]) assert.equal(pickLocale(l), 'en');
});
test('both languages have the same keys and the same {placeholders}, and no value is empty', () => { /* compare Object.keys, and the set of /\{(\w+)\}/g per key */ });
test('makeT substitutes parameters and returns the key itself when it is unknown', () => {
  /* use a key with a {n} placeholder from STRINGS.en, or add one in this task: sharpness.missing */
});
```

`test/web-static.test.mjs` (quét `web/**` mỗi lần chạy; ban đầu `web/` chỉ có `js/`, các task sau thêm HTML nên test tự mạnh dần):

```js
test('web code never builds markup from text and never evaluates strings', () => {
  for (const f of walk('web', ['.js', '.html'])) assert.doesNotMatch(read(f), /\.innerHTML|\.outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function\(/, f);
});
test('HTML pages have no inline script, style attribute or event handler attribute, and load nothing from elsewhere', () => {
  for (const f of walk('web', ['.html'])) {
    const h = read(f);
    assert.doesNotMatch(h, /<script(?![^>]*\bsrc=)[^>]*>/i, f); assert.doesNotMatch(h, /\sstyle\s*=/i, f);
    assert.doesNotMatch(h, /\son[a-z]+\s*=/i, f); assert.doesNotMatch(h, /(?:src|href)\s*=\s*["'](?:https?:)?\/\//i, f);
  }
});
test('every data-i18n key and every t("key") in web/ exists in both languages', () => { /* regex over web/*.html and web/js/*.js; check STRINGS.en and STRINGS.vi */ });
test('every button, input, select and textarea is labelled', () => {
  /* in each web/*.html: a <button> has data-i18n or data-i18n-label or aria-label;
     an <input>/<select>/<textarea> has aria-label, data-i18n-label, or an id matched by <label for="id"> (type=hidden and file inputs with a label also count) */
});
test('web/js modules that are meant to be pure do not touch the DOM when imported', async () => {
  for (const f of ['fold', 'text', 'grid', 'view', 'search', 'sharpness', 'strings']) await import(`../web/js/${f}.js`);   // would throw ReferenceError on document/window at import time
});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/web-strings.test.mjs test/web-static.test.mjs` → FAIL (module chưa có).
- [ ] **Step 3: Cài đặt** `web/js/strings.js` (thêm một khoá có tham số để `makeT` kiểm được, ví dụ `sharpness.missing`: `"{n} more characters to sharpness {level}"` và `"còn {n} chữ nữa tới độ nét {level}"`) và `test/web-static.test.mjs` với hàm `walk`/`read` nhỏ.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/web-strings.test.mjs test/web-static.test.mjs` → PASS.
- [ ] **Step 5: Commit**

```bash
git add web/js/strings.js test/web-strings.test.mjs test/web-static.test.mjs
git commit -m "feat: two-language string table and static rules for web code"
```

---

### Task 14: Ba cách tô, lấy màu ảnh, bộ vẽ canvas, và phép thử "chữ tạo nên hình" trong trình duyệt

**Điều kiện:** Task 1 đã ghi kết quả "đạt" (hoặc người dùng cho đi tiếp).

**Files:**
- Create: `web/js/sampler.js`, `web/js/paint.js`, `web/js/renderer.js`, `test/helpers/browser.mjs`, `test/browser/invariant.html`, `test/browser/invariant.js`
- Test: `test/web-paint.test.mjs`, `test/browser-invariant.test.mjs`

**Interfaces:**
- Consumes: Task 9 (`Layout`), Task 10 (`CW`, `fitView`, `zoomView`, `readingView`, `blockPlan`, `blockCell`, `cellAt`, `hintFor`, `REP_CSS_PX`, …), Task 11 (`makeRangeSet`, `toCellRanges`).
- Produces:
  - `web/js/sampler.js`: `pyramidLevel(srcW: number, srcH: number, needW: number, needH: number): number` thuần: `max(0, floor(log2(min(srcW / needW, srcH / needH))))`. `createSampler(source: CanvasImageSource, srcW: number, srcH: number): { aspect: number, region(u0: number, v0: number, u1: number, v1: number, w: number, h: number): ImageData }`: ảnh được đặt lên canvas nền **trắng** (ảnh trong suốt coi như đặt trên giấy trắng) rồi dựng dần kim tự tháp thu nhỏ một nửa; `region` chọn mức bằng `pyramidLevel`, vẽ vùng `(u0..u1, v0..v1)` (toạ độ 0..1 của ảnh) vào canvas `w x h` bằng `drawImage` có làm mịn chất lượng cao và trả `getImageData`. Mỗi chữ đại diện nhận **một điểm ảnh** trung bình của khối của nó, nên màu của một vùng gần như không đổi khi phóng.
  - `web/js/paint.js`: `STYLES: Record<'glow'|'fill'|'paper', { background: string, paint(env: PaintEnv): number }>` với `background` là `#000000`, `#07060b`, `#f2eadb`; `PaintEnv = { g: CanvasRenderingContext2D, w: number, h: number (kích thước canvas, điểm ảnh), bw, bh (cỡ một khối), ox, oy, k, c0, r0 (khối đầu tiên đang thấy), nc, nr (số cột, số hàng khối đang vẽ), colors: ImageData (nc x nr, một điểm ảnh mỗi khối), charAt(bc, br): string, litAt(bc, br): 0 | 1 | 2 | 3 (0 không sáng, 1 câu trả lời đang xem, 2 chỗ tìm thấy, 3 chỗ tìm hiện tại), makeCanvas(w, h): HTMLCanvasElement }` với `bc`, `br` là toạ độ khối tuyệt đối (`c0 + x`, `r0 + y`); mỗi hàm tô trả số chữ đã vẽ. Hằng số lấy nguyên từ bản mẫu `2026-12-04-calligram-mockup-text-only.html`: phông `Menlo,Consolas,"DejaVu Sans Mono",monospace`, `textAlign: center`, `textBaseline: middle`, chữ đặt ở `(c0 + x + .5) * bw`, `(r0 + y + .54) * bh`; `boost(c) = round(255 * (c/255)^0.62)`. **`glow` (`paintGlow`):** tô cả canvas `#000` rồi vẽ chữ đậm cỡ `bh * .92` màu `rgb(max(boost(r),16), max(boost(g),15), max(boost(b),30))`; quầng sáng: thu nhỏ canvas một nửa ba lần liên tiếp (`pyr[0..2]`), cộng lại bằng `globalCompositeOperation = 'lighter'`, `pyr[1]` độ trong `.9` và `pyr[2]` độ trong `.7`. **`fill` (`paintFill`):** tô cả canvas `#07060b`; chữ đậm cỡ `bh * 1.12` kèm viền cùng màu `lineWidth = bh * .09`, `lineJoin = 'round'`, màu `rgb(max(boost(r),30), max(boost(g),28), max(boost(b),54))`. **`paper` (`paintPaper`):** tô cả canvas `#f2eadb`; mực `#16122a`; `dark = 1 - ((.2126r + .7152g + .0722b)/255)^0.7`; chia `K = 6` mức `min(5, floor(dark * 6))`; với mức `i`, `t = i / 5`, cỡ chữ `bh * (.45 + .75 t)`, đậm nếu `t > .3`, viền `lineWidth = bh * .1 * max(0, t - .5) * 2`. Mọi cách tô **tô cả canvas bằng màu nền của chính nó trước** (kể cả phần lề quanh tranh), bỏ qua ô có chữ là `' '` hoặc `''`. Làm sáng (theo `litAt`): sau khi tô xong, vẽ lại đúng các chữ có `litAt > 0` bằng một màu nổi trên nền của cách tô (mỗi cách tô tự chọn ba màu `reply`, `match`, `current` đọc được trên nền của nó); chỉ đổi màu chữ, không vẽ gì ngoài nét chữ.
  - `web/js/renderer.js`: `createRenderer(o: { canvas: HTMLCanvasElement, source: Source, sampler: Sampler, style: 'glow'|'fill'|'paper', px?: number }): Renderer` với `Source = { cols: number, rows: number, charAt(cell: number, startOnly: boolean): string }` (một `Layout` thoả giao diện này), và `Renderer = { resize(): void, fit(): void, zoomBy(x, y, factor): void, panBy(dx, dy): void, zoomToReading(x?, y?): void, setStyle(name): void, setHighlights(h: { reply: Array<[number,number]> | null, matches: Array<[number,number]> | null, current: [number,number] | null }): void, cellAt(x, y): number, info(): { k, scale, drawn, visibleCells, totalCells, hint }, crisp(): void, onChange: (() => void) | null }`: một cách vẽ cho mọi mức phóng như `crisp()` của bản mẫu (chữ đại diện = ô đầu khối, `startOnly` chỉ khi `k === 1`); `setHighlights` nhận các khoảng ô; bộ vẽ dựng `makeRangeSet` cho từng loại và tính `litAt`: một khối sáng khi một trong `k` đoạn hàng của nó, `[row * cols + bc * k, row * cols + min(bc * k + k, cols))`, giao với tập đoạn; `draw()` dùng lại hình đã lưu trong lúc kéo, vẽ nét lại sau 140 ms; canvas được đặt kích thước theo `clientWidth * px`. `renderThumb(canvas: HTMLCanvasElement, o: { source, sampler, style }): void` vẽ một lần toàn cảnh vào canvas (cùng đường vẽ). `cycleSource(index: TextIndex, cells: number, aspect: number): Source`: lưới `gridFor(cells, aspect)`, ô `i` mang cụm thứ `i mod n` (mọi cụm coi như rộng 1), ô vượt `cells` trống; dùng cho ảnh thu nhỏ của thang ở độ nét chưa đạt (như bản mẫu, chữ của chính tranh được lặp lại).
  - `test/helpers/browser.mjs`: `NO_BROWSER = 'no Chrome, Edge or Chromium found (set CALLIGRAM_BROWSER)'` (lý do bỏ qua dùng chung cho mọi test cần trình duyệt); `findBrowser(env = process.env): string | null` (biến `CALLIGRAM_BROWSER`, rồi các đường dẫn thường gặp của Chrome, Edge, Chromium trên macOS, Linux (`google-chrome`, `chromium`, `microsoft-edge` trên PATH) và Windows); `runPage(url: string, o?: { timeoutMs?: number, budgetMs?: number }): Promise<string>` chạy trình duyệt không giao diện (`--headless --disable-gpu --hide-scrollbars --virtual-time-budget=<budgetMs, mặc định 20000> --dump-dom`, `--user-data-dir` tạm, thêm `--no-sandbox` khi chạy bằng root) và trả HTML sau khi chạy; `staticServer(root: string): Promise<{ origin: string, close(): Promise<void> }>` phục vụ chỉ-đọc các file dưới `root` (kiểu nội dung cho `.html`, `.js`, `.mjs`, `.css`), **không cần khoá**, nghe `127.0.0.1` cổng 0 (chỉ để thử, không phải máy chủ sản phẩm); trang thử nạp mô-đun từ `/web/js/...`; `extractResult(html: string): string` trả nội dung văn bản (đã giải mã thực thể) của `<pre id="result">`.
  - `test/browser/invariant.html` + `invariant.js`: trang thử nạp `web/js/*.js`, dựng một "ảnh đề bài" bằng canvas (nền chuyển màu đỏ, xanh, vàng đậm, có hình tròn trắng, **không có pixel nào trùng màu nền của bất kỳ cách tô nào**), dựng `Layout` từ một đoạn tiếng Việt lặp lại đủ cho 3000 cụm cộng một đoạn có chữ Trung và emoji, rồi ghi JSON vào `<pre id="result">`: `{ cases: [{ style, view: 'fit'|'close'|'thumb', flat: boolean, differing: number }], controls: [{ style, view, differing }], colour: { maxDelta: number }, transparent: { r, g, b }, repChar: boolean, errors: string[] }`. Phép thử "bỏ hết chữ" là thay `charAt` bằng hàm luôn trả `' '` (số ô giữ nguyên), vẽ, rồi duyệt **mọi** điểm ảnh của `getImageData` và đếm điểm khác màu nền của cách tô (`flat` đúng khi `differing === 0`). `controls` là cùng phép vẽ với chữ thật (`differing` phải lớn hơn 1 phần trăm số điểm ảnh, để phép thử không rỗng). `transparent: { r, g, b }` là điểm ảnh `sampler.region` đọc được từ một ảnh đề bài hoàn toàn trong suốt (phải là `255, 255, 255`).

- [ ] **Step 1: Viết test hỏng.** `test/web-paint.test.mjs` (thuần, không cần trình duyệt):

```js
test('the three styles have the flat backgrounds the spec chose', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(STYLES).map(([k, v]) => [k, v.background])), { glow: '#000000', fill: '#07060b', paper: '#f2eadb' });
});
test('pyramidLevel picks the smallest picture that still has a pixel per sample', () => {
  assert.equal(pyramidLevel(4000, 2500, 100, 62), 5);     // 4000 / 2^5 = 125 >= 100
  assert.equal(pyramidLevel(4000, 2500, 4000, 2500), 0); assert.equal(pyramidLevel(4000, 2500, 9000, 9000), 0);
  assert.equal(pyramidLevel(1000, 1000, 3, 3), 8);        // 1000 / 256 = 3.9 >= 3
});
test('cycleSource fills a thumbnail grid with the picture’s own characters, wrapping round, and leaves the spare cell empty', () => {
  const s = cycleSource(buildTextIndex([{ text: 'abc' }]), 7, 1.6);
  assert.deepEqual([s.cols, s.rows], [4, 2]);
  assert.equal([0, 1, 2, 3, 4, 5, 6].map((i) => s.charAt(i, true)).join(''), 'abcabca');
  assert.equal(s.charAt(7, true), '');
});
```

`test/browser-invariant.test.mjs`:

```js
const browser = findBrowser();
test('with every character replaced by a space, every pixel is the style background: overview, close zoom and thumbnail', { skip: !browser && NO_BROWSER }, async (t) => {
  const srv = await staticServer(repoRoot); t.after(srv.close);
  const out = JSON.parse(extractResult(await runPage(`${srv.origin}/test/browser/invariant.html`)));
  assert.deepEqual(out.errors, []);
  assert.equal(out.cases.length, 9);                                       // 3 styles x (fit, close, thumb)
  for (const c of out.cases) assert.equal(c.differing, 0, `${c.style} ${c.view}`);
});
test('the same renders with text are not empty, so the check above is not vacuous', { skip: !browser && NO_BROWSER }, async (t) => {
  for (const c of out.controls) assert.ok(c.differing > 0, `${c.style} ${c.view}`);
});
test('the colour of a region does not change with zoom: one coarse sample equals the mean of fine samples', { skip: !browser && NO_BROWSER }, async (t) => {
  assert.ok(out.colour.maxDelta <= 6);                                      // per channel, 0..255
});
test('a fully transparent subject samples as white paper', { skip: !browser && NO_BROWSER }, async (t) => {
  assert.deepEqual(out.transparent, { r: 255, g: 255, b: 255 });
});
test('the representative letter of a block is the first letter of that block', { skip: !browser && NO_BROWSER }, async (t) => {
  assert.equal(out.repChar, true);       // page: with k > 1, the character drawn for block (bc, br) is source.charAt(blockCell(cols, k, bc, br)) (recorded via a spy on fillText)
});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/web-paint.test.mjs test/browser-invariant.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** `sampler.js`, `paint.js`, `renderer.js`, `test/helpers/browser.mjs`, trang thử. Chuyển mã từ các hàm `paintText`, `paintGlow`, `paintPaper`, `sample`, `crisp`, `draw` của bản mẫu `2026-12-04-calligram-mockup-text-only.html` (đó là hình mẫu, không chép nguyên: tách khỏi biến toàn cục, nhận `env`/`source`/`sampler`). Hai chỗ khác bản mẫu và phải làm đúng: (a) cách tô nào cũng tô **toàn canvas** bằng màu nền của nó trước (bản mẫu `paintFill` và `paintPaper` để lề là `#07060b`, trái với phép thử khi canvas lớn hơn tranh); (b) lấy màu bằng `sampler.region` trên ảnh thật (bản mẫu dựng lại cảnh bằng đường vẽ ở độ phân giải của từng khối).
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/web-paint.test.mjs test/browser-invariant.test.mjs` → PASS; trên máy không có trình duyệt, ba test cuối ghi "skipped" với lý do rõ (không im lặng bỏ qua). Run: `npm test` → PASS.
- [ ] **Step 5: Commit**

```bash
git add web/js/sampler.js web/js/paint.js web/js/renderer.js test
git commit -m "feat: three text paint styles, image sampler and canvas renderer with the text-forms-the-picture check"
```

---

### Task 15: Trang khởi đầu: chọn dự án, tải ảnh, tạo tranh, danh sách tranh

**Files:**
- Create: `web/index.html`, `web/app.css`, `web/js/api.js`, `web/js/index-page.js`
- Modify: `web/js/strings.js`
- Test: `test/browser-index.test.mjs`

**Interfaces:**
- Consumes: Task 4 (máy chủ), 7, 8 (API), 13 (`pickLocale`, `makeT`, `applyStrings`), `test/helpers/{server,fakeproject,browser}.mjs`.
- Produces:
  - `web/js/api.js`: `getJson(path): Promise<any>` (ném `ApiError { status, code }` khi không phải 2xx hay khi mạng lỗi với `code: 'network'`), `postImage(path, file: Blob): Promise<any>` (`fetch` với `method: 'POST'`, thân là file, không đặt `Content-Type` thủ công); mọi đường dẫn tương đối cùng nguồn.
  - `web/index.html`: tiêu đề, dải thông báo (`role="status"`, ẩn khi rỗng), `<select id="project">` có nhãn, mục "Tranh mới" gồm nhóm nút chọn khoảng (`day`, `week`, `month`, `all`) bằng `<input type="radio">` có nhãn, `<input type="date" id="anchor">` (mặc định hôm nay theo giờ máy), nhóm chọn cách tô gồm "Mặc định" (chọn sẵn, không gửi tham số `style`), `glow`, `fill`, `paper`, `<input type="file" id="file" accept="image/png,image/jpeg,image/webp,image/gif">` có nhãn, nút "Vẽ tranh" chỉ bật khi đã chọn file, dòng chú thích nói rõ ảnh không rời máy; một danh sách `<ul id="pictures">` các liên kết `/picture?p=<slug>&i=<id>` có nhãn gồm khoảng (ví dụ `Day · 2026-12-03`) và thời điểm tạo. Chuỗi hiển thị bằng `data-i18n*`.
  - `web/js/index-page.js`: nạp `GET /api/projects`, chọn dự án theo `?p=` (không có thì dự án đầu tiên); nạp `status` của dự án và hiện dải cảnh báo nếu `blocked` khác rỗng hoặc `health.status === 'degraded'`: **"Calligram is not saving this project's text"** kèm mã lý do (spec 5.10); nạp danh sách tranh; khi bấm "Vẽ tranh": `postImage('/api/projects/<slug>/pictures?range=<kind>&anchor=<ngày>&style=<tên>', file)` rồi chuyển sang `/picture?p=...&i=...`; lỗi 413, 415, 400 hiện thông điệp riêng (ảnh quá lớn, định dạng không hỗ trợ, khoảng không hợp lệ) trong dải thông báo; không có dự án nào (thư mục `projects/` rỗng) hiện hướng dẫn bật plugin cho một dự án. Chữ lấy từ bản lưu (tên dự án) chỉ qua `textContent`. Đặt `document.body.dataset.state = 'ready'` khi nạp xong (hoặc `error:<mã>`), để kiểm thử tự động chờ.
  - Chuỗi mới trong `strings.js` (cả `en` và `vi`) cho mọi nhãn, thông điệp lỗi và dải cảnh báo trên.

- [ ] **Step 1: Viết test hỏng** `test/browser-index.test.mjs` (dùng `startTestServer` thật với `webDir` mặc định, `writeProject` và `writeReplies` có hai dự án và một tranh đã tạo bằng `POST`; mở `/?k=<khoá>&p=<slug>` bằng `runPage`, nên cookie được trao và chuyển hướng thật chạy):

```js
test('the start page lists projects and pictures, and warns when the collector is blocked', { skip: !browser && NO_BROWSER }, async (t) => {
  /* dump has data-state="ready"; contains both project names as <option>; contains a link href="/picture?p=<slug>&i=<id>";
     second project has a corrupt removed.json → its page (/?k=..&p=<second>) shows the warning text and the reason code removed_unreadable */
});
test('a project name that looks like markup is shown as text', { skip: !browser && NO_BROWSER }, async (t) => { /* name "<img src=x onerror=alert(1)>": the dump holds "&lt;img", never a real <img> element in the list */ });
test('with no project at all the page explains how to start', { skip: !browser && NO_BROWSER }, async (t) => { /* data-state="ready" and the empty-state string */ });
```

Và (không cần trình duyệt) các kiểm tĩnh của Task 13 tự chạy trên `web/index.html` mới: không script nội tuyến, mọi ô được gắn nhãn, mọi khoá chuỗi có đủ hai ngôn ngữ.

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/browser-index.test.mjs test/web-static.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** các file trên. `app.css`: bố cục đơn giản, độ tương phản đủ đọc, không dùng thuộc tính `style=` trong HTML.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/browser-index.test.mjs test/web-static.test.mjs test/web-strings.test.mjs` → PASS.
- [ ] **Step 5: Commit**

```bash
git add web test
git commit -m "feat: start page to pick a project, upload an image and open its pictures"
```

---

### Task 16: Trang tranh: vẽ, phóng thu, bấm xem nguyên văn, cảnh báo

**Files:**
- Create: `web/picture.html`, `web/js/picture-page.js`
- Modify: `web/app.css`, `web/js/strings.js`, `web/js/api.js`
- Test: `test/browser-picture.test.mjs`

**Interfaces:**
- Consumes: Task 8 (`/data`, `/status`), Task 9 (`buildTextIndex`, `layoutText`, `groupReplies`), Task 10 (`gridFor`), Task 14 (`createSampler`, `createRenderer`), Task 11 (`toCellRanges`, `makeRangeSet`), Task 12 (`rightColumnFor`), Task 13.
- Produces:
  - `web/picture.html`: thanh trên (liên kết "← Thư viện" về `/?p=<slug>`, tên khoảng và dự án), nhóm ba nút chọn cách tô (`aria-pressed`), nhóm nút phóng (`Phóng to`, `Thu nhỏ`, `Về toàn cảnh`, `Tới mức đọc được`), ô tìm và các nút `‹ ›` (Task 17 nối dây), `<canvas id="picture" role="img" tabindex="0">` có nhãn, dòng nhắc chữ đại diện đặt ngay trên tranh (`aria-live="polite"`), dòng độ nét dưới tranh (Task 18), cột phải **rộng cố định** chứa thang và bảng câu trả lời (để đổi qua lại không làm canvas đổi cỡ), dải thông báo cho cảnh báo và tiến trình nền đã dừng.
  - `web/js/picture-page.js`: đọc `?p=` và `?i=`; trạng thái ghi ở `document.body.dataset.state` (`loading`, `ready`, `empty`, `too_big`, `no_image`, `error:<mã>`) và `dataset.level` (độ nét hiện tại). Trình tự: nạp `.../data`; `too_big` → thông điệp "quá 10 triệu chữ, chọn khoảng hẹp hơn"; `blocks` rỗng → trạng thái `empty` (thông điệp "chưa có chữ trong khoảng này", **không** vẽ canvas trống); nạp ảnh đề bài qua `<img>` (`/subject`), nếu không giải mã được (`onerror`) → `no_image` với thông điệp rõ và nút quay về thư viện; dựng `TextIndex`, `gridFor(index.cellsNeeded, aspect)`, `layoutText`, `createSampler`, `createRenderer`.
  - Thao tác: cuộn chuột để phóng (`wheel`, `preventDefault`), kéo để di chuyển, nhấp đúp = `zoomToReading` tại chỗ, nút và phím (`+`, `-`, `0` về toàn cảnh, phím mũi tên di chuyển) khi canvas có tiêu điểm; nhấp (di chuyển dưới 4 điểm ảnh) = `renderer.cellAt` → `layout.graphemeAtCell` → `index.blockOf` → `groups.keyOf` → hiện bảng bên phải: ngày giờ theo múi giờ máy, `session` (8 ký tự đầu), và toàn văn mọi khối của câu trả lời nối bằng dòng trống, đều bằng `textContent` trong một phần tử `white-space: pre-wrap` chọn và chép được; nút "Đóng"; các chữ của câu trả lời sáng lên trên tranh (`setHighlights({ reply })` từ `index.blockRange` của mọi khối của câu); bấm vào ô trống hay ngoài tranh thì giữ nguyên.
  - Cách tô: bấm một trong ba nút gọi `renderer.setStyle`, đặt `aria-pressed`; **không lưu** (mở lại thì theo cách tô của bản ghi tranh).
  - Cảnh báo: gọi `/status`; nếu `blocked` khác rỗng hoặc `health.status === 'degraded'` thì hiện dải "Calligram is not saving this project's text" (cùng chuỗi và mã lý do như Task 15). Tiến trình nền đã dừng: cứ 10 giây gọi `/api/ping`; hai lần liền thất bại thì hiện dải "The background process has stopped. Run /calligram:open in Claude Code, or start a new Claude Code session in this project to start it again." và giữ nguyên tranh đang xem.
  - Chuỗi mới (cả hai ngôn ngữ) cho mọi nhãn, thông điệp và dải trên.

- [ ] **Step 1: Viết test hỏng** `test/browser-picture.test.mjs` (máy chủ thật, `writeProject` và `writeReplies` với ngày `today` có 6.000 ký tự gồm tiếng Việt, một câu thù địch, chữ Trung và emoji; ảnh `makePng(320, 200)`; tạo tranh bằng `POST`; mở `/picture?k=..&p=..&i=..`):

```js
test('the picture page loads, draws and reports the sharpness level', { skip: !browser && NO_BROWSER }, async (t) => {
  /* data-state="ready", data-level="1" (6000 chars is level 1: 2000 <= n < 8000); the canvas element is present with an aria-label;
     the hint line says each letter stands for N characters (k > 1 at fit) */
});
test('an empty range shows the empty state and no canvas drawing', { skip: !browser && NO_BROWSER }, async (t) => { /* data-state="empty" */ });
test('an image the browser cannot decode gives a clear message, not a blank page', { skip: !browser && NO_BROWSER }, async (t) => { /* upload bytes that start with a valid PNG header but are truncated (PNG_1PX.subarray(0, 20)); data-state="no_image" */ });
test('over the cap shows the too-big message', { skip: !browser && NO_BROWSER }, async (t) => { /* server started with maxChars: 100 */ });
test('a blocked collector and a stopped worker both show a banner', { skip: !browser && NO_BROWSER }, async (t) => { /* corrupt removed.json → banner text present; for the stopped-worker banner, load the page, close the server, wait 25 s of virtual time → banner (use budgetMs 30000) */ });
test('hostile reply text stays text: the page contains no element created from it', { skip: !browser && NO_BROWSER }, async (t) => { /* the dump of the page never contains a real <img onerror> */ });
```

Ghi chú về giới hạn của loại test này: `--dump-dom` không bấm chuột, nên các thao tác bấm, kéo, cuộn, nhấp đúp và đổi cách tô được kiểm bằng tay ở Task 19. Phần logic của chúng đã có test thuần ở các Task 9 tới 12 (ô dưới con trỏ, đưa tới mức đọc được, khối đại diện, tìm).

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/browser-picture.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** các file trên. Mọi dữ liệu gõ vào DOM đi qua `textContent` hoặc `setAttribute`; kích thước và vị trí động đặt bằng `element.style.*` trong JS (CSSOM được CSP cho phép).
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/browser-picture.test.mjs test/web-static.test.mjs test/web-strings.test.mjs` → PASS.
- [ ] **Step 5: Commit**

```bash
git add web test
git commit -m "feat: picture page with zoom, click-to-read, style switch and warnings"
```

---

### Task 17: Ô tìm trên trang tranh

**Files:**
- Modify: `web/picture.html`, `web/js/picture-page.js`, `web/js/strings.js`
- Test: `test/browser-picture.test.mjs`

**Interfaces:**
- Consumes: Task 11 (`buildSearchIndex`, `findMatches`, `makeRangeSet`, `toCellRanges`), Task 14 (`setHighlights`, `zoomToReading`, `panBy`), Task 16.
- Produces:
  - Hành vi: gõ vào ô tìm (có nhãn "Tìm") chờ 250 ms rồi gọi `findMatches`; dòng "N chỗ" (hoặc "Không có chỗ nào"; "nhiều hơn 100.000 chỗ" khi `truncated`); mọi chỗ khớp sáng lên trên tranh (`setHighlights({ matches })` từ `toCellRanges`); nút `‹` và `›` (có nhãn) và phím `Enter` / `Shift+Enter` trong ô tìm đi tới chỗ sau và chỗ trước, vòng tròn, đánh dấu chỗ hiện tại (`current`); đi tới một chỗ: đặt giữa khung, và nếu mức phóng đang thấp hơn mức đọc được thì đưa tới mức đọc được trước (`zoomToReading` quanh chỗ đó), còn đã ở mức đọc được hoặc cao hơn thì chỉ di chuyển. Xoá ô tìm thì bỏ làm sáng. Khi một câu trả lời đang mở trong bảng, chỗ tìm thấy vẫn sáng. Chỉ mục tìm dựng lười ở lần tìm đầu tiên.
  - Chuỗi mới (cả hai ngôn ngữ) cho nhãn ô tìm, các nút, dòng đếm.

- [ ] **Step 1: Viết test hỏng.** Bổ sung vào `test/browser-picture.test.mjs`. Vì `--dump-dom` không gõ phím, cho phép trạng thái khởi đầu qua tham số `?q=<từ khoá>` do trang đọc một lần lúc nạp xong (một đường vào cho liên kết chia sẻ và cho kiểm thử; không phải tính năng cần quảng bá):

```js
test('?q= runs a search on load and reports the count, accents and case ignored', { skip: !browser && NO_BROWSER }, async (t) => {
  /* data has "Sửa lỗi" three times; /picture?...&q=sua%20loi → the count element says 3 (en: "3 matches"); data-matches="3" */
});
test('a query with no match says so, and a query of only spaces clears the search', { skip: !browser && NO_BROWSER }, async (t) => { /* data-matches="0" and the no-match string */ });
test('a regex-looking query is searched literally and does not break the page', { skip: !browser && NO_BROWSER }, async (t) => { /* q=(( → data-matches="0", data-state="ready" */ });
```

Phần đi tới chỗ trước, chỗ sau và việc sáng lên được kiểm bằng tay ở Task 19; logic của chúng ở Task 10, 11, 14.

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/browser-picture.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** như trên; trang đặt `document.body.dataset.matches` bằng số chỗ khớp.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/browser-picture.test.mjs test/web-static.test.mjs test/web-strings.test.mjs` → PASS.
- [ ] **Step 5: Commit**

```bash
git add web test
git commit -m "feat: search box that lights up matches and walks between them"
```

---

### Task 18: Thang độ nét và dòng độ nét trên trang tranh

**Files:**
- Create: `web/js/ladder.js`
- Modify: `web/picture.html`, `web/js/picture-page.js`, `web/app.css`, `web/js/strings.js`
- Test: `test/browser-picture.test.mjs`

**Interfaces:**
- Consumes: Task 12 (`sharpnessInfo`, `ladderModel`, `rightColumnFor`, `LEVELS`), Task 14 (`renderThumb`, `cycleSource`), Task 16.
- Produces:
  - `web/js/ladder.js`: `renderLadder(root: HTMLElement, o: { n: number, index: TextIndex, sampler: Sampler, style: string, aspect: number, t: (key, params?) => string }): void`: dựng lại nội dung thang từ `ladderModel(n)`: một thước mảnh (cột màu dâng từ dưới lên bằng `fill`, núm chỉ vị trí), các nấc xếp từ dưới lên (`<li class="rung ...">` với `reached`, `current`, `next`, `upcoming`); mỗi nấc ghi số nấc; chỉ nấc `current` và `next` có `<canvas>` ảnh nhỏ (`renderThumb` với `cycleSource(index, cap, aspect)`, cỡ khoảng 50 x 31 điểm ảnh CSS nhân `devicePixelRatio`) kèm chữ "đang ở đây" và "kế tiếp". Cỡ nhỏ như bản mẫu `2026-12-03-calligram-mockup-sharpness-ladder.html`. Thang cập nhật khi đổi cách tô (vẽ lại ảnh nhỏ). Không có nấc nào ngoài `shown`.
  - Dòng độ nét (`<p id="sharpness-line">`) từ `sharpnessInfo(n, { ongoing, sessionMedian })`: "Bản phác" hay "Độ nét N", rồi, khi có `missing`: "còn X chữ nữa tới độ nét N+1" kèm "khoảng Y phiên nữa" khi `sessions` không `null`; nấc cuối: "nấc cao nhất"; tranh của khoảng đã qua: chỉ độ nét đã đạt. `n` là `index.n` (số cụm ký tự, kể cả các dấu cách đơn).
  - Cột phải: `rightColumnFor(selectedKey)` quyết định hiện thang hay bảng câu trả lời; đóng bảng thì thang hiện lại (và ảnh nhỏ của thang không bị vẽ lại không cần thiết).
  - Chuỗi mới (cả hai ngôn ngữ) cho "Bản phác", "Độ nét {level}", "đang ở đây", "kế tiếp", dòng thiếu chữ, dòng ước lượng phiên, "nấc cao nhất".

- [ ] **Step 1: Viết test hỏng.** Bổ sung vào `test/browser-picture.test.mjs` (dự án giả có 9.000 ký tự → độ nét 2, `ongoing`):

```js
test('the ladder shows rungs up to two above the picture, marks current and next, and gives only those two a thumbnail', { skip: !browser && NO_BROWSER }, async (t) => {
  /* level 2 → 4 rungs (li.rung count 4): classes reached, current, next, upcoming;
     canvas count inside the ladder is exactly 2; the strings "you are here"/"next" are present */
});
test('the sharpness line gives the level, the characters still missing and the sessions estimate', { skip: !browser && NO_BROWSER }, async (t) => {
  /* 9000 chars: "Sharpness 2", "23,000 more characters to sharpness 3" (32000 - 9000); with at least 3 sessions in the project, "about N more sessions" */
});
test('a picture of a past day only states the level it reached', { skip: !browser && NO_BROWSER }, async (t) => { /* no "more characters" text */ });
test('a sketch (under 2000 characters) says sketch and the next level is 1', { skip: !browser && NO_BROWSER }, async (t) => { /* 700 chars: "Sketch", "1,300 more characters to sharpness 1"; two rungs, none current */ });
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/browser-picture.test.mjs` → FAIL.
- [ ] **Step 3: Cài đặt** `ladder.js` và nối vào trang. Con số trong chuỗi hiển thị bằng `toLocaleString(locale)`.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/browser-picture.test.mjs test/web-static.test.mjs test/web-strings.test.mjs` → PASS; rồi `npm test` → toàn bộ PASS.
- [ ] **Step 5: Commit**

```bash
git add web test
git commit -m "feat: sharpness ladder and sharpness line under the picture"
```

---

### Task 19: Kiểm chứng ở quy mô thật và trên trình duyệt thật (số liệu, không in chữ)

**Files:** không commit file mới ngoài kết quả ghi vào spec. File tạm nằm ở scratchpad hoặc `mktemp -d`, không vào repo.

**Interfaces:**
- Consumes: toàn bộ plugin, `writeFakeBulk` (Task 8), `bin/sweep.mjs` (kế hoạch 1), `bin/open.mjs` (Task 6).
- Produces: một báo cáo ngắn. Phần A do người triển khai chạy; phần B do người dùng chạy (người triển khai chỉ viết lời hướng dẫn vào báo cáo). Không in, `cat` hay `head` nội dung bản lưu hay bản ghi phiên.

**Phần A: máy chủ ở quy mô lớn**

- [ ] **Step 1: Số đo máy chủ.** Với `CALLIGRAM_HOME` tạm, `writeFakeBulk` ghi dự án giả cỡ 869.000 ký tự rải trên 30 ngày, rồi cỡ 10.000.000 ký tự rải trên 365 ngày; chạy `CALLIGRAM_PORT=0 node bin/worker.mjs` (không `CALLIGRAM_NO_WORKER`), tạo một tranh `all` bằng `POST` với ảnh `makePng(1600, 1000)`, rồi gọi `GET .../data` bằng `node -e` (đọc khoá từ file `token`) và in **chỉ** thời gian, kích thước phản hồi, `chars`, `status`. Mong đợi: 869 nghìn xong dưới 1 giây; 10 triệu xong, kích thước phản hồi cỡ vài chục MB; thêm một lượt 10.000.001 ký tự trả 413 `too_big`. Ghi số.
- [ ] **Step 2: Phép thử bất biến ở quy mô.** Chạy `node --test test/browser-invariant.test.mjs` và xác nhận `controls` không rỗng, `flat` ở cả chín ca.
- [ ] **Step 3: Dự án thật, một thư mục.** Như Task 18 của kế hoạch 1: `node bin/sweep.mjs <folder>` vào `CALLIGRAM_HOME` tạm với dự án nhiều chữ nhất (khoảng 869 nghìn ký tự), bật `node bin/worker.mjs`, tạo một tranh `all` bằng ảnh thật nhỏ hơn 10 MiB, kiểm `GET .../data`: `chars` khớp tổng của kế hoạch 1 và độ nét (`512000 <= n < 2000000`) là 5, dòng còn thiếu khoảng `2.000.000 - n` chữ. Chỉ in số.
- [ ] **Step 4: Dọn.** Dừng tiến trình nền (gửi `SIGTERM` theo `pid` trong `worker.json`), `rm -rf` thư mục tạm, xác nhận `~/.calligram` không bị tạo thêm.

**Phần B: người dùng chạy**

- [ ] **Step 5: Tiến trình nền sống sau Claude Code** (phần của phép thử sớm 3 mà bước này làm được). Cài plugin vào một repo thử theo các bước Task 18 kế hoạch 1 (kho cục bộ tạm), bật ở phạm vi cục bộ, mở một phiên `claude`, nhờ Claude trả lời một câu, thoát hẳn Claude Code. Mong đợi: `worker.json` còn đó, `/calligram:open` mở được trang, tiến trình `bin/worker.mjs` vẫn chạy (`ps`), và `claude` không đợi nó khi thoát. Chạy `/calligram:open`: trình duyệt mở trang với dự án hiện tại, **Claude chỉ nói đã mở, không lặp lại địa chỉ**. Mở một phiên mới sau khi nâng `version` trong `.claude-plugin/plugin.json`: bản cũ được thay.
- [ ] **Step 6: Trang trên từng trình duyệt** (Chrome, Edge, Firefox, Safari): tải ảnh lên (PNG có nền trong suốt, JPEG lớn, GIF động) và tạo tranh; xem ở cả ba cách tô và đổi qua lại; cuộn phóng, kéo, nhấp đúp (tới mức đọc được tại chỗ), nút "Tới mức đọc được", dòng nhắc chữ đại diện hiện và biến mất đúng lúc; bấm một chữ: bảng phải hiện đúng câu trả lời, ngày giờ và phiên, thang nhường chỗ cho bảng, đóng bảng thì thang hiện lại; gõ "sua loi" tìm ra "sửa lỗi", `‹ ›` đi qua các chỗ; kéo thanh chọn ngày để so độ nét 1 tới 3; tắt tiến trình nền (`kill`) rồi chờ 25 giây: dải "đã dừng" hiện và tranh còn nguyên; đổi ngôn ngữ trình duyệt sang tiếng Việt và xác nhận giao diện đổi. Với người dùng: tranh nhìn xa có "ấn tượng" không, so bằng mắt ba cách tô với bản mẫu `2026-12-04-calligram-mockup-text-only.html`; **chọn cách tô mặc định** (đổi `DEFAULT_STYLE`).
- [ ] **Step 7: Phép thử 2 với bộ vẽ thật.** Lặp lại Task 1 bằng trang tranh thật với dự án giả 869 nghìn và 10 triệu ký tự (`writeFakeBulk`), đo thời gian tới khi `body.dataset.state === 'ready'` và độ mượt khi kéo ở Chrome, Firefox, Safari. Nếu 10 triệu quá chậm khi dựng chỉ mục (vượt khoảng 3 giây), đưa việc dựng chỉ mục sang một Web Worker (CSP cần thêm `worker-src 'self'`) trước khi coi bước này xong, hoặc hỏi người dùng.
- [ ] **Step 8: Ghi kết quả** thành vài dòng vào spec (mục 6, sau phép thử 2) và báo từng điều kỳ vọng không đạt; không sửa mã trong bước này.

---

## Rủi ro và lùi bước

- **Mỗi lần mở hook lại thử bật tiến trình nền** nên một lỗi ở `bin/worker.mjs` không được làm hỏng phiên: hook chỉ `spawn` tách rời và không chờ (Task 6, có test). Lùi bước: gỡ lời gọi `spawnWorker` khỏi `lib/hook.mjs`; bản gom chữ của kế hoạch 1 không phụ thuộc vào nó.
- **Mã tiến trình bị cấp lại:** `workerLooksAlive` chỉ dùng `process.kill(pid, 0)` nên có thể tưởng tiến trình lạ là tiến trình nền và hook bỏ qua việc bật; `/calligram:open` dùng `pingWorker` nên vẫn sửa được (Task 5, 6). Chấp nhận.
- **Khoá nằm trong đường dẫn lúc mở lần đầu** (`?k=`): hiện trong danh sách tiến trình của máy trong chốc lát và trong lịch sử trình duyệt tới khi trang chuyển hướng; spec 5.3 yêu cầu cách này. Máy chủ chuyển hướng ngay để địa chỉ hiển thị không còn khoá.
- **Chỉ mục 10 triệu chữ ăn bộ nhớ** (khoảng 100 MB cho mảng có kiểu): Task 19 đo; nếu quá nặng thì dùng Web Worker.
- **Ảnh có kích thước điểm ảnh rất lớn** (PNG nhỏ về dung lượng nhưng hàng chục nghìn điểm ảnh mỗi chiều) có thể làm trình duyệt giải mã lâu hoặc hết bộ nhớ; kế hoạch này chỉ giới hạn dung lượng (10 MiB) như spec 8 cho phép, ghi lại để quyết định sau.
- **Kết quả tìm chỉ nằm trong tranh đang mở**; tìm xuyên dự án nằm ngoài phạm vi (spec 2).
- Mọi thứ mới đều là file mới hoặc thêm vào file có sẵn; lùi bước là `git revert` các commit của kế hoạch này. Dữ liệu `pictures/`, `subjects/`, `token`, `worker.json` do kế hoạch này tạo có thể xoá mà không mất chữ.

## Done when

### Automated
- `npm test` → mọi test PASS; test cần trình duyệt không giao diện ghi "skipped" kèm lý do khi máy không có Chrome, Edge hay Chromium (đặt `CALLIGRAM_BROWSER` để chỉ định).
- `node --test test/browser-invariant.test.mjs` → chín ca "bỏ hết chữ" (ba cách tô x toàn cảnh, mức phóng gần, ảnh thu nhỏ) đều `differing === 0`; các phép vẽ có chữ đều khác nền; màu một vùng không đổi quá 6 trên thang 0 tới 255 khi phóng; chữ đại diện là chữ đầu khối.
- `node --test test/server.test.mjs test/guard.test.mjs test/worker.test.mjs test/worker-process.test.mjs` → thiếu khoá, `Host` lạ, `Origin` lạ bị từ chối; không có CORS; nghe đúng `127.0.0.1`; cổng bận thì sang cổng kế tiếp; một bản duy nhất; bản cũ bị thay; tiến trình lạ không bị giết; sống sau tiến trình mẹ; tự thoát khi mã bị gỡ; không module nào của tiến trình nền import bộ gom hay thư viện mạng.
- `node --test test/routes-pictures.test.mjs test/routes-data.test.mjs test/corpus.test.mjs test/diagnose.test.mjs` → ảnh nhận bằng nội dung, sai loại hay quá lớn bị từ chối, không đọc được file ngoài thư mục dự án, chữ của dự án khác không lọt vào, chữ thù địch ra như dữ liệu, trạng thái "chữ không được lưu" hiện đúng mã.
- `node --test test/web-text.test.mjs test/web-view.test.mjs test/web-search.test.mjs test/web-sharpness.test.mjs test/web-static.test.mjs test/web-strings.test.mjs` → lưới không sót chữ, ký tự rộng và emoji đúng số ô, "sua loi" khớp "sửa lỗi", đúng 2.000 chữ là độ nét 1 và mỗi nấc sau gấp bốn, cột màu chạm tâm nấc đúng lúc, thang chỉ hiện tới hai nấc trên chỗ đang đứng, không `innerHTML`, không script nội tuyến, mọi chuỗi có đủ hai ngôn ngữ.
- `claude plugin validate .` → `Validation passed` (cảnh báo author, README, license, icon thuộc kế hoạch 6).

### Manual
- Task 1 và Task 19 phần B: kết quả phép thử sớm 2 (bản mẫu và bộ vẽ thật) trên Chrome, Firefox, Safari; tiến trình nền sống sau khi thoát Claude Code; `/calligram:open` không in khoá; thao tác bấm, kéo, nhấp đúp, tìm, thang độ nét trên từng trình duyệt; người dùng chọn cách tô mặc định.
- Người dùng xác nhận bằng mắt rằng ba cách tô giống bản mẫu `2026-12-04-calligram-mockup-text-only.html` và nhìn xa vẫn ra tranh, phóng gần đọc được chữ.
