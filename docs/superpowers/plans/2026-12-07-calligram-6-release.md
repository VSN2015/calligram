# Calligram 6: đóng gói để phát hành Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Repo này cài được như một marketplace của Claude Code, có tài liệu tiếng Anh nói đúng điều plugin làm với dữ liệu, và bộ kiểm thử tự động chạy trên macOS, Linux, Windows; mọi thứ thuộc về người dùng quyết (giấy phép, tên chủ sở hữu, nơi phát hành) nằm ở chỗ đánh dấu rõ và một cổng kiểm chặn việc phát hành cho tới khi chúng được điền.

**Architecture:** Repo gốc vừa là plugin vừa là marketplace (`.claude-plugin/plugin.json` có sẵn, thêm `.claude-plugin/marketplace.json` với `source: "./"`, đúng kiểu `ponytail` đang cài trên máy này). Tài liệu là `README.md` cộng một tệp `docs/privacy-and-data.md`; một test đối chiếu tài liệu với hằng số trong mã để tài liệu không trôi. Ba hệ điều hành chạy qua một workflow GitHub Actions; các chỗ Windows hỏng mà đọc mã thấy được thì sửa trước, phần còn lại do lần chạy CI đầu tiên (cần người dùng đẩy repo) và một lượt thử tay trên Linux và Windows thật.

**Tech Stack:** Node.js 22+ (ES modules, `node:test`), không thư viện ngoài, không bước biên dịch. GitHub Actions chỉ là tệp YAML; nếu người dùng chọn nơi khác thì tệp đó vô hại.

**Spec:** `docs/superpowers/specs/2026-12-03-calligram-design.md` (tiếng Việt, nguồn chính). Bước 6 (mục 7); mục 2 (mục tiêu 10, 12), 5.1, 5.8, 5.9, 6 ("Ba hệ điều hành"), 8, 9 (mục 10, 12, 14, 20, 22, 31, 42, 45, 46, 51, 54, 55, 56, 58, 61), 10. Các ghi chú "ghi vào tài liệu bước 6" nằm rải trong kế hoạch 1 (cuối tệp), 3 (Rủi ro), 5a (Câu hỏi 1).

## Câu hỏi cho người dùng (không chặn việc xây; chặn việc phát hành)

1. **Giấy phép** (spec 10): kế hoạch không chọn. Task 1 để `license` vắng mặt, README có dòng `REPLACE-ME-LICENSE`, và `scripts/check-release.mjs` báo thiếu cho tới khi người dùng thêm `LICENSE` hoặc trường `license` (mã SPDX).
2. **Tên chủ sở hữu và tác giả** (`owner.name` bắt buộc trong `marketplace.json`; `claude plugin validate` báo lỗi nếu thiếu, đã thử): đặt `REPLACE-ME-OWNER`, người dùng điền.
3. **Nơi phát hành** (spec 10): URL repo cho `repository`, `homepage` và lệnh cài trong README (`REPLACE-ME-REPO`); nộp vào danh mục của Anthropic hay không. Không có việc nào trong kế hoạch này đẩy lên đâu cả.
4. **Trình duyệt được hỗ trợ:** mới đo trên Chrome (spec 6, phép thử 2; Firefox và Safari người dùng chọn bỏ qua). README ghi trung thực "đo trên Chrome; Edge, Firefox, Safari chưa đo" thay vì liệt kê bốn trình duyệt như đã hỗ trợ. Nếu người dùng muốn ghi khác, đổi một dòng ở Task 4.
5. **Icon:** `claude plugin validate` chỉ cảnh báo thiếu icon (PNG vuông 512 đến 2048 px). Kế hoạch không làm icon; nếu nộp danh mục Anthropic thì cần.

## Quyết định của người lập kế hoạch

- **Một nguồn phiên bản:** `plugin.json` (`lib/version.mjs` đọc từ đó). Mục plugin trong `marketplace.json` không có `version`; `package.json` phải bằng `plugin.json` (test ở Task 1).
- **Không đóng gói riêng:** marketplace cài bằng cách chép cả repo vào bộ nhớ đệm, nên `test/` và `docs/` đi theo. Chấp nhận (nhỏ, không bí mật; `.gitignore` đã loại `docs/agent-work/` và `.superpowers/`).
- **CI chỉ chạy `npm test`**, không cài Claude Code để chạy `claude plugin validate` (tên gói và đăng nhập là thêm rủi ro); `test/manifest.test.mjs` giữ phần kiểm manifest, `validate` chạy tay ở Task 9.
- **Không có kiểu tô "chữ chạy theo nét" trong mã** (`STYLES = glow, fill, paper`), nên không có phông Amatic SC để kèm theo; README mô tả ba cách tô.

## Global Constraints

- "Tất cả viết bằng JavaScript chạy được trên Node.js 22 trở lên và JavaScript thuần trên trình duyệt, không thêm thư viện ngoài, không có bước cài đặt hay biên dịch." (5.1). Mã, chú thích, tên test, commit message, tài liệu người dùng viết tiếng Anh.
- Tên plugin `calligram`; hai lệnh `/calligram:open` và `/calligram:recall`; manifest giữ `defaultEnabled: false` (5.1, 5.8, 9.22).
- "Chạy được trên macOS, Linux và Windows" (mục tiêu 10); "bộ kiểm thử tự động chạy trên macOS, Linux và Windows, gồm cả việc tiến trình nền sống tiếp sau khi tiến trình mẹ thoát" (6).
- Mục tiêu 12: "kèm tài liệu tiếng Anh nói rõ plugin lưu gì, ở đâu, cách xoá, chữ rời máy trong những trường hợp nào, và việc tóm tắt dùng tài khoản của ai."
- "Việc đưa lên nơi công khai chỉ làm khi người dùng bảo làm." (7). Giấy phép và nơi phát hành là việc người dùng quyết (10). Không `git push`, không `claude plugin marketplace add` vào cấu hình thật của người dùng, không chọn giấy phép.
- Không gọi ra mạng, không thu thập số liệu (9.21). Chữ rời máy trong đúng bốn trường hợp, đều qua Claude Code (9.31).
- Tài liệu chỉ nói điều đã kiểm. Chỗ chưa kiểm (Windows, Linux, Firefox, Safari) ghi là chưa kiểm.

