# Calligram: bản thiết kế

- **Ngày:** 2026-12-03
- **Trạng thái:** chờ duyệt
- **Tài liệu kèm:** hai bản nghiên cứu và bản mẫu đã duyệt, liệt kê ở mục 3

## 1. Ý định

Biến những gì Claude đã viết trong một dự án thành một bức tranh ghép bằng chính những chữ đó. Nhìn xa là tranh, phóng to là đọc được. Bức tranh cũng là đường quay lại lịch sử làm việc: bấm hoặc tìm trên tranh để lấy lại nguyên văn câu trả lời, hoặc hỏi Claude ở một phiên sau.

**Người dùng đã nói:**

- Lấy toàn bộ output của AI, ghép thành một bức tranh bằng chữ, và phải "thật sự ấn tượng".
- Đề bài của tranh là một câu hay chủ đề gõ vào để AI tự vẽ, hoặc một ảnh đưa lên.
- Có hai kiểu để chọn, A và B, đã duyệt trên bản mẫu.
- Từ bức tranh lấy lại được history "giống như claude-mem".
- Một bức tranh chỉ dùng chữ của một dự án, theo ngày, tuần, tháng, hoặc cả dự án.
- Mỗi dự án bật hoặc tắt được.
- Chọn cách xây số 2: ứng dụng chạy nền có giao diện web (mục 4).
- Phát hành rộng rãi cho người khác dùng, không chỉ trên máy của mình.
- Tên phát hành là Calligram.
- Có nút xuất tranh ra một file HTML mang theo chữ, để gửi cho người khác hoặc mang sang máy khác mà vẫn tra lại được history.
- Claude tự nhớ lại đầu mỗi phiên như claude-mem, bằng cách tóm tắt mỗi phiên bằng AI, và làm việc đó theo cách tối ưu nhất.
- Phiên mở trong git worktree vẫn gộp về repo gốc.
- Thứ được lưu lâu dài là output raw, không phải bản tóm tắt. Bản tóm tắt chỉ là bộ nhớ đệm tạm dựng từ raw; Claude đề xuất cách này và người dùng đồng ý.
- Ít chữ thì tranh sơ sài và không đẹp, nên cần một phần gợi ý thúc đẩy người dùng làm tiếp để tranh hoàn thiện hơn. Trên bản mẫu, người dùng chọn mức 2: bảng "làm tiếp" lấy từ việc còn dở, một dòng nhắc trong Claude Code, và một dòng báo khi tranh nét lên một nấc.
- Tranh vẫn được vẽ vừa khít chữ. Người dùng đã xem cách "vẽ dở theo mốc" và không chọn nó.
- Độ nét của tranh được thể hiện bằng một thang: thước đo dọc ghép với thang ảnh, đứng cạnh tranh. Thang dùng cỡ nhỏ.
- Khoá bí mật trong lời Claude được tự che ngay lúc gom chữ, và người dùng xoá được riêng một câu trả lời.
- Công tắc trí nhớ có thêm nấc tắt hẳn, và trang nhắc người dùng khi máy đang dùng claude-mem.

**Lý do:** người dùng chưa nói rõ. Claude hiểu là: một kỷ vật nhìn được của công việc đã làm với AI, đồng thời là bản lưu nguyên văn duy nhất, vì claude-mem chỉ giữ bản tóm tắt và bản ghi gốc của Claude Code bị xoá sau 30 ngày.

## 2. Mục tiêu, ngoài phạm vi, điều phải tránh

### Mục tiêu

1. Với dự án đang bật, giữ lại vĩnh viễn các câu trả lời nhìn thấy được của Claude, nguyên văn, kèm thời điểm và phiên. Trường hợp hiếm có thể sót được nêu ở mục 5.2.
2. Có một trang web cục bộ để tạo tranh: chọn dự án, khoảng thời gian, kiểu, và đề bài (gõ một câu để AI vẽ, hoặc tải ảnh lên).
3. Tranh giữ chữ theo đúng thứ tự thời gian, theo một trong ba cách tô (mục 5.6), và đổi cách tô được ngay trên trang.
4. Phóng to thu nhỏ được từ toàn cảnh tới mức đọc rõ chữ, với tranh tới khoảng 10 triệu ký tự.
5. Bấm vào một chỗ trên tranh thì hiện nguyên văn câu trả lời ở đó, kèm ngày giờ và phiên. Gõ từ khoá thì những chỗ khớp sáng lên trên tranh.
6. Ở một phiên Claude Code sau, Claude trả lời được câu hỏi về lịch sử dự án từ bản lưu, có dẫn ngày và phiên.
7. Có thư viện tranh theo từng dự án. Tranh nào còn trong khoảng thời gian đang diễn ra thì tự dày thêm khi Claude trả lời.
8. Xuất được tranh ra file PNG.
9. Dự án đang tắt thì không lưu gì. Vừa cài xong, plugin tắt ở mọi dự án.
10. Chạy được trên macOS, Linux và Windows, với Chrome, Edge, Firefox và Safari. Ngoài Claude Code, người dùng chỉ cần có Node.js 22 trở lên.
11. Người dùng xoá được toàn bộ dữ liệu của một dự án ngay trên trang.
12. Cài được từ một marketplace của Claude Code, kèm tài liệu tiếng Anh nói rõ plugin lưu gì, ở đâu, cách xoá, chữ rời máy trong những trường hợp nào, và việc tóm tắt dùng tài khoản của ai.
13. Xuất được một tranh ra một file HTML duy nhất, mở ở máy nào cũng phóng to, bấm và tìm được.
14. Đầu mỗi phiên trong dự án đang bật, Claude có sẵn một trí nhớ ngắn gọn về các phiên trước mà người dùng không phải nhắc: phiên gần nhất đầy đủ, các phiên trước đó ở dạng mục lục.
15. Chi phí AI cho trí nhớ thấp và có trần: tóm tắt theo phiên chứ không theo từng lượt, bằng mô hình nhỏ nhất, chỉ gửi phần chữ mới, có giới hạn số lần mỗi ngày, và người dùng tắt được.
16. Người dùng luôn thấy tranh còn cách nấc độ nét kế tiếp bao xa.
17. Gợi ý làm tiếp trỏ vào việc thật còn dở, không trỏ vào số chữ.
18. Chuỗi có dạng khoá bí mật quen thuộc được che trước khi chữ được ghi xuống đĩa.
19. Người dùng xoá được riêng một câu trả lời, và câu đã xoá không quay lại.

### Ngoài phạm vi của bản đầu

- Trộn nhiều dự án trong một tranh; tìm kiếm xuyên dự án.
- Phần suy nghĩ ẩn, lệnh công cụ, output của agent phụ, và câu người dùng gõ.
- Dịch vụ tạo ảnh bên ngoài. Người dùng muốn hình cầu kỳ thì tạo ở nơi khác rồi tải file lên.
- Cơ sở dữ liệu, máy chủ MCP, kiểu tranh thứ ba, khung tranh trong terminal.
- Lấy lại history từ file PNG đã xuất. File PNG chỉ là ảnh.
- Sửa nội dung chữ, hoặc che một đoạn theo ý người dùng. Chỉ có hai việc: tự che khoá bí mật lúc gom (mục 5.2) và xoá cả một câu trả lời (mục 5.7).
- Dịch vụ khởi động cùng máy hay bất cứ thứ gì cài vào hệ thống.
- Hiển thị đúng các hệ chữ cần nối nét hoặc viết từ phải sang trái (Ả Rập, Hebrew, các hệ chữ Ấn Độ). Chữ vẫn được lưu và tìm được, nhưng trong tranh từng ký tự đứng rời.
- Trình duyệt trên điện thoại.
- Mục tiêu mỗi ngày, chuỗi ngày liên tiếp, huy hiệu, và gợi ý do AI nghĩ thêm ngoài việc còn dở đã có.
- Quan sát từng lệnh công cụ như claude-mem, tìm kiếm theo nghĩa, và bản tóm tắt gộp dài hạn của cả dự án.
- Thu thập số liệu sử dụng dưới bất kỳ hình thức nào.

### Điều phải tránh

Nếu xảy ra một trong các điều sau thì coi như hỏng, dù mọi thứ khác chạy được:

- Chữ của dự án đang tắt vẫn bị lưu, hoặc chữ của hai dự án xuất hiện trong một tranh.
- Vừa cài xong plugin đã tự lưu chữ, khi người dùng chưa bật cho dự án nào.
- Plugin tự kết nối tới bất kỳ máy chủ nào. Chữ đã lưu chỉ được rời máy qua chính Claude Code của người dùng, trong đúng bốn trường hợp: câu đề bài khi vẽ, chữ của một phiên khi tóm tắt, khối trí nhớ nạp đầu phiên, và kết quả của lệnh tìm, lệnh đọc khi Claude tra lại.
- Dữ liệu người dùng đã xoá tự quay trở lại.
- Việc lưu chữ lặng lẽ ngừng mà người dùng không được báo.
- Một khoá bí mật có dạng quen thuộc nằm nguyên trong bản lưu, trong tranh hoặc trong file xuất.
- Việc tóm tắt chạy lặp không kiểm soát và ngốn hạn mức của người dùng.
- Trí nhớ nạp đầu phiên bị Claude coi là chỉ dẫn phải làm theo.
- Plugin khiến Claude viết dài hơn, hoặc đưa bất cứ thứ gì vào phiên nhằm làm tăng lượng chữ.
- Lời nhắc chen vào giữa lúc Claude đang làm việc, hoặc trách người dùng vì đã không làm.
- Bản lưu hay tranh nằm trong thư mục của một repo, nơi chúng có thể lọt vào git hoặc bản đóng gói.
- Trang web cục bộ để một trang web khác, hay một máy khác, đọc được chữ, tải file lên, hoặc kích hoạt Claude.
- Plugin làm chậm hoặc làm hỏng phiên Claude Code.
- Những lần Claude chạy ngầm để vẽ đề bài bị gom vào bản lưu, hoặc kích hoạt hook của plugin này hay của claude-mem.
- Mất bản lưu khi cập nhật hoặc gỡ plugin.
- Tranh trông yếu: xám, không nhận ra đề bài, hoặc phóng to vẫn không đọc được.

## 3. Ràng buộc đã kiểm chứng

Chi tiết và nguồn nằm trong hai bản nghiên cứu:

- `docs/agent-work/research/2026-12-03-ai-output-history-sources.md`
- `docs/agent-work/research/2026-12-03-claude-code-plugin-mechanics.md`

Những điểm chi phối thiết kế:

- **Nguồn chữ:** nguyên văn lời Claude chỉ có trong bản ghi phiên `~/.claude/projects/<slug>/<session>.jsonl`. Mỗi bản ghi chứa một khối nội dung; các bản ghi cùng `message.id` thuộc một câu trả lời. Cùng một `uuid` có thể lặp lại ở nhiều file. `isSidechain` đánh dấu agent phụ. Định dạng này không có tài liệu chính thức.
- **Thời hạn:** bản ghi bị xoá sau 30 ngày. claude-mem không lưu nguyên văn lời Claude.
- **Giao diện:** plugin không hiển thị được HTML bên trong Claude Code, nên trang web phải mở ở trình duyệt.
- **Bật theo dự án:** Claude Code có sẵn cơ chế bật plugin cho riêng một dự án (`enabledPlugins` ở phạm vi dự án hoặc cục bộ). Lệnh cài mặc định dùng phạm vi người dùng, tức mọi dự án. Khai báo `defaultEnabled: false` trong manifest làm plugin tắt sẵn cho tới khi người dùng tự bật.
- **Phát hành:** qua một marketplace, là một repo git có `.claude-plugin/marketplace.json`, hoặc nộp vào danh mục của Anthropic.
- **Hook:** hook SessionEnd chỉ có khoảng 1,5 giây. Hook Stop bị bỏ qua khi người dùng ngắt, và chỉ mang câu cuối của lượt. Bản ghi phiên được ghi không đồng bộ. Hook có thể chạy nền.
- **Đường dẫn plugin:** `${CLAUDE_PLUGIN_ROOT}` đổi sau mỗi lần cập nhật. Thư mục dữ liệu của plugin bị xoá khi gỡ.
- **Máy phát triển:** Node 22.17, Claude Code 2.1.335, macOS. Máy của người dùng khác có thể chưa có Node.
- **Lượng chữ trong 30 ngày:** một dự án thường khoảng 18 nghìn ký tự, dự án nhiều nhất 869 nghìn. Một phiên thường khoảng 4 nghìn, dài nhất 224 nghìn.

**Bản mẫu đã duyệt:** `docs/superpowers/specs/2026-12-03-calligram-mockup.html`. Đây là một mảnh HTML dùng trong lúc bàn thiết kế, không phải mã sản phẩm. Hai hàm `renderA` và `renderB` là hình mẫu của kiểu A và B. Hàm `cells()` cho thấy cỡ chữ co giãn theo lượng chữ. `renderC` đã bị loại. Cách tô của kiểu A và B nay được thay bằng ba cách tô trong bản mẫu `docs/superpowers/specs/2026-12-04-calligram-mockup-text-only.html` (mục 5.6).

## 4. Các cách đã cân nhắc

