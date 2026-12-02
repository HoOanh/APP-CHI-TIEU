export type DebtType = 'standard' | 'credit' | 'installment';
export type InterestRatePeriod = 'monthly' | 'yearly';
export type DebtPaymentKind = 'principal' | 'interest' | 'installment';
export type DebtDirection = 'payable' | 'receivable';

export interface DebtScheduleInput {
  id: number | string;
  name: string;
  creditor: string;
  direction: DebtDirection;
  debt_type: DebtType;
  total_amount: number;
  paid_amount?: number;
  interest_rate: number;
  interest_rate_period: InterestRatePeriod;
  statement_day: number;
  payment_due_day: number;
  installment_months: number;
  installment_amount: number;
  remind_days_before: number;
  start_date: string;
  due_date: string;
  status: 'active' | 'completed';
}

export interface DebtPaymentScheduleInput {
  id: number | string;
  debt_id: number | string;
  amount: number;
  payment_date: string;
  payment_kind: DebtPaymentKind;
  period_month: string;
  installment_index: number;
}

export interface InstallmentPlanItem {
  index: number;
  periodMonth: string;
  dueDate: string;
  plannedAmount: number;
  paidAmount: number;
  status: 'paid' | 'overdue' | 'due_soon' | 'upcoming';
  paymentId?: string;
}

export interface DebtCycleStatus {
  monthlyInterestEstimate: number;
  isInterestPaidForMonth: boolean;
  interestPaidAmountForMonth: number;
  isInstallmentPaidForMonth: boolean;
  installmentPaidAmountForMonth: number;
  nextDueDate: string | null;
  nextStatementDate: string | null;
  daysUntilDue: number | null;
  reminderSeverity: 'overdue' | 'due_soon' | 'upcoming' | 'paid' | 'none';
}

export interface DebtReminderItem {
  debtId: string;
  debtName: string;
  creditor: string;
  direction: DebtDirection;
  debtType: DebtType;
  kind: 'interest' | 'installment' | 'due_date';
  periodMonth: string;
  dueDate: string;
  daysUntilDue: number;
  expectedAmount: number;
  severity: 'overdue' | 'due_soon' | 'upcoming';
  paid: boolean;
  remindDaysBefore: number;
}

function daysInUtcMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function clampDayToMonth(year: number, month: number, day: number): string {
  const safeDay = Math.max(1, Math.min(day, daysInUtcMonth(year, month)));
  return `${year}-${String(month).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

export function addMonthsToMonthStr(monthStr: string, offset: number): string {
  const [y, m] = monthStr.split('-').map(Number);
  if (!Number.isInteger(y) || !Number.isInteger(m)) return monthStr;
  const date = new Date(Date.UTC(y, m - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function diffCalendarDays(targetDate: string, fromDate: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate) || !/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
    return null;
  }
  const [ty, tm, td] = targetDate.split('-').map(Number);
  const [fy, fm, fd] = fromDate.split('-').map(Number);
  const targetUtc = Date.UTC(ty, tm - 1, td);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  if (!Number.isFinite(targetUtc) || !Number.isFinite(fromUtc)) return null;
  return Math.round((targetUtc - fromUtc) / 86_400_000);
}

export function estimateMonthlyInterest(
  remaining: number,
  interestRate: number,
  period: InterestRatePeriod = 'yearly',
): number {
  if (remaining <= 0 || interestRate <= 0) return 0;
  const monthlyFraction = period === 'monthly' ? interestRate / 100 : interestRate / 100 / 12;
  return Math.round(remaining * monthlyFraction);
}

function getEffectivePaymentMonth(payment: DebtPaymentScheduleInput): string {
  if (/^\d{4}-\d{2}$/.test(payment.period_month)) return payment.period_month;
  if (/^\d{4}-\d{2}-\d{2}$/.test(payment.payment_date)) return payment.payment_date.slice(0, 7);
  return '';
}

export function buildInstallmentPlan(
  debt: DebtScheduleInput,
  payments: DebtPaymentScheduleInput[],
  today: string,
): InstallmentPlanItem[] {
  if (debt.debt_type !== 'installment' || debt.installment_months <= 0) return [];

  const totalMonths = Math.max(1, Math.min(600, Math.round(debt.installment_months)));
  const startMonth = /^\d{4}-\d{2}-\d{2}$/.test(debt.start_date)
    ? debt.start_date.slice(0, 7)
    : today.slice(0, 7);
  const startDay = /^\d{4}-\d{2}-\d{2}$/.test(debt.start_date)
    ? Number(debt.start_date.slice(8, 10))
    : 1;
  const dueDay = debt.payment_due_day > 0 ? debt.payment_due_day : startDay;

  const basePlanned = debt.installment_amount > 0
    ? Math.round(debt.installment_amount)
    : Math.round(debt.total_amount / totalMonths);

  // If start_date is already past the due_day in the starting month, the first installment starts next month
  const firstMonthDueCandidate = clampDayToMonth(
    Number(startMonth.slice(0, 4)),
    Number(startMonth.slice(5, 7)),
    dueDay,
  );
  const monthOffsetBase = /^\d{4}-\d{2}-\d{2}$/.test(debt.start_date) && firstMonthDueCandidate < debt.start_date ? 1 : 0;

  const installmentPayments = payments.filter((p) => p.payment_kind === 'installment' || p.payment_kind === 'principal');
  const usedPaymentIds = new Set<string>();
  const remindWindow = Math.max(1, debt.remind_days_before || 3);

  const items: InstallmentPlanItem[] = [];
  for (let i = 1; i <= totalMonths; i++) {
    const periodMonth = addMonthsToMonthStr(startMonth, monthOffsetBase + (i - 1));
    const [py, pm] = periodMonth.split('-').map(Number);
    const dueDate = clampDayToMonth(py, pm, dueDay);

    const plannedAmount = i === totalMonths && debt.installment_amount <= 0
      ? Math.max(0, Math.round(debt.total_amount - basePlanned * (totalMonths - 1)))
      : basePlanned;

    // 1. Match by explicit period_month
    let matched = installmentPayments.filter(
      (p) => !usedPaymentIds.has(String(p.id)) && getEffectivePaymentMonth(p) === periodMonth && (p.installment_index === 0 || p.installment_index === i),
    );
    // 2. Match by explicit installment_index
    if (matched.length === 0) {
      matched = installmentPayments.filter(
        (p) => !usedPaymentIds.has(String(p.id)) && p.installment_index === i,
      );
    }

    for (const m of matched) {
      usedPaymentIds.add(String(m.id));
    }
    const paidAmount = matched.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const firstPaymentId = matched[0] ? String(matched[0].id) : undefined;

    let status: InstallmentPlanItem['status'] = 'upcoming';
    if (paidAmount >= plannedAmount && plannedAmount > 0) {
      status = 'paid';
    } else if (paidAmount > 0 && debt.status === 'completed') {
      status = 'paid';
    } else {
      const diff = diffCalendarDays(dueDate, today);
      if (diff !== null) {
        if (diff < 0) status = 'overdue';
        else if (diff <= remindWindow) status = 'due_soon';
      }
    }

    items.push({
      index: i,
      periodMonth,
      dueDate,
      plannedAmount,
      paidAmount,
      status,
      paymentId: firstPaymentId,
    });
  }

  // Fallback chronological assignment for legacy principal payments that did not match month/index
  const leftoverPayments = installmentPayments
    .filter((p) => !usedPaymentIds.has(String(p.id)))
    .sort((a, b) => a.payment_date.localeCompare(b.payment_date));

  for (const payment of leftoverPayments) {
    const unpaidItem = items.find((item) => item.status !== 'paid');
    if (!unpaidItem) break;
    unpaidItem.paidAmount += Number(payment.amount) || 0;
    unpaidItem.paymentId ??= String(payment.id);
    if (unpaidItem.paidAmount >= unpaidItem.plannedAmount && unpaidItem.plannedAmount > 0) {
      unpaidItem.status = 'paid';
    }
  }

  return items;
}

export function computeDebtCycleStatus(
  debt: DebtScheduleInput,
  payments: DebtPaymentScheduleInput[],
  month: string,
  today: string,
): DebtCycleStatus {
  const principalPaid = payments
    .filter((p) => p.payment_kind !== 'interest')
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const remaining = Math.max(0, debt.total_amount - (debt.paid_amount ?? principalPaid));
  const monthlyInterestEstimate = estimateMonthlyInterest(
    remaining,
    debt.interest_rate,
    debt.interest_rate_period,
  );

  const interestPaymentsThisMonth = payments.filter(
    (p) => p.payment_kind === 'interest' && getEffectivePaymentMonth(p) === month,
  );
  const interestPaidAmountForMonth = interestPaymentsThisMonth.reduce(
    (sum, p) => sum + (Number(p.amount) || 0),
    0,
  );
  const isInterestPaidForMonth = interestPaymentsThisMonth.length > 0 && interestPaidAmountForMonth > 0;

  const installmentPaymentsThisMonth = payments.filter(
    (p) => p.payment_kind === 'installment' && getEffectivePaymentMonth(p) === month,
  );
  const installmentPaidAmountForMonth = installmentPaymentsThisMonth.reduce(
    (sum, p) => sum + (Number(p.amount) || 0),
    0,
  );
  const isInstallmentPaidForMonth = installmentPaymentsThisMonth.length > 0 && installmentPaidAmountForMonth > 0;

  const [my, mm] = month.split('-').map(Number);
  const nextStatementDate = debt.debt_type === 'credit' && debt.statement_day > 0 && my && mm
    ? clampDayToMonth(my, mm, debt.statement_day)
    : null;

  let nextDueDate: string | null = null;
  let reminderSeverity: DebtCycleStatus['reminderSeverity'] = 'none';
  const remindWindow = Math.max(1, debt.remind_days_before || 3);

  if (debt.status === 'completed') {
    reminderSeverity = 'paid';
  } else if (debt.debt_type === 'credit' && debt.payment_due_day > 0 && my && mm) {
    if (isInterestPaidForMonth) {
      const nextM = addMonthsToMonthStr(month, 1);
      nextDueDate = clampDayToMonth(Number(nextM.slice(0, 4)), Number(nextM.slice(5, 7)), debt.payment_due_day);
      reminderSeverity = 'paid';
    } else {
      nextDueDate = clampDayToMonth(my, mm, debt.payment_due_day);
      const diff = diffCalendarDays(nextDueDate, today);
      if (diff !== null) {
        reminderSeverity = diff < 0 ? 'overdue' : diff <= remindWindow ? 'due_soon' : 'upcoming';
      }
    }
  } else if (debt.debt_type === 'installment') {
    const plan = buildInstallmentPlan(debt, payments, today);
    const nextUnpaid = plan.find((item) => item.status !== 'paid');
    if (nextUnpaid) {
      nextDueDate = nextUnpaid.dueDate;
      reminderSeverity = nextUnpaid.status === 'overdue'
        ? 'overdue'
        : nextUnpaid.status === 'due_soon'
          ? 'due_soon'
          : 'upcoming';
    } else if (plan.length > 0) {
      reminderSeverity = 'paid';
    }
  } else if (debt.due_date) {
    nextDueDate = debt.due_date;
    const diff = diffCalendarDays(debt.due_date, today);
    if (diff !== null) {
      reminderSeverity = diff < 0 ? 'overdue' : diff <= remindWindow ? 'due_soon' : 'upcoming';
    }
  }

  const daysUntilDue = nextDueDate ? diffCalendarDays(nextDueDate, today) : null;

  return {
    monthlyInterestEstimate,
    isInterestPaidForMonth,
    interestPaidAmountForMonth,
    isInstallmentPaidForMonth,
    installmentPaidAmountForMonth,
    nextDueDate,
    nextStatementDate,
    daysUntilDue,
    reminderSeverity,
  };
}

export function buildDebtReminders(
  debts: DebtScheduleInput[],
  paymentsByDebtId: Map<string, DebtPaymentScheduleInput[]>,
  today: string,
  includeUpcomingDays = 14,
): DebtReminderItem[] {
  const month = today.slice(0, 7);
  const reminders: DebtReminderItem[] = [];

  for (const debt of debts) {
    if (debt.status !== 'active') continue;
    const debtId = String(debt.id);
    const payments = paymentsByDebtId.get(debtId) ?? [];
    const remindWindow = Math.max(1, debt.remind_days_before || 3);

    if (debt.debt_type === 'credit' && debt.payment_due_day > 0) {
      const cycle = computeDebtCycleStatus(debt, payments, month, today);
      if (!cycle.isInterestPaidForMonth && cycle.nextDueDate && cycle.daysUntilDue !== null) {
        if (cycle.daysUntilDue <= includeUpcomingDays) {
          reminders.push({
            debtId,
            debtName: debt.name,
            creditor: debt.creditor,
            direction: debt.direction,
            debtType: debt.debt_type,
            kind: 'interest',
            periodMonth: month,
            dueDate: cycle.nextDueDate,
            daysUntilDue: cycle.daysUntilDue,
            expectedAmount: cycle.monthlyInterestEstimate,
            severity: cycle.daysUntilDue < 0 ? 'overdue' : cycle.daysUntilDue <= remindWindow ? 'due_soon' : 'upcoming',
            paid: false,
            remindDaysBefore: remindWindow,
          });
        }
      }
      continue;
    }

    if (debt.debt_type === 'installment' && debt.installment_months > 0) {
      const plan = buildInstallmentPlan(debt, payments, today);
      const nextUnpaid = plan.find((item) => item.status !== 'paid');
      if (nextUnpaid) {
        const diff = diffCalendarDays(nextUnpaid.dueDate, today);
        if (diff !== null && diff <= includeUpcomingDays) {
          reminders.push({
            debtId,
            debtName: debt.name,
            creditor: debt.creditor,
            direction: debt.direction,
            debtType: debt.debt_type,
            kind: 'installment',
            periodMonth: nextUnpaid.periodMonth,
            dueDate: nextUnpaid.dueDate,
            daysUntilDue: diff,
            expectedAmount: Math.max(0, nextUnpaid.plannedAmount - nextUnpaid.paidAmount),
            severity: diff < 0 ? 'overdue' : diff <= remindWindow ? 'due_soon' : 'upcoming',
            paid: false,
            remindDaysBefore: remindWindow,
          });
        }
      }
      continue;
    }

    if (debt.due_date) {
      const diff = diffCalendarDays(debt.due_date, today);
      if (diff !== null && diff <= includeUpcomingDays) {
        const principalPaid = payments
          .filter((p) => p.payment_kind !== 'interest')
          .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
        const remaining = Math.max(0, debt.total_amount - (debt.paid_amount ?? principalPaid));
        reminders.push({
          debtId,
          debtName: debt.name,
          creditor: debt.creditor,
          direction: debt.direction,
          debtType: debt.debt_type,
          kind: 'due_date',
          periodMonth: debt.due_date.slice(0, 7),
          dueDate: debt.due_date,
          daysUntilDue: diff,
          expectedAmount: remaining,
          severity: diff < 0 ? 'overdue' : diff <= remindWindow ? 'due_soon' : 'upcoming',
          paid: false,
          remindDaysBefore: remindWindow,
        });
      }
    }
  }

  return reminders.sort((a, b) => a.daysUntilDue - b.daysUntilDue);
}
