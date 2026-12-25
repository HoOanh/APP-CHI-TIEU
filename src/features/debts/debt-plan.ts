import { clampDayToMonth, type DebtPaymentKind, type DebtType } from './debt-schedule.ts';
import { simulateDebtPayoff, type DebtSimulationOutput, type PayoffStrategy, type SimulationDebtInput } from './debt-simulator.ts';
import { shiftMonth } from '../../lib/date-range.ts';

export interface SavedDebtPlan {
  monthlyBudget: number;
  strategy: PayoffStrategy;
  /** Tháng lưu, cũng là tháng trả đầu tiên. */
  savedMonth: string;
  /** Tháng dự kiến hết nợ lúc lưu. */
  targetMonth: string;
}

/** `remaining` là số nợ đầu tháng này, để phần đã trả trong tháng không làm kế hoạch nhảy số. */
export interface PlanDebt extends SimulationDebtInput {
  debtType: DebtType;
  remainingNow: number;
  totalAmount: number;
  /** Hạn kỳ này của thẻ và trả góp, hoặc hạn chót của khoản vay thường. */
  dueDate: string | null;
  paid: { interest: number; installment: number; principal: number };
}

/** Danh mục không thiết yếu có thể bớt để trả nợ. */
export interface TrimmableCategory {
  id: string;
  name: string;
  icon: string;
  color: string;
  monthlyAverage: number;
}

export interface MonthlyCashflow {
  /** Số tháng trọn dùng để tính trung bình, tối đa 3. */
  months: number;
  income: number;
  /** Chi sinh hoạt, không gồm tiền trả nợ và tiền cho vay. */
  living: number;
}

export interface DebtPlanResponse {
  month: string;
  debts: PlanDebt[];
  cashflow: MonthlyCashflow | null;
  paidThisMonth: number;
  trimmable: TrimmableCategory[];
  saved: SavedDebtPlan | null;
}

const roundUp = (value: number, step: number) => Math.ceil(value / step) * step;
const roundDown = (value: number, step: number) => Math.floor(value / step) * step;

export type BudgetLevel = 'minimum' | 'comfortable' | 'fast';

export interface BudgetOption {
  level: BudgetLevel;
  amount: number;
}

/**
 * Ba mức gợi ý. "Vừa sức" dùng 60% và "nhanh" dùng 85% phần thu nhập còn lại sau sinh hoạt,
 * để luôn chừa tiền cho việc phát sinh. Chưa có dữ liệu thu chi thì tính theo mức tối thiểu.
 */
export function suggestBudgets(minimum: number, cashflow: MonthlyCashflow | null): BudgetOption[] {
  const floor = Math.max(100_000, roundUp(minimum * 1.02, 100_000));
  const free = cashflow ? cashflow.income - cashflow.living : null;
  const comfortable = free === null ? roundUp(floor * 1.3, 100_000) : roundDown(free * 0.6, 100_000);
  const fast = free === null ? roundUp(floor * 1.7, 100_000) : roundDown(free * 0.85, 100_000);
  const options: BudgetOption[] = [{ level: 'minimum', amount: floor }];
  if (comfortable > floor) options.push({ level: 'comfortable', amount: comfortable });
  if (fast > (options.at(-1)?.amount ?? 0)) options.push({ level: 'fast', amount: fast });
  return options;
}

/** Kế hoạch tính từ đầu tháng này, nên tháng trước đó là mốc 0. */
export function runPlan(debts: PlanDebt[], month: string, monthlyBudget: number, strategy: PayoffStrategy, extraFirstMonth = 0): DebtSimulationOutput {
  return simulateDebtPayoff({ debts, monthlyBudget, strategy, startMonth: shiftMonth(month, -1), extraFirstMonth });
}

export interface PlanGain {
  monthsSaved: number;
  interestSaved: number;
}

/** null khi một trong hai phương án không trả hết nợ được, nên không so được. */
export function comparePlans(slower: DebtSimulationOutput, faster: DebtSimulationOutput): PlanGain | null {
  if (slower.warning || faster.warning) return null;
  return {
    monthsSaved: slower.monthsRequired - faster.monthsRequired,
    interestSaved: slower.totalInterestPaid - faster.totalInterestPaid,
  };
}

export interface TrimIdea extends PlanGain {
  category: TrimmableCategory;
  amount: number;
}

