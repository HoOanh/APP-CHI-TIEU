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

export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || '1.3.0';
export const APP_BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID || APP_VERSION;

export const APP_CHANGELOG: ReleaseNoteEntry[] = [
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
