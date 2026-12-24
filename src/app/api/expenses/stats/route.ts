import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/server/current-user';
import { getDb } from '@/server/db';
import {
  buildDebtReminders,
  buildInstallmentPlan,
  computeDebtCycleStatus,
  type DebtDirection,
  type DebtPaymentKind,
  type DebtPaymentScheduleInput,
  type DebtScheduleInput,
  type DebtType,
  type InterestRatePeriod,
} from '@/features/debts/debt-schedule';
import { assertLedgerAccess, LedgerAccessError } from '@/server/ledger-access';
import { ensureUserLedgerAndAccount } from '@/server/ledger-context';
import { UNCLASSIFIED_EXPENSE } from '@/server/schema';
import { normalizeTagName } from '@/features/transactions/tags';
import { getCurrentMonth, getVietnamToday } from '@/lib/utils';

type Period = 'daily' | 'monthly' | 'quarterly' | 'yearly';

interface Range {
  start: string;
  end: string;
  comparisonStart?: string;
  comparisonEnd?: string;
  comparisonLabel?: string;
}

interface DateSeriesRow {
  date: string;
  total: number;
  income_total: number;
  count: number;
}

function monthRange(month: string): Range {
  const [year, value] = month.split('-').map(Number);
  const next = new Date(Date.UTC(year, value, 1));
  const previous = new Date(Date.UTC(year, value - 2, 1));
  return {
    start: `${month}-01`,
    end: `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-01`,
    comparisonStart: `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, '0')}-01`,
    comparisonEnd: `${month}-01`,
    comparisonLabel: 'so với tháng trước',
  };
}

function getRange(period: Period, month: string, year: string): Range {
  if (period === 'daily') return monthRange(month);
  const selectedYear = Number(year);
  if (period === 'yearly') {
    const currentYear = Number(getVietnamToday().slice(0, 4));
    return { start: `${currentYear - 4}-01-01`, end: `${currentYear + 1}-01-01` };
  }
  return {
    start: `${selectedYear}-01-01`,
    end: `${selectedYear + 1}-01-01`,
    comparisonStart: `${selectedYear - 1}-01-01`,
    comparisonEnd: `${selectedYear}-01-01`,
    comparisonLabel: 'so với năm trước',
  };
}

function fillMonthDays(rows: DateSeriesRow[], month: string): DateSeriesRow[] {
  const values = new Map(rows.map((row) => [row.date, row]));
  const [year, selectedMonth] = month.split('-').map(Number);
  const days = new Date(Date.UTC(year, selectedMonth, 0)).getUTCDate();
  return Array.from({ length: days }, (_, index) => {
    const date = `${month}-${String(index + 1).padStart(2, '0')}`;
    const match = values.get(date);
    return {
      date,
      total: match?.total ?? 0,
      income_total: match?.income_total ?? 0,
      count: match?.count ?? 0,
    };
  });
}