## Review Focus

1. **Đường dẫn Windows từ `new URL(..., import.meta.url).pathname`** cho ra `/C:/...`: `scripts/run-tests.mjs` và ba test dùng nó, nên `npm test` chết ngay trên Windows. Dòng "chưa chạy trên Windows" thật ra chặn mọi thứ. Pin ở Task 2 (test tĩnh).
2. **Chữ giữ chỗ lọt ra ngoài:** `REPLACE-ME-*` còn trong manifest hoặc README khi phát hành. Pin ở Task 1 (`releaseProblems`) và Task 9 (cổng phải báo đúng danh sách người dùng cần quyết).
3. **CI xanh giả vì không có trình duyệt:** test trình duyệt tự bỏ qua khi không thấy Chrome, và `node --test` tính bỏ qua là qua. Pin ở Task 3 (bước kiểm `findBrowser()` khác rỗng trên cả ba máy).
4. **Tài liệu trôi khỏi mã:** cổng mặc định, trần số lần gọi AI mỗi ngày, cỡ ảnh tải lên, số ngày nhập lại. Pin ở Task 4 và 5 (test đọc hằng số từ `lib/`).
5. **Xuống dòng CRLF khi checkout trên Windows** làm test so byte hỏng và làm tệp xuất khác nhau giữa máy. Pin ở Task 3 (`.gitattributes` và `git check-attr`).

## File Structure

```
.claude-plugin/marketplace.json  (mới) catalog một plugin, source "./"
.claude-plugin/plugin.json       (sửa) author, keywords (không license, không repository tới khi người dùng quyết)
scripts/check-release.mjs        (mới) releaseProblems(root), CLI: in danh sách, thoát 1 nếu còn
scripts/run-tests.mjs            (sửa) fileURLToPath
.gitattributes                   (mới) eol=lf
.github/workflows/test.yml       (mới) ma trận 3 hệ điều hành
README.md                        (mới) tiếng Anh: cài, bật, dùng, xoá, hạn chế
docs/privacy-and-data.md         (mới) tiếng Anh: lưu gì, ở đâu, xoá, chữ rời máy, tài khoản nào
test/manifest.test.mjs           (sửa) marketplace, phiên bản
test/check-release.test.mjs      (mới)
test/portability.test.mjs        (mới) test tĩnh: .pathname, HOME không kèm USERPROFILE
test/docs.test.mjs               (mới) liên kết, mục bắt buộc, hằng số
test/helpers/browser.mjs         (sửa) CALLIGRAM_BROWSER_NO_SANDBOX
test/{export-html,recall-cli,browser-index,sweep,worker-process,open}.test.mjs  (sửa) Windows
```

---

### Task 1: Manifest, marketplace và cổng kiểm phát hành

**Files:**
- Create: `.claude-plugin/marketplace.json`, `scripts/check-release.mjs`, `test/check-release.test.mjs`
- Modify: `.claude-plugin/plugin.json`, `test/manifest.test.mjs`

**Interfaces:**
- Consumes: không.
- Produces: `releaseProblems(root: string): string[]` trong `scripts/check-release.mjs`, mỗi phần tử là một câu tiếng Anh một dòng; CLI `node scripts/check-release.mjs` in từng dòng và thoát 1 nếu mảng không rỗng. Task 9 chạy nó.

- [ ] **Step 1: Viết test hỏng.**

```js
// test/manifest.test.mjs (thêm)
test('marketplace.json lists exactly the calligram plugin at the repo root, with no version of its own', () => {});
// asserts: name 'calligram'; owner.name is a non-empty string; plugins.length 1; plugins[0].name 'calligram'; plugins[0].source './';
// plugins[0].version undefined; './.claude-plugin/plugin.json' exists and its name equals plugins[0].name
test('package.json and plugin.json carry the same version', () => {});

// test/check-release.test.mjs: copy a minimal tree into a temp dir (mkdtemp), then:
test('releaseProblems is empty for a tree with owner, author, license, repository and a README without placeholders', () => {});
test('releaseProblems names each of: a REPLACE-ME marker in any .claude-plugin/*.json, README.md or docs/*.md (one line per file); no LICENSE file and no license field; no repository field; no README.md', () => {});
test('a LICENSE file alone, or a plugin.json license alone, satisfies the license check', () => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/manifest.test.mjs test/check-release.test.mjs` → FAIL (no marketplace.json, no module).
- [ ] **Step 3: Tạo `marketplace.json`:** `$schema` `https://anthropic.com/claude-code/marketplace.schema.json`, `name` `calligram`, `description` một câu, `owner: { "name": "REPLACE-ME-OWNER" }`, một plugin `{ name, description (giống plugin.json), source: "./", category: "productivity" }`. Sửa `plugin.json`: thêm `author: { "name": "REPLACE-ME-OWNER" }` và `keywords`; giữ `name`, `version`, `description`, `defaultEnabled: false`; không thêm `license`, `repository`, `homepage`.
- [ ] **Step 4: Cài `releaseProblems(root)`** (đồng bộ, chỉ đọc; bỏ qua tệp không tồn tại thay vì ném) và CLI ở cuối tệp, chỉ chạy khi là điểm vào (`process.argv[1]` trùng `import.meta.url`).
- [ ] **Step 5: Chạy để thấy qua.** Run: `node --test test/manifest.test.mjs test/check-release.test.mjs && claude plugin validate .` → test PASS; `validate` qua, cảnh báo còn lại chỉ là README, LICENSE, icon (không còn lỗi `owner`, không cảnh báo `author`).
- [ ] **Step 6: Commit.**

