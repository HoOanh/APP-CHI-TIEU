import type { InStatement, InValue } from '@libsql/client';
import type { StatsPeriod, StatsRange } from './stats-metrics.ts';
import { getMonthRange, shiftMonth } from '../../lib/date-range.ts';
import { UNCLASSIFIED_EXPENSE } from '../../server/schema.ts';

interface StatsQueryInput {
  ledgerId: number;
  userId: number;
  period: StatsPeriod;
  month: string;
  range: StatsRange;
  today: string;
  tag: string;
}

const PERIOD_KEY: Record<StatsPeriod, string> = {
  daily: 'e.expense_date',
  monthly: "strftime('%Y-%m', e.expense_date)",
  quarterly: "'Q' || CAST((CAST(strftime('%m', e.expense_date) AS INTEGER) + 2) / 3 AS INTEGER)",
  yearly: "strftime('%Y', e.expense_date)",
};

/** Thứ tự phần tử khớp với thứ tự kết quả của `db.batch` trong `/api/expenses/stats`. */
const SAVINGS_FLOW = `CASE
                       WHEN e.type = 'transfer' AND e.to_account_id = a.id THEN e.amount
                       WHEN e.account_id = a.id AND e.type = 'income' THEN e.amount
                       WHEN e.account_id = a.id THEN -e.amount ELSE 0 END`;