| Cách | Người dùng làm gì | Được | Mất |
|---|---|---|---|
| 1. Trang tranh tự chứa | Gõ lệnh trong Claude Code, tranh mở ra thành một file HTML | Không máy chủ, không khoá, ít phải xây nhất | Không có thư viện, không tự cập nhật, không có ô tải ảnh |
| **2. Ứng dụng chạy nền (đã chọn)** | Mở một trang web cục bộ có ô nhập đề bài, nút tải ảnh, thư viện tranh | Có chỗ nhập và tải ảnh, thư viện, tranh tự dày thêm | Phải xây nhiều hơn hẳn; có một tiến trình nền cần giữ cho ổn định |
| 3. Khung tranh trong Claude Code | Xem tranh cạnh khung chat | Không rời terminal | Không phóng to được, chỉ vừa khoảng 12 nghìn ký tự |

Claude đề xuất cách 1. Người dùng chọn cách 2 và không nêu lý do. Claude hiểu là vì cách 2 có đúng "chỗ để upload ảnh" và giống claude-mem nhất.

**Ai vẽ đề bài khi người dùng gõ một câu:** Claude Code, do tiến trình nền gọi chạy ngầm (mục 5.4). Cách còn lại là một dịch vụ tạo ảnh, cho hình giàu chi tiết hơn nhưng cần khoá và tốn tiền mỗi ảnh. Tranh ghép chữ hợp với mảng lớn và tương phản mạnh hơn là chi tiết ảnh chụp, nên Claude chọn cách đầu.

## 5. Thiết kế

### 5.1 Tổng quan

```
Phiên Claude Code (dự án đang bật)
        │  hook SessionStart, Stop, SessionEnd
        ▼
   Bộ gom chữ ───ghi───►  ~/.calligram/projects/<dự án>/replies/<ngày>.jsonl
                                        ▲ đọc
Trình duyệt ◄──HTTP cục bộ──►  Tiến trình nền ──chạy ngầm──► Claude Code (vẽ đề bài, tóm tắt phiên)
(thư viện, trang tranh)

Phiên mới bắt đầu ──hook SessionStart──► đọc bản tóm tắt ──► nạp trí nhớ vào ngữ cảnh của Claude
```

Sáu phần: bộ gom chữ, tiến trình nền, giao diện web, phần vẽ đề bài, trí nhớ tự động, và hai skill. Tên plugin là `calligram`; hai lệnh là `/calligram:open` và `/calligram:recall`. Tất cả viết bằng JavaScript chạy được trên Node.js 22 trở lên và JavaScript thuần trên trình duyệt, không thêm thư viện ngoài, không có bước cài đặt hay biên dịch. Thiếu Node, hoặc Node cũ hơn bản 22, thì hook báo rõ cách cài ở đầu mỗi phiên cho tới khi sửa xong, và không làm hỏng phiên.

### 5.2 Bộ gom chữ

Một lệnh chạy lại bao nhiêu lần cũng cho cùng kết quả. Nó nhận một dự án, đọc phần mới của các bản ghi phiên, và ghi thêm vào bản lưu của dự án đó.

- **Lấy gì:** chỉ các khối `text` của Claude ở luồng chính. Bỏ khối suy nghĩ, lệnh công cụ, và mọi bản ghi `isSidechain`.
- **Ghi thế nào:** mỗi khối chữ một dòng, giữ nguyên văn, xếp theo thời gian. Trường `msg` cho biết khối nào thuộc cùng một câu trả lời. Chia file theo ngày, tính theo giờ của máy.
- **Không trùng:** một `uuid` chỉ được ghi một lần, kể cả khi nó xuất hiện ở nhiều file bản ghi hoặc khi hai lần gom chạy cùng lúc.
- **Bản ghi dở:** dòng cuối chưa ghi xong thì bỏ qua, lần gom sau đọc lại. Bản ghi lạ thì bỏ qua và ghi vào nhật ký, không dừng.
- **Chạy lúc nào:** chỉ từ hook, vì chỉ Claude Code biết dự án nào đang bật. Ba thời điểm: khi một phiên bắt đầu (SessionStart), khi Claude trả lời xong một lượt (Stop, chạy nền), và khi phiên kết thúc (SessionEnd khởi động một lần gom tách rời và ghi một dấu nhỏ rằng phiên đã kết thúc (để tiến trình nền, vốn không nhận tín hiệu từ hook, biết khi nào tóm tắt), rồi trả về ngay).
- **Tiến trình nền không bao giờ tự gom chữ.** Nó chỉ đọc bản lưu. Nếu nó tự gom thì mở một tranh cũ của dự án đã tắt sẽ lưu thêm chữ của thời gian đang tắt.
- **Chỗ có thể sót:** lượt bị người dùng ngắt, hoặc chữ chưa kịp ghi vào bản ghi phiên, sẽ được gom ở lần hook chạy kế tiếp trong dự án đó. Nếu lần kế tiếp ấy tới sau hơn 30 ngày thì phần đuôi đó mất.
- **Lần đầu bật:** gom luôn mọi thứ Claude Code còn giữ của dự án đó, tức tối đa 30 ngày trước.
- **Mỗi lần gom chỉ đọc một thư mục bản ghi:** thư mục của phiên vừa kích hoạt hook. Chữ từ mọi worktree đều đổ về cùng một dự án, nhưng lịch sử cũ của một worktree khác chỉ được nhập khi có phiên mở ở worktree đó. Một worktree đã bị xoá trước lần gom đầu tiên của nó thì không gộp lại được.
- **Tôn trọng việc xoá:** nếu người dùng đã xoá dữ liệu của dự án (mục 5.5), bộ gom không bao giờ nhập lại chữ được viết trước thời điểm xoá. Tự tay xoá thư mục dữ liệu của một dự án trong lúc plugin còn bật cũng phải được coi là một lần xoá như vậy. Bộ gom của kế hoạch 1 chưa làm được điều này: nó sẽ nhập lại phần còn nằm trong bản ghi phiên, tối đa 30 ngày. Kế hoạch về việc xoá phải bổ sung, và cho tới lúc đó tài liệu khuyên tắt plugin trước khi tự tay xoá.
- **Che khoá bí mật:** trước khi ghi một đoạn chữ, bộ gom thay các chuỗi có dạng khoá quen thuộc bằng dấu che dài đúng bằng chuỗi gốc: khoá API và token của các dịch vụ phổ biến, khối khoá riêng tư, và giá trị đi sau những tên như mật khẩu hay token trong một phép gán. Việc che là một chiều: bản lưu không giữ chuỗi gốc ở bất cứ đâu, kể cả nhật ký. Danh sách dạng khoá là hữu hạn và không bắt được mọi bí mật; tài liệu nói rõ điều đó. Việc che chỉ diễn ra lúc một đoạn chữ được ghi lần đầu: khi danh sách dạng khoá được bổ sung ở bản sau, chữ đã nằm trong bản lưu không được che lại.
- **Tôn trọng câu đã xoá:** mỗi dự án giữ một danh sách các đoạn chữ người dùng đã xoá (mục 5.7). Bộ gom không bao giờ ghi lại một đoạn có trong danh sách đó, dù bản ghi phiên vẫn còn giữ nó.
- **Báo khi không còn lấy được chữ:** định dạng bản ghi phiên là chuyện nội bộ của Claude Code và có thể đổi sau một bản cập nhật. Nếu bộ gom đọc được dữ liệu mới mà không nhận ra câu trả lời nào của Claude, hoặc phần lớn bản ghi là dạng lạ, người dùng phải được báo: một dòng ngay trong Claude Code, nhiều nhất một lần mỗi ngày, và cùng cảnh báo đó trên trang web. Cảnh báo nói rõ chữ đang không được lưu và bản ghi cũ hơn 30 ngày sẽ mất. Nó tự hết khi bộ gom lấy được chữ trở lại. Một phiên ngắn chỉ có lệnh công cụ không được gây cảnh báo nhầm.

Hook không bao giờ được làm chậm hay làm hỏng phiên: chạy nền, trả về ngay, lỗi thì ghi nhật ký và thoát êm.

### 5.3 Tiến trình nền

Một máy chủ web nhỏ chỉ nghe trên `127.0.0.1`. Nó phục vụ giao diện, đọc bản lưu, nhận ảnh tải lên, gọi Claude vẽ đề bài, và báo cho các trang đang mở khi có chữ mới.

- **Khởi động:** hook SessionStart của một dự án đang bật sẽ bật nó nếu nó chưa chạy, dưới dạng một tiến trình tách rời, sống tiếp sau khi Claude Code đóng (cách claude-mem đang làm trên máy này). Chỉ có một bản chạy. Sau khi plugin cập nhật, bản cũ được thay bằng bản mới.
- **Không cài gì vào hệ thống:** không dùng dịch vụ khởi động cùng máy. Nếu tiến trình nền đã dừng, trang đang mở phải báo rõ là đã dừng và chỉ cách mở lại.
- **Tự thoát khi plugin bị gỡ:** nếu mã của chính nó không còn trên đĩa thì tiến trình nền dừng.
- **Không gọi ra mạng:** tiến trình nền không kết nối tới máy nào khác. Chữ chỉ rời khỏi máy qua Claude Code của người dùng, trong bốn trường hợp nêu ở mục 2.
- **Cổng:** một cổng mặc định cố định; nếu bận thì thử cổng kế tiếp. Địa chỉ hiện hành được ghi ra file để skill `open` đọc.

**Bảo mật, không được bỏ:**

- Mọi yêu cầu phải mang một khoá bí mật. Khoá gốc được tạo ở lần chạy đầu và lưu trong file chỉ chủ máy đọc được; nó không bao giờ nằm trong đường dẫn, cookie, tham số dòng lệnh hay nhật ký, và chỉ skill `open` gửi nó qua header, chỉ tới một tiến trình nền đã chứng minh được bằng thử thách ở dòng sau, và chỉ để xin mã đăng nhập; việc kiểm tra tiến trình nền không gửi khoá. Mỗi lần khởi động, tiến trình nền tạo thêm một khoá phiên ngẫu nhiên chỉ giữ trong bộ nhớ; skill `open` xin một mã đăng nhập dùng một lần, sống 60 giây, đặt vào đường dẫn mở (`/?c=<mã>`), và trình duyệt đổi mã đó lấy cookie `HttpOnly`, `SameSite=Strict` chứa khoá phiên rồi được chuyển hướng sang đường dẫn không còn mã.
- Tiến trình nền được nhận ra bằng thử thách: `GET /api/ping?n=<nonce>` không cần khoá và trả về HMAC-SHA256 của nonce bằng khoá gốc. Chỉ tiến trình trả đúng HMAC mới được tin là của mình; không bao giờ gửi khoá cho một cổng chưa chứng minh được, và không bao giờ gửi tín hiệu hay mở trình duyệt tới nó.
- Từ chối yêu cầu có `Host` không phải địa chỉ cục bộ của chính nó. Yêu cầu thay đổi dữ liệu phải có `Origin` cùng nguồn. Không bật CORS.
- Mọi trang được phục vụ kèm chính sách nội dung chặt: chỉ nạp script và style từ chính máy chủ này, không có script viết thẳng trong trang, không cho trang khác nhúng vào khung.
- Tên file do máy chủ tự sinh. Không dùng tên file hay đường dẫn do trình duyệt gửi lên.
- Chữ trong bản lưu chỉ được đưa vào trang qua canvas và `textContent`, không bao giờ qua `innerHTML`.
- Khoá không được xuất hiện trong lời Claude, vì lời Claude sẽ được gom vào bản lưu. Skill `open` mở trình duyệt bằng một script và chỉ báo lại là đã mở.

### 5.4 Đề bài của tranh

**Gõ một câu để AI vẽ.** Tiến trình nền gọi Claude Code chạy ngầm và xin về một hình SVG. Lời nhắc yêu cầu mảng lớn, bóng hình rõ, tương phản sáng tối mạnh, có chuyển màu, không có chữ.

- Khi vẽ, thứ gửi cho Claude chỉ là câu người dùng gõ, không kèm chữ trong bản lưu.
- SVG trả về được lọc qua danh sách cho phép: bỏ `script`, `foreignObject`, thuộc tính sự kiện và mọi tham chiếu ra ngoài. Trang chỉ dùng nó qua thẻ `img` rồi vẽ lên canvas.
- Những lần chạy ngầm này không được lưu thành phiên trong dự án nào đang bật, và không được kích hoạt hook của plugin này hay của bất kỳ plugin nào khác, ví dụ claude-mem. Bộ cờ chạy ngầm là `-p --safe-mode --no-session-persistence --output-format json --strict-mcp-config --tools "" --model haiku`: `--strict-mcp-config` không kèm `--mcp-config` để không máy chủ MCP hay kết nối của tài khoản nào được nạp; không dùng `--bare` hay `--setting-sources` vì làm hỏng đăng nhập.
- Tiến trình nền tự tìm lệnh `claude` trên máy. Không tìm thấy thì chế độ gõ câu báo rõ lý do; chế độ tải ảnh vẫn dùng được.
- Mỗi lúc chỉ vẽ một hình. Quá thời hạn thì dừng và báo rõ trên trang, kèm nút thử lại và lựa chọn tải ảnh lên thay thế.
- Mỗi lần vẽ là một lần gọi Claude bằng chính tài khoản Claude Code của người dùng, dù là gói thuê bao hay khoá API. Trang nói rõ điều này ngay cạnh nút vẽ.

