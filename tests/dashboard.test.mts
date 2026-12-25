import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient, type Client } from '@libsql/client';
import {
  buildJarAlerts,
  computeDailyPlan,
  getWeekRange,
  groupSpending,
} from '../src/features/home/dashboard-metrics.ts';
import { placeFlexibleBlocks, type DashboardLayoutInput } from '../src/features/home/dashboard-layout.ts';
import { buildDashboardQueries } from '../src/features/home/dashboard-queries.ts';
import { getComparableRange } from '../src/lib/date-range.ts';
import { initializeDatabase } from '../src/server/schema.ts';

const daily = {
  id: 1,
  category_name: 'Ăn uống',
  month: '2026-12',
  budget_amount: 4_030_000,
  budget_basis: 'daily',
  daily_amount: 130_000,
  warning_percent: 80,
  spent_amount: 2_925_000,
  today_spent: 50_000,
};

test('getComparableRange compares a running month with the same days of the previous month', () => {
  assert.deepEqual(getComparableRange('2026-12', '2026-12-24'), { prevStart: '2026-11-01', prevEnd: '2026-11-25' });
  // Tháng 2 ngắn hơn: không tràn sang tháng 3.
  assert.deepEqual(getComparableRange('2026-03', '2026-03-30'), { prevStart: '2026-02-01', prevEnd: '2026-03-01' });
  // Ngày cuối tháng và tháng đã qua thì so trọn tháng.
  assert.deepEqual(getComparableRange('2026-02', '2026-02-28'), { prevStart: '2026-01-01', prevEnd: '2026-02-01' });
  assert.deepEqual(getComparableRange('2026-10', '2026-12-24'), { prevStart: '2026-09-01', prevEnd: '2026-10-01' });
  assert.deepEqual(getComparableRange('2026-01', '2026-01-05'), { prevStart: '2025-12-01', prevEnd: '2025-12-06' });
});

test('getWeekRange starts on Monday, including on Sundays and across months', () => {
  assert.deepEqual(getWeekRange('2026-12-24'), { start: '2026-12-21', endExclusive: '2026-12-28' });
  assert.deepEqual(getWeekRange('2026-12-27'), { start: '2026-12-21', endExclusive: '2026-12-28' });
  assert.deepEqual(getWeekRange('2026-12-01'), { start: '2026-11-30', endExclusive: '2026-12-07' });
});

test('computeDailyPlan spreads unspent money over the remaining days', () => {
  const plan = computeDailyPlan([daily], '2026-12', '2026-12-24');
  assert.equal(plan?.remaining, 80_000);
  assert.equal(plan?.over, 0);
  assert.equal(plan?.averagePerDay, 125_000);
  assert.equal(plan?.surplus, 115_000);
  assert.equal(plan?.safePerDay, 144_375);
});

test('computeDailyPlan never lets one jar pay for another jar that is over', () => {
  const plan = computeDailyPlan(
    [
      { ...daily, spent_amount: 3_065_000, today_spent: 190_000 },
      { ...daily, id: 2, category_name: 'Cà phê', budget_amount: 930_000, daily_amount: 30_000, spent_amount: 600_000, today_spent: 0 },
    ],
    '2026-12',
    '2026-12-24',
  );
  assert.equal(plan?.over, 60_000);
  assert.equal(plan?.remaining, 30_000);
  assert.deepEqual(plan?.jars.map((jar) => jar.remaining), [-60_000, 30_000]);
  // (4.030.000 − 3.065.000 + 930.000 − 600.000) / 7 ngày
  assert.equal(plan?.nextSafePerDay, 185_000);
});

test('computeDailyPlan handles first day, last day, other months and missing daily jars', () => {
  const first = computeDailyPlan([{ ...daily, spent_amount: 50_000 }], '2026-12', '2026-12-01');
  assert.equal(first?.averagePerDay, null);
  assert.equal(computeDailyPlan([daily], '2026-12', '2026-12-31')?.nextSafePerDay, null);
  assert.equal(computeDailyPlan([{ ...daily, month: '2026-11' }], '2026-11', '2026-12-24'), null);
  assert.equal(computeDailyPlan([{ ...daily, budget_basis: 'monthly' }], '2026-12', '2026-12-24'), null);
});