/** Bớt khoảng 20% một danh mục rồi dồn vào trả nợ thì được gì. */
export function suggestTrims(categories: TrimmableCategory[], base: DebtSimulationOutput, simulate: (monthlyBudget: number) => DebtSimulationOutput): TrimIdea[] {
  return categories.flatMap((category): TrimIdea[] => {
    const amount = roundDown(category.monthlyAverage * 0.2, 50_000);
    if (amount < 50_000) return [];
    const gain = comparePlans(base, simulate(base.monthlyBudget + amount));
    return gain && (gain.monthsSaved > 0 || gain.interestSaved > 0) ? [{ category, amount, ...gain }] : [];
  }).slice(0, 3);
}

export interface MonthTask {
  debt: PlanDebt;
  target: number;
  paid: number;
  /** Còn phải trả trong tháng theo kế hoạch. */
  due: number;
  interestDue: number;
  installmentDue: number;
}

/** Việc cần làm trong tháng: khoản nào, còn bao nhiêu. Việc chưa xong đứng trước, theo hạn. */
export function buildMonthTasks(result: DebtSimulationOutput, debts: PlanDebt[]): MonthTask[] {
  const planned = new Map(result.firstMonth.map((item) => [item.id, item]));
  return debts.flatMap((debt): MonthTask[] => {
    const plan = planned.get(debt.id);
    const target = plan?.amount ?? 0;
    const paid = debt.paid.interest + debt.paid.installment + debt.paid.principal;
    if (target <= 0 && paid <= 0) return [];
    const due = Math.max(0, target - paid);
    const interestDue = Math.min(due, Math.max(0, (plan?.interest ?? 0) - debt.paid.interest));
    const installment = debt.debtType === 'installment' ? debt.minMonthlyPayment ?? 0 : 0;
    return [{ debt, target, paid, due, interestDue, installmentDue: Math.min(due - interestDue, Math.max(0, installment - debt.paid.installment)) }];
  }).sort((a, b) => Number(a.due <= 0) - Number(b.due <= 0) || (a.debt.dueDate ?? '9999').localeCompare(b.debt.dueDate ?? '9999') || b.due - a.due);
}

/** Tách số tiền trả thành lãi, kỳ trả góp rồi gốc, đúng cách trang Công nợ ghi nhận. */
export function splitPayment(task: MonthTask, amount: number): Array<{ kind: DebtPaymentKind; amount: number }> {
  let left = Math.min(Math.round(amount), task.interestDue + Math.round(task.debt.remainingNow));
  const take = (kind: DebtPaymentKind, max: number) => {
    const value = Math.min(left, Math.max(0, max));
    left -= value;
    return { kind, amount: value };
  };
  return [take('interest', task.interestDue), take('installment', task.installmentDue), take('principal', left)].filter((part) => part.amount > 0);
}

export function monthDueDate(month: string, dueDay: number): string | null {
  return dueDay > 0 ? clampDayToMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7)), dueDay) : null;
}

export interface PlanProgress {
  remainingThisMonth: number;
  currentTarget: string;
  /** Dương là trễ, âm là sớm so với lúc lưu. */
  monthsBehind: number;
  isUnpayable: boolean;
}

export function getPlanProgress(plan: SavedDebtPlan, debts: PlanDebt[], month: string, paidThisMonth: number): PlanProgress {
  const result = runPlan(debts, month, plan.monthlyBudget, plan.strategy);
  const index = (value: string) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7));
  const planned = result.schedule[0]?.totalPaid ?? 0;
  return {
    remainingThisMonth: Math.max(0, planned - paidThisMonth),
    currentTarget: result.debtFreeMonthLabel,
    monthsBehind: index(result.debtFreeMonthLabel) - index(plan.targetMonth),
    isUnpayable: Boolean(result.warning),
  };
}

export function parseSavedPlan(value: string | null): SavedDebtPlan | null {
  if (!value) return null;
  try {
    const plan = JSON.parse(value) as Partial<SavedDebtPlan>;
    const isMonth = (month: unknown): month is string => typeof month === 'string' && /^\d{4}-\d{2}$/.test(month);
    if (typeof plan.monthlyBudget !== 'number' || !(plan.monthlyBudget > 0) || !isMonth(plan.savedMonth) || !isMonth(plan.targetMonth)) return null;
    return {
      monthlyBudget: plan.monthlyBudget,
      strategy: plan.strategy === 'snowball' ? 'snowball' : 'avalanche',
      savedMonth: plan.savedMonth,
      targetMonth: plan.targetMonth,
    };
  } catch {
    return null;
  }
}