```bash
git add .claude-plugin scripts/check-release.mjs test/manifest.test.mjs test/check-release.test.mjs
git commit -m "feat: marketplace manifest and a pre-release gate for the decisions left to the owner"
```

---

### Task 2: Sửa những chỗ Windows hỏng thấy được khi đọc mã

**Files:**
- Create: `test/portability.test.mjs`
- Modify: `scripts/run-tests.mjs`, `test/export-html.test.mjs:15`, `test/recall-cli.test.mjs:113`, `test/browser-index.test.mjs:242`, `test/open.test.mjs:99`, `test/sweep.test.mjs:409`, `test/worker-process.test.mjs:94,104`

**Interfaces:**
- Consumes/Produces: không (chỉ đổi cách tạo đường dẫn và điều kiện bỏ qua).

- [ ] **Step 1: Viết test hỏng** `test/portability.test.mjs`, quét `scripts/`, `test/`, `lib/`, `bin/` (tệp `.mjs`, `.js`):

```js
test('no file turns import.meta.url into a path with .pathname (it gives /C:/... on Windows)', () => {});
// regex /import\.meta\.url\)\s*\.pathname/ ; report each file:line
test('a test that sets HOME in a child env also sets USERPROFILE (os.homedir reads USERPROFILE on Windows)', () => {});
// every test file with /\bHOME:\s/ inside an env object must also contain /\bUSERPROFILE:/
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/portability.test.mjs` → FAIL, liệt kê bốn chỗ `.pathname` (`scripts/run-tests.mjs`, ba test) và `test/open.test.mjs`.
- [ ] **Step 3: Sửa.** Thay `new URL(x, import.meta.url).pathname` bằng `fileURLToPath(new URL(x, import.meta.url))` ở bốn chỗ; thêm `USERPROFILE: sb.userHome` cạnh `HOME` ở `test/open.test.mjs`. Bỏ qua trên Windows kèm lý do (cùng kiểu `{ skip: process.platform === 'win32' && '<lý do>' }` đã dùng ở `test/runpage.test.mjs`): `sweep.test.mjs` "a read error keeps the since of the triggering file" (dùng `chmod 000`; thêm cả `process.getuid?.() === 0`), hai test SIGHUP trong `worker-process.test.mjs` (Windows không có tín hiệu: `process.kill` kết thúc thẳng tiến trình, không chạy trình xử lý). Không đổi `lib/`: trên Windows tiến trình nền bị thay thế bằng `SIGTERM` sẽ bị kết thúc không dọn, `worker.json` cũ bị ghi đè, và `workerLooksAlive` đã coi pid chết là không sống; Task 5 ghi điều này vào tài liệu.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/portability.test.mjs && npm test` → PASS trên macOS, không test nào mới bị bỏ qua ở đây.
- [ ] **Step 5: Commit.**

```bash
git add scripts/run-tests.mjs test
git commit -m "fix: build file paths from import.meta.url the portable way and skip POSIX-only tests on Windows"
```

---

### Task 3: `.gitattributes`, workflow ba hệ điều hành, cờ hộp cát cho trình duyệt

**Files:**
- Create: `.gitattributes`, `.github/workflows/test.yml`
- Modify: `test/helpers/browser.mjs` (dòng `--no-sandbox`, khoảng dòng 46)

**Interfaces:**
- Consumes: `findBrowser()` từ `test/helpers/browser.mjs`.
- Produces: biến môi trường `CALLIGRAM_BROWSER_NO_SANDBOX=1` làm `runOnce` thêm `--no-sandbox` (cùng chỗ với điều kiện root có sẵn).

- [ ] **Step 1: Test (không có test đơn vị: tệp cấu hình).** Cái chứng minh là hai lệnh ở Step 3 và lần chạy CI ở Task 7. Ghi rõ điều đó ở đầu commit message body.
- [ ] **Step 2: Viết `.gitattributes`:** `* text=auto eol=lf`, và `*.png *.jpg *.jpeg *.gif *.webp binary`.
- [ ] **Step 3: Kiểm.** Run: `git check-attr eol text -- lib/hook.mjs README.md` → `eol: lf`, `text: auto`; `git add --renormalize . && git status --short` → không có tệp nào đổi (nếu có, xem lý do trước khi commit).
- [ ] **Step 4: Viết `.github/workflows/test.yml`:** kích hoạt `push` và `pull_request`; `permissions: contents: read`; ma trận `os: [ubuntu-latest, macos-latest, windows-latest]`, `node: [22]`, thêm một dòng `include` cho `ubuntu-latest` với `node: 24`; `fail-fast: false`; các bước: `actions/checkout`, `actions/setup-node` với `node-version: ${{ matrix.node }}`, một bước kiểm trình duyệt `node -e "import('./test/helpers/browser.mjs').then(m => { if (!m.findBrowser()) { console.error('no browser: browser tests would be skipped'); process.exit(1); } })"`, rồi `npm test`. Chỉ trên Linux đặt `CALLIGRAM_BROWSER_NO_SANDBOX: '1'` ở `env` của bước `npm test` (runner Ubuntu mới chặn sandbox của Chrome). Dùng `shell: bash` cho bước kiểm trình duyệt để giống nhau trên ba máy. Ghim hành động theo thẻ chính (`@v4`), không dùng hành động bên thứ ba nào khác.
- [ ] **Step 5: Sửa `test/helpers/browser.mjs`:** điều kiện `process.getuid?.() === 0` thành `process.getuid?.() === 0 || process.env.CALLIGRAM_BROWSER_NO_SANDBOX === '1'`.
- [ ] **Step 6: Kiểm cú pháp.** Run: `node -e "require('node:fs').readFileSync('.github/workflows/test.yml','utf8')" && npm test` → PASS (không có công cụ YAML cục bộ; cú pháp được chứng minh ở Task 7).
- [ ] **Step 7: Commit.**

```bash
git add .gitattributes .github test/helpers/browser.mjs
git commit -m "ci: run the suite on Linux, macOS and Windows; keep line endings LF"
```

---

### Task 4: README

**Files:**
- Create: `README.md`, `test/docs.test.mjs`

**Interfaces:**
- Consumes: `DEFAULT_PORT` (`lib/worker.mjs`), `MAX_UPLOAD_BYTES` (`lib/images.mjs`), `SMALLEST_MODEL` (`lib/claude-run.mjs`), `MAX_CALLS_PER_DAY`, `MAX_CALLS_PER_PROJECT_PER_DAY` (`lib/budget.mjs`).
- Produces: `README.md` với các tiêu đề `## Requirements`, `## Install`, `## Turn it on for a project`, `## Use`, `## Your data`, `## Troubleshooting`, `## Known limitations`, `## Development`, `## License`; liên kết tương đối `docs/privacy-and-data.md` (Task 5 tạo; test liên kết chỉ chạy khi cả hai có).

