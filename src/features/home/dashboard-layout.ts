export type DashboardColumn = 'left' | 'right';

export interface FlexibleColumns {
  overspent: DashboardColumn;
  weekly: DashboardColumn;
  wallets: DashboardColumn;
}

export interface DashboardLayout extends FlexibleColumns {
  /** Số giao dịch gần đây hiện trên desktop. */
  transactions: number;
}

/** Số giao dịch gần đây luôn hiện, và là số hiện trên mobile. */
export const BASE_TRANSACTIONS = 6;

export interface DashboardLayoutInput {
  isCurrentMonth: boolean;
  dailyJars: number;
  hasSpending: boolean;
  overspentJars: number;
  /** Ngày của từng giao dịch gần đây, mới nhất trước. */
  transactionDates: string[];
  upcoming: number;
  /** 0 nếu không hiện khối Ví. */
  wallets: number;
  insight: string;
}

// Cách xếp quen thuộc đứng đầu, chỉ đổi khi cách khác cân hơn.
const OPTIONS: FlexibleColumns[] = (['left', 'right'] as const).flatMap((overspent) =>
  (['left', 'right'] as const).flatMap((weekly) =>
    (['right', 'left'] as const).map((wallets) => ({ overspent, weekly, wallets }))));

/**
 * Các khối chính có cột cố định trên desktop; ba khối còn lại vào cột nào cho hai cột gần bằng nhau nhất.
 * Phần còn lệch được lấp bằng cách hiện thêm giao dịch gần đây.
 * Chiều cao là ước lượng theo px (gồm khoảng cách giữa hai khối), chỉ dùng để so sánh.
 */
export function placeFlexibleBlocks(input: DashboardLayoutInput): DashboardLayout {
  const { isCurrentMonth, dailyJars, overspentJars, transactionDates, upcoming, wallets } = input;
  const today = dailyJars === 0 ? 350 : dailyJars === 1 ? 455 : 410 + dailyJars * 77;
  const left = (isCurrentMonth ? 334 : 0) + (input.hasSpending ? 306 : 105) + 70;
  const right = 435 + (isCurrentMonth ? today : 0) + (upcoming > 0 ? 60 + upcoming * 65 : 0);
  const insightLines = input.insight.split('\n').reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / 55)), 0);
  const blocks: Record<keyof FlexibleColumns, number> = {
    overspent: overspentJars > 0 ? 95 + overspentJars * 101 : 0,
    weekly: isCurrentMonth ? 112 + insightLines * 24 : 0,
    wallets: wallets > 0 ? 116 + wallets * 44 : 0,
  };
  const listHeight = (count: number) => count * 56 + new Set(transactionDates.slice(0, count)).size * 32;
  const gap = (option: DashboardLayout) => {
    const signed = (key: keyof FlexibleColumns) => (option[key] === 'left' ? blocks[key] : -blocks[key]);
    return Math.abs(left + listHeight(option.transactions) - right + signed('overspent') + signed('weekly') + signed('wallets'));
  };

  const base = Math.min(BASE_TRANSACTIONS, transactionDates.length);
  const layouts = Array.from({ length: transactionDates.length - base + 1 }, (_, extra) => base + extra)
    .flatMap((transactions) => OPTIONS.map((option) => ({ ...option, transactions })));

  return layouts.reduce((best, option) => (gap(option) < gap(best) ? option : best));
}
