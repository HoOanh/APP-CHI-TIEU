import type { Insight } from '@/features/home/WeeklyInsightCard';
import type { DailyPlan, JarAlert, SpendingSlice } from '@/features/home/dashboard-metrics';
import type { EnabledModules } from '@/lib/modules';

export interface HomeTransaction {
  id: string;
  amount: number;
  description: string;
  date: string;
  type: 'income' | 'expense' | 'transfer';
  category_name: string | null;
  category_icon: string | null;
  category_color: string;
  account_name: string | null;
  to_account_name: string | null;
  created_by_name: string | null;
  in_budget_jar: number;
}

export interface HomeAccount {
  id: number;
  name: string;
  type: string;
  balance: number;
  is_default: boolean;
}

export interface HomeDebtReminder {
  debtId: string;
  name: string;
  direction: 'payable' | 'receivable';
  dueDate: string;
  amount: number;
}

export interface HomeSummary {
  walletBalance: number;
  income: number;
  expense: number;
  prevExpense: number;
  /** Phần trả nợ đã nằm trong `expense` và `prevExpense`. */
  debtPaid: number;
  prevDebtPaid: number;
}

export interface DashboardResponse {
  today: string;
  summary: HomeSummary;
  dailyPlan: DailyPlan | null;
  jarAlerts: JarAlert[];
  /** Tổng chi theo ngày: đủ tháng đang xem, và đủ tuần này nếu là tháng hiện tại. */
  dailySpending: Record<string, number>;
  debtReminders: HomeDebtReminder[];
  ledger: {
    id: number;
    name: string;
    kind: 'personal' | 'family' | 'business';
    role: 'owner' | 'editor' | 'viewer';
    isShared: boolean;
  };
  accounts: HomeAccount[];
  modules: EnabledModules;
  recent: HomeTransaction[];
  categorySpending: SpendingSlice[];
  latestInsight: Insight | null;
}