- [ ] **Step 1: Viết test hỏng** `test/docs.test.mjs` (đọc `README.md` bằng `readFileSync`, không thư viện):

```js
test('README opens with a one-paragraph summary of at least 40 words and has every required heading', () => {});
test('every relative markdown link in README.md and docs/*.md points at a file that exists', () => {});
test('README names the commands, the install and enable commands, and every required known limitation', () => {});
// required substrings (case-insensitive): '/calligram:open', '/calligram:recall', 'claude plugin enable calligram@calligram --scope local',
// '/plugin install calligram@calligram', 'Node.js 22', '~/.calligram', 'CALLIGRAM_HOME',
// limitations: 'right-to-left' (item 20), 'rename' + 'new project' (42), 'submodule' + 'separate-git-dir' (54), 'folder name' (55),
// 'turned on in the middle' or 'enabled in the middle' (61), 'Chrome' + 'not measured' (browsers), 'claude.cmd' (Windows npm install), '10 million' (16)
test('README states the constants the code uses: default port, daily AI call caps, upload size in MB, smallest model', () => {});
// String(DEFAULT_PORT), String(MAX_CALLS_PER_DAY), String(MAX_CALLS_PER_PROJECT_PER_DAY), String(MAX_UPLOAD_BYTES/1048576), SMALLEST_MODEL
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/docs.test.mjs` → FAIL (README thiếu).
- [ ] **Step 3: Viết `README.md` bằng tiếng Anh**, mỗi mục đúng với mã (đọc `lib/` trước khi viết một mệnh đề; không chép từ spec mà chưa kiểm):
  - Đoạn đầu: Calligram biến những gì Claude đã viết trong một dự án thành một bức tranh ghép bằng chính những chữ đó; nhìn xa là tranh, phóng to là đọc được; bấm hoặc tìm trên tranh để lấy lại nguyên văn; và là bản lưu nguyên văn lâu dài vì bản ghi phiên của Claude Code bị xoá sau 30 ngày. Nói một câu nguyên tắc: chữ tạo nên hình, không có chữ thì chỉ còn nền phẳng.
  - **Requirements:** Claude Code (bản đã thử: 2.1.335 tới 2.1.337 trên macOS), Node.js 22+ trên PATH mà Claude Code dùng, một trình duyệt hiện đại (đo trên Chrome; Edge, Firefox, Safari chưa đo), macOS/Linux/Windows (Linux và Windows: có kiểm thử tự động trong CI; chưa dùng tay, câu này đổi ở Task 8).
  - **Install:** `/plugin marketplace add REPLACE-ME-REPO` rồi `/plugin install calligram@calligram`. Nói rõ cài xong plugin **tắt ở mọi dự án**.
  - **Turn it on for a project:** khuyên phạm vi cục bộ: `claude plugin enable calligram@calligram --scope local` chạy trong thư mục dự án (ghi `.claude/settings.local.json`, không vào git); phạm vi người dùng nghĩa là mọi dự án; lần đầu bật nhập tối đa 30 ngày bản ghi còn lại; sau đó tắt thì không gom, và bật lại không gom phần nói lúc tắt; một dự án là một repo git (worktree và thư mục con gộp về repo gốc; thư mục nhà không tính là repo; thư mục ngoài repo tự là một dự án).
  - **Use:** `/calligram:open` mở trang thư viện (đường dẫn cục bộ, cổng mặc định `DEFAULT_PORT` rồi cổng kế tiếp); tạo tranh theo ngày, tuần, tháng, cả dự án; đề bài gõ một câu (Claude Code vẽ) hoặc tải ảnh (tối đa N MB; PNG, JPEG, WebP, GIF); ba cách tô, đổi qua lại; phóng to, bấm, tìm không phân biệt dấu; thang độ nét; bảng "làm tiếp"; xuất PNG (chỉ ảnh) và HTML (mang theo toàn bộ chữ); `/calligram:recall` hỏi lịch sử; trí nhớ đầu phiên với ba nấc (AI tóm tắt mặc định, chỉ lời kết, tắt hẳn); lời nhắc một dòng trong Claude Code chỉ hiện cho người dùng, tắt được ở mục "Memory".
  - **Your data:** ba câu và liên kết sang `docs/privacy-and-data.md`: lưu ở đâu, không bao giờ rời máy trừ bốn trường hợp qua Claude Code, xoá bằng trang. Nêu tên các hằng số: trần `MAX_CALLS_PER_PROJECT_PER_DAY` lần mỗi dự án và `MAX_CALLS_PER_DAY` lần mỗi ngày cho lần gọi AI, mô hình nhỏ nhất (`SMALLEST_MODEL`), dùng tài khoản Claude Code của chính người dùng.
  - **Troubleshooting:** đầu phiên báo thiếu Node (cách cài, phải khởi động lại Claude Code); trang báo tiến trình nền đã dừng (chạy lại `/calligram:open`); chế độ gõ câu báo không tìm thấy `claude` (chế độ tải ảnh vẫn dùng được; trên Windows bản cài npm là `claude.cmd` không được nhận, cần bản `claude.exe` hoặc đặt `CALLIGRAM_CLAUDE` bằng đường dẫn tuyệt đối tới tệp thực thi); claude-mem cùng chạy thì nạp hai lần, chọn một; cảnh báo "không còn lấy được chữ" nghĩa là định dạng bản ghi phiên của Claude Code đã đổi.
  - **Known limitations** (mỗi mục một dòng): hệ chữ nối nét hoặc phải-sang-trái (Ả Rập, Hebrew, Ấn Độ) lưu và tìm được nhưng trong tranh từng ký tự đứng rời; tối đa khoảng 10 triệu ký tự mỗi tranh; đổi tên hoặc dời thư mục repo thành dự án mới; worktree của submodule hoặc của repo có `--separate-git-dir` thành dự án thứ hai; hai thư mục có tên thư mục bản ghi trùng (ví dụ `my-app` và `my_app`) thì chỉ thư mục được gắn trước được gom; bật plugin giữa chừng một phiên (câu trả lời cuối của phiên đó không gom; tiếp tục một phiên đã từng gom trong lúc tắt thì phần nói lúc tắt vẫn bị gom, muốn chắc thì bật lại rồi mở phiên mới) và worktree hay thư mục con mở lần đầu sau lần bật đầu không nhập lịch sử cũ; không có lệnh vẽ ngay trong Claude Code; không trình duyệt điện thoại; lời nhắc dòng lên nấc có thể trễ một nhịp; tìm theo từ khoá không theo nghĩa; chưa đo Firefox và Safari.
  - **Development:** `npm test` (không cần cài gì), cấu trúc thư mục một dòng, `node scripts/check-release.mjs`.
  - **License:** `REPLACE-ME-LICENSE` (mục này chờ người dùng quyết).
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/docs.test.mjs` → các test về README qua, riêng test liên kết còn hỏng vì `docs/privacy-and-data.md` chưa có (Task 5 tạo).
- [ ] **Step 5: Không commit lúc đỏ:** commit chung với Task 5, khi test liên kết qua.

---

### Task 5: Tài liệu dữ liệu và riêng tư

**Files:**
- Create: `docs/privacy-and-data.md`
- Modify: `test/docs.test.mjs`

**Interfaces:**
- Consumes: hằng số như Task 4, thêm `MIN_SESSION_CHARS` (`lib/summary-plan.mjs`).
- Produces: tệp với các tiêu đề `## What is stored`, `## Where it lives`, `## Secret masking`, `## Deleting`, `## When text leaves your machine`, `## Whose account the AI calls use`, `## The memory block and untrusted text`, `## Updating and uninstalling`.

