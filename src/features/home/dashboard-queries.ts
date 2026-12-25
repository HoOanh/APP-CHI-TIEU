import type { InStatement } from '@libsql/client';
import { getWeekRange } from './dashboard-metrics.ts';
import { getComparableRange, getMonthRange } from '../../lib/date-range.ts';
import { UNCLASSIFIED_EXPENSE } from '../../server/schema.ts';

interface DashboardQueryInput {
  ledgerId: number;
  userId: number;
  month: string;
  today: string;
}

const LEDGER_SCOPE = (alias: string) => `(${alias}.ledger_id = ? OR (${alias}.ledger_id IS NULL AND ${alias}.user_id = ?))`;

const IS_DEBT_PAYMENT = `EXISTS (SELECT 1 FROM debt_payments dp JOIN debts d ON d.id = dp.debt_id
                WHERE dp.expense_id = e.id AND d.direction = 'payable')`;

/** Thứ tự phần tử khớp với thứ tự kết quả của `db.batch` trong `/api/dashboard`. */
export function buildDashboardQueries({ ledgerId, userId, month, today }: DashboardQueryInput): InStatement[] {
  const { start, end } = getMonthRange(month);
  const { prevStart, prevEnd } = getComparableRange(month, today);
  const week = getWeekRange(today);
  const scope = [ledgerId, userId];
  const spendFrom = month === today.slice(0, 7) && week.start < start ? week.start : start;
  const spendTo = month === today.slice(0, 7) && week.endExclusive > end ? week.endExclusive : end;

  return [
    {
      // unassigned_net: giao dịch chưa gắn ví nào, nên không nằm trong số dư của ví nào.
      sql: `SELECT
              COALESCE(SUM(CASE
                WHEN e.account_id IS NOT NULL AND e.ledger_id IS NOT NULL THEN 0
                WHEN e.type = 'income' THEN e.amount
                WHEN e.type = 'expense' THEN -e.amount ELSE 0 END), 0) AS unassigned_net,
              COALESCE(SUM(CASE WHEN e.expense_date >= ? AND e.expense_date < ? AND e.type = 'income' THEN e.amount ELSE 0 END), 0) AS income,
              COALESCE(SUM(CASE WHEN e.expense_date >= ? AND e.expense_date < ? AND e.type = 'expense' THEN e.amount ELSE 0 END), 0) AS expense,
              COALESCE(SUM(CASE WHEN e.expense_date >= ? AND e.expense_date < ? AND e.type = 'expense' THEN e.amount ELSE 0 END), 0) AS prev_expense,
              COALESCE(SUM(CASE WHEN e.expense_date >= ? AND e.expense_date < ? AND e.type = 'expense' AND ${IS_DEBT_PAYMENT} THEN e.amount ELSE 0 END), 0) AS debt_paid,
              COALESCE(SUM(CASE WHEN e.expense_date >= ? AND e.expense_date < ? AND e.type = 'expense' AND ${IS_DEBT_PAYMENT} THEN e.amount ELSE 0 END), 0) AS prev_debt_paid
            FROM expenses e
            WHERE ${LEDGER_SCOPE('e')}`,
      args: [start, end, start, end, prevStart, prevEnd, start, end, prevStart, prevEnd, ...scope],
    },
    {
      sql: `SELECT a.id, a.name, a.type, a.is_default,
                   (
                     a.initial_balance
                     + COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.ledger_id = a.ledger_id AND e.account_id = a.id AND e.type = 'income'), 0)
                     - COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.ledger_id = a.ledger_id AND e.account_id = a.id AND e.type = 'expense'), 0)
                     + COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.ledger_id = a.ledger_id AND e.to_account_id = a.id AND e.type = 'transfer'), 0)
                     - COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.ledger_id = a.ledger_id AND e.account_id = a.id AND e.type = 'transfer'), 0)
                   ) AS balance
            FROM accounts a
            WHERE a.ledger_id = ? AND a.archived = 0
            ORDER BY a.is_default DESC, a.id ASC`,
      args: [ledgerId],
    },
    {
      sql: `SELECT e.id, e.amount, e.description, e.expense_date AS date, e.type,
                   COALESCE(co.name, c.name, '${UNCLASSIFIED_EXPENSE}') AS category_name,
                   COALESCE(co.icon, c.icon, 'tag') AS category_icon,
                   COALESCE(co.color, c.color, '#64748B') AS category_color,
                   a1.name AS account_name, a2.name AS to_account_name,
                   cu.name AS created_by_name,
                   CASE WHEN e.type = 'expense' AND e.category_id IS NOT NULL AND EXISTS (
                     SELECT 1 FROM budget_jars b
                     WHERE ${LEDGER_SCOPE('b')}
                       AND b.category_id = e.category_id
                       AND b.month = strftime('%Y-%m', e.expense_date)
                   ) THEN 1 ELSE 0 END AS in_budget_jar
            FROM expenses e
            LEFT JOIN categories c ON c.id = e.category_id
            LEFT JOIN category_overrides co ON co.category_id = c.id AND co.user_id = ?
            LEFT JOIN accounts a1 ON a1.id = e.account_id
            LEFT JOIN accounts a2 ON a2.id = e.to_account_id
            LEFT JOIN users cu ON cu.id = COALESCE(e.created_by_user_id, e.user_id)
            WHERE ${LEDGER_SCOPE('e')} AND e.expense_date < ?
            ORDER BY e.expense_date DESC, e.id DESC LIMIT 12`,
      args: [...scope, userId, ...scope, end],
    },
    {
      sql: `SELECT b.id, b.month, b.budget_amount, b.rollover_amount, b.warning_percent, b.budget_basis, b.daily_amount, b.daily_limit,
                   b.frequency_limit, b.frequency_period,
                   COALESCE(co.name, c.name) AS category_name,
                   COALESCE(SUM(CASE WHEN e.expense_date >= ? AND e.expense_date < ? THEN e.amount ELSE 0 END), 0) AS spent_amount,
                   COALESCE(SUM(CASE WHEN e.expense_date = ? THEN e.amount ELSE 0 END), 0) AS today_spent,
                   COUNT(CASE WHEN e.expense_date = ? THEN 1 END) AS today_count,
                   COUNT(CASE WHEN e.expense_date >= ? AND e.expense_date < ? THEN 1 END) AS week_count,
                   COUNT(CASE WHEN e.expense_date >= ? AND e.expense_date < ? THEN 1 END) AS month_count
            FROM budget_jars b
            LEFT JOIN categories c ON c.id = b.category_id
            LEFT JOIN category_overrides co ON co.category_id = c.id AND co.user_id = ?
            LEFT JOIN expenses e ON (e.ledger_id = b.ledger_id OR (b.ledger_id IS NULL AND e.user_id = b.user_id))
              AND e.category_id = b.category_id
              AND e.type = 'expense' AND e.expense_date >= ? AND e.expense_date < ?
            WHERE ${LEDGER_SCOPE('b')} AND b.month = ?
            GROUP BY b.id, COALESCE(co.name, c.name)
            ORDER BY spent_amount DESC`,
      args: [start, end, today, today, week.start, week.endExclusive, start, end, userId, spendFrom, spendTo, ...scope, month],
    },
    {
      // id 0 gộp khoản chưa có danh mục với danh mục "Chưa phân loại" có sẵn.
      sql: `SELECT CASE WHEN c.id IS NULL OR c.name = '${UNCLASSIFIED_EXPENSE}' THEN 0 ELSE c.id END AS category_key,
                   COALESCE(co.name, c.name, '${UNCLASSIFIED_EXPENSE}') AS name,
                   COALESCE(co.color, c.color, '#64748B') AS color,
                   SUM(e.amount) AS spent_amount
            FROM expenses e
            LEFT JOIN categories c ON c.id = e.category_id
            LEFT JOIN category_overrides co ON co.category_id = c.id AND co.user_id = ?
            WHERE ${LEDGER_SCOPE('e')}
              AND e.type = 'expense' AND e.expense_date >= ? AND e.expense_date < ?
            GROUP BY category_key
            ORDER BY spent_amount DESC`,
      args: [userId, ...scope, start, end],
    },
    {
      sql: `SELECT e.expense_date AS date, SUM(e.amount) AS amount
            FROM expenses e
            WHERE ${LEDGER_SCOPE('e')}
              AND e.type = 'expense' AND e.expense_date >= ? AND e.expense_date < ?
            GROUP BY e.expense_date ORDER BY e.expense_date`,
      args: [...scope, spendFrom, spendTo],
    },
    {
      sql: `SELECT d.id, d.name, d.creditor, d.direction, d.debt_type, d.total_amount, d.interest_rate, d.interest_rate_period,
                   d.statement_day, d.payment_due_day, d.installment_months, d.installment_amount, d.remind_days_before,
                   d.start_date, d.due_date
            FROM debts d
            WHERE ${LEDGER_SCOPE('d')} AND d.status = 'active'`,
      args: scope,
    },
    {
      sql: `SELECT dp.id, dp.debt_id, dp.amount, dp.payment_date, dp.payment_kind, dp.period_month, dp.installment_index
            FROM debt_payments dp
            JOIN debts d ON d.id = dp.debt_id
            WHERE ${LEDGER_SCOPE('d')} AND d.status = 'active'`,
      args: scope,
    },
    {
      sql: `SELECT id, period_start, period_end, content, created_at FROM ai_insights
            WHERE user_id = ? AND period = ?
            ORDER BY period_end DESC, created_at DESC LIMIT 1`,
      args: [userId, `week:${ledgerId}`],
    },
  ];
}
