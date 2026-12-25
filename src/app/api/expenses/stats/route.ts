import { NextRequest, NextResponse } from 'next/server';
import type { Row } from '@libsql/client';
import { fillPeriods, getYearRange, type FlowPoint, type StatsPeriod, type StatsRange } from '@/features/stats/stats-metrics';
import { buildStatsQueries } from '@/features/stats/stats-queries';
import type { StatsResponse } from '@/features/stats/types';
import { normalizeTagName } from '@/features/transactions/tags';
import { getComparableRange, getMonthRange, shiftMonth } from '@/lib/date-range';
import { getCurrentMonth, getVietnamToday } from '@/lib/utils';
import { getCurrentUser } from '@/server/current-user';
import { getDb } from '@/server/db';
import { assertLedgerAccess, LedgerAccessError } from '@/server/ledger-access';
import { getUserLedgerContext } from '@/server/ledger-context';

const PERIODS: StatsPeriod[] = ['daily', 'monthly', 'quarterly', 'yearly'];

function getRange(period: StatsPeriod, month: string, year: number, today: string): StatsRange {
  if (period === 'daily') {
    const { prevStart, prevEnd } = getComparableRange(month, today);
    const range = getMonthRange(month);
    return { ...range, previous: { start: prevStart, end: prevEnd, label: prevEnd < range.start ? 'cùng kỳ tháng trước' : 'tháng trước' } };
  }
  if (period === 'yearly') {
    const currentYear = Number(today.slice(0, 4));
    return { start: `${currentYear - 4}-01-01`, end: `${currentYear + 1}-01-01` };
  }
  return getYearRange(year, today);
}

const toFlow = (row: Row): FlowPoint => ({
  date: String(row.date),
  income: Number(row.income) || 0,
  expense: Number(row.expense) || 0,
  count: Number(row.count) || 0,
});

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const params = request.nextUrl.searchParams;
  const today = getVietnamToday();
  const period = PERIODS.find((item) => item === (params.get('period') ?? 'daily'));
  const month = params.get('month') ?? getCurrentMonth();
  const year = params.get('year') ?? today.slice(0, 4);
  if (!period || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !/^\d{4}$/.test(year)) {
    return NextResponse.json({ error: 'Kỳ thống kê không hợp lệ.' }, { status: 400 });
  }
  const rawTag = params.get('tag')?.trim() ?? '';
  const tag = rawTag && rawTag !== 'all' ? normalizeTagName(rawTag) : '';

  try {
    const db = await getDb();
    const ctx = await getUserLedgerContext(db, user.id);
    await assertLedgerAccess(db, user.id, ctx.ledgerId, 'viewer');
    const range = getRange(period, month, Number(year), today);
    const [totals, byDate, previousByDate, trend, categories, topExpenses, repeats, balance, average, tags, debts, interest, jars, savings] = await db.batch(
      buildStatsQueries({ ledgerId: ctx.ledgerId, userId: user.id, period, month, range, today, tag }),
      'read',
    );

    const total = totals.rows[0];
    const trendMonth = period === 'daily' ? month : today.slice(0, 7);
    const payable = debts.rows.find((row) => row.direction !== 'receivable');
    const receivable = debts.rows.find((row) => row.direction === 'receivable');
    const body: StatsResponse = {
      today,
      ledgerKind: ctx.activeLedgerKind,
      ledgerName: ctx.activeLedgerName,
      tagsEnabled: ctx.modules.tags_and_reimburse || ctx.activeLedgerKind === 'business',
      summary: {
        income: Number(total?.income) || 0,
        expense: Number(total?.expense) || 0,
        debtPaid: Number(total?.debt_paid) || 0,
        count: Number(total?.count) || 0,
        previous: range.previous
          ? {
              income: Number(total?.previous_income) || 0,
              expense: Number(total?.previous_expense) || 0,
              debtPaid: Number(total?.previous_debt_paid) || 0,
              label: range.previous.label,
            }
          : null,
      },
      liquidBalance: Number(balance.rows[0]?.balance) || 0,
      averageMonthlyExpense: Math.round(Number(average.rows[0]?.average) || 0),
      byDate: fillPeriods(byDate.rows.map(toFlow), period, range),
      previousByDate: period === 'daily'
        ? fillPeriods(previousByDate.rows.map(toFlow), 'daily', getMonthRange(shiftMonth(month, -1)))
        : [],
      trend: fillPeriods(trend.rows.map(toFlow), 'monthly', { start: `${shiftMonth(trendMonth, -5)}-01`, end: getMonthRange(trendMonth).end }),
      categories: categories.rows.map((row) => ({
        id: String(row.category_key),
        name: String(row.name).trim(),
        icon: String(row.icon),
        color: String(row.color),
        amount: Number(row.amount) || 0,
        count: Number(row.count) || 0,
        previous: Number(row.previous) || 0,
      })),
      topExpenses: topExpenses.rows.map((row) => ({
        id: String(row.id),
        description: String(row.description || row.category_name).trim(),
        amount: Number(row.amount) || 0,
        date: String(row.date),
        categoryName: String(row.category_name).trim(),
        categoryIcon: String(row.category_icon),
        categoryColor: String(row.category_color),
      })),
      repeats: repeats.rows.map((row) => ({
        description: String(row.description).trim(),
        count: Number(row.count) || 0,
        amount: Number(row.amount) || 0,
      })),
      debts: {
        payable: Number(payable?.remaining) || 0,
        payableCount: Number(payable?.count) || 0,
        receivable: Number(receivable?.remaining) || 0,
        interestPaid: Number(interest.rows[0]?.total) || 0,
      },
      budget: {
        jars: Number(jars.rows[0]?.jars) || 0,
        overJars: Number(jars.rows[0]?.over_jars) || 0,
        amount: Number(jars.rows[0]?.budget) || 0,
        spent: Number(jars.rows[0]?.spent) || 0,
      },
      savings: {
        accounts: Number(savings.rows[0]?.accounts) || 0,
        balance: Number(savings.rows[0]?.balance) || 0,
        movedThisMonth: Number(savings.rows[0]?.moved_month) || 0,
      },
      business: {
        pendingReimburse: Number(total?.pending_reimburse) || 0,
        pendingReimburseCount: Number(total?.pending_reimburse_count) || 0,
        settledReimburse: Number(total?.settled_reimburse) || 0,
        byTag: tags.rows.map((row) => ({
          id: Number(row.id),
          name: String(row.name),
          color: String(row.color || '#64748b'),
          income: Number(row.income) || 0,
          expense: Number(row.expense) || 0,
          count: Number(row.count) || 0,
        })),
      },
    };
    return NextResponse.json(body, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    if (error instanceof LedgerAccessError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('[expense-stats]', error);
    return NextResponse.json({ error: 'Failed to get stats' }, { status: 500 });
  }
}
