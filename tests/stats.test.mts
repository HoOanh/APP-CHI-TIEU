import test from 'node:test';
import assert from 'node:assert/strict';
import { debtPaidNote } from '../src/lib/debt-paid-note.ts';
import { createClient } from '@libsql/client';
import {
  buildCumulative,
  buildInsights,
  fillPeriods,
  forecastMonth,
  getYearRange,
  layoutTreemap,
  spendingByWeekday,
  splitHundredNote,
  type FlowPoint,
} from '../src/features/stats/stats-metrics.ts';
import { buildStatsQueries } from '../src/features/stats/stats-queries.ts';
import { getComparableRange, getMonthRange } from '../src/lib/date-range.ts';
import { initializeDatabase } from '../src/server/schema.ts';

const december = { start: '2026-12-01', end: '2027-01-01' };
const days = (amount: (day: number) => number, until = 31): FlowPoint[] =>
  fillPeriods([], 'daily', december).map((point, index) => ({ ...point, expense: index < until ? amount(index + 1) : 0 }));

test('getYearRange so năm đang chạy với cùng số ngày năm trước', () => {
  assert.deepEqual(getYearRange(2026, '2026-12-25').previous, { start: '2025-01-01', end: '2025-12-26', label: 'cùng kỳ năm trước' });
  assert.equal(getYearRange(2025, '2026-12-25').previous?.end, '2025-01-01');
  assert.equal(getYearRange(2028, '2028-02-28').previous?.end, '2027-03-01');
  assert.equal(getYearRange(2026, '2026-12-31').previous?.label, 'năm trước');
});

test('fillPeriods đủ mốc cho từng kỳ', () => {
  const year = { start: '2026-01-01', end: '2027-01-01' };
  assert.equal(fillPeriods([], 'daily', december).length, 31);
  assert.equal(fillPeriods([], 'monthly', year).length, 12);
  assert.deepEqual(fillPeriods([], 'yearly', { start: '2022-01-01', end: '2027-01-01' }).map((point) => point.date), ['2022', '2023', '2024', '2025', '2026']);
});

test('dự báo không nhân khoản lớn một lần lên cả tháng', () => {
  const points = days((day) => (day === 2 ? 5_000_000 : 100_000), 20);
  // 5.000.000 + 19 × 100.000 đã chi, cộng 11 ngày × 100.000
  assert.equal(forecastMonth(points, '2026-12-20'), 8_000_000);
  assert.equal(forecastMonth(points, '2026-12-05'), null);
  assert.equal(forecastMonth(points, '2026-12-31'), null);
});

test('buildCumulative dừng đường tháng này ở hôm nay và nối sang dự báo', () => {
  const points = buildCumulative(days(() => 100_000, 20), days(() => 50_000).slice(0, 30), '2026-12-20');
  assert.equal(points.length, 31);
  assert.equal(points[19].current, 2_000_000);
  assert.equal(points[19].forecast, 2_000_000);
  assert.equal(points[20].current, null);
  assert.equal(points[30].forecast, 3_100_000);
  assert.equal(points[29].previous, 1_500_000);
  assert.equal(points[30].previous, null);
});

test('buildInsights nêu danh mục tăng, giảm và chi vượt thu', () => {
  const category = { icon: 'tag', color: '#64748B', count: 1 };
  const insights = buildInsights({
    period: 'monthly', today: '2026-12-25', income: 1_000_000, expense: 2_000_000, previousExpense: 1_500_000,
    previousLabel: 'cùng kỳ năm trước', previousMonthExpense: 0, days: [], topExpenses: [], repeats: [],
    categories: [
      { ...category, id: '1', name: 'Mua sắm', amount: 1_500_000, previous: 500_000 },
      { ...category, id: '2', name: 'Ăn uống', amount: 480_000, previous: 500_000 },
      { ...category, id: '3', name: 'Giải trí', amount: 0, previous: 500_000 },
    ],
  });
  assert.deepEqual(insights.map((insight) => [insight.id, insight.categoryId]), [['deficit', undefined], ['increase', '1'], ['decrease', '3']]);
});