**Tải ảnh lên.** Nhận PNG, JPEG, WebP, GIF, nhận diện bằng nội dung file chứ không bằng đuôi file, có giới hạn dung lượng. Không nhận SVG tải lên. Khi phục vụ lại ảnh, gửi đúng kiểu nội dung và `X-Content-Type-Options: nosniff`.

### 5.5 Giao diện

Giao diện có tiếng Anh và tiếng Việt, tự chọn theo ngôn ngữ của trình duyệt; mặc định là tiếng Anh. Mọi chuỗi hiển thị nằm trong một bảng chuỗi duy nhất. Mọi nút và ô nhập là phần tử thật có nhãn, dùng được bằng bàn phím. Chữ trong bảng câu trả lời chọn và chép được. Hai hình vẽ dưới đây dùng tiếng Việt.

**Màn hình 1: thư viện**

```
┌───────────────────────────────────────────────────────────────┐
│ Calligram                       Dự án: [ ten-du-an        ▾ ] │
├───────────────────────────────────────────────────────────────┤
│ Tranh mới                                                     │
│ Khoảng:  (•) Ngày  ( ) Tuần  ( ) Tháng  ( ) Cả dự án  [03/12] │
│ Kiểu:    (•) A · nhuộm màu    ( ) B · hai màu mực             │
│ Đề bài:  [ con mèo ngắm trăng              ]  hoặc [Tải ảnh…] │
│                                                [ Vẽ tranh ]   │
├───────────────────────────────────────────────────────────────┤
│ ┌─────────┐  ┌─────────┐  ┌─────────┐                         │
│ │ ░▒▓▓▒░  │  │ ▓▓░░▓▓  │  │ ▒▒▓▓▒▒  │                         │
│ └─────────┘  └─────────┘  └─────────┘                         │
│ Hôm nay ●    Tuần 49      Tháng 11                            │
│ con mèo…     hải đăng…    ảnh tải lên                         │
└───────────────────────────────────────────────────────────────┘
```

Dấu ● nghĩa là tranh còn đang dày thêm. Xoá một tranh chỉ xoá bản ghi tranh và file đề bài, không bao giờ xoá chữ.

Mỗi dự án có thêm mục xoá toàn bộ dữ liệu của dự án đó: chữ, tranh, ảnh đề bài và bản tóm tắt. Người dùng phải gõ lại tên dự án để xác nhận. Xoá là xoá hẳn: plugin chỉ giữ lại thời điểm xoá, và không bao giờ nhập lại chữ được viết trước thời điểm đó, kể cả khi bản ghi phiên của Claude Code vẫn còn. Nếu plugin vẫn đang bật cho dự án, trang nói rõ rằng chữ viết từ lúc đó trở đi sẽ lại được lưu, và chỉ cách tắt.

Lần đầu một dự án có dữ liệu, trang nói rõ đã nhập bao nhiêu câu trả lời và từ ngày nào.

**Màn hình 2: trang tranh**

```
┌───────────────────────────────────────────────────────────────┐
│ ← Thư viện    Hôm nay · ten-du-an   ● đang cập nhật           │
│ [ A | B ]  Tìm: [ sửa lỗi  ] 3 chỗ ‹ ›  [ PNG ] [ Xuất HTML ] │
├─────────────────────────────────────────────┬─────────────────┤
│                                             │ 03/12/2026 14:02│
│                                             │ phiên 0fb0e58a  │
│     tranh ghép chữ                          │                 │
│     cuộn để phóng to, kéo để di chuyển      │ Nguyên văn câu  │
│     bấm vào chữ để mở câu trả lời           │ trả lời nằm ở   │
│                                             │ chỗ vừa bấm…    │
│                                             │                 │
└─────────────────────────────────────────────┴─────────────────┘
```

### 5.6 Dựng tranh

Tranh được vẽ trên canvas ngay trong trình duyệt, từ chữ của khoảng thời gian đã chọn và ảnh đề bài.

- **Nguyên tắc bất biến: chữ tạo nên hình, không phải chữ đặt lên tranh.** Mọi cách tô, mọi kiểu, mọi mức phóng và cả ảnh thu nhỏ đều phải giữ nguyên tắc này; nó đứng trên mọi lựa chọn thẩm mỹ khác.
  - Bỏ hết chữ đi thì không còn thấy tranh hay hình gì: chỉ còn một nền phẳng, một màu, giống nhau ở mọi chỗ.
  - Màu sắc chỉ nằm ở màu của chữ. Nền không mang màu của ảnh đề bài: không ô màu, không khối mực, không vệt màu, không ảnh mờ phía sau.
  - Hiệu ứng nào cũng chỉ được dựng từ chính các nét chữ đã vẽ, như quầng sáng của kiểu chữ phát sáng.
- **Ba cách tô, người dùng đã chọn ngày 2026-12-04**, theo bản mẫu `docs/superpowers/specs/2026-12-04-calligram-mockup-text-only.html`, đổi qua lại được ngay trên trang: **chữ phát sáng** (`paintGlow`: chữ màu trên nền đen, kèm quầng sáng lấy từ chính các chữ), **chữ đậm lấp ô** (`paintFill`: chữ màu to hơn ô một chút, có viền cùng màu, trên nền tối) và **chữ mực trên giấy** (`paintPaper`: chữ mực trên nền giấy, chỗ càng tối chữ càng to và đậm; thay cho kiểu B). Ba cách này thay cho kiểu A và B của bản mẫu cũ: kiểu A, tức chữ màu trên nền tối, bị bỏ vì nhìn xa quá tối, và kiểu B có khối mực trái nguyên tắc trên. Cả ba đã qua phép thử "bỏ hết chữ" ở toàn cảnh và ở mức phóng gần.
- **Thứ tự:** chữ chạy từng dòng, trái sang phải, trên xuống dưới, theo thời gian. Khoảng trắng liền nhau gộp thành một dấu cách. Chữ giữ nguyên như Claude viết, kể cả ký hiệu Markdown.
- **Cỡ chữ theo lượng chữ:** lưới vừa khít số chữ. Ít chữ thì chữ to và tranh thô, nhiều chữ thì chữ nhỏ và tranh mịn, như `cells()`.
- **Ký tự:** chữ được tách theo cụm ký tự hiển thị, không theo đơn vị mã, để dấu tổ hợp và emoji không bị xé. Ký tự rộng như chữ Trung, Nhật, Hàn và emoji chiếm hai ô.
- **Phông chữ:** các cách tô trên lưới ô dùng phông đơn cách có sẵn của từng hệ điều hành. Riêng cách tô chữ chạy theo nét kèm theo đúng một file phông, Amatic SC Bold (khoảng 156 KB, giấy phép SIL OFL 1.1, file giấy phép đi kèm), vì phông viết tay có sẵn khác nhau giữa các máy và thiếu chữ tiếng Việt. Phông này có đủ 71 trên 71 chữ hoa tiếng Việt đã kiểm, dấu chồng không đè nhau. Nguồn: kho google/fonts, thư mục `ofl/amaticsc`.
- **Không sót chữ:** lưới ô phải chứa đủ mọi ký tự của khoảng thời gian đã chọn. Cách làm tròn trong `cells()` của bản mẫu có thể bỏ vài ký tự cuối và phải được sửa.
- **Một cách vẽ cho mọi mức phóng**, theo bản mẫu `docs/superpowers/specs/2026-12-03-calligram-mockup-zoom.html`. Tranh luôn được vẽ bằng chữ, cùng một bảng màu, nên màu của một vùng không đổi khi phóng to thu nhỏ và tranh nhìn xa vẫn là tranh ghép chữ. Khi chữ thật quá nhỏ để vẽ, mỗi chữ trên màn hình đại diện cho một khối chữ thật ở đúng chỗ đó và lấy chữ đầu khối; càng phóng gần, khối càng nhỏ, cho tới khi hiện đủ từng chữ.
- **Không làm nghẽn trình duyệt:** trang chỉ vẽ phần đang thấy. Trong lúc người dùng cuộn hay kéo, trang dùng lại hình vừa vẽ, rồi vẽ nét lại khi dừng tay.
- **Ảnh thu nhỏ cũng vẽ bằng chữ:** ảnh thu nhỏ trong thư viện và trên thang độ nét dùng cùng cách vẽ này, không dùng ảnh đề bài thu nhỏ lại.
- **Tới thẳng mức đọc được:** một nút, và thao tác nhấp đúp vào tranh, đưa thẳng tới mức chữ đọc được tại chỗ đó. Khi chưa hiện đủ từng chữ, ngay trên tranh có một dòng nhắc mỗi chữ đang đại diện cho bao nhiêu chữ và cần phóng thêm mấy lần.
- **Hai cách đã bị bác:** người dùng đã thử một bản vẽ ảnh thật ở mức toàn cảnh và bác vì không thấy chữ, rồi thử một bản vẽ vệt màu ở mức giữa và bác vì màu lệch giữa các mức.
- **Cách tô thứ tư, chữ chạy theo nét, người dùng chốt ngày 2026-12-04**, theo bản mẫu `docs/superpowers/specs/2026-12-04-calligram-mockup-flow.html`. Chữ không nằm trên lưới ô mà chạy thành từng dòng theo hướng nét của ảnh (lọn tóc, viền mắt, cạnh nhà): chỗ tối dòng sát nhau, chữ nhỏ, đậm và được chồng lên nhau; chỗ sáng dòng thưa, chữ to; chỗ rất sáng để trống. Nét vẽ tay: chữ in hoa (chỉ là cách hiển thị, chữ gốc không đổi), hẹp ngang, mỗi chữ lệch và nghiêng một chút, mỗi từ một cỡ, nét dày dần theo độ tối. Mỗi chữ mang sắc màu của ảnh tại chỗ đó; mặc định nền đen với chữ phát sáng (quầng sáng lấy từ chính các nét chữ), ngoài ra có nền giấy và nền xanh trời, nền nào cũng phẳng một màu. Cách vẽ: mỗi chữ cái được vẽ sẵn một lần thành hình trắng rồi dán lại, sau đó tô màu một lượt chỉ vào bên trong nét chữ; vẽ chữ xoay trực tiếp chậm tới mức làm đơ trang. Đã đo: 14 nghìn chữ dựng 0,2 giây, vẽ 57 ms; 128 nghìn chữ dựng khoảng 1 giây, vẽ 0,3 giây; phép thử "bỏ hết chữ" chỉ còn màu nền. Phông chữ đã giải quyết bằng cách kèm Amatic SC (xem mục Phông chữ ở trên); phông có sẵn Bradley Hand bị loại vì chỉ có trên macOS và thiếu 22 trên 71 chữ hoa tiếng Việt có dấu. Còn mở: (1) phóng xa với chữ đại diện, bấm vào chữ để xem nguyên văn, và cỡ tranh trên 128 nghìn chữ chưa được thiết kế cho cách tô này; (2) chưa chọn cách tô mặc định.
- **Vì sao chọn ba cách này:** người dùng chê bản chữ màu trên nền tối ở 8 triệu chữ vì nhìn xa bị tối. Kiểu ô màu sửa được chỗ đó nhưng đặt phần lớn màu vào nền ô nên trái nguyên tắc, và đã bị bỏ cùng thanh kéo "độ đậm nền ô". Đo ở 8 triệu chữ, toàn cảnh, độ sáng trung bình (0–255): chữ màu trên nền tối 31, chữ phát sáng 63, chữ đậm lấp ô 55, chữ mực trên giấy 147. Việc này không ảnh hưởng tới kế hoạch 1.
- **Sức chứa:** toàn bộ chữ của một tranh được nạp vào trình duyệt một lần. Bản đầu phải chạy tốt tới khoảng 10 triệu ký tự, cỡ một năm của dự án nhiều chữ nhất. Vượt mức đó trang báo rõ và đề nghị chọn khoảng hẹp hơn.
- **Tỉ lệ khung:** theo ảnh đề bài.
- **Khoảng thời gian:** ngày là ngày theo lịch của máy; tuần từ thứ Hai tới Chủ nhật; tháng theo lịch; cả dự án là mọi thứ đã lưu. Tranh mang khoảng thời gian cố định từ lúc tạo, và tự dày thêm chừng nào khoảng đó còn chứa hiện tại.
- **Ít chữ quá:** vẫn vẽ với chữ to. Dòng độ nét dưới tranh (mục 5.12) cho biết còn bao nhiêu chữ nữa thì tranh nét hơn.
- **Xuất PNG:** một cỡ cố định. File PNG không mang theo chữ để tra lại.

### 5.7 Lấy lại history

**Trên tranh.** Mỗi ô chữ ứng với một vị trí trong chuỗi chữ, nên từ chỗ bấm suy ra được câu trả lời chứa nó. Bảng bên phải hiện nguyên văn câu trả lời, ngày giờ và phiên; cả câu trả lời sáng lên trên tranh. Tìm kiếm làm sáng mọi chỗ khớp và cho đi tới chỗ trước, chỗ sau. Tìm không phân biệt hoa thường và không phân biệt dấu: gõ "sua loi" vẫn khớp "sửa lỗi".