export function buildStatsQueries({ ledgerId, userId, period, month, range, today, tag }: StatsQueryInput): InStatement[] {
  const scope = (alias: string) => `(${alias}.ledger_id = ? OR (${alias}.ledger_id IS NULL AND ${alias}.user_id = ?))`;
  const scopeArgs: InValue[] = [ledgerId, userId];
  const tagSql = tag
    ? ` AND EXISTS (SELECT 1 FROM expense_tags et JOIN tags t ON t.id = et.tag_id
                    WHERE et.expense_id = e.id AND t.ledger_id = ? AND t.name = ?)`
    : '';
  const filterArgs: InValue[] = [...scopeArgs, ...(tag ? [ledgerId, tag] : [])];
  const where = `${scope('e')}${tagSql}`;
  // Không có kỳ trước thì dùng khoảng rỗng, để số cột trả về luôn như nhau.
  const previous = range.previous ?? { start: range.start, end: range.start };
  const inRange = 'e.expense_date >= ? AND e.expense_date < ?';
  const current: InValue[] = [range.start, range.end];
  const before: InValue[] = [previous.start, previous.end];

  const isDebtPayment = `EXISTS (SELECT 1 FROM debt_payments dp JOIN debts d ON d.id = dp.debt_id
                                 WHERE dp.expense_id = e.id AND d.direction = 'payable')`;

  const flow = (key: string, start: string, end: string): InStatement => ({
    sql: `SELECT ${key} AS date,
                 SUM(CASE WHEN e.type = 'income' THEN e.amount ELSE 0 END) AS income,
                 SUM(CASE WHEN e.type = 'expense' THEN e.amount ELSE 0 END) AS expense,
                 COUNT(*) AS count
          FROM expenses e
          WHERE ${where} AND e.type IN ('income', 'expense') AND ${inRange}
          GROUP BY ${key} ORDER BY ${key}`,
    args: [...filterArgs, start, end],
  });
  // Hũ và tiết kiệm theo tháng đang xem; xem theo năm thì lấy tháng hiện tại.
  const trendMonth = period === 'daily' ? month : today.slice(0, 7);
  const planMonth = getMonthRange(trendMonth);
  const previousMonth = getMonthRange(shiftMonth(month, -1));

  return [
    {
      sql: `SELECT SUM(CASE WHEN ${inRange} AND e.type = 'income' THEN e.amount ELSE 0 END) AS income,
                   SUM(CASE WHEN ${inRange} AND e.type = 'expense' THEN e.amount ELSE 0 END) AS expense,
                   COUNT(CASE WHEN ${inRange} AND e.type = 'expense' THEN 1 END) AS count,
                   SUM(CASE WHEN ${inRange} AND e.type = 'income' THEN e.amount ELSE 0 END) AS previous_income,
                   SUM(CASE WHEN ${inRange} AND e.type = 'expense' THEN e.amount ELSE 0 END) AS previous_expense,
                   SUM(CASE WHEN ${inRange} AND e.type = 'expense' AND ${isDebtPayment} THEN e.amount ELSE 0 END) AS debt_paid,
                   SUM(CASE WHEN ${inRange} AND e.type = 'expense' AND ${isDebtPayment} THEN e.amount ELSE 0 END) AS previous_debt_paid,
                   SUM(CASE WHEN ${inRange} AND e.reimburse_status = 'pending' THEN e.amount ELSE 0 END) AS pending_reimburse,
                   COUNT(CASE WHEN ${inRange} AND e.reimburse_status = 'pending' THEN 1 END) AS pending_reimburse_count,
                   SUM(CASE WHEN ${inRange} AND e.reimburse_status = 'settled' THEN e.amount ELSE 0 END) AS settled_reimburse
            FROM expenses e WHERE ${where}`,
      args: [...current, ...current, ...current, ...before, ...before, ...current, ...before, ...current, ...current, ...current, ...filterArgs],
    },
    flow(PERIOD_KEY[period], range.start, range.end),
    flow(PERIOD_KEY.daily, previousMonth.start, period === 'daily' ? previousMonth.end : previousMonth.start),
    flow(PERIOD_KEY.monthly, `${shiftMonth(trendMonth, -5)}-01`, getMonthRange(trendMonth).end),
    {
      // id 0 gộp khoản chưa có danh mục với danh mục "Chưa phân loại" có sẵn.
      sql: `SELECT CASE WHEN c.id IS NULL OR c.name = '${UNCLASSIFIED_EXPENSE}' THEN 0 ELSE c.id END AS category_key,
                   COALESCE(co.name, c.name, '${UNCLASSIFIED_EXPENSE}') AS name,
                   COALESCE(co.icon, c.icon, 'tag') AS icon,
                   COALESCE(co.color, c.color, '#64748B') AS color,
                   SUM(CASE WHEN ${inRange} THEN e.amount ELSE 0 END) AS amount,
                   COUNT(CASE WHEN ${inRange} THEN 1 END) AS count,
                   SUM(CASE WHEN ${inRange} THEN e.amount ELSE 0 END) AS previous
            FROM expenses e
            LEFT JOIN categories c ON c.id = e.category_id
            LEFT JOIN category_overrides co ON co.category_id = c.id AND co.user_id = ?
            WHERE ${where} AND e.type = 'expense' AND ((${inRange}) OR (${inRange}))
            GROUP BY category_key
            ORDER BY amount DESC, previous DESC`,
      args: [...current, ...current, ...before, userId, ...filterArgs, ...current, ...before],
    },
    {
      // Kỳ dài gộp khoản cùng tên, nếu không tiền nhà hằng tháng sẽ chiếm hết danh sách.
      sql: `SELECT e.id, e.description, ${period === 'daily' ? 'e.amount' : 'MAX(e.amount) AS amount'}, e.expense_date AS date,
                   COALESCE(co.name, c.name, '${UNCLASSIFIED_EXPENSE}') AS category_name,
                   COALESCE(co.icon, c.icon, 'tag') AS category_icon,
                   COALESCE(co.color, c.color, '#64748B') AS category_color
            FROM expenses e
            LEFT JOIN categories c ON c.id = e.category_id
            LEFT JOIN category_overrides co ON co.category_id = c.id AND co.user_id = ?
            WHERE ${where} AND e.type = 'expense' AND ${inRange}
            ${period === 'daily' ? '' : "GROUP BY LOWER(TRIM(e.description)), e.category_id"}
            ORDER BY amount DESC, date DESC LIMIT 5`,
      args: [userId, ...filterArgs, ...current],
    },
    {
      sql: `SELECT MAX(e.description) AS description, COUNT(*) AS count, SUM(e.amount) AS amount
            FROM expenses e
            WHERE ${where} AND e.type = 'expense' AND ${inRange} AND TRIM(e.description) <> ''
            GROUP BY LOWER(TRIM(e.description))
            HAVING COUNT(*) >= 3
            ORDER BY amount DESC LIMIT 5`,
      args: [...filterArgs, ...current],
    },
    {
      // Khớp cách tính tổng số dư ví ở trang Tổng quan.
      sql: `SELECT
              COALESCE((SELECT SUM(a.initial_balance) FROM accounts a WHERE a.ledger_id = ? AND a.archived = 0), 0)
              + COALESCE((SELECT SUM(
                  CASE WHEN e.type = 'income' THEN e.amount ELSE -e.amount END)
                  FROM expenses e JOIN accounts a ON a.id = e.account_id AND a.ledger_id = e.ledger_id AND a.archived = 0
                  WHERE e.ledger_id = ?), 0)
              + COALESCE((SELECT SUM(e.amount)
                  FROM expenses e JOIN accounts a ON a.id = e.to_account_id AND a.ledger_id = e.ledger_id AND a.archived = 0
                  WHERE e.ledger_id = ? AND e.type = 'transfer'), 0)
              + COALESCE((SELECT SUM(CASE WHEN e.type = 'income' THEN e.amount WHEN e.type = 'expense' THEN -e.amount ELSE 0 END)
                  FROM expenses e WHERE ${scope('e')} AND (e.account_id IS NULL OR e.ledger_id IS NULL)), 0) AS balance`,
      args: [ledgerId, ledgerId, ledgerId, ...scopeArgs],
    },
    {
      sql: `SELECT AVG(total) AS average FROM (
              SELECT SUM(e.amount) AS total FROM expenses e
              WHERE ${scope('e')} AND e.type = 'expense' AND ${inRange}
              GROUP BY strftime('%Y-%m', e.expense_date))`,
      args: [...scopeArgs, `${shiftMonth(today.slice(0, 7), -3)}-01`, `${today.slice(0, 7)}-01`],
    },
    {
      sql: `SELECT t.id, t.name, t.color,
                   SUM(CASE WHEN e.type = 'income' THEN e.amount ELSE 0 END) AS income,
                   SUM(CASE WHEN e.type = 'expense' THEN e.amount ELSE 0 END) AS expense,
                   COUNT(*) AS count
            FROM tags t
            JOIN expense_tags et ON et.tag_id = t.id
            JOIN expenses e ON e.id = et.expense_id
            WHERE t.ledger_id = ? AND ${inRange}
            GROUP BY t.id
            ORDER BY income + expense DESC, t.name`,
      args: [ledgerId, ...current],
    },
    {
      sql: `SELECT d.direction, COUNT(*) AS count,
                   SUM(MAX(0, d.total_amount - COALESCE((
                     SELECT SUM(dp.amount) FROM debt_payments dp
                     WHERE dp.debt_id = d.id AND dp.payment_kind <> 'interest'), 0))) AS remaining
            FROM debts d WHERE ${scope('d')} AND d.status = 'active'
            GROUP BY d.direction`,
      args: scopeArgs,
    },
    {
      sql: `SELECT SUM(dp.amount) AS total
            FROM debt_payments dp JOIN debts d ON d.id = dp.debt_id
            WHERE ${scope('d')} AND d.direction = 'payable' AND dp.payment_kind = 'interest'
              AND dp.payment_date >= ? AND dp.payment_date < ?`,
      args: [...scopeArgs, ...current],
    },
    {
      sql: `SELECT COUNT(*) AS jars, COALESCE(SUM(budget), 0) AS budget, COALESCE(SUM(spent), 0) AS spent,
                   COALESCE(SUM(spent > budget), 0) AS over_jars
            FROM (
              SELECT b.budget_amount + COALESCE(b.rollover_amount, 0) AS budget,
                     COALESCE((SELECT SUM(e.amount) FROM expenses e
                       WHERE (e.ledger_id = ? OR (e.ledger_id IS NULL AND e.user_id = ?)) AND e.type = 'expense' AND e.category_id = b.category_id
                         AND e.expense_date >= ? AND e.expense_date < ?), 0) AS spent
              FROM budget_jars b
              WHERE (b.ledger_id = ? OR (b.ledger_id IS NULL AND b.user_id = ?)) AND b.month = ?
            )`,
      args: [ledgerId, userId, planMonth.start, planMonth.end, ledgerId, userId, trendMonth],
    },
    {
      sql: `SELECT COUNT(*) AS accounts, COALESCE(SUM(initial_balance + moved), 0) AS balance, COALESCE(SUM(moved_month), 0) AS moved_month
            FROM (
              SELECT a.id, a.initial_balance,
                     COALESCE(SUM(${SAVINGS_FLOW}), 0) AS moved,
                     COALESCE(SUM(CASE WHEN e.expense_date >= ? AND e.expense_date < ? THEN ${SAVINGS_FLOW} END), 0) AS moved_month
              FROM accounts a
              LEFT JOIN expenses e ON e.ledger_id = a.ledger_id AND (e.account_id = a.id OR e.to_account_id = a.id)
              WHERE a.ledger_id = ? AND a.archived = 0 AND a.type = 'savings'
              GROUP BY a.id
            )`,
      args: [planMonth.start, planMonth.end, ledgerId],
    },
  ];
}