test('buildJarAlerts returns one alert per jar, overspent jars first', () => {
  const monthly = { month: '2026-12', budget_basis: 'monthly', warning_percent: 80 };
  const alerts = buildJarAlerts(
    [
      { ...monthly, id: 1, category_name: 'Xe', budget_amount: 1_000_000, spent_amount: 850_000 },
      { ...monthly, id: 2, category_name: 'Nhậu', budget_amount: 3_000_000, spent_amount: 1_150_000, frequency_limit: 1, frequency_period: 'week', week_count: 2 },
      { ...monthly, id: 3, category_name: 'Vợ', budget_amount: 1_200_000, spent_amount: 1_500_000 },
      // Chưa chi lần nào thì chưa phải cảnh báo.
      { ...monthly, id: 4, category_name: 'Spa', budget_amount: 500_000, spent_amount: 0, frequency_limit: 1, frequency_period: 'month', month_count: 0 },
    ],
    '2026-12-24',
  );
  assert.deepEqual(alerts.map(({ name, kind }) => [name, kind]), [['Vợ', 'over'], ['Nhậu', 'frequency'], ['Xe', 'near']]);
  assert.equal(alerts[1].count, 2);
});

test('groupSpending keeps the total equal to the sum of every category', () => {
  const items = [5, 9, 1, 7, 3, 2, 4].map((amount, index) => ({ id: String(index), name: `N${index}`, color: '#64748B', amount }));
  const grouped = groupSpending(items);
  assert.equal(grouped.total, 31);
  assert.deepEqual(grouped.top.map((item) => item.amount), [9, 7, 5, 4, 3]);
  assert.equal(grouped.otherCount, 2);
  assert.equal(grouped.otherAmount, 3);
  // Không gộp thành "1 nhóm khác" khi chỉ thừa đúng một nhóm.
  assert.equal(groupSpending(items.slice(0, 6)).otherCount, 0);
});

async function seededDb(): Promise<Client> {
  const db = createClient({ url: ':memory:' });
  await initializeDatabase(db);
  await db.batch([
    "INSERT INTO users (id, email, name) VALUES (1, 'home@test.local', 'User')",
    "INSERT INTO ledgers (id, owner_id, name, kind) VALUES (1, 1, 'Cá nhân', 'personal'), (2, 1, 'Gia đình', 'family')",
    `INSERT INTO accounts (id, ledger_id, user_id, name, type, initial_balance, archived) VALUES
       (1, 1, 1, 'Tiền mặt', 'cash', 1000000, 0), (2, 1, 1, 'Ví cũ', 'ewallet', 500000, 1), (3, 2, 1, 'Quỹ', 'bank', 0, 0)`,
  ]);
  const categories = await db.execute("SELECT id FROM categories WHERE user_id IS NULL AND kind = 'expense' ORDER BY id LIMIT 7");
  const ids = categories.rows.map((row) => Number(row.id));
  const spend = (ledger: number, account: number | null, amount: number, date: string, category: number | null, type = 'expense') => db.execute({
    sql: `INSERT INTO expenses (user_id, ledger_id, account_id, amount, description, category_id, expense_date, type)
          VALUES (1, ?, ?, ?, 'x', ?, ?, ?)`,
    args: [ledger, account, amount, category, date, type],
  });
  for (const id of ids) await spend(1, 1, 10_000, '2026-12-10', id);
  await spend(1, 2, 200_000, '2026-12-02', ids[0]);
  await spend(1, null, 30_000, '2026-12-03', null);
  await spend(1, 1, 40_000, '2026-11-24', ids[0]);
  await spend(1, 1, 70_000, '2026-11-25', ids[0]);
  await spend(2, 3, 999_000, '2026-12-24', ids[0]);
  await db.execute({
    sql: `INSERT INTO budget_jars (user_id, ledger_id, category_id, month, budget_amount, frequency_limit, frequency_period)
          VALUES (1, 1, ?, '2026-12', 1000000, 1, 'week')`,
    args: [ids[0]],
  });
  return db;
}

