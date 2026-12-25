import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/server/current-user';
import { buildJarAlerts, computeDailyPlan } from '@/features/home/dashboard-metrics';
import { buildDashboardQueries } from '@/features/home/dashboard-queries';
import { getDb } from '@/server/db';
import {
  buildDebtReminders,
  type DebtPaymentScheduleInput,
  type DebtScheduleInput,
} from '@/features/debts/debt-schedule';
import { assertLedgerAccess, LedgerAccessError } from '@/server/ledger-access';
import { getUserLedgerContext } from '@/server/ledger-context';
import { UNCLASSIFIED_EXPENSE } from '@/server/schema';
import { getCurrentMonth, getVietnamToday } from '@/lib/utils';

export async function GET(request: NextRequest) {
  const startedAt = performance.now();
  const user = await getCurrentUser();
  const authenticatedAt = performance.now();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const month = request.nextUrl.searchParams.get('month') ?? getCurrentMonth();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return NextResponse.json({ error: 'Tháng không hợp lệ.' }, { status: 400 });
  }

  try {
    const db = await getDb();
    const ctx = await getUserLedgerContext(db, user.id);
    await assertLedgerAccess(db, user.id, ctx.ledgerId, 'viewer');
    const databaseReadyAt = performance.now();
    const today = getVietnamToday();

    const [
      summaryResult,
      accountsResult,
      recentResult,
      budgetResult,
      categoryResult,
      dailyResult,
      debtResult,
      paymentResult,
      insightResult,
    ] = await db.batch(buildDashboardQueries({ ledgerId: ctx.ledgerId, userId: user.id, month, today }), 'read');
    const queriedAt = performance.now();

    const row = summaryResult.rows[0];
    const accounts = accountsResult.rows.map((acc) => ({
      id: Number(acc.id),
      name: String(acc.name),
      type: String(acc.type),
      is_default: Number(acc.is_default) === 1,
      balance: Number(acc.balance) || 0,
    }));

    const jars = budgetResult.rows.map((budget) => ({
      id: String(budget.id),
      category_name: String(budget.category_name || UNCLASSIFIED_EXPENSE),
      month: String(budget.month || month),
      budget_amount: Number(budget.budget_amount) || 0,
      rollover_amount: Number(budget.rollover_amount) || 0,
      budget_basis: String(budget.budget_basis || 'monthly'),
      daily_amount: Number(budget.daily_amount) || 0,
      daily_limit: Number(budget.daily_limit) || 0,
      warning_percent: Number(budget.warning_percent) || 101,
      frequency_limit: Number(budget.frequency_limit) || 0,
      frequency_period: String(budget.frequency_period || ''),
      spent_amount: Number(budget.spent_amount) || 0,
      today_spent: Number(budget.today_spent) || 0,
      today_count: Number(budget.today_count) || 0,
      week_count: Number(budget.week_count) || 0,
      month_count: Number(budget.month_count) || 0,
    }));

    const paymentsByDebt = new Map<string, DebtPaymentScheduleInput[]>();
    for (const payment of paymentResult.rows) {
      const debtId = String(payment.debt_id);
      const list = paymentsByDebt.get(debtId) ?? [];
      list.push({
        id: Number(payment.id),
        debt_id: debtId,
        amount: Number(payment.amount) || 0,
        payment_date: String(payment.payment_date || ''),
        payment_kind: payment.payment_kind === 'interest' || payment.payment_kind === 'installment' ? payment.payment_kind : 'principal',
        period_month: String(payment.period_month || ''),
        installment_index: Number(payment.installment_index) || 0,
      });
      paymentsByDebt.set(debtId, list);
    }
    const debts = debtResult.rows.map((debt): DebtScheduleInput => ({
      id: Number(debt.id),
      name: String(debt.name),
      creditor: String(debt.creditor || ''),
      direction: debt.direction === 'receivable' ? 'receivable' : 'payable',
      debt_type: debt.debt_type === 'credit' || debt.debt_type === 'installment' ? debt.debt_type : 'standard',
      total_amount: Number(debt.total_amount) || 0,
      interest_rate: Number(debt.interest_rate) || 0,
      interest_rate_period: debt.interest_rate_period === 'monthly' ? 'monthly' : 'yearly',
      statement_day: Number(debt.statement_day) || 0,
      payment_due_day: Number(debt.payment_due_day) || 0,
      installment_months: Number(debt.installment_months) || 0,
      installment_amount: Number(debt.installment_amount) || 0,
      remind_days_before: Number(debt.remind_days_before ?? 3),
      start_date: String(debt.start_date || ''),
      due_date: String(debt.due_date || ''),
      status: 'active',
    }));

    const insightRow = insightResult.rows[0];
    const latestInsight = insightRow
      ? {
          id: Number(insightRow.id),
          period_start: String(insightRow.period_start),
          period_end: String(insightRow.period_end),
          content: String(insightRow.content),
          created_at: String(insightRow.created_at),
        }
      : null;

    return NextResponse.json({
      today,
      summary: {
        walletBalance: accounts.reduce((sum, acc) => sum + acc.balance, 0) + (Number(row?.unassigned_net) || 0),
        income: Number(row?.income) || 0,
        expense: Number(row?.expense) || 0,
        prevExpense: Number(row?.prev_expense) || 0,
        debtPaid: Number(row?.debt_paid) || 0,
        prevDebtPaid: Number(row?.prev_debt_paid) || 0,
      },
      dailyPlan: computeDailyPlan(jars, month, today),
      jarAlerts: buildJarAlerts(jars, today),
      dailySpending: Object.fromEntries(dailyResult.rows.map((day) => [String(day.date), Number(day.amount) || 0])),
      debtReminders: buildDebtReminders(debts, paymentsByDebt, today, 7).map((reminder) => ({
        debtId: reminder.debtId,
        name: reminder.debtName,
        direction: reminder.direction,
        dueDate: reminder.dueDate,
        amount: reminder.expectedAmount,
      })),
      ledger: {
        id: ctx.ledgerId,
        name: ctx.activeLedgerName,
        kind: ctx.activeLedgerKind,
        role: ctx.activeLedgerRole,
        isShared: ctx.activeLedgerKind !== 'personal',
      },
      accounts,
      modules: ctx.modules,
      recent: recentResult.rows,
      categorySpending: categoryResult.rows.map((category) => ({
        id: String(category.category_key),
        name: String(category.name),
        color: String(category.color),
        amount: Number(category.spent_amount) || 0,
      })),
      latestInsight,
    }, {
      headers: {
        'Cache-Control': 'private, no-store',
        'Server-Timing': [
          `auth;dur=${(authenticatedAt - startedAt).toFixed(1)}`,
          `db_ready;dur=${(databaseReadyAt - authenticatedAt).toFixed(1)}`,
          `query;dur=${(queriedAt - databaseReadyAt).toFixed(1)}`,
        ].join(', '),
      },
    });
  } catch (error) {
    if (error instanceof LedgerAccessError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('[dashboard]', error);
    return NextResponse.json({ error: 'Failed to fetch dashboard' }, { status: 500 });
  }
}