- [ ] **Step 1: Viết test hỏng** (thêm vào `test/docs.test.mjs`):

```js
test('privacy doc has every required heading', () => {});
test('privacy doc lists exactly the four cases in which text leaves the machine and says there is no telemetry and no network call of its own', () => {});
// substrings: 'the phrase you type', 'a session summary' (text of one session), 'the memory block', 'search and read results', 'no telemetry', '127.0.0.1'
test('privacy doc says how to delete and what deleting does not cover', () => {});
// substrings: 'type the project name', 'exported', 'turn the plugin off', 'whole ~/.calligram' (not recognised, re-imports up to 30 days)
test('privacy doc states the masking limits', () => {});
// substrings: 'does not catch every secret', 'one-way', 'not masked again' (list extended later), '4,096', '&'
test('privacy doc states constants: DEFAULT_PORT, both daily caps, SMALLEST_MODEL, MIN_SESSION_CHARS', () => {});
```

- [ ] **Step 2: Chạy để thấy hỏng.** Run: `node --test test/docs.test.mjs` → FAIL.
- [ ] **Step 3: Viết `docs/privacy-and-data.md` bằng tiếng Anh**, kiểm từng mệnh đề với mã:
  - **What is stored:** chỉ các khối chữ của Claude ở luồng chính, nguyên văn, kèm thời điểm (UTC) và mã phiên; không có phần suy nghĩ, lệnh công cụ, agent phụ, hay câu người dùng gõ. Ngoài ra: bản ghi tranh, ảnh đề bài (SVG do Claude vẽ đã lọc, hoặc ảnh tải lên), bản tóm tắt (bộ nhớ đệm dựng lại được, tự xoá khi ra khỏi phạm vi nạp), nhật ký chỉ có số lượng và mã lỗi (không chữ, không đường dẫn), khoá bí mật của trang, `worker.json`.
  - **Where it lives:** cây `~/.calligram/` theo spec 5.9 (đối chiếu với `projectPaths`); ngoài mọi repo; `CALLIGRAM_HOME` phải là đường dẫn tuyệt đối, không thì bị bỏ qua; POSIX: thư mục chỉ chủ đọc (0700, tự thu quyền về, từ chối nếu thuộc người khác); Windows: dựa vào quyền mặc định của thư mục hồ sơ người dùng, plugin không đặt ACL. Trang web chỉ nghe `127.0.0.1`, mọi yêu cầu cần khoá, từ chối `Host` lạ và nguồn lạ.
  - **Secret masking:** thay chuỗi dạng khoá quen thuộc bằng dấu che dài đúng bằng chuỗi gốc, trước khi ghi; một chiều (không ở đâu có chuỗi gốc, kể cả nhật ký); danh sách hữu hạn, không bắt hết mọi bí mật; chỉ che lúc ghi lần đầu, danh sách mở rộng sau này không che lại chữ cũ; giá trị gán dài hơn 4.096 ký tự không che; mật khẩu có `&` chỉ che tới trước `&`; tên chỉ kết thúc bằng `key` chung chung (`cache_key`) không che, hash và UUID đứng riêng không che. Khuyến nghị: đừng dán bí mật vào cuộc trò chuyện; xoá câu nếu lỡ.
  - **Deleting:** (1) trên trang dự án: mục xoá toàn bộ, gõ lại tên dự án; xoá chữ, tranh, ảnh đề bài, bản tóm tắt; plugin chỉ giữ thời điểm xoá và không bao giờ nhập lại chữ viết trước đó, còn bật thì chữ mới sẽ được lưu lại; giữ lại cài đặt (công tắc trí nhớ, phiên bị loại, bộ đếm lần gọi trong ngày) vì không chứa chữ. (2) xoá một câu trả lời (không thu hồi file HTML/PNG đã xuất), (3) xoá một tranh (không đụng chữ). (4) tự xoá thư mục `~/.calligram/projects/<slug>` coi như một lần xoá khi plugin đang bật, nhưng nên tắt plugin trước. (5) xoá cả `~/.calligram` không nhận ra được: coi như cài mới, lần gom đầu nhập lại tối đa 30 ngày.
  - **When text leaves your machine:** đúng bốn trường hợp, đều qua Claude Code của người dùng: câu đề bài khi vẽ; chữ của một phiên khi tóm tắt; khối trí nhớ nạp đầu phiên; kết quả của lệnh tìm và lệnh đọc khi Claude tra lại. Ngoài ra Calligram không kết nối tới máy nào, không thu thập số liệu. Tệp HTML xuất ra chứa toàn bộ chữ: ai có tệp đều đọc được; PNG chỉ là ảnh.
  - **Whose account the AI calls use:** tài khoản Claude Code của người dùng, gói thuê bao hay khoá API; mô hình `SMALLEST_MODEL` (không đắt hơn, không âm thầm đổi); trần `MAX_CALLS_PER_PROJECT_PER_DAY`/`MAX_CALLS_PER_DAY`; phiên ngắn hơn `MIN_SESSION_CHARS` không gọi AI; khi mới bật chỉ tóm tắt vài phiên gần nhất; thông báo một lần trong Claude Code trước lần tóm tắt đầu; công tắc ba nấc; lần chạy ngầm không lưu thành phiên, không nạp công cụ hay máy chủ MCP, không kích hoạt hook nào.
  - **The memory block and untrusted text:** khối đầu phiên được bọc và ghi rõ là ghi chép, không phải chỉ dẫn; chuỗi đóng khối trong chữ cũ bị vô hiệu; không thể bảo đảm tuyệt đối mô hình không bị chữ cũ ảnh hưởng. Lời nhắc, độ nét, số chữ thiếu chỉ hiện cho người dùng (qua `systemMessage`), không bao giờ vào ngữ cảnh của Claude.
  - **Updating and uninstalling:** dữ liệu ở `~/.calligram` không phụ thuộc thư mục dữ liệu của plugin nên cập nhật hay gỡ plugin không xoá bản lưu; xoá tay nếu muốn. Tiến trình nền tự thoát khi mã của plugin biến mất khỏi đĩa, sau khi cập nhật bản cũ được thay bản mới. Windows: tiến trình nền bị thay hoặc dừng bằng cách kết thúc thẳng tiến trình (không dọn), vô hại. Nếu lúc đó có lần vẽ đang chạy thì kết quả mất. Phần còn lại: bản ghi phiên của Claude Code chỉ giữ 30 ngày, nên chữ chưa được gom (lượt bị ngắt, hơn 30 ngày không mở lại dự án) có thể mất.
