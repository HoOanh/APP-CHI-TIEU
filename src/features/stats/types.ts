import type { CategoryStat, FlowPoint, RepeatedExpense, TopExpense } from '@/features/stats/stats-metrics';

export interface TagPnl {
  id: number;
  name: string;
  color: string;
  income: number;
  expense: number;
  count: number;
}

export interface BusinessSummary {
  pendingReimburse: number;
  pendingReimburseCount: number;
  settledReimburse: number;
  byTag: TagPnl[];
}

export interface StatsResponse {
  today: string;
  ledgerKind: 'personal' | 'family' | 'business';
  ledgerName: string;
  tagsEnabled: boolean;
  summary: {
    income: number;
    expense: number;
    /** Phần trả nợ đã nằm trong `expense`. */
    debtPaid: number;
    count: number;
    /** null khi kỳ này không có kỳ trước để so. */
    previous: { income: number; expense: number; debtPaid: number; label: string } | null;
  };
  liquidBalance: number;
  /** Chi trung bình của tối đa 3 tháng trọn gần nhất; 0 nếu chưa có tháng nào. */
  averageMonthlyExpense: number;
  byDate: FlowPoint[];
  /** Trọn tháng trước, chỉ có ở kỳ "Theo ngày". */
  previousByDate: FlowPoint[];
  trend: FlowPoint[];
  categories: CategoryStat[];
  topExpenses: TopExpense[];
  repeats: RepeatedExpense[];
  debts: { payable: number; payableCount: number; receivable: number; interestPaid: number };
  /** Hũ của tháng đang xem. */
  budget: { jars: number; overJars: number; amount: number; spent: number };
  savings: { accounts: number; balance: number; movedThisMonth: number };
  business: BusinessSummary;
}