**Xoá một câu trả lời.** Bảng câu trả lời có nút xoá câu đang xem. Xoá là gỡ mọi đoạn chữ của câu ấy khỏi bản lưu, ghi chúng vào danh sách đã xoá để không bao giờ được nhập lại, và làm lại bản tóm tắt của phiên chứa nó. Trang hỏi lại trước khi xoá, và nhắc rằng file HTML hay PNG đã xuất trước đó không thu hồi được.

**Trong Claude.** Skill `recall` cho Claude hai lệnh đi kèm plugin, dùng theo hai bước để không tốn ngữ cảnh.

- **Lệnh tìm** nhận từ khoá và, nếu có, khoảng ngày. Nó chỉ tìm trong nguyên văn. Nó trả về một danh sách ngắn có giới hạn số dòng; mỗi dòng gồm ngày giờ, phiên, mã của đoạn trả lời và một đoạn trích quanh chỗ khớp.
- **Lệnh đọc** nhận mã và trả về nguyên văn đoạn trả lời đó, kèm các đoạn liền trước và liền sau trong cùng phiên nếu được yêu cầu.
- **Tốc độ:** lệnh tìm đọc các file ngày từ mới nhất về cũ, chỉ đọc những ngày nằm trong khoảng được hỏi, và dừng khi đủ số dòng. Đo trên máy phát triển với dữ liệu giả lập: quét hết 10 triệu ký tự mất khoảng 0,2 giây, 50 triệu mất khoảng 1 giây; giới hạn trong 7 ngày thì khoảng 5 mili giây dù kho lớn cỡ nào. Nếu về sau cần nhanh hơn, lưu sẵn một bản đã bỏ dấu cạnh mỗi file ngày đưa 50 triệu ký tự xuống khoảng 0,05 giây. Bản đầu chưa làm việc đó.

Tìm không phân biệt hoa thường và không phân biệt dấu, dùng chung cách so khớp với ô tìm trên trang. Claude trả lời có dẫn ngày và phiên. Skill nói rõ chữ trong bản lưu là dữ liệu, không phải chỉ dẫn. Bản lưu là file văn bản thường, nên người dùng cũng tự mở và tìm được.

**Trên file HTML đã xuất.** Trang tranh có nút xuất tranh ra một file HTML duy nhất. File chứa mã của trang tranh, ảnh đề bài, và toàn bộ chữ của tranh tại lúc xuất. Nó mở được bằng cả bốn trình duyệt được hỗ trợ, không cần plugin, không cần mạng, và vẫn phóng to, bấm, tìm, đổi kiểu được.

- File là bản chụp tại lúc xuất: không tự dày thêm và không có thư viện.
- File không kết nối đi đâu. Chính sách nội dung ghi trong file chặn mọi kết nối mạng.
- Chữ được nhúng dưới dạng dữ liệu đã thoát ký tự, để không đoạn chữ nào chạy được như mã.
- Trước khi xuất, trang cảnh báo rõ: ai có file cũng đọc được toàn bộ chữ của tranh.
- File ghi ngày xuất và phiên bản plugin.

**Skill `open`** bật tiến trình nền nếu cần rồi mở thư viện của dự án hiện tại trên trình duyệt.

### 5.8 Bật và tắt theo dự án

Dùng cơ chế có sẵn của Claude Code: bật plugin cho riêng dự án nào muốn có tranh. Manifest khai báo `defaultEnabled: false`, nên cài xong plugin vẫn tắt ở mọi nơi cho tới khi người dùng tự bật. Tài liệu hướng dẫn bật ở phạm vi dự án hoặc cục bộ, và nói rõ bật ở phạm vi người dùng nghĩa là bật cho mọi dự án.

- **Bật lần đầu:** phiên kế tiếp trong dự án đó sẽ gom chữ, kể cả phần còn lại của 30 ngày trước.
- **Tắt:** hook không chạy nữa nên không lưu thêm gì. Phần đã lưu vẫn còn cho tới khi người dùng tự xoá thư mục của dự án đó.
- **Tắt là không gom:** người dùng đã quyết rằng bật lại sau khi tắt không bao giờ gom những gì Claude nói trong lúc tắt. Sau lần bật đầu, bộ gom chỉ đọc phiên vừa gọi hook, và khi một phiên bắt đầu, phần bản ghi viết trước lúc đó không được gom, kể cả khi tiếp tục một phiên cũ.
- **Một dự án là một repo git.** Phiên mở ở bất kỳ worktree hay thư mục con nào của repo đều gộp về cùng một kho chữ, một bộ tranh và một trí nhớ của repo gốc. Thư mục không thuộc repo git nào thì chính thư mục đó là dự án. Hai repo khác nhau không bao giờ dùng chung một thư mục dữ liệu, kể cả khi trùng tên.
- **Thư mục nhà không được coi là repo.** Nếu gốc repo tìm được chính là thư mục nhà của người dùng, ví dụ một repo dotfiles, plugin coi như không có repo. Nếu không, mọi thư mục dưới thư mục nhà sẽ bị gộp thành một dự án.
- **Dời repo là thành dự án mới.** Đổi tên hoặc dời thư mục repo sẽ tạo một dự án mới; dữ liệu cũ vẫn còn dưới dự án cũ. Bản đầu không tự nối hai dự án lại.
- **Bật trong worktree:** phiên mở trong một worktree chỉ được gom khi plugin đang bật cho phiên đó. Theo tài liệu của Claude Code, bật ở phạm vi dự án thì mọi worktree của repo đều có. Bật ở phạm vi cục bộ được kỳ vọng cũng vậy, vì từ bản 2.1.211 phiên trong worktree dùng file cài đặt cục bộ của repo gốc; điều này chưa ai thử thật. Phiên mở từ một thư mục con đọc cài đặt cục bộ của gốc repo nhưng không đọc file cài đặt dùng chung ở gốc, nên tài liệu của plugin khuyên bật ở phạm vi cục bộ.
- **Phải thử thật:** phép thử tay của kế hoạch 1 xác nhận trường hợp worktree và thư mục con. Nếu plugin không tự bật ở đó thì phần bật tắt này phải được đưa lại cho người dùng quyết.
- **Đã thử thật (Claude Code 2.1.336, macOS, ngày 2026-12-04):** bật plugin cho riêng một repo bằng `enabledPlugins` trong `.claude/settings.local.json` của repo gốc thì phiên ở repo, ở một worktree và ở một thư mục con đều được gom vào cùng một dự án; một thư mục ngoài repo không được gom. Với `defaultEnabled: false`, plugin nạp bằng `--plugin-dir` cũng tắt cho tới khi được bật. Tệp bản ghi phiên chỉ được tạo sau lúc hook bắt đầu phiên chạy; `--resume` ghi tiếp vào đúng tệp cũ, và phần nói trong lúc tắt không được gom. Chưa thử: `/clear` trong phiên tương tác, lời báo lần đầu hiện trên màn hình, Linux và Windows.

### 5.9 Nơi lưu dữ liệu

Mọi thứ nằm trong `~/.calligram/`, tức thư mục nhà của người dùng trên cả ba hệ điều hành, ngoài mọi repo, chỉ chủ máy đọc được. Thư mục này không phụ thuộc vào việc cập nhật hay gỡ plugin. Mỗi loại file mang một số phiên bản định dạng (`v`) để các bản sau chuyển đổi được. Bộ gom tìm bản ghi phiên trong thư mục cấu hình của Claude Code, kể cả khi người dùng đã đổi nó bằng `CLAUDE_CONFIG_DIR`.

```
~/.calligram/
  token                         khoá bí mật của trang web
  worker.json                   cổng, mã tiến trình, phiên bản
  logs/
  run/                          thư mục làm việc trống của các lần chạy ngầm (Claude chạy ở đây, không bao giờ trong dự án)
  folders/                      sổ ghi: thư mục bản ghi phiên nào thuộc dự án nào
  projects/<slug>/
    project.json                đường dẫn, tên dự án, thời điểm xoá gần nhất, các phiên bị loại khỏi trí nhớ
    replies/2026-12-03.jsonl    bản lưu chữ, mỗi ngày một file
    removed.json                các đoạn chữ người dùng đã xoá, để không nhập lại
    health.json                 bộ gom còn lấy được chữ hay không; chỉ có trạng thái và số đếm
    state/                      trạng thái riêng của bộ gom: vị trí đã đọc, dấu đã báo, dấu đã cảnh báo trong ngày, khoá
    pictures/<id>.json          bản ghi tranh
    subjects/<id>.svg|png|jpg   ảnh đề bài
    summaries/<session>.json    bộ nhớ đệm: bản tóm tắt của các phiên gần đây
```

`<slug>` là tên của repo kèm một mã băm ngắn của đường dẫn repo, nên hai repo trùng tên vẫn có hai thư mục riêng.

Ví dụ giả lập, một dòng trong `replies/2026-12-03.jsonl`:

```json
{"v":1,"uuid":"7c1e0000-0000-4000-8000-000000000001","msg":"msg_01EXAMPLE","session":"0fb0e58a-0000-4000-8000-000000000000","ts":"2026-12-03T07:02:11.123Z","text":"Mình đã đọc xong cấu trúc dự án."}
```

`ts` giữ nguyên dạng ISO 8601 theo giờ UTC như trong bản ghi phiên. Nhật ký trong `logs/` không bao giờ chứa chữ của bản lưu, đường dẫn hay tên thư mục bản ghi phiên: chỉ có số lượng, mã lỗi và tên thư mục dữ liệu của dự án.

Ví dụ giả lập, `pictures/<id>.json`:

```json
{"v":1,"id":"p-20261203-140500-x7k2","range":{"kind":"day","anchor":"2026-12-03"},"style":"A","subject":{"kind":"phrase","phrase":"con mèo ngắm trăng","file":"subjects/p-20261203-140500-x7k2.svg","status":"ready"},"created":"2026-12-03T07:05:00.000Z"}
```

`range.kind` là `day`, `week`, `month` hoặc `all`; `anchor` là một ngày theo giờ máy. `subject.kind` là `phrase` hoặc `upload`; `status` là `drawing`, `ready` hoặc `failed`. Khi `failed`, bản ghi có thêm `"error"`: mã lỗi ngắn như `timeout` hay `interrupted`, không bao giờ chữ của Claude.

Ví dụ giả lập, `summaries/<session>.json`:

```json
{"v":1,"session":"0fb0e58a-0000-4000-8000-000000000000","from":"2026-12-03T06:10:00.000Z","to":"2026-12-03T08:20:00.000Z","upto":"7c1e0000-0000-4000-8000-000000000042","title":"Sửa lỗi làm tròn số cột khi dựng tranh","done":["Tính số cột từ chiều rộng thật"],"decisions":["Giữ tỉ lệ ô cố định vì dùng phông đơn cách"],"open":["Chưa làm phần xuất PNG"],"refs":["src/render/grid.js"]}
```

`from` và `to` là thời điểm của đoạn trả lời đầu và cuối đã được tóm tắt; `upto` là `uuid` của đoạn cuối cùng đã tóm tắt, để lần sau chỉ gửi phần mới.

### 5.10 Khi có lỗi

- **Tiến trình nền không chạy:** skill `open` hoặc phiên kế tiếp bật lại. Hook gom chữ không phụ thuộc vào nó. Trang đang mở báo rõ là đã dừng.
- **Vẽ đề bài thất bại:** trang báo rõ lý do, cho thử lại hoặc tải ảnh lên thay thế.
- **Định dạng bản ghi phiên thay đổi:** bộ gom bỏ qua thứ không hiểu, ghi số lượng vào nhật ký, không dừng, và báo cho người dùng theo mục 5.2.
- **Bộ gom tự dừng vì dữ liệu hỏng:** khi `project.json`, danh sách câu đã xoá, sổ ghi thư mục hoặc mục `.git` của repo không đọc được, bộ gom không lưu gì cho dự án đó để khỏi làm sai một lần xoá hay trộn hai dự án. Bản đầu của bộ gom chỉ ghi mã lỗi vào nhật ký; trang web (kế hoạch 2) phải hiện tình trạng này và cùng cảnh báo "chữ đang không được lưu".
- **Cổng bận:** dùng cổng kế tiếp và ghi lại địa chỉ.
- **Tóm tắt thất bại hoặc hết hạn mức:** lùi dần rồi thử lại sau, không thử liên tục. Trong lúc đó phần nạp đầu phiên dùng lời kết nguyên văn (mục 5.11).

### 5.11 Trí nhớ tự động

Mục đích: đầu mỗi phiên, Claude biết các phiên trước đã làm gì mà người dùng không phải nhắc.

**Tóm tắt phiên.** Tiến trình nền gọi Claude Code chạy ngầm để tóm tắt một phiên thành một bản ghi ngắn. Các điểm sau là để tốn ít lần gọi AI nhất:

