import type { Client } from '@libsql/client';
import { monthDueDate, parseSavedPlan, type DebtPlanResponse, type PlanDebt } from './debt-plan.ts';
import type { DebtType } from './debt-schedule.ts';
import { getMonthRange, shiftMonth } from '../../lib/date-range.ts';
import { UNCLASSIFIED_EXPENSE } from '../../server/schema.ts';

/** Mỗi người lưu kế hoạch riêng cho từng sổ. */
export const debtPlanKey = (ledgerId: number) => `debt_plan:${ledgerId}`;

export async function loadDebtPlan(db: Client, input: { userId: number; ledgerId: number; today: string }): Promise<DebtPlanResponse> {
  const { userId, ledgerId, today } = input;
  const month = today.slice(0, 7);
  const { start } = getMonthRange(month);
  const scope = (alias: string) => `(${alias}.ledger_id = ? OR (${alias}.ledger_id IS NULL AND ${alias}.user_id = ?))`;

  // Lãi và kỳ trả góp tính theo kỳ, có thể trả sớm từ tháng trước; trả gốc tính theo ngày trả.
  const paidInMonth = `CASE WHEN dp.payment_kind = 'principal' THEN substr(dp.payment_date, 1, 7)
    ELSE COALESCE(NULLIF(dp.period_month, ''), substr(dp.payment_date, 1, 7)) END = ?`;
  const isLinkedToDebt = `(EXISTS (SELECT 1 FROM debt_payments dp WHERE dp.expense_id = e.id)
    OR EXISTS (SELECT 1 FROM debts d WHERE d.initial_expense_id = e.id))`;
  const historyStart = `${shiftMonth(month, -3)}-01`;

  const [debtRows, cashflowRows, trimRows, savedRows] = await db.batch([
    {
      sql: `SELECT * FROM (
              SELECT d.id, d.name, d.debt_type, d.total_amount, d.interest_rate, d.interest_rate_period, d.status,
                     d.installment_amount, d.installment_months, d.due_date, d.payment_due_day, d.start_date,
                     COALESCE(SUM(CASE WHEN dp.payment_kind <> 'interest' THEN dp.amount END), 0) AS principal_paid,
                     COALESCE(SUM(CASE WHEN dp.payment_kind = 'interest' AND ${paidInMonth} THEN dp.amount END), 0) AS month_interest,
                     COALESCE(SUM(CASE WHEN dp.payment_kind = 'installment' AND ${paidInMonth} THEN dp.amount END), 0) AS month_installment,
                     COALESCE(SUM(CASE WHEN dp.payment_kind = 'principal' AND ${paidInMonth} THEN dp.amount END), 0) AS month_principal
              FROM debts d LEFT JOIN debt_payments dp ON dp.debt_id = d.id
              WHERE ${scope('d')} AND d.direction = 'payable'
              GROUP BY d.id
            )
            WHERE status = 'active' OR month_installment + month_principal > 0
            ORDER BY id`,
      args: [month, month, month, ledgerId, userId],
    },
    {
      // Tiền vay về, trả nợ và cho vay không phải thu nhập hay chi sinh hoạt.
      sql: `SELECT strftime('%Y-%m', e.expense_date) AS month,
                   SUM(CASE WHEN e.type = 'income' THEN e.amount ELSE 0 END) AS income,
                   SUM(CASE WHEN e.type = 'expense' THEN e.amount ELSE 0 END) AS living
            FROM expenses e
            WHERE ${scope('e')} AND e.type IN ('income', 'expense') AND e.expense_date >= ? AND e.expense_date < ?
              AND NOT ${isLinkedToDebt}
            GROUP BY 1`,
      args: [ledgerId, userId, historyStart, start],
    },
    {
      sql: `SELECT c.id, COALESCE(co.name, c.name) AS name, COALESCE(co.icon, c.icon) AS icon, COALESCE(co.color, c.color) AS color, SUM(e.amount) AS total
            FROM expenses e
            JOIN categories c ON c.id = e.category_id
            LEFT JOIN category_overrides co ON co.category_id = c.id AND co.user_id = ?
            WHERE ${scope('e')} AND e.type = 'expense' AND e.expense_date >= ? AND e.expense_date < ?
              AND c.budget_group = 'wants' AND c.name <> '${UNCLASSIFIED_EXPENSE}' AND NOT ${isLinkedToDebt}
            GROUP BY c.id ORDER BY total DESC LIMIT 5`,
      args: [userId, ledgerId, userId, historyStart, start],
    },
    { sql: 'SELECT value FROM user_settings WHERE user_id = ? AND key = ?', args: [userId, debtPlanKey(ledgerId)] },
  ], 'read');

  const debts = debtRows.rows.flatMap((row): PlanDebt[] => {
    const paid = {
      interest: Number(row.month_interest) || 0,
      installment: Number(row.month_installment) || 0,
      principal: Number(row.month_principal) || 0,
    };
    const totalAmount = Number(row.total_amount) || 0;
    const remainingNow = Math.max(0, totalAmount - (Number(row.principal_paid) || 0));
    const remaining = remainingNow + paid.installment + paid.principal;
    if (remaining <= 0) return [];
    const debtType: DebtType = row.debt_type === 'credit' || row.debt_type === 'installment' ? row.debt_type : 'standard';
    const rate = Number(row.interest_rate) || 0;
    const interestRatePeriod = row.interest_rate_period === 'monthly' ? 'monthly' : 'yearly';
    const installmentMonths = Number(row.installment_months) || 0;
    const finalDue = debtType === 'standard' && /^\d{4}-\d{2}-\d{2}$/.test(String(row.due_date)) ? String(row.due_date) : null;
    const dueDay = Number(row.payment_due_day) || (debtType === 'installment' ? Number(String(row.start_date).slice(8, 10)) || 0 : 0);
    return [{
      id: String(row.id),
      name: String(row.name),
      debtType,
      remaining,
      remainingNow,
      totalAmount,
      paid,
      dueDate: finalDue ?? (debtType === 'standard' ? null : monthDueDate(month, dueDay)),
      interestRateAnnual: interestRatePeriod === 'monthly' ? rate * 12 : rate,
      interestRateRaw: rate,
      interestRatePeriod,
      minMonthlyPayment: debtType === 'installment'
        ? Number(row.installment_amount) || (installmentMonths > 0 ? Math.round(totalAmount / installmentMonths) : 0)
        : 0,
      // Thẻ tín dụng và trả góp theo kỳ hằng tháng, nên chỉ khoản thường mới tính theo hạn chót.
      ...(finalDue ? { dueMonth: finalDue.slice(0, 7) } : {}),
    }];
  });

  const earning = cashflowRows.rows.filter((row) => Number(row.income) > 0);
  const average = (key: 'income' | 'living') => Math.round(earning.reduce((sum, row) => sum + (Number(row[key]) || 0), 0) / earning.length);
  const saved = savedRows.rows[0]?.value;

  return {
    month,
    debts,
    cashflow: earning.length > 0 ? { months: earning.length, income: average('income'), living: average('living') } : null,
    paidThisMonth: debts.reduce((sum, debt) => sum + debt.paid.interest + debt.paid.installment + debt.paid.principal, 0),
    trimmable: earning.length === 0 ? [] : trimRows.rows.map((row) => ({
      id: String(row.id),
      name: String(row.name).trim(),
      icon: String(row.icon),
      color: String(row.color),
      monthlyAverage: Math.round(Number(row.total) / earning.length),
    })),
    saved: parseSavedPlan(saved ? String(saved) : null),
  };
}