- [ ] **Step 4: Chạy để thấy qua.** Run: `node --test test/docs.test.mjs && npm test` → PASS.
- [ ] **Step 5: Commit.**

```bash
git add README.md docs/privacy-and-data.md test/docs.test.mjs
git commit -m "docs: English README and data and privacy notes, checked against the code constants"
```

---

### Task 6: Dọn lần cuối cho phần tự động trước khi người dùng chạm vào

**Files:**
- Modify: không có tệp nào chắc chắn; chỉ sửa khi một lệnh dưới đây báo lỗi.

**Interfaces:** không.

- [ ] **Step 1: Chạy đủ.** Run: `npm test` hai lần liền → 0 hỏng cả hai lần (pha song song và pha trình duyệt).
- [ ] **Step 2: Manifest.** Run: `claude plugin validate .` → `Validation passed`; cảnh báo còn lại chỉ có `LICENSE_MISSING` và `ICON_MISSING` (không còn `README_MISSING`, không `owner`, không `author`).
- [ ] **Step 3: Kiểm bản cài, trong cấu hình cô lập, không chạm cấu hình thật.** Run (bash):

```bash
S="$(mktemp -d)"; git init -q "$S/proj"
export CLAUDE_CONFIG_DIR="$S/claude"
claude plugin marketplace add "$PWD" && cd "$S/proj" && claude plugin install calligram@calligram --scope local && claude plugin list
```

