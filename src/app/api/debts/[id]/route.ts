import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/server/current-user';
import { getDb } from '@/server/db';
import { assertLedgerAccess, LedgerAccessError, type LedgerRole } from '@/server/ledger-access';
import { getCurrentMonth } from '@/lib/utils';

interface RouteContext {
  params: Promise<{ id: string }>;
}

const optionalIsoDate = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => (typeof v === 'string' ? v.trim() : ''))
  .refine((v) => v === '' || isValidCalendarDate(v), { message: 'Hạn thanh toán không hợp lệ.' });

const updateDebtSchema = z
  .object({
    name: z.string().trim().min(1, 'Nhập tên khoản công nợ').max(120),
    creditor: z.string().trim().min(1, 'Nhập đối tác / ngân hàng').max(120),
    direction: z.enum(['payable', 'receivable']).optional(),
    debt_type: z.enum(['standard', 'credit', 'installment']).optional(),
    account_id: z.coerce.number().int().positive().nullable().optional(),
    total_amount: z.coerce.number().finite().positive('Số tiền phải lớn hơn 0'),
    interest_rate: z.coerce.number().finite().min(0).max(1000).optional().default(0),
    interest_rate_period: z.enum(['monthly', 'yearly']).optional(),
    statement_day: z.coerce.number().int().min(0).max(31).optional(),
    payment_due_day: z.coerce.number().int().min(0).max(31).optional(),
    installment_months: z.coerce.number().int().min(0).max(600).optional(),
    installment_amount: z.coerce.number().finite().min(0).optional(),
    remind_days_before: z.coerce.number().int().min(0).max(30).optional(),
    start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    due_date: optionalIsoDate,
    note: z.string().max(500).optional().default(''),
    status: z.enum(['active', 'completed']).optional(),
  })
  .refine(
    (val) => isValidCalendarDate(val.start_date) && (!val.due_date || val.due_date >= val.start_date),
    { message: 'Hạn trả phải từ ngày bắt đầu trở đi.' },
  );

function isValidCalendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function verifyDebtAccess(
  db: Awaited<ReturnType<typeof getDb>>,
  userId: number,
  debtId: string,
  minRole: LedgerRole,
) {
  const existing = await db.execute({
    sql: 'SELECT id, user_id, ledger_id, initial_expense_id, total_amount FROM debts WHERE id = ? LIMIT 1',
    args: [debtId],
  });
  const row = existing.rows[0];
  if (!row) return null;

  if (row.ledger_id !== null && row.ledger_id !== undefined) {
    await assertLedgerAccess(db, userId, Number(row.ledger_id), minRole);
  } else if (Number(row.user_id) !== userId) {
    throw new LedgerAccessError('Bạn không có quyền truy cập khoản công nợ này.', 403);
  }
  return row;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await context.params;
    const includeDetails = request.nextUrl.searchParams.get('include') === 'details';
    const currentMonth = getCurrentMonth();
    const db = await getDb();
    const accessRow = await verifyDebtAccess(db, user.id, id, 'viewer');
    if (!accessRow) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const debtSql = {
      sql: `
        SELECT d.*,
               a.name AS account_name,
               COALESCE(dp_agg.paid_amount, 0) AS paid_amount,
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
          WHERE dp.debt_id = ?
          GROUP BY dp.debt_id
        ) dp_agg ON dp_agg.debt_id = d.id
        WHERE d.id = ?
      `,
      args: [currentMonth, currentMonth, currentMonth, currentMonth, id, id],
    };

    if (!includeDetails) {
      const debt = await db.execute(debtSql);
      if (debt.rows.length === 0) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      return NextResponse.json(debt.rows[0], { headers: { 'Cache-Control': 'private, no-store' } });
    }

    const ledgerId = Number(accessRow.ledger_id || user.activeLedgerId || 0);
    const [debtRes, paymentsRes, jarsRes, accountsRes] = await db.batch(
      [
        debtSql,
        {
          sql: `SELECT dp.id, dp.debt_id, dp.amount, dp.payment_date, dp.payment_kind, dp.period_month,
                       dp.installment_index, dp.note, dp.account_id, dp.expense_id, dp.created_at,
                       a.name AS account_name
                FROM debt_payments dp
                LEFT JOIN accounts a ON a.id = dp.account_id
                WHERE dp.debt_id = ?
                ORDER BY dp.payment_date DESC, dp.id DESC`,
          args: [id],
        },
        {
          sql: `SELECT dj.*, d.name AS debt_name,
                       COALESCE((
                         SELECT SUM(CASE WHEN COALESCE(dp.payment_kind, 'principal') != 'interest' THEN dp.amount ELSE 0 END)
                         FROM debt_payments dp
                         WHERE dp.debt_id = dj.debt_id AND strftime('%Y-%m', dp.payment_date) = dj.month
                       ), 0) AS actual_paid
                FROM debt_jars dj
                JOIN debts d ON dj.debt_id = d.id
                WHERE dj.debt_id = ?
                ORDER BY dj.month DESC`,
          args: [id],
        },
        {
          sql: `SELECT id, name, type, is_default
                FROM accounts
                WHERE ledger_id = ? AND archived = 0
                ORDER BY is_default DESC, id ASC`,
          args: [ledgerId],
        },
      ],
      'read',
    );

    if (debtRes.rows.length === 0) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    return NextResponse.json(
      {
        debt: debtRes.rows[0],
        payments: paymentsRes.rows,
        jars: jarsRes.rows,
        accounts: accountsRes.rows.map((r) => ({
          id: Number(r.id),
          name: String(r.name),
          type: String(r.type),
          is_default: Number(r.is_default) === 1,
        })),
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    if (error instanceof LedgerAccessError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('[GET /api/debts/[id]]', error);
    return NextResponse.json({ error: 'Failed to fetch debt' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest, context: RouteContext) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await context.params;
    const rawBody: unknown = await request.json().catch(() => null);
    const parsed = updateDebtSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Kiểm tra tên, đối tác, số tiền và ngày.' },
        { status: 400 },
      );
    }

    const db = await getDb();
    const accessRow = await verifyDebtAccess(db, user.id, id, 'editor');
    if (!accessRow) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const data = parsed.data;
    let resolvedStatus = data.status ?? null;
    if (!resolvedStatus) {
      const paidRes = await db.execute({
        sql: `SELECT COALESCE(SUM(CASE WHEN COALESCE(payment_kind, 'principal') != 'interest' THEN amount ELSE 0 END), 0) AS sum
              FROM debt_payments WHERE debt_id = ?`,
        args: [id],
      });
      const paidSum = Number(paidRes.rows[0]?.sum) || 0;
      resolvedStatus = paidSum >= data.total_amount ? 'completed' : 'active';
    }

    await db.execute({
      sql: `
        UPDATE debts
        SET name = ?,
            creditor = ?,
            direction = COALESCE(?, direction),
            debt_type = COALESCE(?, debt_type),
            account_id = COALESCE(?, account_id),
            total_amount = ?,
            interest_rate = ?,
            interest_rate_period = COALESCE(?, interest_rate_period),
            statement_day = COALESCE(?, statement_day),
            payment_due_day = COALESCE(?, payment_due_day),
            installment_months = COALESCE(?, installment_months),
            installment_amount = COALESCE(?, installment_amount),
            remind_days_before = COALESCE(?, remind_days_before),
            start_date = ?,
            due_date = ?,
            note = ?,
            status = ?
        WHERE id = ?
      `,
      args: [
        data.name,
        data.creditor,
        data.direction ?? null,
        data.debt_type ?? null,
        data.account_id ?? null,
        data.total_amount,
        data.interest_rate,
        data.interest_rate_period ?? null,
        data.statement_day ?? null,
        data.payment_due_day ?? null,
        data.installment_months ?? null,
        data.installment_amount ?? null,
        data.remind_days_before ?? null,
        data.start_date,
        data.due_date,
        data.note.trim(),
        resolvedStatus,
        id,
      ],
    });

    const updated = await db.execute({ sql: 'SELECT * FROM debts WHERE id = ?', args: [id] });
    if (!updated.rows[0]) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }
    return NextResponse.json(updated.rows[0]);
  } catch (error) {
    if (error instanceof LedgerAccessError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('[PUT /api/debts/[id]]', error);
    return NextResponse.json({ error: 'Failed to update debt' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await context.params;
    const deleteExpenses = request.nextUrl.searchParams.get('delete_expenses') === '1';
    const db = await getDb();
    const accessRow = await verifyDebtAccess(db, user.id, id, 'editor');
    if (!accessRow) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const linkedExpenseIds: number[] = [];
    if (deleteExpenses) {
      const initialId = accessRow.initial_expense_id ? Number(accessRow.initial_expense_id) : 0;
      if (initialId > 0) linkedExpenseIds.push(initialId);
      const payExpRes = await db.execute({
        sql: 'SELECT expense_id FROM debt_payments WHERE debt_id = ? AND expense_id IS NOT NULL',
        args: [id],
      });
      for (const r of payExpRes.rows) {
        const eid = Number(r.expense_id);
        if (eid > 0 && !linkedExpenseIds.includes(eid)) linkedExpenseIds.push(eid);
      }
    }

    const stmts: Array<{ sql: string; args: Array<string | number> }> = [
      { sql: 'DELETE FROM debt_payments WHERE debt_id = ?', args: [id] },
      { sql: 'DELETE FROM debt_jars WHERE debt_id = ?', args: [id] },
      { sql: 'DELETE FROM debts WHERE id = ?', args: [id] },
    ];
    if (deleteExpenses && linkedExpenseIds.length > 0) {
      const placeholders = linkedExpenseIds.map(() => '?').join(',');
      stmts.push({
        sql: `DELETE FROM expenses WHERE id IN (${placeholders})`,
        args: linkedExpenseIds,
      });
    }

    await db.batch(stmts, 'write');
    return NextResponse.json({ success: true, deleted_expenses: linkedExpenseIds.length });
  } catch (error) {
    if (error instanceof LedgerAccessError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('[DELETE /api/debts/[id]]', error);
    return NextResponse.json({ error: 'Failed to delete debt' }, { status: 500 });
  }
}
