import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/server/current-user';
import { getDb } from '@/server/db';
import { createDebtWithOptionalSync } from '@/features/debts/debt-payments-sync';
import {
  buildDebtReminders,
  type DebtDirection,
  type DebtPaymentKind,
  type DebtPaymentScheduleInput,
  type DebtScheduleInput,
  type DebtType,
  type InterestRatePeriod,
} from '@/features/debts/debt-schedule';
import { assertLedgerAccess, LedgerAccessError } from '@/server/ledger-access';
import { ensureUserLedgerAndAccount } from '@/server/ledger-context';
import { getCurrentMonth, getVietnamToday } from '@/lib/utils';

const optionalIsoDate = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => (typeof v === 'string' ? v.trim() : ''))
  .refine((v) => v === '' || isValidDate(v), { message: 'Ngày không hợp lệ.' });

const createDebtSchema = z
  .object({
    name: z.string().trim().min(1, 'Nhập tên khoản công nợ').max(120),
    creditor: z.string().trim().min(1, 'Nhập đối tác / ngân hàng').max(120),
    direction: z.enum(['payable', 'receivable']).optional().default('payable'),
    debt_type: z.enum(['standard', 'credit', 'installment']).optional().default('standard'),
    account_id: z.coerce.number().int().positive().nullable().optional(),
    total_amount: z.coerce.number().finite().positive('Số tiền phải lớn hơn 0'),
    interest_rate: z.coerce.number().finite().min(0).max(1000).optional().default(0),
    interest_rate_period: z.enum(['monthly', 'yearly']).optional(),
    statement_day: z.coerce.number().int().min(0).max(31).optional().default(0),
    payment_due_day: z.coerce.number().int().min(0).max(31).optional().default(0),
    installment_months: z.coerce.number().int().min(0).max(600).optional().default(0),
    installment_amount: z.coerce.number().finite().min(0).optional().default(0),
    remind_days_before: z.coerce.number().int().min(0).max(30).optional().default(3),
    start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    due_date: optionalIsoDate,
    note: z.string().max(500).optional().default(''),
    sync_initial_transaction: z.boolean().optional().default(false),
  })
  .refine(
    (val) => {
      const start = val.start_date || getVietnamToday();
      if (!isValidDate(start)) return false;
      if (val.due_date && val.due_date < start) return false;
      return true;
    },
    { message: 'Hạn thanh toán phải từ ngày bắt đầu trở đi.' },
  );

function isValidDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function resolveDebtContext(
  db: Awaited<ReturnType<typeof getDb>>,
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>,
  minRole: 'viewer' | 'editor',
) {
  if (user.activeLedgerId > 0) {
    const role = user.activeLedgerRole ?? 'owner';
    if (minRole === 'editor' && role === 'viewer') {
      throw new LedgerAccessError('Vai trò Chỉ xem không được phép chỉnh sửa dữ liệu.', 403);
    }
    return { ledgerId: user.activeLedgerId, defaultAccountId: user.defaultAccountId };
  }
  const ctx = await ensureUserLedgerAndAccount(db, user.id);
  await assertLedgerAccess(db, user.id, ctx.ledgerId, minRole);
  return { ledgerId: ctx.ledgerId, defaultAccountId: ctx.defaultAccountId };
}

