import { evaluateBudgetJar, getMonthDaysRemaining, type BudgetJarInput } from '../budgets/budget-evaluator.ts';

const DAY_MS = 86_400_000;

function toUtc(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

export function shiftDate(date: string, days: number): string {
  return new Date(toUtc(date) + days * DAY_MS).toISOString().slice(0, 10);
}

function shiftMonth(month: string, offset: number): string {
  const [year, value] = month.split('-').map(Number);
  return new Date(Date.UTC(year, value - 1 + offset, 1)).toISOString().slice(0, 7);
}

export function getMonthRange(month: string): { start: string; end: string } {
  return { start: `${month}-01`, end: `${shiftMonth(month, 1)}-01` };
}

/** Tháng đang chạy chỉ so với cùng số ngày của tháng trước; tháng đã qua thì so trọn tháng. */
export function getComparableRange(month: string, today: string): { prevStart: string; prevEnd: string } {
  const { start, end } = getMonthRange(month);
  const prevStart = `${shiftMonth(month, -1)}-01`;
  const tomorrow = shiftDate(today, 1);
  if (month !== today.slice(0, 7) || tomorrow >= end) return { prevStart, prevEnd: start };
  const sameDay = shiftDate(prevStart, Number(today.slice(8, 10)));
  return { prevStart, prevEnd: sameDay < start ? sameDay : start };
}

export function getWeekRange(today: string): { start: string; endExclusive: string } {
  const mondayOffset = (new Date(toUtc(today)).getUTCDay() + 6) % 7;
  const start = shiftDate(today, -mondayOffset);
  return { start, endExclusive: shiftDate(start, 7) };
}

export interface DailyJarPlan {
  id: string;
  name: string;
  limit: number;
  todaySpent: number;
  /** Âm nghĩa là hôm nay đã chi lố. */
  remaining: number;
}

export interface DailyPlan {
  jars: DailyJarPlan[];
  limit: number;
  todaySpent: number;
  /** Tổng còn được chi của các hũ chưa lố. Hũ lố không được bù từ hũ khác. */
  remaining: number;
  /** Tổng phần lố hôm nay, số dương. */
  over: number;
  /** Trung bình mỗi ngày tính trên các ngày đã qua, không gồm hôm nay. */
  averagePerDay: number | null;
  /** Mức chi mỗi ngày, kể cả hôm nay, để vừa hết ngân sách tháng. */
  safePerDay: number;
  /** Phần dư so với mức đặt cho các ngày còn lại, tính tới đầu ngày hôm nay. */
  surplus: number;
  /** Mức nên chi từ ngày mai; null nếu hôm nay là ngày cuối tháng. */
  nextSafePerDay: number | null;
}

export function computeDailyPlan(budgets: BudgetJarInput[], month: string, today: string): DailyPlan | null {
  const { isCurrentMonth, daysLeft } = getMonthDaysRemaining(month, today);
  if (!isCurrentMonth) return null;

  const evaluated = budgets
    .filter((jar) => jar.budget_basis === 'daily')
    .map((jar) => ({ jar, summary: evaluateBudgetJar(jar, today), spent: Number(jar.spent_amount) || 0 }))
    .filter(({ summary }) => summary.effectiveDailyLimit > 0);
  if (evaluated.length === 0) return null;

  const jars = evaluated.map(({ jar, summary, spent: jarSpent }) => {
    const todaySpent = Number(jar.today_spent) || 0;
    return {
      id: String(jar.id),
      name: jar.category_name,
      limit: summary.effectiveDailyLimit,
      todaySpent,
      remaining: Math.min(summary.effectiveDailyLimit - todaySpent, summary.effectiveBudget - jarSpent),
    };
  });

  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  const limit = sum(jars.map((jar) => jar.limit));
  const todaySpent = sum(jars.map((jar) => jar.todaySpent));
  const spent = sum(evaluated.map((item) => item.spent));
  const monthRemaining = sum(evaluated.map((item) => Math.max(0, item.summary.effectiveBudget - item.spent)));
  const remainingBeforeToday = sum(
    evaluated.map((item) => Math.max(0, item.summary.effectiveBudget - item.spent + (Number(item.jar.today_spent) || 0))),
  );
  const completedDays = Number(today.slice(8, 10)) - 1;

  return {
    jars,
    limit,
    todaySpent,
    remaining: sum(jars.map((jar) => Math.max(0, jar.remaining))),
    over: sum(jars.map((jar) => Math.max(0, -jar.remaining))),
    averagePerDay: completedDays > 0 ? Math.round((spent - todaySpent) / completedDays) : null,
    safePerDay: Math.round(remainingBeforeToday / daysLeft),
    surplus: Math.round(remainingBeforeToday - limit * daysLeft),
    nextSafePerDay: daysLeft > 1 ? Math.round(monthRemaining / (daysLeft - 1)) : null,
  };
}

export interface JarAlert {
  id: string;
  name: string;
  kind: 'over' | 'frequency' | 'near';
  spent: number;
  budget: number;
  count: number;
  countLimit: number;
  period: string;
}

/** Mỗi hũ tối đa một cảnh báo. Chi lố trong ngày đã có ở khối "Hôm nay" nên không lặp lại. */
export function buildJarAlerts(budgets: BudgetJarInput[], today: string): JarAlert[] {
  const rank = { over: 0, frequency: 1, near: 2 };
  return budgets
    .flatMap((jar): JarAlert[] => {
      const { effectiveBudget: budget, alerts } = evaluateBudgetJar(jar, today);
      const spent = Number(jar.spent_amount) || 0;
      const period = String(jar.frequency_period || '');
      const countLimit = Number(jar.frequency_limit) || 0;
      const count = Number(period === 'day' ? jar.today_count : period === 'week' ? jar.week_count : jar.month_count) || 0;
      const kind = spent > budget
        ? 'over'
        : alerts.some((alert) => alert.type === 'frequency') && count >= countLimit
          ? 'frequency'
          : alerts.some((alert) => alert.type === 'monthly_budget')
            ? 'near'
            : null;
      return kind ? [{ id: String(jar.id), name: jar.category_name, kind, spent, budget, count, countLimit, period }] : [];
    })
    .sort((a, b) => rank[a.kind] - rank[b.kind] || (b.spent - b.budget) - (a.spent - a.budget));
}

export interface SpendingSlice {
  id: string;
  name: string;
  amount: number;
}

/** Giữ các nhóm lớn nhất và gộp phần còn lại, để tổng luôn khớp với tổng chi. */
export function groupSpending(items: SpendingSlice[], limit = 5): { top: SpendingSlice[]; otherCount: number; otherAmount: number; total: number } {
  const sorted = items.filter((item) => item.amount > 0).sort((a, b) => b.amount - a.amount);
  const top = sorted.length > limit + 1 ? sorted.slice(0, limit) : sorted;
  const rest = sorted.slice(top.length);
  const add = (list: SpendingSlice[]) => list.reduce((total, item) => total + item.amount, 0);
  return { top, otherCount: rest.length, otherAmount: add(rest), total: add(sorted) };
}
