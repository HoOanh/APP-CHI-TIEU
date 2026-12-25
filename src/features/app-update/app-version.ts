export type ReleaseHighlightType = 'feature' | 'improvement' | 'fix';

export interface ReleaseHighlight {
  type: ReleaseHighlightType;
  text: string;
}

export interface ReleaseNoteEntry {
  version: string;
  date: string;
  title: string;
  highlights: ReleaseHighlight[];
}

export interface AppVersionPayload {
  version: string;
  buildId: string;
  releasedAt: string;
  latestRelease: ReleaseNoteEntry;
  changelog: ReleaseNoteEntry[];
}

export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || '1.6.2';
export const APP_BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID || APP_VERSION;

export const APP_CHANGELOG: ReleaseNoteEntry[] = [
  {
    version: '1.6.2',
    date: '2026-12-25',
    title: 'Kế hoạch trả nợ tính đúng số đã trả',
    highlights: [
      {
        type: 'fix',
        text: 'Kế hoạch trả nợ tính theo số đã trả thật trong tháng. Khoản đã trả xong không còn bị tính sang tháng sau hay báo trễ hạn.',
      },
      {
        type: 'improvement',
        text: 'Lộ trình trả nợ hiện mỗi khoản một thanh theo tháng, cho biết lúc nào dồn tiền cho khoản nào và khi nào xong.',
      },
      {
        type: 'improvement',
        text: 'Trả đủ tháng này thì thấy luôn tháng sau cần chuẩn bị bao nhiêu, trả ai và ngày nào.',
      },
      {
        type: 'fix',
        text: 'Đăng nhập Google không thành công thì trang đăng nhập nói rõ lý do.',
      },
    ],
  },
  {
    version: '1.6.1',
    date: '2026-12-25',
    title: 'Bảng công nợ dễ đọc hơn',
    highlights: [
      {
        type: 'improvement',
        text: 'Bảng công nợ có bố cục mới: các cột thẳng hàng, thấy ngay kỳ trả, số còn lại và các nút xem, sửa, xóa.',
      },
      {
        type: 'improvement',
        text: 'Tổng quan và Thống kê cho biết trong số đã chi có bao nhiêu là trả nợ, và phần chi còn lại tăng hay giảm.',
      },
      {
        type: 'fix',
        text: 'Lịch sử thanh toán không còn mất nút xóa trên màn hình nhỏ. App hỏi lại trước khi xóa một lần thanh toán.',
      },
    ],
  },
  {
    version: '1.6.0',
    date: '2026-12-25',
    title: 'Thống kê mới và kế hoạch trả nợ',
    highlights: [
      {
        type: 'feature',
        text: 'Trang Thống kê mới: cứ 100.000đ kiếm được thì đi đâu, tiền chi theo từng danh mục, dự kiến cuối tháng và thứ nào hay tốn tiền. Ngân sách, trả nợ và tiết kiệm xem chung một chỗ.',
      },
      {
        type: 'feature',
        text: 'Kế hoạch trả nợ trong mục Công nợ: chọn số tiền trả mỗi tháng để biết khi nào hết nợ và đỡ bao nhiêu tiền lãi so với trả tối thiểu.',
      },
      {
        type: 'feature',
        text: 'Việc của tháng: xem từng khoản nợ cần trả bao nhiêu. Bấm “Đã trả” để ghi khoản chi và trừ vào số nợ.',
      },
      {
        type: 'improvement',
        text: 'Trang Tổng quan đưa tổng số dư ví lên đầu. Hũ quá mức, giao dịch gần đây và mục “Sắp tới và cần chú ý” dễ đọc hơn.',
      },
      {
        type: 'fix',
        text: 'Thống kê so sánh với tháng trước theo cùng số ngày, và danh mục cộng lại khớp với tổng chi.',
      },
    ],
  },
  {
    version: '1.5.0',
    date: '2026-12-24',
    title: 'Trang Tổng quan mới và lịch chi tiêu',
    highlights: [
      {
        type: 'feature',
        text: 'Trang Tổng quan mới: đã chi bao nhiêu phần thu nhập, còn lại trong tháng và tổng số dư ví. Bấm tên tháng để xem lại tháng cũ.',
      },
      {
        type: 'feature',
        text: 'Hôm nay còn được chi bao nhiêu theo từng hũ, kèm mức an toàn cho các ngày còn lại. Khi chi lố, app gợi ý mức nên chi từ ngày mai.',
      },
      {
        type: 'feature',
        text: 'Mục “Sắp tới và cần chú ý” gom hũ vượt mức, khoản định kỳ và công nợ sắp đến hạn. Ghi khoản định kỳ ngay tại đây.',
      },
      {
        type: 'feature',
        text: 'Lịch chi tiêu và biểu đồ tuần. Bấm vào một ngày hoặc danh mục để xem đúng các giao dịch đó.',
      },
      {
        type: 'improvement',
        text: 'Trang đăng nhập có giao diện mới.',
      },
      {
        type: 'fix',
        text: 'Tổng số dư ví, tỷ lệ chi theo danh mục, so sánh với tháng trước và số lần chi trong tuần hiển thị đúng. Tổng kết tuần tách riêng theo từng sổ.',
      },
    ],
  },
  {
    version: '1.4.0',
    date: '2026-12-20',
    title: 'Hũ tiết kiệm và đồng bộ thanh toán công nợ',
    highlights: [
      {
        type: 'feature',
        text: 'Tạo hũ tiết kiệm, bỏ thêm, rút về ví và xem lịch sử chuyển tiền. Chuyển tiền vào hoặc ra khỏi hũ giữ nguyên tổng thu chi.',
      },
      {
        type: 'feature',
        text: 'Ghi nhanh nhận tên hũ từ câu nhắn, ví dụ “bỏ hũ Đám tiệc 500k” hoặc “rút từ hũ Đám tiệc 200k”.',
      },
      {
        type: 'fix',
        text: 'Ghi nhanh cập nhật đúng khoản trả nợ, lãi tín dụng hoặc kỳ trả góp. Giao dịch đã liên kết hiển thị tên khoản và người hoặc ngân hàng để mở đúng công nợ.',
      },
      {
        type: 'improvement',
        text: 'Giảm hiệu ứng trên thanh ghim khi cuộn và dùng chung form sửa cho danh sách giao dịch.',
      },
    ],
  },
  {
    version: '1.3.1',
    date: '2026-12-09',
    title: 'Vá lỗi Chat AI, Khởi tạo DB, Quản lý Model/Fallback & Nhận diện Đáo thẻ',
    highlights: [
      {
        type: 'fix',
        text: 'Khắc phục treo DB 21s khi tải sổ và thêm AI provider/API key; tách rõ lỗi validate và lỗi hệ thống.',
      },
      {
        type: 'fix',
        text: 'Sửa lỗi ghi note chat (khớp nhanh 0ms theo tên hũ ngân sách/danh mục, thêm fallback cho note nhiều dòng, mở rộng chuỗi model fallback và báo lỗi AI rõ ràng).',
      },
      {
        type: 'fix',
        text: 'Tự nhận diện "đáo / đáo hạn / trả lãi / thanh toán thẻ" trong chat, khớp chuẩn theo chủ thẻ (ví dụ Bảng việt Cảnh) và đồng bộ trạng thái đã đóng lãi tháng sang màn hình Công nợ.',
      },
      {
        type: 'improvement',
        text: 'Bổ sung cài đặt chọn model chính, sắp xếp chuỗi fallback (tối đa 5 model/provider), bật/tắt fallback hệ thống và nút Fetch cập nhật danh sách model mới từ nhà cung cấp.',
      },
    ],
  },
  {
    version: '1.3.0',
    date: '2026-12-02',
    title: 'Nâng cấp Công nợ 2 chiều, Chat AI hợp nhất & Cập nhật tự động',
    highlights: [
      {
        type: 'feature',
        text: 'Chat AI hợp nhất tự động nhận diện chi tiêu, đi vay, cho vay, vay tín dụng và trả góp không cần chuyển chế độ.',
      },
      {
        type: 'feature',
        text: 'Theo dõi vay tín dụng (ngày sao kê, hạn trả lãi, xác nhận đóng lãi hàng tháng) và kế hoạch trả góp từng kỳ.',
      },
      {
        type: 'feature',
        text: 'Chỉnh sửa, xóa công nợ kèm tùy chọn đồng bộ ví; không bắt buộc ngày đáo hạn.',
      },
      {
        type: 'feature',
        text: 'Kiểm tra phiên bản mới tự động khi quay lại ứng dụng, hỗ trợ xóa cache, tải lại và xem nhật ký cập nhật.',
      },
      {
        type: 'improvement',
        text: 'Giao diện Kế hoạch & bảng danh sách Công nợ tối ưu cho PC/Mobile, DatePicker cho phép vừa gõ vừa chọn nhanh năm/tháng.',
      },
      {
        type: 'fix',
        text: 'Chuẩn hóa thuật toán giả lập lộ trình trả nợ Avalanche/Snowball và sửa lỗi cuộn kế hoạch trả góp.',
      },
    ],
  },
  {
    version: '1.2.2',
    date: '2026-11-23',
    title: 'Sổ chung gia đình, Nhắc nhở PWA & Tối ưu hiệu năng',
    highlights: [
      {
        type: 'feature',
        text: 'Hỗ trợ nhiều sổ chi tiêu (cá nhân/gia đình) với phân quyền thành viên.',
      },
      {
        type: 'feature',
        text: 'Nhắc nhở PWA định kỳ và ghi nhanh offline tự đồng bộ khi có mạng.',
      },
      {
        type: 'improvement',
        text: 'Tối ưu tốc độ tải giao dịch và biểu đồ thống kê theo danh mục.',
      },
    ],
  },
];

