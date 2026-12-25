# Changelog

## v1.6.2 (2026-12-25)

### Cải tiến

- **Lộ trình trả nợ** hiện mỗi khoản một thanh theo tháng, cho biết lúc nào dồn tiền cho khoản nào và khi nào xong.
- **Việc của tháng:** trả đủ tháng này thì thấy luôn tháng sau cần chuẩn bị bao nhiêu, trả ai và ngày nào.
- Trang kế hoạch trả nợ cân đối dù có một hay vài chục khoản nợ.

### Sửa lỗi

- Kế hoạch trả nợ tính theo số đã trả thật trong tháng. Khoản đã trả xong không còn bị tính sang tháng sau hay báo trễ hạn.
- Khoản tín dụng đã trả hết không còn báo "Chưa đặt lãi suất".
- Đăng nhập Google không thành công thì trang đăng nhập nói rõ lý do, thay cho trang "Server error".

## v1.6.1 (2026-12-25)

### Cải tiến

- **Bảng công nợ** có bố cục mới: các cột thẳng hàng, thấy ngay kỳ trả, số còn lại và các nút xem, sửa, xóa.
- **Tổng quan** và **Thống kê** cho biết trong số đã chi có bao nhiêu là trả nợ, và phần chi còn lại tăng hay giảm.

### Sửa lỗi

- Lịch sử thanh toán không còn mất nút xóa trên màn hình nhỏ. App hỏi lại trước khi xóa một lần thanh toán.
- Số tiền và kỳ trả góp không còn đè lên nhau trên màn hình nhỏ.

## v1.6.0 (2026-12-25)

### Tính năng

- **Thống kê mới:** xem cứ 100.000đ kiếm được thì đi đâu, tiền chi theo từng danh mục, tổng chi cộng dồn kèm dự kiến cuối tháng, 6 tháng gần đây và thứ nào hay tốn tiền. Ngân sách, trả nợ và tiết kiệm nằm chung trong **Kế hoạch tháng**.
- **Kế hoạch trả nợ** (trong Công nợ): chọn số tiền trả mỗi tháng để biết khi nào hết nợ và đỡ bao nhiêu tiền lãi so với trả tối thiểu. Có lộ trình từng khoản, gợi ý khoản chi có thể bớt và ô thử khi có thêm tiền.
- **Việc của tháng:** xem từng khoản nợ cần trả bao nhiêu. Bấm **Đã trả** để ghi khoản chi, tách lãi và gốc, rồi trừ vào số nợ.

### Cải tiến

- **Tổng quan** đưa tổng số dư ví lên đầu. Hũ quá mức, giao dịch gần đây và mục **Sắp tới và cần chú ý** dễ đọc hơn, bố cục desktop cân hơn.

### Sửa lỗi

- Thống kê so sánh với tháng trước theo cùng số ngày, và danh mục cộng lại khớp với tổng chi.

## v1.5.0 (2026-12-24)

### Tính năng

- **Tổng quan mới:** card đầu trang cho biết đã chi bao nhiêu phần thu nhập, tháng đang dương hay âm, còn lại bao nhiêu và tổng số dư ví. Bấm tên tháng để xem lại tháng cũ.
- **Hôm nay còn được chi:** xem mức còn lại của từng hũ theo ngày, trung bình chi mỗi ngày và mức an toàn cho các ngày còn lại. Khi chi lố, app gợi ý mức nên chi từ ngày mai.
- **Sắp tới và cần chú ý:** gom hũ vượt mức, khoản định kỳ, công nợ sắp đến hạn và danh mục chi quá số lần. Ghi khoản định kỳ ngay tại đây, sửa được số tiền.
- **Lịch chi tiêu và biểu đồ tuần:** thấy ngay ngày nào chi nhiều. Bấm vào một ngày, danh mục hoặc giao dịch để mở danh sách đã lọc sẵn.
- **Trang đăng nhập** có giao diện mới.

### Sửa lỗi

- Tổng số dư ví khớp với các ví đang hiển thị.
- Tỷ lệ chi theo danh mục tính trên toàn bộ chi tiêu của tháng.
- So sánh với tháng trước theo cùng số ngày.
- Số lần chi trong tuần đếm đúng khi tuần nằm giữa hai tháng.
- Tổng kết tuần tách riêng theo từng sổ. Bấm **Viết tổng kết** để tạo bản mới.

## v1.4.0 (2026-12-20)

