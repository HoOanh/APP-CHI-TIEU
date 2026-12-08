# Changelog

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