Expected: marketplace `calligram` thêm được, `calligram@calligram` cài ở phạm vi cục bộ, và trạng thái **disabled** (do `defaultEnabled: false`); `claude plugin enable calligram@calligram --scope local` rồi `claude plugin list` cho `enabled`. Dọn: `unset CLAUDE_CONFIG_DIR; rm -rf "$S"`. Nếu bản `claude` cài trong hộp cát này không chạy được lệnh `plugin`, ghi lý do và để người dùng chạy ở Task 8. Không có lệnh nào ở đây được đụng tới `~/.claude` (kiểm `ls ~/.claude/plugins/known_marketplaces.json` không đổi mốc thời gian).
- [ ] **Step 4: Nếu Step 3 cho thấy lệnh enable trong README khác thực tế,** sửa README và chuỗi trong test của Task 4 cho khớp rồi chạy lại `node --test test/docs.test.mjs`.
- [ ] **Step 5: Commit** chỉ khi có sửa.

---

### Task 7: Lần chạy CI đầu tiên (cổng; người dùng làm)

Đây là bằng chứng thật duy nhất cho Windows và Linux trước khi dùng tay. Kế hoạch không đẩy gì.

- [ ] **Step 1: Người dùng quyết** nơi đẩy (kho riêng tư cũng được, workflow chạy được) và tự `git remote add` / `git push`. Implementer **dừng ở đây** cho tới khi người dùng đưa kết quả hoặc liên kết lần chạy.
- [ ] **Step 2: Đọc kết quả** từng ô của ma trận (`gh run view --log-failed` nếu người dùng đã đăng nhập `gh`; không thì người dùng dán nhật ký). Chỗ nên nhìn trước vì có khả năng hỏng cao: Windows: ghi nguyên tử bằng `renameSync` đè lên tệp (`lib/fsutil.mjs`) khi một tiến trình khác đang đọc (EPERM, EBUSY); `test/claude-run.test.mjs` với tiến trình cháu (`taskkill /T`); thời gian chờ của hook; Linux: bước kiểm trình duyệt, sandbox của Chrome; mọi ô: số test bị bỏ qua so với macOS (một test bị bỏ qua ngoài danh sách ở Task 2 là một chỗ cần xem).
- [ ] **Step 3: Mỗi lỗi một vòng:** test tái hiện hỏng trước (nếu lỗi nằm ở `lib/` thì test phải chạy được trên macOS bằng cách tiêm điều kiện, như `findClaude` đã tiêm `platform`), sửa, chạy lại `npm test` cục bộ, commit một lỗi một commit (`fix: ...`). Lỗi chỉ hiện trên một hệ điều hành mà không tái hiện được cục bộ: ghi vào commit rằng bằng chứng là lần chạy CI.
- [ ] **Step 4: Lặp** tới khi ma trận xanh hai lần liền, rồi ghi vào spec mục 6 một dòng "Kiểm chứng 6, CI (<ngày>): ..." (tiếng Việt, theo mẫu các dòng "Kiểm chứng 5x"), nêu hệ điều hành, bản Node, số test qua và bỏ qua.

---

### Task 8: Dùng tay trên Linux và Windows thật (cổng; người dùng làm)

**Files:**
- Modify: `README.md` (câu về Linux và Windows ở Requirements), `docs/privacy-and-data.md` (chỉ nếu kết quả buộc), `docs/superpowers/specs/2026-12-03-calligram-design.md` (một dòng mục 6)

- [ ] **Step 1: Implementer đưa người dùng bảng việc**, mỗi hệ điều hành (Linux, Windows) một lượt, trong một repo git thật và một phiên Claude Code thật, đã cài từ marketplace cục bộ (`/plugin marketplace add <đường dẫn repo này>`, rồi cài và bật ở phạm vi cục bộ):
  1. Plugin tắt sau khi cài; bật rồi mở phiên: hook chạy, `~/.calligram/projects/<slug>/replies/<ngày>.jsonl` xuất hiện sau một lượt.
  2. **Windows:** hook dùng `"shell": "bash"` (`hooks/hooks.json`) và dòng lệnh `command -v node` rồi `node "${CLAUDE_PLUGIN_ROOT}/bin/hook.mjs"`; `${CLAUDE_PLUGIN_ROOT}` có dấu gạch ngược. Ghi lại: hook có chạy không, cần Git for Windows (bash) không, và khi thiếu thì báo gì. Nếu hook không chạy trên Windows thì **dừng và hỏi người dùng** (phương án: đổi cách khai báo lệnh; cần xem tài liệu hook của Claude Code, không đoán).
  3. `/calligram:open` mở trình duyệt mặc định (`xdg-open` / `rundll32 url.dll,FileProtocolHandler`) và trang vào được không cần dán khoá.
  4. Đóng Claude Code: tiến trình nền vẫn sống (trang vẫn tải, `worker.json` còn pid sống); mở lại plugin ở phiên khác không sinh bản thứ hai.
  5. Vẽ bằng một câu (cần `claude` được tìm thấy: trên Windows xem bản `.exe` hay `.cmd`); tải ảnh lên; xoá một dự án trên trang; xuất HTML rồi mở bằng một trình duyệt không phải Chrome nếu có.
  6. Dòng độ nét, lời nhắc đầu phiên hiện cho người dùng.