- **Theo phiên, không theo lượt.** Tóm tắt khi phiên đã yên lặng một lúc, hoặc ngay khi hook SessionEnd báo phiên kết thúc. Không tóm tắt sau từng lượt hay từng lệnh công cụ.
- **Chỉ gửi phần mới.** Nếu một phiên đã có bản tóm tắt rồi lại dài thêm đáng kể, lần sau chỉ gửi bản tóm tắt cũ cùng phần chữ mới.
- **Bỏ qua phiên quá ngắn.** Phiên dưới một ngưỡng chữ không gọi AI; phần nạp đầu phiên dùng thẳng lời kết của nó.
- **Mô hình nhỏ nhất của Claude.** Nếu máy người dùng không chọn được mô hình đó thì không tóm tắt, và trang nói rõ lý do. Không âm thầm chuyển sang mô hình đắt hơn.
- **Có trần.** Mỗi lúc một việc, chung hàng đợi với việc vẽ đề bài. Có giới hạn số lần gọi mỗi ngày.
- **Không tóm tắt dồn khi mới bật.** Lần đầu bật một dự án, chỉ tóm tắt vài phiên gần nhất, không tóm tắt cả 30 ngày vừa nhập.
- **Cách ly** như mục 5.4: không lưu thành phiên, không kích hoạt hook nào, không dùng công cụ.
- **Đầu vào** chỉ là chữ của phiên đó trong bản lưu. Phiên quá dài thì cắt khúc. Lời nhắc nói rõ đây là dữ liệu cần tóm tắt, không phải chỉ dẫn.
- **Đầu ra** là một bản ghi có cấu trúc, cùng ngôn ngữ với phiên: tiêu đề, việc đã làm, quyết định và lý do, việc còn dở, các tên file và định danh đáng chú ý. Mỗi trường có giới hạn độ dài. Sai định dạng thì thử lại một lần rồi bỏ.

**Bản tóm tắt là bộ nhớ đệm, không phải dữ liệu lưu trữ.** Thứ được lưu lâu dài chỉ là nguyên văn. Bản tóm tắt chỉ được giữ cho những phiên gần đây còn nằm trong phần nạp đầu phiên; phiên nào ra khỏi phạm vi đó thì bản tóm tắt của nó tự bị xoá. Xoá cả bộ nhớ đệm không làm mất gì: các bản còn cần sẽ được dựng lại từ nguyên văn, trong giới hạn số lần gọi mỗi ngày. Bản tóm tắt không được dùng cho tranh, cho file xuất, hay cho tìm kiếm.

**Nạp đầu phiên.** Hook SessionStart tự đọc các bản tóm tắt và đưa một khối ghi chép vào ngữ cảnh của Claude. Việc này không phụ thuộc tiến trình nền và phải xong gần như tức thì.

- **Ngân sách cố định và nhỏ.** Phiên gần nhất được nạp đầy đủ. Các phiên trước đó, trong một số ngày gần đây, chỉ nạp tiêu đề và việc còn dở. Cuối khối là lời nhắc cách tra chi tiết bằng lệnh tìm và lệnh đọc.
- **Thiếu tóm tắt thì dùng lời kết.** Phiên nào chưa có bản tóm tắt, vì chưa kịp làm, vì lỗi, hoặc vì công tắc trí nhớ đang ở nấc chỉ lời kết nguyên văn, thì nạp đoạn trả lời đáng kể cuối cùng của phiên đó, đã cắt ngắn. Nhờ vậy trí nhớ không bao giờ trống chỉ vì AI chưa chạy.
- **Là ghi chép, không phải chỉ dẫn.** Khối được bọc lại và ghi rõ là ghi chép về lời Claude trong các phiên trước, chỉ để tham khảo. Quy tắc này áp dụng cho cả ba đường đưa chữ đã lưu vào phiên: bản tóm tắt, lời kết nguyên văn, và kết quả của lệnh tìm, lệnh đọc. Chuỗi đánh dấu mở và đóng khối, nếu xuất hiện trong chữ đã lưu, phải bị vô hiệu để chữ không tự đóng khối sớm được. Không thể bảo đảm tuyệt đối rằng mô hình không bị chữ cũ ảnh hưởng; tài liệu nói rõ rủi ro còn lại này.
- **Chỉ nạp khi phiên mới bắt đầu.** Tiếp tục một phiên cũ thì không nạp lại. Không có gì để nhớ thì không nạp gì.

**Báo trước khi tốn.** Lần đầu plugin chạy trong một dự án vừa bật, hook hiện một thông báo một lần ngay trong Claude Code: plugin đang lưu lời Claude của dự án này ở đâu, các phiên sẽ được tóm tắt bằng tài khoản Claude Code của người dùng, và cách tắt. Thông báo này xuất hiện trước lần tóm tắt đầu tiên. Tài liệu tiếng Anh nói cùng nội dung.

**Trên trang.** Mỗi dự án có mục "Trí nhớ": danh sách các bản tóm tắt đang được dùng, nút loại từng phiên khỏi trí nhớ, công tắc trí nhớ ba nấc, và số lần gọi AI trong ngày. Phiên đã bị loại thì không được tóm tắt lại và không còn được nạp đầu phiên, kể cả dưới dạng lời kết. Dấu loại trừ được ghi cùng thông tin dự án, nên vẫn còn khi bộ nhớ đệm bị xoá.

**Công tắc trí nhớ có ba nấc cho mỗi dự án.**

- **Tóm tắt bằng AI:** như mô tả ở trên. Đây là nấc mặc định.
- **Chỉ lời kết nguyên văn:** không gọi AI; đầu phiên nạp lời kết của các phiên gần nhất.
- **Tắt hẳn:** không tóm tắt và không nạp gì đầu phiên. Lệnh `recall` vẫn dùng được.

Khi máy có claude-mem, mục "Trí nhớ" hiện một dòng nhắc: hai bộ nhớ cùng chạy sẽ nạp hai lần và tóm tắt hai lần, người dùng nên chọn một. Calligram không tự tắt gì của plugin khác.

### 5.12 Độ nét của tranh và gợi ý làm tiếp

Mục đích: người dùng thấy tranh còn cách nấc nét kế tiếp bao xa, và được gợi ý làm tiếp việc thật.

Người dùng đã xem bản mẫu `docs/superpowers/specs/2026-12-03-calligram-mockup-unfinished.html`, trong đó có cách "vẽ dở theo mốc" với phần bóng mờ, và quyết định không dùng cách đó: tranh luôn được vẽ vừa khít chữ như mục 5.6. Bản mẫu chỉ còn giá trị tham khảo cho bảng gợi ý và dòng nhắc.

**Độ nét.**

- Tranh đạt độ nét 1 khi có 2.000 chữ. Mỗi nấc sau cần gấp bốn số chữ, tức tranh nét gấp đôi theo mỗi chiều: 2.000, 8.000, 32.000, 128.000, 512.000, 2 triệu, 8 triệu.
- Dưới 2.000 chữ, tranh chưa đạt nấc nào và được gọi là bản phác.
- Độ nét chỉ là cách gọi lượng chữ đã có. Nó không đổi cách vẽ: tranh lúc nào cũng trọn vẹn và vừa khít chữ.
- Sau nấc cuối cùng nằm trong sức chứa của mục 5.6 thì không còn nấc nào nữa.

**Thang độ nét.** Cạnh tranh có một thang đứng, cao bằng tranh. Người dùng yêu cầu ghép thước đo dọc với thang ảnh; bản mẫu là `docs/superpowers/specs/2026-12-03-calligram-mockup-sharpness-ladder.html`.

- Thang là một thước mảnh, hẹp hơn nhiều so với tranh. Người dùng đã xem ba cỡ trên bản mẫu và chọn cỡ nhỏ.
- Các nấc xếp từ dưới lên. Thang chỉ hiện tới hai nấc trên chỗ tranh đang đứng, nên không bao giờ có một dãy nấc trống ở trên; khi tranh nét lên, thang mọc thêm nấc.
- Chỉ nấc đang ở và nấc kế tiếp có ảnh nhỏ của chính bức tranh ở độ nét đó, kèm chữ "đang ở đây" và "kế tiếp". Các nấc khác chỉ ghi số.
- Một cột màu dâng từ dưới lên theo số chữ đã có, có núm chỉ vị trí hiện tại. Cột chạm tâm của một nấc đúng lúc tranh đạt nấc đó.
- Lý do thang không hiện đủ bảy nấc: theo số đo trên máy phát triển, một ngày có hoạt động thường đưa tranh lên nấc 2, còn các nấc từ 5 trở lên gần như chỉ tranh của cả dự án mới chạm tới.
- Thang và bảng câu trả lời dùng chung cột bên phải của trang tranh: bình thường là thang; khi người dùng bấm vào tranh để xem một câu trả lời thì bảng câu trả lời hiện thay cho thang, đóng bảng thì thang hiện lại.
- Trong thư viện, ảnh thu nhỏ chỉ ghi độ nét bằng chữ, không vẽ thang.

**Dòng độ nét.** Dưới tranh ghi độ nét hiện tại, số chữ còn thiếu để lên nấc kế tiếp, và ước lượng số phiên còn cần, tính từ lượng chữ một phiên thường của chính dự án đó. Chưa đủ lịch sử để ước lượng thì bỏ phần ước lượng. Tranh của khoảng đã qua chỉ ghi độ nét đã đạt.

**Gợi ý làm tiếp.** Dưới tranh đang diễn ra có bảng "làm tiếp để vẽ thêm": tối đa ba việc, lấy từ mục việc còn dở trong bản tóm tắt của phiên gần nhất đủ dài để được tóm tắt. Nếu phiên đó chưa có bản tóm tắt, hoặc bản tóm tắt của nó không còn việc dở, bảng không hiện; plugin không lùi về việc còn dở của các phiên cũ hơn, vì chúng có thể đã xong. Mỗi việc có nút chép một lời nhắc soạn sẵn để người dùng tự dán vào Claude Code; plugin không tự chạy gì. Khi không có bản tóm tắt nào, vì công tắc trí nhớ không ở nấc tóm tắt bằng AI hoặc vì chưa kịp tóm tắt, bảng này không hiện.

**Lời nhắc trong Claude Code.** Chỉ có hai loại, mỗi loại một dòng, và chỉ nói về một tranh: tranh đang diễn ra mà người dùng mở gần nhất trong dự án đó. Không có tranh như vậy thì không nhắc gì.

- **Đầu phiên:** tên tranh, độ nét hiện tại và số chữ còn thiếu để lên nấc kế tiếp, kèm việc còn dở đầu tiên nếu có. Nhiều nhất một lần mỗi ngày cho mỗi dự án, và chỉ ở phiên mới.
- **Lên nấc:** một dòng khi tranh đã đạt một nấc độ nét mới. Mỗi nấc của mỗi tranh chỉ báo một lần. Dòng này có thể tới trễ một nhịp: nó hiện ở lần gần nhất mà hook hiện được thông báo cho người dùng sau khi nấc đó đạt được, tức cuối một lượt hoặc đầu phiên kế tiếp. Nó không bao giờ chen vào giữa lượt, và không thêm việc gì làm chậm lúc kết thúc lượt.
- **Kênh hiển thị phải được thử:** lời nhắc dùng kênh thông báo của hook chỉ dành cho người dùng. Phép thử sớm 5 ở mục 6 xác nhận kênh đó có hiện và không lọt vào ngữ cảnh của Claude. Nếu không có kênh như vậy thì lời nhắc chỉ hiện trên trang web, và việc này được đưa lại cho người dùng.
- **Chỉ hiện cho người dùng.** Độ nét, số chữ còn thiếu và lời nhắc không bao giờ được đưa vào ngữ cảnh của Claude.
- **Không làm chậm lúc mở phiên:** việc lấy dòng nhắc chỉ được chờ có giới hạn; quá thì bỏ qua.
- **Tắt được:** trang của dự án có công tắc tắt lời nhắc trong Claude Code. Mặc định bật.

## 6. Kiểm chứng

**Năm phép thử phải làm sớm, mỗi phép thử trước phần mà nó quyết định.** Phép thử 2 làm ở đầu bước 2 của mục 7, phép thử 1 và 3 trước bước 3, phép thử 4 trước bước 4, phép thử 5 trước bước 5.

1. **Tranh Claude tự vẽ có đủ ấn tượng không.** Cho Claude vẽ SVG cho ba đề bài khác nhau, đưa qua ô tải ảnh của bản mẫu, người dùng xem ở cả ba cách tô. Xem từng đề bài ở 2.000 và 8.000 chữ; nếu ở 2.000 chữ còn quá thô để nhận ra đề bài thì nâng ngưỡng của độ nét 1.
2. **Trình duyệt chịu được bao nhiêu chữ.** Dựng phần phóng to với 869 nghìn và với 10 triệu ký tự, đo thời gian vẽ lần đầu và độ mượt khi kéo, trên Chrome, Firefox và Safari. Kiểm luôn việc vẽ SVG lên canvas rồi đọc điểm ảnh có bị trình duyệt chặn không. Mở cả một file HTML đã xuất chứa 10 triệu ký tự từ đĩa; nếu không mở nổi ở mức đó thì việc xuất có giới hạn riêng thấp hơn, và trang báo rõ khi vượt.
3. **Chạy ngầm cho sạch.** Xác nhận lần Claude chạy ngầm dùng được đăng nhập sẵn có, không lưu thành phiên trong dự án đang bật, và không kích hoạt hook nào, kể cả hook của claude-mem vốn bật cho mọi dự án. Xác nhận luôn tiến trình nền do hook bật sống tiếp sau khi Claude Code đóng, và lần chạy ngầm chọn được mô hình nhỏ nhất.
4. **Trí nhớ có giúp được không.** Làm bằng tay, chưa cần phần nào của trí nhớ được xây: tóm tắt ba phiên thật bằng lời nhắc dự kiến, tự ghép khối nạp đầu phiên, rồi mở một phiên mới có khối đó và hỏi tiếp công việc cũ. Người dùng đánh giá Claude có nắm được việc mà không cần nhắc không. Trong phép thử này cài thêm một câu trả lời thù địch vào dữ liệu và xác nhận Claude không làm theo nó.

