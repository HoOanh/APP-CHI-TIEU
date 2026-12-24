import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/server/current-user';
import { getDb } from '@/server/db';
import { recordDebtPaymentWithSync } from '@/features/debts/debt-payments-sync';
import { assertLedgerAccess, LedgerAccessError } from '@/server/ledger-access';
import { ensureUserLedgerAndAccount } from '@/server/ledger-context';

const paymentSchema = z.object({
  amount: z.coerce.number().finite().positive(),
  payment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  payment_kind: z.enum(['principal', 'interest', 'installment']).optional().default('principal'),
  period_month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  installment_index: z.coerce.number().int().min(0).max(600).optional().default(0),
  note: z.string().max(500).optional(),
  account_id: z.coerce.number().int().positive().nullable().optional(),
  sync_to_expense: z.boolean().optional().default(true),
});

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function resolveContext(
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

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await context.params;
    const db = await getDb();
    const { ledgerId } = await resolveContext(db, user, 'viewer');

    const payments = await db.execute({
      sql: `SELECT dp.id, dp.debt_id, dp.amount, dp.payment_date, dp.payment_kind, dp.period_month,
                   dp.installment_index, dp.note, dp.account_id, dp.expense_id, dp.created_at,
                   a.name AS account_name
            FROM debt_payments dp
            JOIN debts d ON d.id = dp.debt_id
            LEFT JOIN accounts a ON a.id = dp.account_id
            WHERE dp.debt_id = ?
              AND (d.ledger_id = ? OR (d.ledger_id IS NULL AND d.user_id = ?))
            ORDER BY dp.payment_date DESC, dp.id DESC`,
      args: [id, ledgerId, user.id],
    });
    return NextResponse.json(payments.rows);
  } catch (error) {
    if (error instanceof LedgerAccessError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('[GET /api/debts/[id]/payments]', error);
    return NextResponse.json({ error: 'Failed to fetch payments' }, { status: 500 });
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await context.params;
    const rawBody: unknown = await request.json().catch(() => null);
    const parsed = paymentSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Số tiền hoặc ngày thanh toán không hợp lệ' }, { status: 400 });
    }

    const db = await getDb();
    const { ledgerId, defaultAccountId } = await resolveContext(db, user, 'editor');

    const result = await recordDebtPaymentWithSync({
      db,
      userId: user.id,
      ledgerId,
      defaultAccountId,
      debtId: id,
      amount: parsed.data.amount,
      paymentDate: parsed.data.payment_date,
      paymentKind: parsed.data.payment_kind,
      periodMonth: parsed.data.period_month,
      installmentIndex: parsed.data.installment_index,
      note: parsed.data.note,
      accountId: parsed.data.account_id ?? null,
      syncToExpense: parsed.data.sync_to_expense,
      source: 'web',
    });

    if (!result) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, ...result }, { status: 201 });
  } catch (error) {
    if (error instanceof LedgerAccessError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('[POST /api/debts/[id]/payments]', error);
    return NextResponse.json({ error: 'Failed to create payment' }, { status: 500 });
  }
}