- [ ] **Step 2: Ghi kết quả** (người dùng đưa, implementer ghi): vào spec mục 6 "Kiểm chứng 6, tay (<ngày>): ..." theo từng hệ điều hành và từng mục đạt, hỏng, chưa thử; sửa câu ở README Requirements cho đúng ("used by hand on Linux and Windows" chỉ khi mục 1, 3, 4 đạt); mục hỏng nào là lỗi mã thì thành một task sửa kiểu Task 7 Step 3, mục nào là hạn chế thì thêm vào `Known limitations` và vào test của Task 4.
- [ ] **Step 3: Chạy lại** `node --test test/docs.test.mjs && npm test` → PASS. Commit: `git add README.md docs test && git commit -m "docs: record what was tried by hand on Linux and Windows"`.

---

### Task 9: Kiểm chứng cuối và danh sách việc dành cho người dùng

**Files:**
- Modify: `docs/superpowers/specs/2026-12-03-calligram-design.md` (một dòng "Kiểm chứng 6" và "Bước 6" ở mục 6)

- [ ] **Step 1: Chạy.** Run: `npm test` → 0 hỏng; `claude plugin validate .` → qua; `node scripts/check-release.mjs; echo $?` → in **đúng** các dòng: `REPLACE-ME-OWNER` trong `marketplace.json` và `plugin.json`, `REPLACE-ME-REPO` và `REPLACE-ME-LICENSE` trong `README.md`, thiếu giấy phép, thiếu `repository`; thoát 1. Dòng nào khác hoặc thiếu dòng nào là lỗi của Task 1 hoặc 4.
- [ ] **Step 2: Quét tĩnh.** Run: `grep -rln "REPLACE-ME" . --exclude-dir=.git | grep -v "^./docs/superpowers\|^./node_modules\|^./test\|^./scripts"` → chỉ các tệp trên; `git ls-files | grep -E "\.(env|pem|key)$"` → rỗng.
- [ ] **Step 3: Ghi vào spec mục 6** dòng "Kiểm chứng 6 (<ngày>): `npm test` N qua; `claude plugin validate .` qua với cảnh báo giấy phép và icon; cài trong cấu hình cô lập đạt; CI ba hệ điều hành xanh; phần tay Linux và Windows: <kết quả Task 8>. Còn chờ người dùng: giấy phép, tên chủ sở hữu, nơi phát hành, icon." và "Bước 6 (<ngày>): đã xây xong, chưa phát hành." Commit: `git commit -m "docs: record the verification of step 6"`.
- [ ] **Step 4: Báo người dùng và dừng.** Danh sách việc chỉ người dùng làm được, theo thứ tự: (1) chọn giấy phép, thêm `LICENSE` hoặc `license` trong `plugin.json`, sửa mục License của README; (2) điền `owner.name` và `author.name`; (3) quyết nơi phát hành, điền `repository` và `homepage`, sửa lệnh cài trong README (`REPLACE-ME-REPO`); (4) chạy `node scripts/check-release.mjs` tới khi rỗng và `claude plugin validate . --profile directory` nếu định nộp danh mục Anthropic (cần icon); (5) tự đẩy lên nơi đã chọn. Không có bước nào trong số này do kế hoạch hay implementer làm.

---

## Rủi ro và lùi bước

- **Windows chưa từng chạy:** Task 2 sửa phần thấy được khi đọc mã; mọi thứ còn lại chỉ lộ ra ở Task 7 và 8. Có thể phải thêm vài vòng sửa; mỗi vòng nhỏ và có test. Rủi ro lớn nhất là hook khai `"shell": "bash"` trên Windows không có bash (Task 8 mục 2); nếu hỏng thì cách khai báo hook phải đổi và quay lại hỏi người dùng.
- **Tiến trình nền trên Windows không dừng êm** (không có tín hiệu): `worker.json` và các lần vẽ đang chạy có thể bị bỏ dở khi thay bản; `lib/worker.mjs` đã chịu được (coi pid chết là không sống), nên chỉ ghi vào tài liệu; không thêm đường tắt mới ở bản đầu.
- **Chrome trên runner Ubuntu mới có thể từ chối sandbox:** đã có cờ `CALLIGRAM_BROWSER_NO_SANDBOX`; nếu vẫn hỏng, Task 7 xử lý.
- **Giấy phép chọn muộn:** chữ giữ chỗ nằm trong README và manifest; `scripts/check-release.mjs` là lưới an toàn, không phải thứ chạy trong `npm test` (để `npm test` xanh khi chưa quyết).
- **Lùi bước:** mọi thứ là tệp mới hoặc thêm; `git revert` các commit của kế hoạch này đưa repo về trạng thái cũ. Không có thứ gì rời khỏi máy này, không có dữ liệu người dùng bị đụng tới.

## Done when

### Tự động
- `npm test` → 0 hỏng, hai lần liền.
- `claude plugin validate .` → `Validation passed`; cảnh báo còn lại chỉ giấy phép và icon.
- `node --test test/manifest.test.mjs test/check-release.test.mjs test/portability.test.mjs test/docs.test.mjs` → PASS.
- `node scripts/check-release.mjs` → thoát 1, liệt kê đúng các việc người dùng chưa quyết (Task 9 Step 1).
- CI (Task 7): ma trận ubuntu, macos, windows (Node 22) và ubuntu Node 24 xanh hai lần liền.

### Tay
- Người dùng đã đi qua bảng của Task 8 trên Linux và Windows thật và kết quả đã ghi vào spec.
- Người dùng đọc README và `docs/privacy-and-data.md`, xác nhận chúng nói đúng điều plugin làm.
- Người dùng làm năm việc ở Task 9 Step 4 trước khi phát hành.