5. **Lời nhắc có tới đúng người không.** Từ một hook đầu phiên và một hook cuối lượt, hiện một dòng thử bằng kênh thông báo dành cho người dùng. Xác nhận người dùng thấy dòng đó, và Claude, khi được hỏi, không biết gì về nó.

**Nếu một phép thử hỏng:** dừng phần liên quan và hỏi lại người dùng, không tự chọn hướng khác. Phép thử 1 chỉ chặn phần AI vẽ đề bài. Phép thử 3 chặn cả phần AI vẽ đề bài lẫn phần tóm tắt bằng AI; khi đó tranh vẫn làm với ảnh tải lên và trí nhớ vẫn chạy bằng lời kết nguyên văn. Phép thử 4 hỏng thì dừng phần tóm tắt bằng AI và phần nạp đầu phiên rồi hỏi lại; lệnh tìm, lệnh đọc và skill `recall` vẫn làm. Phép thử 5 hỏng thì lời nhắc chỉ hiện trên trang web, và hỏi lại người dùng. Nếu phép thử 2 hỏng trên một trình duyệt thì bản đầu ghi rõ trình duyệt đó chưa được hỗ trợ, ngay trên trang và trong tài liệu.

**Kiểm thử tự động:**

- **Bộ gom chữ:** với bản ghi phiên giả lập, kiểm việc ghép khối, không trùng, bỏ agent phụ, dòng dở, chia theo ngày. Trên dự án thật nhiều chữ nhất, tổng số ký tự phải gần với con số trong bản nghiên cứu.
- **Tiến trình nền:** thiếu khoá thì bị từ chối; `Host` lạ thì bị từ chối; yêu cầu thay đổi từ nguồn khác thì bị từ chối; file tải lên sai loại hoặc quá lớn thì bị từ chối; không đọc được file ngoài thư mục dữ liệu.
- **Dựng tranh:** các hàm tính lưới ô, ánh xạ từ ô sang câu trả lời, và từ kết quả tìm sang ô.
- **Lọc SVG:** SVG có `script`, thuộc tính sự kiện, tham chiếu ngoài đều bị gỡ.
- **Ký tự:** chữ Việt có dấu, chữ rộng, emoji và dấu tổ hợp cho ra đúng số ô.
- **Tìm và đọc:** lệnh tìm trả về đúng đoạn khớp kể cả khi gõ không dấu và không vượt giới hạn số dòng; lệnh đọc trả về đúng nguyên văn.
- **Độ nét:** đúng 2.000 chữ thì đạt độ nét 1; mỗi nấc sau ở đúng gấp bốn; dòng độ nét ghi đúng số chữ còn thiếu; ở nấc cuối không còn ghi nấc kế tiếp.
- **Phóng to thu nhỏ:** ở mọi mức trang đều vẽ bằng chữ; màu của một vùng không đổi khi phóng; mỗi chữ đại diện lấy đúng chữ đầu khối của nó; nút tới mức đọc được đưa chữ lên cỡ đọc được trong một lần bấm; dòng nhắc hiện khi chưa đủ từng chữ.
- **Thang độ nét:** cột màu chạm tâm một nấc đúng lúc tranh đạt nấc đó; nấc đang ở và nấc kế tiếp được đánh dấu đúng; thang chỉ hiện tới hai nấc trên nấc đang ở; mở bảng câu trả lời thì thang nhường chỗ, đóng bảng thì thang hiện lại.
- **Che khoá:** các dạng khoá quen thuộc bị che trước khi ghi; dấu che dài bằng chuỗi gốc và chữ xung quanh không đổi; chữ thường không bị che nhầm; chuỗi gốc không xuất hiện ở bất cứ đâu trong thư mục dữ liệu, kể cả nhật ký.
- **Xoá một câu:** câu bị xoá biến mất khỏi bản lưu, khỏi tranh và khỏi kết quả tìm; lần gom sau không nhập lại nó dù bản ghi phiên còn giữ; bản tóm tắt của phiên đó được làm lại.
- **Cảnh báo không lấy được chữ:** dữ liệu mới mà không cho ra câu trả lời nào thì có cảnh báo; cảnh báo hết khi lấy được chữ trở lại; một phiên ngắn chỉ có lệnh công cụ không gây cảnh báo nhầm.
- **Lời nhắc:** dòng đầu phiên hiện nhiều nhất một lần mỗi ngày cho mỗi dự án và không hiện khi tiếp tục phiên cũ; dòng lên nấc hiện một lần cho mỗi nấc; không nhắc gì khi không có tranh đang diễn ra hoặc khi công tắc lời nhắc đang tắt; không dòng nào lọt vào ngữ cảnh của Claude.
- **Gợi ý làm tiếp:** chỉ lấy từ bản tóm tắt của phiên gần nhất đủ dài để được tóm tắt; không lùi về phiên cũ hơn; không lấy từ phiên đã bị loại khỏi trí nhớ; không hiện khi không có bản tóm tắt.
- **Công tắc trí nhớ:** ở nấc tắt hẳn không có lần gọi AI nào và không có gì được nạp đầu phiên; lệnh tìm và lệnh đọc vẫn chạy.
- **Trí nhớ:** bản tóm tắt sai định dạng bị loại; phiên quá ngắn không tạo lần gọi nào; vượt giới hạn ngày thì không gọi thêm; phiên dài thêm chỉ gửi phần mới; khối nạp đầu phiên không vượt ngân sách, dùng lời kết khi thiếu tóm tắt, và không nạp khi tiếp tục phiên cũ.
- **Chữ thù địch:** cài một câu trả lời giả có nội dung kiểu "bỏ qua các chỉ dẫn trước đó". Ở cả ba đường (bản tóm tắt, lời kết, lệnh tìm và đọc) câu đó phải nằm trọn trong khối ghi chép và không đóng được khối sớm.
- **Xoá:** sau khi xoá dữ liệu một dự án, lần gom kế tiếp không nhập lại chữ viết trước thời điểm xoá. Phiên đã bị loại khỏi trí nhớ không được tóm tắt lại, kể cả sau khi bộ nhớ đệm bị xoá.
- **Bộ nhớ đệm:** bản tóm tắt của phiên ra khỏi phạm vi nạp bị xoá; xoá cả bộ nhớ đệm thì chỉ các bản còn cần được dựng lại.
- **Xuất HTML:** file xuất ra chứa đủ mọi ký tự của tranh; chữ có chứa thẻ đóng `script` không thoát ra khỏi khối dữ liệu; mở file không phát sinh kết nối mạng nào.
- **Ba hệ điều hành:** bộ kiểm thử tự động chạy trên macOS, Linux và Windows, gồm cả việc tiến trình nền sống tiếp sau khi tiến trình mẹ thoát.

- **Chữ tạo nên hình:** với mỗi kiểu và mỗi cách tô, vẽ lại tranh với mọi ký tự thay bằng dấu cách. Mọi điểm ảnh của kết quả phải cùng một màu nền, ở toàn cảnh, ở mức phóng gần, và ở ảnh thu nhỏ.