export async function GET(request: NextRequest) {
  const startedAt = performance.now();
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const direction = request.nextUrl.searchParams.get('direction');
    const withMeta = request.nextUrl.searchParams.get('withMeta') === '1';
    const currentMonth = getCurrentMonth();
    const today = getVietnamToday();
    const db = await getDb();
    const { ledgerId } = await resolveDebtContext(db, user, 'viewer');

    const conditions = ['(d.ledger_id = ? OR (d.ledger_id IS NULL AND d.user_id = ?))'];
    const whereArgs: Array<string | number> = [ledgerId, user.id];
    if (direction === 'payable' || direction === 'receivable') {
      conditions.push('d.direction = ?');
      whereArgs.push(direction);
    }

    const debtsQuery = {
      sql: `
        SELECT d.*,
               a.name AS account_name,
               COALESCE(dp_agg.paid_amount, 0) AS paid_amount,
               d.total_amount - COALESCE(dp_agg.paid_amount, 0) AS remaining_amount,
               COALESCE(dp_agg.interest_paid_total, 0) AS interest_paid_total,
               COALESCE(dp_agg.installments_paid_count, 0) AS installments_paid_count,
               COALESCE(dp_agg.current_month_interest_paid, 0) AS current_month_interest_paid,
               COALESCE(dp_agg.current_month_installment_paid, 0) AS current_month_installment_paid
        FROM debts d
        LEFT JOIN accounts a ON a.id = d.account_id
        LEFT JOIN (
          SELECT dp.debt_id,
                 SUM(CASE WHEN COALESCE(dp.payment_kind, 'principal') != 'interest' THEN dp.amount ELSE 0 END) AS paid_amount,
                 SUM(CASE WHEN dp.payment_kind = 'interest' THEN dp.amount ELSE 0 END) AS interest_paid_total,
                 COUNT(CASE WHEN dp.payment_kind = 'installment' THEN 1 END) AS installments_paid_count,
                 SUM(CASE WHEN dp.payment_kind = 'interest'
                           AND (dp.period_month = ? OR (dp.period_month = '' AND substr(dp.payment_date, 1, 7) = ?))
                          THEN dp.amount ELSE 0 END) AS current_month_interest_paid,
                 SUM(CASE WHEN dp.payment_kind = 'installment'
                           AND (dp.period_month = ? OR (dp.period_month = '' AND substr(dp.payment_date, 1, 7) = ?))
                          THEN dp.amount ELSE 0 END) AS current_month_installment_paid
          FROM debt_payments dp
          GROUP BY dp.debt_id
        ) dp_agg ON dp_agg.debt_id = d.id
        WHERE ${conditions.join(' AND ')}
        ORDER BY
          CASE WHEN d.status = 'active' THEN 0 ELSE 1 END,
          d.created_at DESC
      `,
      args: [currentMonth, currentMonth, currentMonth, currentMonth, ...whereArgs],
    };

    if (!withMeta) {
      const debts = await db.execute(debtsQuery);
      return NextResponse.json(debts.rows, {
        headers: {
          'Cache-Control': 'private, no-store',
          'Server-Timing': `total;dur=${(performance.now() - startedAt).toFixed(1)}`,
        },
      });
    }

    const [debtsRes, accountsRes, paymentsRes] = await db.batch(
      [
        debtsQuery,
        {
          sql: `SELECT a.id, a.name, a.type, a.is_default,
                       (a.initial_balance + COALESCE(tx.net, 0)) AS balance
                FROM accounts a
                LEFT JOIN (
                  SELECT acc_id, SUM(delta) AS net
                  FROM (
                    SELECT account_id AS acc_id,
                           CASE WHEN type = 'income' THEN amount WHEN type IN ('expense', 'transfer') THEN -amount ELSE 0 END AS delta
                    FROM expenses WHERE ledger_id = ? AND account_id IS NOT NULL
                    UNION ALL
                    SELECT to_account_id AS acc_id, amount AS delta
                    FROM expenses WHERE ledger_id = ? AND type = 'transfer' AND to_account_id IS NOT NULL
                  )
                  GROUP BY acc_id
                ) tx ON tx.acc_id = a.id
                WHERE a.ledger_id = ? AND a.archived = 0
                ORDER BY a.is_default DESC, a.id ASC`,
          args: [ledgerId, ledgerId, ledgerId],
        },
        {
          sql: `SELECT dp.id, dp.debt_id, dp.amount, dp.payment_date, dp.payment_kind, dp.period_month, dp.installment_index
                FROM debt_payments dp
                JOIN debts d ON d.id = dp.debt_id
                WHERE (d.ledger_id = ? OR (d.ledger_id IS NULL AND d.user_id = ?))
                  AND d.status = 'active'`,
          args: [ledgerId, user.id],
        },
      ],
      'read',
    );

    const paymentsByDebt = new Map<string, DebtPaymentScheduleInput[]>();
    for (const row of paymentsRes.rows) {
      const debtId = String(row.debt_id);
      const list = paymentsByDebt.get(debtId) ?? [];
      list.push({
        id: Number(row.id),
        debt_id: debtId,
        amount: Number(row.amount) || 0,
        payment_date: String(row.payment_date || ''),
        payment_kind: (row.payment_kind === 'interest' || row.payment_kind === 'installment'
          ? row.payment_kind
          : 'principal') as DebtPaymentKind,
        period_month: String(row.period_month || ''),
        installment_index: Number(row.installment_index) || 0,
      });
      paymentsByDebt.set(debtId, list);
    }

    const scheduleInputs: DebtScheduleInput[] = debtsRes.rows.map((row) => ({
      id: Number(row.id),
      name: String(row.name),
      creditor: String(row.creditor || ''),
      direction: (row.direction === 'receivable' ? 'receivable' : 'payable') as DebtDirection,
      debt_type: (row.debt_type === 'credit' || row.debt_type === 'installment' ? row.debt_type : 'standard') as DebtType,
      total_amount: Number(row.total_amount) || 0,
      paid_amount: Number(row.paid_amount) || 0,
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

    const reminders = buildDebtReminders(scheduleInputs, paymentsByDebt, today, 14);
    const accounts = accountsRes.rows.map((row) => ({
      id: Number(row.id),
      name: String(row.name),
      type: String(row.type),
      is_default: Number(row.is_default) === 1,
      balance: Number(row.balance) || 0,
    }));

    return NextResponse.json(
      {
        debts: debtsRes.rows,
        accounts,
        reminders,
      },
      {
        headers: {
          'Cache-Control': 'private, no-store',
          'Server-Timing': `total;dur=${(performance.now() - startedAt).toFixed(1)}`,
        },
      },
    );
  } catch (error) {
    if (error instanceof LedgerAccessError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('[GET /api/debts]', error);
    return NextResponse.json({ error: 'Failed to fetch debts' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const rawBody: unknown = await request.json().catch(() => null);
    const parsed = createDebtSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Dữ liệu công nợ không hợp lệ.' },
        { status: 400 },
      );
    }

    const db = await getDb();
    const { ledgerId, defaultAccountId } = await resolveDebtContext(db, user, 'editor');
    const data = parsed.data;
    const interestRatePeriod = data.interest_rate_period ?? (data.debt_type === 'credit' ? 'monthly' : 'yearly');

    const created = await createDebtWithOptionalSync({
      db,
      userId: user.id,
      ledgerId,
      defaultAccountId,
      accountId: data.account_id ?? null,
      direction: data.direction,
      debtType: data.debt_type,
      name: data.name,
      creditor: data.creditor,
      totalAmount: data.total_amount,
      interestRate: data.interest_rate,
      interestRatePeriod,
      statementDay: data.statement_day,
      paymentDueDay: data.payment_due_day,
      installmentMonths: data.installment_months,
      installmentAmount: data.installment_amount,
      remindDaysBefore: data.remind_days_before,
      startDate: data.start_date || getVietnamToday(),
      dueDate: data.due_date,
      note: data.note,
      syncToExpense: data.sync_initial_transaction,
      source: 'web',
    });

    const newDebt = await db.execute({
      sql: 'SELECT * FROM debts WHERE id = ?',
      args: [created.debtId],
    });
    return NextResponse.json(
      {
        ...newDebt.rows[0],
        synced_expense_id: created.initialExpenseId,
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof LedgerAccessError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('[POST /api/debts]', error);
    return NextResponse.json({ error: 'Failed to create debt' }, { status: 500 });
  }
}