export async function GET(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const period = (request.nextUrl.searchParams.get('period') || 'daily') as Period;
    const month = request.nextUrl.searchParams.get('month') || getCurrentMonth();
    const year = request.nextUrl.searchParams.get('year') || getVietnamToday().slice(0, 4);
    const rawTag = request.nextUrl.searchParams.get('tag')?.trim() || '';
    const activeTag = rawTag && rawTag !== 'all' ? normalizeTagName(rawTag) : '';
    const range = getRange(period, month, year);
    const db = await getDb();

    let ledgerId = user.activeLedgerId;
    let ledgerKind = user.activeLedgerKind ?? 'personal';
    let ledgerName = user.activeLedgerName ?? 'Ví cá nhân';
    if (!ledgerId) {
      const ctx = await ensureUserLedgerAndAccount(db, user.id);
      ledgerId = ctx.ledgerId;
      ledgerKind = ctx.ledgerKind;
      ledgerName = ctx.ledgerName;
      await assertLedgerAccess(db, user.id, ledgerId, 'viewer');
    }

    const tagSql = activeTag
      ? ` AND EXISTS (
            SELECT 1 FROM expense_tags et
            JOIN tags t ON t.id = et.tag_id
            WHERE et.expense_id = e.id AND t.ledger_id = ? AND t.name = ?
          )`
      : '';
    const tagArgs: Array<string | number> = activeTag ? [ledgerId, activeTag] : [];
    const baseArgs: Array<string | number> = [ledgerId, user.id, range.start, range.end, ...tagArgs];
    const scopeSql = '(e.ledger_id = ? OR (e.ledger_id IS NULL AND e.user_id = ?))';

    const dateExpr = period === 'daily'
      ? 'e.expense_date'
      : period === 'monthly'
        ? "strftime('%Y-%m', e.expense_date)"
        : period === 'quarterly'
          ? "'Q' || CAST((CAST(strftime('%m', e.expense_date) AS INTEGER) + 2) / 3 AS INTEGER)"
          : "strftime('%Y', e.expense_date)";

    const dateQuery = `
      SELECT ${dateExpr} AS date,
             COALESCE(SUM(CASE WHEN e.type = 'expense' THEN e.amount ELSE 0 END), 0) AS total,
             COALESCE(SUM(CASE WHEN e.type = 'income' THEN e.amount ELSE 0 END), 0) AS income_total,
             COUNT(CASE WHEN e.type IN ('expense', 'income') THEN 1 END) AS count
      FROM expenses e
      WHERE ${scopeSql} AND e.type IN ('expense', 'income') AND e.expense_date >= ? AND e.expense_date < ?${tagSql}
      GROUP BY date
      ORDER BY date
    `;

    const [
      totalResult,
      categoryResult,
      byDateResult,
      previousResult,
      balancesResult,
      tagBreakdownResult,
      debtsResult,
      debtPaymentsResult,
      recurringPendingResult,
    ] = await Promise.all([
      db.execute({
        sql: `SELECT
                COALESCE(SUM(CASE WHEN e.type = 'expense' THEN e.amount ELSE 0 END), 0) AS total,
                COALESCE(SUM(CASE WHEN e.type = 'income' THEN e.amount ELSE 0 END), 0) AS income_total,
                COUNT(CASE WHEN e.type = 'expense' THEN 1 END) AS count,
                COALESCE(SUM(CASE WHEN COALESCE(e.reimburse_status, 'none') = 'pending' THEN e.amount ELSE 0 END), 0) AS pending_reimburse_total,
                COUNT(CASE WHEN COALESCE(e.reimburse_status, 'none') = 'pending' THEN 1 END) AS pending_reimburse_count,
                COALESCE(SUM(CASE WHEN COALESCE(e.reimburse_status, 'none') = 'settled' THEN e.amount ELSE 0 END), 0) AS settled_reimburse_total
              FROM expenses e
              WHERE ${scopeSql} AND e.expense_date >= ? AND e.expense_date < ?${tagSql}`,
        args: baseArgs,
      }),
      db.execute({
        sql: `SELECT COALESCE(co.name, c.name, '${UNCLASSIFIED_EXPENSE}') AS category_name,
                     COALESCE(co.icon, c.icon, 'tag') AS category_icon,
                     COALESCE(co.color, c.color, '#64748B') AS category_color,
                     SUM(e.amount) AS total, COUNT(*) AS count
              FROM expenses e
              LEFT JOIN categories c ON c.id = e.category_id
              LEFT JOIN category_overrides co ON co.category_id = c.id AND co.user_id = ?
              WHERE ${scopeSql}
                AND e.type = 'expense' AND e.expense_date >= ? AND e.expense_date < ?${tagSql}
              GROUP BY COALESCE(c.id, 0), COALESCE(co.name, c.name, '${UNCLASSIFIED_EXPENSE}'), COALESCE(co.icon, c.icon, 'tag'), COALESCE(co.color, c.color, '#64748B')
              ORDER BY total DESC LIMIT 8`,
        args: [user.id, ...baseArgs],
      }),
      db.execute({ sql: dateQuery, args: baseArgs }),
      range.comparisonStart && range.comparisonEnd
        ? db.execute({
            sql: `SELECT COALESCE(SUM(e.amount), 0) AS total
                  FROM expenses e
                  WHERE ${scopeSql} AND e.type = 'expense' AND e.expense_date >= ? AND e.expense_date < ?${tagSql}`,
            args: [ledgerId, user.id, range.comparisonStart, range.comparisonEnd, ...tagArgs],
          })
        : Promise.resolve(null),
      db.execute({
        sql: `SELECT
                COALESCE((SELECT SUM(initial_balance) FROM accounts WHERE ledger_id = ? AND archived = 0), 0)
                + COALESCE((SELECT SUM(CASE WHEN e.type = 'income' THEN e.amount WHEN e.type = 'expense' THEN -e.amount ELSE 0 END)
                            FROM expenses e WHERE ${scopeSql}), 0) AS net_worth`,
        args: [ledgerId, ledgerId, user.id],
      }),
      db.execute({
        sql: `SELECT t.id AS tag_id, t.name AS tag_name, t.color AS tag_color,
                     COALESCE(SUM(CASE WHEN e.type = 'income' THEN e.amount ELSE 0 END), 0) AS income,
                     COALESCE(SUM(CASE WHEN e.type = 'expense' THEN e.amount ELSE 0 END), 0) AS expense,
                     COUNT(e.id) AS count
              FROM tags t
              LEFT JOIN expense_tags et ON et.tag_id = t.id
              LEFT JOIN expenses e ON e.id = et.expense_id AND e.expense_date >= ? AND e.expense_date < ?
              WHERE t.ledger_id = ?
              GROUP BY t.id, t.name, t.color
              HAVING count > 0 OR COALESCE(income, 0) > 0 OR COALESCE(expense, 0) > 0
              ORDER BY (income + expense) DESC, t.name ASC`,
        args: [range.start, range.end, ledgerId],
      }),
      db.execute({
        sql: `SELECT d.*
              FROM debts d
              WHERE (d.ledger_id = ? OR (d.ledger_id IS NULL AND d.user_id = ?))
              ORDER BY CASE WHEN d.status = 'active' THEN 0 ELSE 1 END, d.created_at DESC`,
        args: [ledgerId, user.id],
      }),
      db.execute({
        sql: `SELECT dp.id, dp.debt_id, dp.amount, dp.payment_date, dp.payment_kind, dp.period_month, dp.installment_index
              FROM debt_payments dp
              JOIN debts d ON d.id = dp.debt_id
              WHERE (d.ledger_id = ? OR (d.ledger_id IS NULL AND d.user_id = ?))`,
        args: [ledgerId, user.id],
      }),
      db.execute({
        sql: `SELECT o.id, o.due_date, r.title, r.amount, r.type, r.debt_id
              FROM recurring_occurrences o
              JOIN recurring_rules r ON r.id = o.rule_id
              WHERE r.ledger_id = ? AND o.status = 'pending' AND r.enabled = 1
              ORDER BY o.due_date ASC`,
        args: [ledgerId],
      }),
    ]);

    const total = Number(totalResult.rows[0]?.total) || 0;
    const incomeTotal = Number(totalResult.rows[0]?.income_total) || 0;
    const netSavings = incomeTotal - total;
    const savingRatePercent = incomeTotal > 0 ? Math.round((netSavings / incomeTotal) * 100) : 0;
    const liquidBalance = Number(balancesResult.rows[0]?.net_worth) || 0;
    const burnRateMonthly = period === 'daily'
      ? total
      : period === 'monthly' || period === 'quarterly'
        ? Math.round(total / 12)
        : Math.round(total / 60);
    const runwayMonths = burnRateMonthly > 0 && liquidBalance > 0
      ? Math.round((liquidBalance / burnRateMonthly) * 10) / 10
      : null;

    const rawDates: DateSeriesRow[] = byDateResult.rows.map((row) => ({
      date: String(row.date),
      total: Number(row.total) || 0,
      income_total: Number(row.income_total) || 0,
      count: Number(row.count) || 0,
    }));
    const byDate = period === 'daily' ? fillMonthDays(rawDates, month) : rawDates;
    const days = period === 'daily'
      ? new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()
      : byDate.length || 1;

    const marginPercent = incomeTotal > 0
      ? Math.round((netSavings / incomeTotal) * 1000) / 10
      : null;
    const byTag = tagBreakdownResult.rows.map((row) => {
      const inc = Number(row.income) || 0;
      const exp = Number(row.expense) || 0;
      return {
        tag_id: Number(row.tag_id),
        tag_name: String(row.tag_name),
        tag_color: String(row.tag_color || '#64748b'),
        income: inc,
        expense: exp,
        net: inc - exp,
        count: Number(row.count) || 0,
      };
    });

    const today = getVietnamToday();
    const targetMonth = period === 'daily' ? month : today.slice(0, 7);
    const isCurrentMonthPeriod = period === 'daily' && month === today.slice(0, 7);
    const elapsedDays = period === 'daily'
      ? (isCurrentMonthPeriod ? Math.max(1, Number(today.slice(8, 10)) || 1) : days)
      : days;

    let dailyJarAverage: number | null = null;
    if (period === 'daily') {
      const dailyJarRes = await db.execute({
        sql: `SELECT COUNT(DISTINCT b.id) AS jar_count,
                     COALESCE(SUM(e.amount), 0) AS jar_spent
              FROM budget_jars b
              LEFT JOIN expenses e ON (e.ledger_id = b.ledger_id OR (b.ledger_id IS NULL AND e.user_id = b.user_id))
                AND e.category_id = b.category_id
                AND e.type = 'expense'
                AND e.expense_date >= ? AND e.expense_date < ?
              WHERE (b.ledger_id = ? OR (b.ledger_id IS NULL AND b.user_id = ?))
                AND b.month = ?
                AND b.budget_basis = 'daily'`,
        args: [range.start, range.end, ledgerId, user.id, month],
      });
      const jarCount = Number(dailyJarRes.rows[0]?.jar_count) || 0;
      const jarSpent = Number(dailyJarRes.rows[0]?.jar_spent) || 0;
      if (jarCount > 0) {
        dailyJarAverage = Math.round(jarSpent / elapsedDays);
      }
    }

    // Build debt overview & payment reminders
    const paymentsByDebt = new Map<string, DebtPaymentScheduleInput[]>();
    let interestPaidInPeriod = 0;
    for (const row of debtPaymentsResult.rows) {
      const debtId = String(row.debt_id);
      const pDate = String(row.payment_date || '');
      const pKind = (row.payment_kind === 'interest' || row.payment_kind === 'installment'
        ? row.payment_kind
        : 'principal') as DebtPaymentKind;
      const amt = Number(row.amount) || 0;
      if (pKind === 'interest' && pDate >= range.start && pDate < range.end) {
        interestPaidInPeriod += amt;
      }
      const list = paymentsByDebt.get(debtId) ?? [];
      list.push({
        id: Number(row.id),
        debt_id: debtId,
        amount: amt,
        payment_date: pDate,
        payment_kind: pKind,
        period_month: String(row.period_month || ''),
        installment_index: Number(row.installment_index) || 0,
      });
      paymentsByDebt.set(debtId, list);
    }

    const debtInputs: DebtScheduleInput[] = debtsResult.rows.map((row) => ({
      id: Number(row.id),
      name: String(row.name),
      creditor: String(row.creditor || ''),
      direction: (row.direction === 'receivable' ? 'receivable' : 'payable') as DebtDirection,
      debt_type: (row.debt_type === 'credit' || row.debt_type === 'installment' ? row.debt_type : 'standard') as DebtType,
      total_amount: Number(row.total_amount) || 0,
      interest_rate: Number(row.interest_rate) || 0,
      interest_rate_period: (row.interest_rate_period === 'monthly' ? 'monthly' : 'yearly') as InterestRatePeriod,
      statement_day: Number(row.statement_day) || 0,
      payment_due_day: Number(row.payment_due_day) || 0,
      installment_months: Number(row.installment_months) || 0,
      installment_amount: Number(row.installment_amount) || 0,
      remind_days_before: Number(row.remind_days_before ?? 3),
      start_date: String(row.start_date || ''),
      due_date: String(row.due_date || ''),
      status: row.status === 'completed' ? 'completed' : 'active',
    }));

    let payableTotal = 0;
    let payablePaid = 0;
    let payableActiveCount = 0;
    let payableCompletedCount = 0;
    let receivableTotal = 0;
    let receivablePaid = 0;
    let receivableActiveCount = 0;

    const creditLoans: Array<{
      id: string;
      name: string;
      creditor: string;
      remaining: number;
      statement_day: number;
      payment_due_day: number;
      monthly_interest_estimate: number;
      interest_paid_for_month: number;
      paid_for_month: boolean;
      severity: string;
    }> = [];

    const installmentLoans: Array<{
      id: string;
      name: string;
      creditor: string;
      total_months: number;
      paid_months: number;
      monthly_amount: number;
      next_due_date: string | null;
      paid_for_month: boolean;
      severity: string;
    }> = [];

    for (const d of debtInputs) {
      const pList = paymentsByDebt.get(String(d.id)) ?? [];
      const principalPaid = pList
        .filter((p) => p.payment_kind !== 'interest')
        .reduce((sum, p) => sum + p.amount, 0);
      const remaining = Math.max(0, d.total_amount - principalPaid);

      if (d.direction === 'receivable') {
        receivableTotal += d.total_amount;
        receivablePaid += principalPaid;
        if (d.status === 'active') receivableActiveCount += 1;
      } else {
        payableTotal += d.total_amount;
        payablePaid += principalPaid;
        if (d.status === 'active') payableActiveCount += 1;
        else payableCompletedCount += 1;
      }

      if (d.status === 'active' && d.debt_type === 'credit') {
        const cycle = computeDebtCycleStatus(d, pList, targetMonth, today);
        creditLoans.push({
          id: String(d.id),
          name: d.name,
          creditor: d.creditor,
          remaining,
          statement_day: d.statement_day,
          payment_due_day: d.payment_due_day,
          monthly_interest_estimate: cycle.monthlyInterestEstimate,
          interest_paid_for_month: cycle.interestPaidAmountForMonth,
          paid_for_month: cycle.isInterestPaidForMonth,
          severity: cycle.reminderSeverity,
        });
      } else if (d.status === 'active' && d.debt_type === 'installment') {
        const plan = buildInstallmentPlan(d, pList, today);
        const cycle = computeDebtCycleStatus(d, pList, targetMonth, today);
        const paidMonths = plan.filter((i) => i.status === 'paid').length;
        const monthlyAmt = d.installment_amount > 0
          ? d.installment_amount
          : d.installment_months > 0
            ? Math.round(d.total_amount / d.installment_months)
            : 0;
        installmentLoans.push({
          id: String(d.id),
          name: d.name,
          creditor: d.creditor,
          total_months: d.installment_months || plan.length,
          paid_months: paidMonths,
          monthly_amount: monthlyAmt,
          next_due_date: cycle.nextDueDate,
          paid_for_month: cycle.isInstallmentPaidForMonth,
          severity: cycle.reminderSeverity,
        });
      }
    }

    const debtReminders = buildDebtReminders(debtInputs, paymentsByDebt, today, 30);
    const paymentReminders = [
      ...debtReminders.map((r) => ({
        id: `debt-${r.debtId}-${r.kind}-${r.periodMonth}`,
        source: 'debt' as const,
        debt_id: r.debtId,
        title: r.debtName,
        subtitle: r.creditor,
        kind: r.kind,
        due_date: r.dueDate,
        days_until_due: r.daysUntilDue,
        amount: r.expectedAmount,
        severity: r.severity,
        href: `/debts/${r.debtId}`,
      })),
      ...recurringPendingResult.rows.map((r) => {
        const dueDate = String(r.due_date);
        const diff = Math.round(
          (Date.parse(`${dueDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
        );
        return {
          id: `rec-${String(r.id)}`,
          source: 'recurring' as const,
          debt_id: r.debt_id ? String(r.debt_id) : null,
          title: String(r.title),
          subtitle: 'Nhắc hẹn định kỳ',
          kind: String(r.type),
          due_date: dueDate,
          days_until_due: Number.isFinite(diff) ? diff : 0,
          amount: Number(r.amount) || 0,
          severity: diff < 0 ? 'overdue' : diff <= 3 ? 'due_soon' : 'upcoming',
          href: '/?recurring=pending',
        };
      }),
    ].sort((a, b) => a.days_until_due - b.days_until_due);

    return NextResponse.json(
      {
        total,
        income_total: incomeTotal,
        net_savings: netSavings,
        saving_rate_percent: savingRatePercent,
        liquid_balance: liquidBalance,
        runway_months: runwayMonths,
        ledgerKind,
        ledgerName,
        tagsEnabled: Boolean(user.modules.tags_and_reimburse || ledgerKind === 'business'),
        activeTag: activeTag || null,
        pnl: {
          revenue: incomeTotal,
          operating_expense: total,
          gross_profit: netSavings,
          margin_percent: marginPercent,
          pending_reimburse_total: Number(totalResult.rows[0]?.pending_reimburse_total) || 0,
          pending_reimburse_count: Number(totalResult.rows[0]?.pending_reimburse_count) || 0,
          settled_reimburse_total: Number(totalResult.rows[0]?.settled_reimburse_total) || 0,
          by_tag: byTag,
        },
        count: Number(totalResult.rows[0]?.count) || 0,
        daily_average: dailyJarAverage ?? Math.round(total / elapsedDays),
        daily_jar_average: dailyJarAverage,
        by_category: categoryResult.rows,
        by_date: byDate,
        previous_total: Number(previousResult?.rows[0]?.total) || 0,
        comparison_label: range.comparisonLabel || '',
        today_expense: byDate.find((d) => d.date === today)?.total ?? 0,
        debt_overview: {
          target_month: targetMonth,
          payable_total: payableTotal,
          payable_paid: payablePaid,
          payable_remaining: Math.max(0, payableTotal - payablePaid),
          payable_active_count: payableActiveCount,
          payable_completed_count: payableCompletedCount,
          receivable_total: receivableTotal,
          receivable_paid: receivablePaid,
          receivable_remaining: Math.max(0, receivableTotal - receivablePaid),
          receivable_active_count: receivableActiveCount,
          interest_paid_in_period: interestPaidInPeriod,
          credit_loans: creditLoans,
          installment_loans: installmentLoans,
        },
        payment_reminders: paymentReminders,
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    if (error instanceof LedgerAccessError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('[expense-stats]', error);
    return NextResponse.json({ error: 'Failed to get stats' }, { status: 500 });
  }
}