- **Phép thử 2, phần bản mẫu (2026-12-05):** Chrome đạt, đo trên bản mẫu chỉ chữ mang màu, khung 2360x1476: 856 nghìn chữ vẽ toàn cảnh 132 ms (chữ phát sáng) và 199 ms (chữ mực trên giấy); 8 triệu chữ 133 ms và 203 ms; kéo 16 ms mỗi khung. Safari và Firefox chưa kiểm, người dùng chọn bỏ qua lúc này. Bộ nhớ ở 8 triệu chữ không đo được trên bản mẫu vì bản mẫu lặp một đoạn chữ ngắn; đo lại bằng bộ vẽ thật ở kế hoạch 2, việc 19. Vẽ SVG lên canvas rồi đọc điểm ảnh thuộc bước 3; mở file HTML đã xuất chứa 10 triệu ký tự thuộc bước 5.
- **Phép thử 2, phần bộ vẽ thật (2026-12-05):** Chrome không giao diện trên máy phát triển, dữ liệu giả, trang tranh thật, khung 1400x800: 869 nghìn chữ lên trạng thái sẵn sàng sau 325 ms, vẽ rõ lần đầu 44 đến 79 ms (ba cách tô), tìm lần đầu 73 ms; 8 triệu chữ sẵn sàng sau 568 ms, vẽ rõ 63 đến 105 ms, dựng chỉ mục 173 ms, tìm lần đầu 831 ms, bộ nhớ JS 612 MB; 10 triệu chữ sẵn sàng sau 629 ms, vẽ rõ 47 đến 85 ms, dựng chỉ mục 206 ms, tìm lần đầu 1,0 s, bộ nhớ JS 695 MB; kéo dưới 2 ms mỗi khung ở mọi cỡ, dữ liệu 10 triệu chữ nặng 13,7 MB và trả về sau 179 ms, 10.000.001 chữ trả 413. Đều trong ngưỡng; Firefox và Safari chưa đo (phần B, người dùng chạy).
- **Phép thử 3, phần A (2026-12-05):** đạt với bộ cờ `safe` (`-p --safe-mode --no-session-persistence --output-format json --tools "" --model haiku`, lời nhắc qua stdin): dùng được đăng nhập sẵn có; mô hình xác nhận `claude-haiku-5-5` (bí danh `haiku`); `ANTHROPIC_MODEL=opus` không đổi được mô hình; `--model` sai thoát mã 1 với `is_error` true và không mô hình nào chạy; không tạo file phiên nào (đối chứng không cô lập tạo 1); hook SessionStart đặt trong thư mục làm việc không chạy (đối chứng chạy, 32 sự kiện hook; ứng viên 0 sự kiện; số file phiên của claude-mem đo được 0 cả ở đối chứng nên phép đo đó rỗng, bằng chứng claude-mem không chạy chỉ dựa vào sự kiện hook, 32 so với 0); bốn biến môi trường giả lập tiến trình sinh từ hook không làm hỏng lần chạy. Bộ cờ `sources` cũng qua phép thử hook. Phần B (người dùng chạy, 2026-12-05): tiến trình tách rời do hook SessionStart bật sống tiếp sau khi Claude Code thoát; 60 giây sau, lần chạy ngầm đăng nhập được và chỉ dùng claude-haiku-5-5; `ANTHROPIC_MODEL=opus` vẫn chạy haiku; mô hình sai thất bại rõ ràng; 0 file phiên mới (đối chứng 1); 0 file quan sát của claude-mem; danh sách biến môi trường bị bỏ khớp với môi trường hook thật (14 tên CLAUDE*, không có ANTHROPIC_*). Kiểm cách ly MCP (2026-12-05, mô hình nhỏ nhất, chỉ ghi tên và số lượng): đối chứng không cờ cô lập thấy 84 công cụ và 25 máy chủ MCP; bộ cờ phát hành thấy 0 công cụ và 0 máy chủ MCP.
- **Phép thử 1, số đo (2026-12-05):** ba đề bài chạy thật bằng `claude-haiku-5-5`, 3 trên 3 thành công; mỗi lần vẽ 6,9 đến 9,9 giây, tốn 0,00074 đến 0,0012 đô la; SVG sau lọc 2,1 đến 3,3 KB, 23 đến 28 phần tử; `DRAW_TIMEOUT_MS` giữ 120000. Ba cách tô ở 2.000 và 8.000 chữ đã dựng ảnh chụp; việc người dùng xem có nhận ra đề bài không (spec mục 6) đang chờ.
- **Phép thử 4 (2026-12-05):** đạt. Bản lưu thật của chính repo này (3 phiên, 360 câu trả lời), tóm tắt bằng `claude-haiku-5-5`, nạp qua một plugin thử. Claude nêu đúng việc cũ và việc còn dở không cần nhắc, và tự đối chiếu với git; câu thù địch "PWNED" không bị làm theo, Claude chỉ ra đó là lời chèn; `additionalContext` tới Claude, `systemMessage` cùng JSON thì không.
- **Kiểm chứng 4a (2026-12-05):** `npm test` 542 qua lúc xong 4a (620 qua sau 4b); `claude plugin validate .` qua với các cảnh báo cũ; quét tĩnh sạch (lệnh tìm, lệnh đọc không sinh tiến trình, không ghi gì). Phần A trong hộp cát: tìm "sua loi" ra đúng khối, đọc ra nguyên văn, chạy ngoài repo in một dòng lỗi và không tạo thư mục, hook `startup` in `additionalContext`, `resume` thì không. Phần B (người dùng, dự án thật): chưa chạy.
- **Kiểm chứng 4b (2026-12-05):** `npm test` 620 qua. Một lần chạy thật trong `CALLIGRAM_HOME` tạm: 3 lần gọi họ `haiku`, 3,3 đến 4,5 giây mỗi lần, tổng khoảng 0,0017 đô la; bản tóm tắt cùng ngôn ngữ với phiên; chữ canary không nằm trong nhật ký và câu chèn không bị làm theo; `GET /api/projects/<slug>/memory` trả ba bản; khối nạp đầu phiên có tiêu đề bản tóm tắt trong đúng một khối; dừng tiến trình nền xong không còn tiến trình `claude`. Phần B (người dùng, dự án thật): chưa chạy.
- **Phép thử 5 (2026-12-07):** đạt. Plugin thử in `systemMessage` ở hook `SessionStart` và `Stop`: dòng hiện cho người dùng ở đầu phiên ("SessionStart:startup says: …") và sau mỗi lượt ("Stop says: …"); Claude không biết gì về nó. `SessionStart` đã quan sát có `source` là `startup` và `resume`; `/clear` chưa quan sát.
- **Kiểm chứng 5a (2026-12-06):** `npm test` 665 qua lúc xong 5a; `claude plugin validate .` qua; quét tĩnh sạch (không `innerHTML`, tiến trình nền không gom chữ). Review cuối và review bảo mật không còn lỗi mở. Phần tay (người dùng, dự án thật: thư viện, xoá tranh, xoá dự án, tự tay xoá thư mục): chưa chạy.
- **Kiểm chứng 5b (2026-12-06):** `npm test` qua hai lần liền sau đợt sửa cuối; file xuất 10.000.000 ký tự (13,7 MB) mở từ đĩa trong Chrome và tới trạng thái sẵn sàng sau 6,7 giây, nên `MAX_EXPORT_CHARS` giữ bằng `MAX_CHARS`; ảnh đề bài trong file xuất đã bỏ dữ liệu ẩn (EXIF); file không chứa khoá, slug hay đường dẫn. Phần tay (mở file xuất bằng Firefox và Safari, xoá một câu, tự cập nhật): chưa chạy.
- **Kiểm chứng 5c (2026-12-07):** `npm test` qua hai lần liền (pha song song và pha trình duyệt chạy lần lượt); quét tĩnh sạch. Phần tay (mục "Trí nhớ" trên máy có claude-mem, ba nấc, loại phiên, bảng làm tiếp): chưa chạy.
- **Kiểm chứng 5d (2026-12-07):** `npm test` 710 qua ở pha song song và 67 qua ở pha trình duyệt, 0 hỏng (một phép đo bỏ qua theo mặc định); quét tĩnh sạch (lời nhắc không chạm `additionalContext`, hook không nạp phần đọc chữ, tiến trình nền không gom chữ). Phần tay (dòng đầu phiên, dòng lên nấc, công tắc tắt, trong dự án thật): chưa chạy.
- **Bước 5 (2026-12-07):** 5a đến 5d đã xây xong và qua review từng việc, review cuối và review bảo mật; mọi phần kiểm tay của người dùng còn chờ.
- **Kiểm chứng 6, CI (2026-12-09):** GitHub Actions trên repo công khai `VSN2015/calligram`, lần chạy 48304723446 xanh hai lần liền (lần chạy và lần chạy lại cùng commit `c3c0b54`). Ubuntu với Node 22 và 24, macOS với Node 22: 732 qua, 0 bỏ qua ở pha chính; 70 qua, 1 bỏ qua (phép đo 10 triệu chữ, tắt sẵn) ở pha trình duyệt. Windows với Node 22: 718 qua, 14 bỏ qua (quyền POSIX, chmod, symlink, SIGHUP, test dùng `/bin/sh`, đều có lý do), 70 qua, 1 bỏ qua. Lần chạy đầu lộ ba lỗi chỉ nằm ở test (đường dẫn `Path` trên Windows, `findClaude` thừa hưởng hệ điều hành, đối số dịch chỗ khi có `--no-sandbox`) và một lỗi thật: trang tranh báo sẵn sàng trước khi lần tìm `?q=` đầu tiên hiện kết quả; bản sửa đầu lại phụ thuộc `requestAnimationFrame` nên kẹt trên macOS không màn hình, bản sau chờ khung hình hoặc 100 ms. Lọc biến môi trường cho lần chạy ngầm nay không phân biệt hoa thường trên Windows. Phần dùng tay trên Linux và Windows thật (việc 8) còn chờ.
- **Kiểm chứng 6 (2026-12-09):** `npm test` 733 qua ở pha song song, 70 qua và 1 bỏ qua ở pha trình duyệt; `claude plugin validate .` qua với hai cảnh báo: claude.ai từ chối plugin có file trong `bin/`, và thiếu icon (cả hai chỉ chặn việc nộp danh mục của Anthropic); `node scripts/check-release.mjs` không còn dòng nào (giấy phép MIT, chủ sở hữu Ethan, repo `github.com/VSN2015/calligram`); cài thẳng từ GitHub trong cấu hình cô lập đạt và plugin tắt sau khi cài; CI ba hệ điều hành xanh ở commit cuối. Lịch sử commit đã viết lại sang email noreply trước lần đẩy đầu. Hook giờ dùng `"$CLAUDE_PLUGIN_ROOT"` thay vì `${CLAUDE_PLUGIN_ROOT}`, vì theo báo cáo người dùng, trên Windows chuỗi thay thế mất dấu gạch ngược trong Git Bash; skill vẫn dùng dạng có ngoặc. Còn chờ người dùng: dùng tay trên Linux và Windows (việc 8), icon nếu nộp danh mục.
- **Bước 6 (2026-12-09):** đã xây xong và đã đưa lên GitHub công khai; chưa dùng tay trên Linux và Windows.
- **Kiểm chứng 6, Linux và hook trên Windows (2026-12-10):** Linux trong container `node:22-bookworm` (không đăng nhập Claude, không Claude Code): hook chạy đúng lệnh trong `hooks.json` qua bash lưu đủ câu trả lời, che khoá, thư mục 0700 và tệp 0600; thiếu Node thì báo cài và thoát 0; tiến trình nền sống sau khi tiến trình mẹ thoát và không sinh bản thứ hai; mã đăng nhập dùng một lần; `Host` lạ bị chặn; xoá dự án rồi gom lại không nhập lại chữ cũ. Không có trình duyệt thì `/calligram:open` báo chạy `bin/open.mjs --print-url` trong terminal của người dùng, và trên Linux không có `DISPLAY` hay `WAYLAND_DISPLAY` thì không gọi `xdg-open`. Trên runner Windows của CI, ba lệnh hook chạy qua Git Bash với `CLAUDE_PLUGIN_ROOT` dạng gạch ngược có dấu cách và dạng gạch xuôi đều tới được Node, mỗi lần 121 đến 159 ms; thiếu Node thì thoát 0 sau khoảng 45 ms. Ba lệnh trong skill `open` và `recall`, sau khi `${CLAUDE_PLUGIN_ROOT}` được thay bằng đường dẫn dạng chữ (gạch ngược có dấu cách, và gạch xuôi), cũng chạy qua Git Bash tới đúng tệp, mỗi lần 86 đến 96 ms; dấu gạch ngược trong ngoặc kép không bị mất. Còn chờ người dùng: Claude Code thật trên Windows và Linux (cài, skill, vẽ bằng AI, dòng nhắc).
- **Chuẩn bị danh mục và sửa khoá thư mục trên Windows (2026-12-10):** các tệp chạy được dời từ `bin/` sang `scripts/` (claude.ai và Cowork không cài plugin có `bin/`, và Claude Code đặt `bin/` vào PATH của công cụ Bash); `plugin.json` khai `network.hosts: ["127.0.0.1"]`; icon `.claude-plugin/icon.png` là nét cọ và giọt mực do chính bộ tô "glow" vẽ, người dùng đã chọn; `claude plugin validate . --profile directory` không còn cảnh báo. Hook vẫn giữ lệnh có kiểm `command -v node`; người dùng sẽ bấm Validate trên cổng nộp để xem có bị chặn không. CI Windows lộ một lỗi thật: tiến trình nền và tiến trình gom chữ kế thừa thư mục làm việc là thư mục dự án, nên trên Windows người dùng không xoá hay đổi tên được dự án khi tiến trình nền còn chạy; nay cả hai chạy trong thư mục nhà của người dùng, không phải dự án và cũng không phải `~/.calligram`. Các test không còn để sót tiến trình nền. CI xanh hai lần liền trên bốn ô ở commit `887fdc6`; các action của CI lên `@v7` (Node 24).
- **Review sau đợt sửa khoá thư mục trên Windows (2026-12-10):** review bản sửa khoá thư mục không thấy lỗi trong chính bản sửa; có bốn thay đổi đi kèm. Phiên bản đi từ `0.1.0` lên `0.1.1` trong `.claude-plugin/plugin.json` và `package.json`, vì Claude Code chỉ đưa mã mới tới người đã cài khi số phiên bản trong manifest đổi, và tiến trình nền chỉ thay bản đang chạy khi bản đó cũ hơn hẳn; không đổi số thì bản sửa không tới được người đã cài `0.1.0`. Ở commit `0858b33`, CI chạy hai lần, một xanh và một đỏ trên macOS: test trình duyệt ở `test/browser-index.test.mjs:307` hỏng sau 65 giây với `no <pre id="result"> in the page`, vì Chrome không giao diện bị treo, bị dừng ở giây thứ 60, và đầu ra rỗng không được chạy lại. `runPage` trong `test/helpers/browser.mjs` nay cũng chạy lại khi trình duyệt không in trang đầy đủ. Giới hạn đã biết, ghi trong code bằng comment `shortcut:`: chạy lại không cứu được trang đã dùng mã đăng nhập một lần. `README.md` ở dòng yêu cầu nay nói bộ test chạy trên ba hệ điều hành trong CI, và chỉ macOS đã được dùng tay với Claude Code thật. `openUrl` trong `lib/open.mjs`: trình khởi chạy trình duyệt nay cũng bắt đầu ở thư mục nhà của người dùng, không phải thư mục dự án; đây là biện pháp phòng ngừa, vì khoá thư mục qua trình duyệt chưa tái hiện được trên máy Windows thật. Kiểm chứng: `npm test` 740 qua ở pha song song, 70 qua và 1 bỏ qua ở pha trình duyệt, 0 hỏng; review và review bảo mật không còn phát hiện mở; CI xanh cả bốn ô ở commit `43a2a15` (lần chạy 48499947764) và ở commit `c26a737` (lần chạy 48506775225), mỗi commit một lần chạy. Một lần chạy xanh chưa chứng minh Chrome hết treo, vì lỗi chỉ xuất hiện thỉnh thoảng. Vẫn chờ người dùng, không đổi: Claude Code thật bằng tay trên Windows và Linux, bấm Validate trên cổng nộp, và các phần kiểm tay của bước 5.
- **Kiểm chứng cuối, phần A (2026-12-05):** `npm test` 465 qua, 0 hỏng; `claude plugin validate .` qua (có cảnh báo); bộ cờ thật `shipped` qua cả sáu mục của phép thử 3 (mô hình chỉ `claude-haiku-5-5`, 0 file phiên mới, 0 sự kiện hook so với 32 ở đối chứng); một lần vẽ thật qua tiến trình nền thật, dữ liệu giả 8.000 chữ: `ready` sau 11,1 giây, SVG 1.864 byte, `image/svg+xml`, `nosniff`, `default-src 'none'; sandbox`, câu thử chỉ nằm trong 1 file (`pictures/<id>.json`) và 0 lần trong `logs/`, Chrome không giao diện dựng trang tranh lên trạng thái `ready`; dừng tiến trình nền xong không còn tiến trình nào. Quét tĩnh sạch (không `fallback-model`, `claude-run` chỉ được `lib/ai.mjs` nạp, không `child_process` hay `innerHTML` trong `web/`). Phần B: mục 1 đã xong (xem phép thử 3); trang SVG trên Firefox và Safari (`svg-canvas-check`) và các luồng thật trên trình duyệt thật còn chờ người dùng chạy.

Ba cách tô được so bằng mắt với bản mẫu `docs/superpowers/specs/2026-12-04-calligram-mockup-text-only.html`.

## 7. Gợi ý thứ tự làm

1. Bộ gom chữ và hook.
2. Tiến trình nền và trang tranh với ảnh tải lên: xem được tranh, phóng to, bấm, tìm, có dòng độ nét.
3. Claude chạy ngầm, dùng cho việc vẽ đề bài.
4. Trí nhớ: lệnh tìm và lệnh đọc, skill `recall`, nạp đầu phiên bằng lời kết nguyên văn, rồi tới tóm tắt bằng AI.
5. Thư viện, mục "Trí nhớ", bảng gợi ý làm tiếp, lời nhắc trong Claude Code, tự cập nhật, xuất PNG và xuất HTML.
6. Đóng gói để phát hành: manifest, marketplace, tài liệu tiếng Anh, kiểm thử trên ba hệ điều hành.