function parseSemverParts(version: string): number[] {
  const cleaned = version.trim().replace(/^v/i, '').split('-')[0] || '';
  return cleaned
    .split('.')
    .map((part) => {
      const n = Number.parseInt(part.replace(/[^\d]/g, ''), 10);
      return Number.isFinite(n) ? n : 0;
    });
}

/**
 * Compares two semver strings. Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const partsA = parseSemverParts(a);
  const partsB = parseSemverParts(b);
  const length = Math.max(partsA.length, partsB.length, 3);
  for (let i = 0; i < length; i += 1) {
    const valA = partsA[i] ?? 0;
    const valB = partsB[i] ?? 0;
    if (valA > valB) return 1;
    if (valA < valB) return -1;
  }
  return 0;
}

/**
 * Returns true when remote version is higher than current, or same version with a distinct buildId.
 */
export function isNewerAppVersion(
  current: { version: string; buildId?: string },
  remote: { version: string; buildId?: string },
): boolean {
  const versionDiff = compareSemver(remote.version, current.version);
  if (versionDiff > 0) return true;
  if (versionDiff < 0) return false;

  const currentBuild = current.buildId?.trim() || '';
  const remoteBuild = remote.buildId?.trim() || '';
  return Boolean(currentBuild && remoteBuild && currentBuild !== remoteBuild);
}

/**
 * Builds the live version payload returned by GET /api/version.
 */
export function getServerVersionPayload(): AppVersionPayload {
  const version = (process.env.APP_VERSION || APP_VERSION).trim();
  const buildId = (process.env.APP_BUILD_ID || APP_BUILD_ID).trim() || version;
  const latestRelease = APP_CHANGELOG.find((entry) => entry.version === version) ?? APP_CHANGELOG[0];

  return {
    version,
    buildId,
    releasedAt: latestRelease.date,
    latestRelease,
    changelog: APP_CHANGELOG,
  };
}