test('Dashboard queries return totals that agree with each other', async () => {
  const db = await seededDb();
  const [summary, accounts, , budgets, categories, days] = await db.batch(
    buildDashboardQueries({ ledgerId: 1, userId: 1, month: '2026-12', today: '2026-12-24' }),
    'read',
  );
  const expense = Number(summary.rows[0].expense);
  assert.equal(expense, 300_000);
  // Chỉ so tới 24/11, không lấy khoản ngày 25/11.
  assert.equal(Number(summary.rows[0].prev_expense), 40_000);
  // Đủ mọi danh mục, không cắt ở 6.
  assert.equal(categories.rows.length, 8);
  assert.equal(categories.rows.reduce((sum, row) => sum + Number(row.spent_amount), 0), expense);
  assert.equal(days.rows.reduce((sum, row) => sum + Number(row.amount), 0), expense);
  // Ví đã lưu trữ và chi tiêu của nó đều nằm ngoài tổng; khoản chưa gắn ví vẫn được trừ.
  assert.deepEqual(accounts.rows.map((row) => Number(row.balance)), [820_000]);
  assert.equal(Number(summary.rows[0].unassigned_net), -30_000);
  assert.equal(Number(budgets.rows[0].spent_amount), 210_000);
});

test('Debt payments stay inside total spending and are reported separately', async () => {
  const db = await seededDb();
  await db.batch([
    "INSERT INTO debts (id, user_id, ledger_id, name, total_amount, start_date, due_date, direction) VALUES (1, 1, 1, 'Vay', 900000, '2026-10-01', '', 'payable')",
    "INSERT INTO debt_payments (user_id, ledger_id, debt_id, expense_id, amount, payment_date) SELECT 1, 1, 1, id, amount, expense_date FROM expenses WHERE amount IN (200000, 40000, 70000)",
  ]);
  const [summary] = await db.batch(buildDashboardQueries({ ledgerId: 1, userId: 1, month: '2026-12', today: '2026-12-24' }), 'read');
  const row = summary.rows[0];
  assert.deepEqual([row.expense, row.debt_paid, row.prev_debt_paid].map(Number), [300_000, 200_000, 40_000]);
});

test('Weekly jar count includes days of the same week that fall in the previous month', async () => {
  const db = await seededDb();
  await db.execute(`INSERT INTO expenses (user_id, ledger_id, account_id, amount, description, category_id, expense_date, type)
                    SELECT 1, 1, 1, 5000, 'x', category_id, '2026-11-30', 'expense' FROM budget_jars`);
  const results = await db.batch(buildDashboardQueries({ ledgerId: 1, userId: 1, month: '2026-12', today: '2026-12-02' }), 'read');
  const jar = results[3].rows[0];
  assert.equal(Number(jar.week_count), 2);
  assert.equal(Number(jar.month_count), 2);
  assert.equal(Number(jar.spent_amount), 210_000);
});

test('Weekly insight is read per ledger', async () => {
  const db = await seededDb();
  await db.execute("INSERT INTO ai_insights (user_id, period, period_start, period_end, content) VALUES (1, 'week:1', '2026-12-18', '2026-12-24', 'riêng')");
  const read = async (ledgerId: number) => {
    const results = await db.batch(buildDashboardQueries({ ledgerId, userId: 1, month: '2026-12', today: '2026-12-24' }), 'read');
    return results[results.length - 1].rows.length;
  };
  assert.equal(await read(1), 1);
  assert.equal(await read(2), 0);
});

test('desktop đưa khối linh hoạt vào cột ngắn hơn', () => {
  const empty: DashboardLayoutInput = {
    isCurrentMonth: true, dailyJars: 0, hasSpending: true, overspentJars: 0,
    transactionDates: Array.from({ length: 12 }, (_, index) => `2026-12-${20 - Math.floor(index / 3)}`), upcoming: 0, wallets: 0, insight: '',
  };
  assert.deepEqual([placeFlexibleBlocks(empty).weekly, placeFlexibleBlocks(empty).transactions], ['right', 6]);
  const crowdedRight = placeFlexibleBlocks({ ...empty, dailyJars: 4, upcoming: 6 });
  assert.equal(crowdedRight.weekly, 'left');
  assert.ok(crowdedRight.transactions > 6);
  assert.equal(placeFlexibleBlocks({ ...empty, transactionDates: [] }).transactions, 0);
});