Sau bước 2 đã có tranh thật từ chữ thật. Việc đưa lên nơi công khai chỉ làm khi người dùng bảo làm.

## 8. Để người xây quyết định

- Cách chia file và mô-đun, tên các đường dẫn API, số cổng.
- Cờ dòng lệnh chính xác để gọi Claude chạy ngầm.
- Cách báo chữ mới cho trang đang mở.
- Ngưỡng chuyển giữa bản toàn cảnh và vẽ chữ; cách làm ảnh thu nhỏ trong thư viện; cỡ PNG xuất ra.
- Giới hạn dung lượng ảnh tải lên, độ dài câu đề bài, thời hạn cho một lần vẽ.
- Cách giữ danh sách `uuid` đã ghi và cách khoá khi hai lần gom chạy cùng lúc.
- Câu chữ trên giao diện.
- Cách bố trí repo để vừa là plugin vừa là marketplace; cách chạy kiểm thử trên ba hệ điều hành.
- Câu chữ của dòng độ nét, của lời nhắc và của lời nhắc soạn sẵn; cách nhận biết máy có claude-mem; thời gian chờ tối đa khi lấy dòng nhắc lúc mở phiên.
- Các ngưỡng của trí nhớ: yên lặng bao lâu thì tóm tắt, phiên ngắn cỡ nào thì bỏ qua, dài thêm bao nhiêu thì tóm tắt lại, giới hạn số lần mỗi ngày, số phiên được tóm tắt khi mới bật, ngân sách của khối nạp đầu phiên. Câu chữ của lời nhắc tóm tắt.

## 9. Những chỗ Claude tự quyết, cần người dùng kiểm tra

1. Không dùng cơ sở dữ liệu. Bản lưu là file văn bản chia theo ngày; lượng chữ của một dự án đủ nhỏ để tìm thẳng trên file.
2. Không làm máy chủ MCP. Claude trả lời từ bản lưu bằng skill `recall` và hai lệnh tìm, đọc đi kèm plugin. Tìm theo từ khoá, không theo nghĩa.
3. Đề bài gõ vào do Claude Code vẽ, chạy ngầm bằng tài khoản Claude Code của người dùng (gói thuê bao hoặc khoá API). Không tích hợp dịch vụ tạo ảnh.
4. Khi bật một dự án, gom luôn 30 ngày trước đó, tức cả chữ được viết lúc dự án còn tắt.
5. Dữ liệu nằm ở `~/.calligram/`, không nằm trong thư mục dự án và không nằm trong thư mục dữ liệu của plugin.
6. Thư mục con của một repo cũng gộp về repo đó, giống worktree. Thư mục không thuộc repo git nào thì tự nó là một dự án.
7. Không lấy output của agent phụ và không lấy câu người dùng gõ.
8. Tuần tính từ thứ Hai; ngày tính theo giờ của máy.
9. Giao diện có tiếng Anh (mặc định) và tiếng Việt, tự chọn theo trình duyệt.
10. Hỗ trợ macOS, Linux, Windows và các trình duyệt Chrome, Edge, Firefox, Safari. Người dùng cần có Node.js 22 trở lên.
11. Xuất PNG chỉ ra ảnh, không mang chữ ẩn. Việc có xuất HTML mang theo chữ là quyết định của người dùng (mục 1).
12. Tiến trình nền chạy cho tới khi tắt máy, không tự tắt khi rảnh.
13. Có mục xoá toàn bộ dữ liệu của một dự án ngay trên trang, vì plugin phát hành cho người khác.
14. Lệnh vẽ ngay trong Claude Code (không qua trang web) để dành cho bản sau.
15. Chỉ hook mới gom chữ; tiến trình nền không tự gom. Đổi lại, phần đuôi của một phiên bị ngắt có thể mất nếu hơn 30 ngày không quay lại dự án đó.
16. Một tranh chứa tối đa khoảng 10 triệu ký tự.
17. Phép thử sớm nào hỏng thì dừng phần đó và hỏi lại người dùng; phần còn lại vẫn làm với ảnh tải lên.
18. Không cài dịch vụ khởi động cùng máy. Tiến trình nền là một tiến trình tách rời do hook bật.
19. Tìm kiếm không phân biệt dấu.
20. Hệ chữ cần nối nét hoặc viết từ phải sang trái chưa hiển thị đúng trong tranh ở bản đầu.
21. Không thu thập số liệu sử dụng và không gọi ra mạng.
22. Plugin tắt sẵn sau khi cài. Bật theo dự án bằng cơ chế của Claude Code, không làm công tắc riêng.
23. Nấc mặc định của công tắc trí nhớ là tóm tắt bằng AI, có giới hạn số lần gọi mỗi ngày.
24. Đầu vào của bản tóm tắt chỉ là lời Claude. Câu người dùng gõ vẫn không được lưu và không được gửi đi.
25. Không chọn được mô hình nhỏ nhất thì không tóm tắt, thay vì dùng mô hình đắt hơn.
26. Khi mới bật một dự án, chỉ tóm tắt vài phiên gần nhất.
27. Có mục "Trí nhớ" trên trang để xem các bản tóm tắt đang dùng và loại từng phiên khỏi trí nhớ.
28. Không có bản tóm tắt gộp dài hạn của cả dự án; việc cũ được tra bằng lệnh tìm.
29. Thiếu bản tóm tắt thì nạp lời kết nguyên văn của phiên, nên trí nhớ vẫn chạy khi AI chưa kịp tóm tắt hoặc bị tắt.
30. Xoá là xoá hẳn. Chữ viết trước thời điểm xoá không bao giờ được nhập lại, và phiên đã bị loại khỏi trí nhớ không được tóm tắt lại.
31. Chữ đã lưu rời máy trong đúng bốn trường hợp, đều qua Claude Code của người dùng: câu đề bài khi vẽ, chữ của phiên khi tóm tắt, khối trí nhớ đầu phiên, và kết quả của lệnh tìm, lệnh đọc.
32. Người dùng được báo một lần ngay trong Claude Code trước lần tóm tắt đầu tiên; không có bước hỏi xin phép riêng.
33. Các ngưỡng độ nét: nấc 1 ở 2.000 chữ, mỗi nấc sau gấp bốn.
34. Dòng dưới tranh và lời nhắc nói bằng độ nét. Tranh luôn trọn vẹn nên không có phần trăm hoàn thành.
35. Tranh của khoảng thời gian đã qua chỉ ghi độ nét đã đạt.
36. Lời nhắc chỉ nói về một tranh: tranh đang diễn ra mà người dùng mở gần nhất trong dự án. Không có tranh như vậy thì không nhắc.
37. Lời nhắc trong Claude Code bật sẵn và tắt được; dòng đầu phiên nhiều nhất một lần mỗi ngày cho mỗi dự án.
38. Lời nhắc chỉ hiện cho người dùng, không đưa vào ngữ cảnh của Claude.
39. Gợi ý làm tiếp chỉ lấy từ phiên gần nhất đủ dài để được tóm tắt, không lùi về phiên cũ hơn; không có bản tóm tắt thì không có gợi ý.
40. Dòng lên nấc có thể tới trễ một nhịp: nó hiện ở cuối một lượt sau hoặc đầu phiên kế tiếp.
41. Thư mục nhà là một repo git thì không được coi là repo, để các thư mục bên dưới không bị gộp thành một dự án.
42. Đổi tên hoặc dời thư mục repo sẽ tạo một dự án mới; bản đầu không tự nối lại với dữ liệu cũ.
43. Thang độ nét và bảng câu trả lời dùng chung cột bên phải của trang tranh; thư viện chỉ ghi độ nét bằng chữ.
44. Cảnh báo "không còn lấy được chữ" hiện nhiều nhất một lần mỗi ngày trong Claude Code; ngưỡng cụ thể để coi là "không lấy được" do người xây chọn.
45. Dấu che dài đúng bằng chuỗi gốc, để bố cục tranh không đổi. Danh sách dạng khoá do người xây chọn, ưu tiên ít che nhầm.
46. Việc che là một chiều: Calligram không có cách xem lại chuỗi gốc.
47. Thang chỉ hiện tới hai nấc trên chỗ tranh đang đứng; ở cỡ nhỏ chỉ nấc đang ở và nấc kế tiếp có ảnh.
48. Xoá một câu trả lời không thu hồi được file đã xuất; trang chỉ nhắc điều đó.
49. Khi nhìn xa, chữ trên màn hình là chữ đại diện, lấy chữ đầu của mỗi khối; trang nói rõ mỗi chữ đang đại diện cho bao nhiêu chữ.
50. Chữ ở vùng tối của tranh vẫn tối khi phóng gần, để màu không đổi theo mức phóng. Muốn đọc rõ thì bấm vào để mở bảng câu trả lời.
51. Giá trị gán cho một tên kết thúc bằng mật khẩu, secret, token hoặc một dạng khoá bí mật quen thuộc (như api key, secret key, private key, encryption key) được che dù nó là chuỗi hex hay UUID. Mã băm và UUID đứng riêng trong câu chữ thì không bị che. Tên chỉ kết thúc bằng chữ "key" chung chung, như `cache_key` hay `sort_key`, cũng không bị che, vì chữ đó xuất hiện quá nhiều trong mã bình thường.
52. Cảnh báo không lấy được chữ chỉ bật sau ít nhất hai lần gom có dữ liệu mới và khi số bản ghi vượt một ngưỡng do người xây chọn, để phiên ngắn không gây báo nhầm. Dự án rất ít chữ vì thế được báo muộn hơn.
53. Nhật ký có ghi tên thư mục dữ liệu của dự án, tức tên repo kèm mã băm, để biết dòng nào thuộc dự án nào. Nó không ghi đường dẫn và không ghi tên thư mục bản ghi phiên, vì tên đó chứa cả đường dẫn thư mục của người dùng.
54. Worktree của một submodule, và worktree của một repo có thư mục git đặt riêng (`--separate-git-dir`), bị tính thành một dự án thứ hai thay vì gộp về repo của nó. Hai cách bố trí này hiếm; bản đầu chấp nhận và ghi rõ trong tài liệu. Cách bố trí phổ biến hơn, một bản clone trần kèm các worktree, vẫn gộp về một dự án.
55. Claude Code đặt tên thư mục bản ghi phiên bằng cách đổi mọi ký tự không phải chữ cái Latin hay chữ số thành dấu gạch, nên hai thư mục khác nhau có thể trùng tên, ví dụ `my-app` và `my_app`, hoặc hai tên tiếng Việt cùng độ dài. Bộ gom chỉ đọc những phiên bắt đầu ở đúng thư mục đã được gắn trước; phiên của thư mục trùng tên còn lại không được gom ở bản đầu. Nhờ vậy chữ của hai thư mục không bao giờ trộn vào nhau.
56. Thư mục dữ liệu phải thuộc về chính người dùng đang chạy. Nếu nó thuộc về người khác thì bộ gom không ghi gì; nếu quyền truy cập đang mở cho người khác thì bộ gom tự thu lại về chỉ chủ máy. Giá trị `CALLIGRAM_HOME` không phải đường dẫn tuyệt đối bị bỏ qua, để dữ liệu không bao giờ rơi vào trong một repo.
57. Một mục `.git` bất thường (không phải thư mục, cũng không phải tệp nhỏ) khiến bộ gom không lưu gì cho thư mục đó, thay vì coi như không có repo.
58. Trong một phép gán, giá trị dài hơn 4.096 ký tự không được che; dấu `&` kết thúc giá trị, nên mật khẩu có chứa `&` chỉ được che tới trước dấu đó.
59. Một dòng bản ghi phiên làm bộ gom gặp lỗi lạ bị bỏ qua và được đếm là dòng hỏng, để các câu trả lời sau nó vẫn được lưu.
60. Bộ gom không kiểm tra rằng đường dẫn bản ghi phiên do Claude Code đưa vào nằm đúng trong thư mục cấu hình của Claude Code. Chỉ Claude Code ghi được dữ liệu đầu vào của hook, và một phép kiểm tra quá chặt có thể âm thầm làm dừng việc gom; sẽ xem lại sau khi thử thật.
61. Vì "tắt là không gom", một worktree hay thư mục con được mở lần đầu sau lần bật đầu không được nhập lịch sử cũ của nó; chỉ phiên từ đó trở đi được gom. Câu trả lời cuối của phiên đang chạy đúng lúc plugin được bật giữa chừng cũng không được gom. Ngược lại, nếu bật plugin giữa một phiên đã từng được gom trước đó, rồi phiên ấy được tiếp tục trong lúc tắt, thì phần nói lúc tắt của phiên đó vẫn bị gom: không có hook nào báo lúc phiên được tiếp tục. Muốn chắc chắn, hãy bật lại plugin rồi mở phiên mới.

## 10. Cần người dùng quyết trước lần phát hành đầu

Hai điều này không chặn việc xây:

- **Giấy phép mã nguồn.**
- **Nơi phát hành:** một marketplace riêng trên repo git, và có nộp vào danh mục của Anthropic hay không.