test('splitHundredNote luôn cộng đúng 100.000đ', () => {
  const category = (id: string, amount: number) => ({ id, name: id, icon: 'tag', color: '#64748B', count: 1, amount, previous: 0 });
  const items = [category('a', 333), category('b', 222), category('c', 111), category('d', 60), category('e', 7), category('f', 3)];
  const surplus = splitHundredNote(items, 1000, 736);
  assert.deepEqual(surplus.map((part) => part.id), ['a', 'b', 'c', 'd', 'rest', 'kept']);
  assert.equal(surplus.reduce((sum, part) => sum + part.share, 0), 100_000);
  const deficit = splitHundredNote(items, 100, 736);
  assert.equal(deficit.some((part) => part.isKept), false);
  assert.equal(deficit.reduce((sum, part) => sum + part.share, 0), 100_000);
  assert.deepEqual(splitHundredNote([], 0, 0), []);
});

test('layoutTreemap giữ đúng tỷ lệ diện tích và không tràn khung', () => {
  const amounts = [55, 35, 25, 12, 9, 6, 1];
  const tiles = layoutTreemap(amounts.map((amount) => ({ amount })), 1.7);
  const total = amounts.reduce((sum, amount) => sum + amount, 0);
  assert.equal(tiles.length, amounts.length);
  for (const tile of tiles) {
    assert.ok(Math.abs((tile.width * tile.height) / 10_000 - tile.item.amount / total) < 1e-9);
    assert.ok(tile.x >= -1e-9 && tile.y >= -1e-9 && tile.x + tile.width <= 100 + 1e-6 && tile.y + tile.height <= 100 + 1e-6);
  }
});

test('spendingByWeekday lấy mức thường gặp, khoản lớn một lần không làm lệch', () => {
  // 1/12/2026 là thứ Ba; tiền nhà rơi vào thứ Tư ngày 2.
  const amounts = spendingByWeekday(days((day) => (day === 2 ? 5_000_000 : day % 7 === 5 ? 300_000 : 100_000)), '2026-12-31');
  assert.deepEqual(amounts, [100_000, 100_000, 100_000, 100_000, 100_000, 300_000, 100_000]);
  assert.equal(spendingByWeekday(days(() => 1), '2026-12-10'), null);
});