### Tính năng

- Thêm mục **Tiết kiệm** trên sidebar desktop và trong **Kế hoạch** trên mobile. Tạo hũ, bỏ thêm, rút về ví và xem lịch sử. Các lần chuyển tiền giữ nguyên tổng thu chi.
- Ghi nhanh hỗ trợ câu như `bỏ hũ Đám tiệc 500k` và `rút từ hũ Đám tiệc 200k`. Tên hũ được lấy từ câu nhắn, còn ví nguồn hoặc ví nhận được lấy từ ô chọn ví.

### Sửa lỗi và cải tiến

- Thanh toán từ Ghi nhanh cập nhật cả công nợ và giao dịch ví. Khi có nhiều khoản khớp, chat yêu cầu ghi rõ tên khoản. Trả góp theo tháng có thể dùng số tiền đã cấu hình.
- Giao dịch công nợ hiển thị tên khoản và tên người hoặc ngân hàng, kèm liên kết mở chi tiết. Các giao dịch cũ đã liên kết cũng hiển thị thông tin này.
- Giảm công việc xử lý khi cuộn bằng cách bỏ hiệu ứng mờ trên các thanh ghim và dùng chung một form sửa cho danh sách giao dịch.

## v1.3.1 (2026-12-09)

### Sửa lỗi (Fixes)
- **Khắc phục treo DB 21s khi tải sổ (`GET /api/ledgers` 500) & thêm AI provider (`POST /api/ai/providers` 400):**
  - `src/lib/schema.ts`: bảo toàn `schema_version` khi DB đang ở phiên bản bằng hoặc mới hơn `SCHEMA_VERSION` và song song hóa `PRAGMA table_info` theo từng bảng.
  - `src/app/api/ai/providers/route.ts` & `src/lib/ai-provider.ts`: tách lỗi validate/URL (`400`) khỏi lỗi DB/mã hóa (`500`), chuẩn hóa URL nếu dán dư `/models` hoặc `/chat/completions`.
- **Sửa lỗi ghi note chat bị HTTP 500 `"Không thể xử lý giao dịch. Vui lòng thử lại."`:**
  - `src/lib/fast-path-parser.ts`: Fast-Path 0ms tự khớp theo tên danh mục/hũ ngân sách của người dùng (ví dụ `đi chơi với vợ 4/12: 452k`, `vợ 4/12 452k` → hũ `Vợ`, `đá banh` → `Thể thao`).
  - `src/lib/chat-transaction-text.ts` & `src/lib/chat-pipeline.ts`: thêm parser dự phòng cho tin nhắn nhiều dòng / nhiều số tiền theo ngày (`4/12: 452k\n5/12: 110k, 124k, 378k`).
  - `src/lib/gemini.ts`: chạy theo danh sách model fallback người dùng cấu hình (hoặc chuỗi mặc định `gemini-3.5-flash-lite → gemini-3.1-flash-lite → gemini-3.5-flash`), thử hết key hợp lệ cho từng model, trả `AiServiceError` (`503`) rõ ràng.
- **Nhận diện "đáo / đáo hạn / trả lãi / thanh toán thẻ" trong chat & đồng bộ Công nợ:**
  - `src/lib/debt-chat-parser.ts`: thêm từ khóa `đáo`, `đáo hạn`, `đáo thẻ`, `thanh toán thẻ`; bỏ dấu ngoặc/ký tự đặc biệt khi chuẩn hóa (`Bảng việt (Cảnh)` → `bang viet canh`) để match chính xác đúng thẻ; tự tính lãi tháng/kỳ góp khi không nhập số tiền.

### Cải tiến (Enhancements)
- **Quản lý Model & Fallback AI trong Cài đặt (`src/components/AiProvidersSettings.tsx`, `src/app/api/ai/preferences/route.ts`, `src/app/api/ai/providers/[id]/route.ts`, `src/app/api/ai/providers/[id]/models/route.ts`):**
  - Chọn model chính và sắp xếp thứ tự ưu tiên fallback (tối đa 5 model/provider).
  - Nút **Fetch / cập nhật model** có tìm kiếm, gắn nhãn `Mới` / `Đã lưu`, và nút **Gỡ model cũ**.
  - Thêm mục **Cấu hình Model mặc định & Fallback hệ thống**: bật/tắt tự fallback sang Gemini hệ thống, thêm/xóa/sắp xếp model fallback và **Fetch model Gemini mới**.