test('câu truy vấn thống kê tách đúng kỳ, tag, danh mục và số dư', async () => {
  const db = createClient({ url: ':memory:' });
  await initializeDatabase(db);
  await db.executeMultiple(`
    INSERT INTO users (id, email, name) VALUES (1, 'stats@example.com', 'S');
    INSERT INTO ledgers (id, owner_id, name, kind) VALUES (1, 1, 'Ví', 'personal');
    INSERT INTO accounts (id, ledger_id, user_id, name, initial_balance, archived) VALUES (1, 1, 1, 'Chính', 1000, 0), (2, 1, 1, 'Cũ', 500, 1);
    INSERT INTO accounts (id, ledger_id, user_id, name, type, initial_balance) VALUES (3, 1, 1, 'Hũ', 'savings', 0);
    INSERT INTO categories (id, user_id, ledger_id, name) VALUES (901, 1, 1, 'Danh mục A');
    INSERT INTO budget_jars (user_id, ledger_id, category_id, month, budget_amount) VALUES (1, 1, 901, '2026-12', 250);
    INSERT INTO expenses (id, user_id, ledger_id, account_id, to_account_id, amount, description, category_id, expense_date, type) VALUES
      (1, 1, 1, 1, NULL, 100, 'Cà phê', 901, '2026-12-03', 'expense'),
      (2, 1, 1, 1, NULL, 100, 'cà phê', 901, '2026-12-04', 'expense'),
      (3, 1, 1, 1, NULL, 100, 'cà phê ', 901, '2026-12-05', 'expense'),
      (4, 1, 1, 1, NULL, 5000, 'Lương', NULL, '2026-12-01', 'income'),
      (5, 1, 1, 1, NULL, 40, 'Trong cùng kỳ', 901, '2026-11-10', 'expense'),
      (6, 1, 1, 1, NULL, 60, 'Sau cùng kỳ', 901, '2026-11-28', 'expense'),
      (7, 1, 1, 1, 2, 200, 'Sang ví cũ', NULL, '2026-12-06', 'transfer'),
      (8, 1, 1, 2, NULL, 70, 'Từ ví cũ', NULL, '2026-12-07', 'expense'),
      (9, 1, 1, 1, 3, 25, 'Bỏ hũ', NULL, '2026-11-09', 'transfer'),
      (10, 1, 1, 1, 3, 30, 'Bỏ hũ', NULL, '2026-12-09', 'transfer');
    INSERT INTO tags (id, ledger_id, name) VALUES (1, 1, 'dulich');
    INSERT INTO expense_tags (expense_id, tag_id) VALUES (1, 1);
    INSERT INTO debts (id, user_id, ledger_id, name, total_amount, start_date, due_date, direction) VALUES
      (1, 1, 1, 'Vay', 9000, '2026-10-01', '', 'payable'), (2, 1, 1, 'Cho vay', 9000, '2026-10-01', '', 'receivable');
    INSERT INTO debt_payments (user_id, ledger_id, debt_id, expense_id, amount, payment_date) VALUES
      (1, 1, 1, 2, 100, '2026-12-04'), (1, 1, 1, NULL, 55, '2026-12-04'), (1, 1, 1, 5, 40, '2026-11-10'), (1, 1, 2, 4, 5000, '2026-12-01');
  `);
  const comparable = getComparableRange('2026-12', '2026-12-25');
  const input = {
    ledgerId: 1, userId: 1, period: 'daily' as const, month: '2026-12', today: '2026-12-25', tag: '',
    range: { ...getMonthRange('2026-12'), previous: { start: comparable.prevStart, end: comparable.prevEnd, label: '' } },
  };
  const [totals, , previousDays, trend, categories, top, repeats, balance, average] = await db.batch(buildStatsQueries(input), 'read');
  assert.equal(Number(totals.rows[0].expense), 370);
  assert.equal(Number(totals.rows[0].previous_expense), 40);
  // Chỉ tính khoản trả nợ đã ghi vào ví; khoản không ghi ví và tiền thu nợ về không tính.
  assert.deepEqual([totals.rows[0].debt_paid, totals.rows[0].previous_debt_paid].map(Number), [100, 40]);
  assert.equal(previousDays.rows.length, 2);
  assert.deepEqual(trend.rows.map((row) => row.date), ['2026-11', '2026-12']);
  assert.deepEqual(categories.rows.map((row) => [Number(row.category_key), Number(row.amount), Number(row.previous)]), [[901, 300, 40], [0, 70, 0]]);
  assert.equal(Number(top.rows[0].amount), 100);
  assert.equal(Number(repeats.rows[0].amount), 300);
  // 1000 + 5000 − 300 (tháng 12) − 100 (tháng 11) − 200 chuyển sang ví đã lưu trữ; khoản chi từ ví lưu trữ không tính.
  assert.equal(Number(balance.rows[0].balance), 5400);
  assert.equal(Number(average.rows[0].average), 100);

  const [jars, savings] = (await db.batch(buildStatsQueries(input), 'read')).slice(12);
  assert.deepEqual([jars.rows[0].jars, jars.rows[0].budget, jars.rows[0].spent, jars.rows[0].over_jars].map(Number), [1, 250, 300, 1]);
  assert.deepEqual([savings.rows[0].accounts, savings.rows[0].balance, savings.rows[0].moved_month].map(Number), [1, 55, 30]);

  const year = { ...input, period: 'monthly' as const, range: { start: '2026-01-01', end: '2027-01-01' } };
  const topOfYear = (await db.batch(buildStatsQueries(year), 'read'))[5];
  assert.deepEqual(topOfYear.rows.map((row) => Number(row.amount)), [100, 70, 60, 40]);

  const tagged = await db.batch(buildStatsQueries({ ...input, tag: 'dulich' }), 'read');
  assert.equal(Number(tagged[0].rows[0].expense), 100);
  assert.equal(Number(tagged[0].rows[0].income), 0);
});

test('ghi chú trả nợ tách đúng phần chi còn lại', () => {
  const now = { expense: 19_950_000, debtPaid: 5_650_000 };
  assert.equal(debtPaidNote(now, { expense: 12_000_000, debtPaid: 0 }), 'Trong đó trả nợ 5.650.000đ. Không tính trả nợ thì chi tăng 19%.');
  assert.equal(debtPaidNote(now, null), 'Trong đó trả nợ 5.650.000đ.');
  assert.equal(debtPaidNote({ expense: 9, debtPaid: 0 }, { expense: 9, debtPaid: 0 }), null);
  assert.equal(debtPaidNote({ expense: 90, debtPaid: 0 }, { expense: 150, debtPaid: 50 }), 'Kỳ này chưa trả nợ. Không tính trả nợ thì chi giảm 10%.');
});
