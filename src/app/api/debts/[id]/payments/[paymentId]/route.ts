import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/server/current-user';
import { getDb } from '@/server/db';
import { assertLedgerAccess, LedgerAccessError } from '@/server/ledger-access';
import { ensureUserLedgerAndAccount } from '@/server/ledger-context';

interface RouteContext {
  params: Promise<{ id: string; paymentId: string }>;
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id, paymentId } = await context.params;
    const deleteExpense = request.nextUrl.searchParams.get('delete_expense') !== '0';
    const db = await getDb();

    let ledgerId = user.activeLedgerId;
    if (ledgerId > 0) {
      if ((user.activeLedgerRole ?? 'owner') === 'viewer') {
        throw new LedgerAccessError('Vai trò Chỉ xem không được phép chỉnh sửa dữ liệu.', 403);
      }
    } else {
      const ctx = await ensureUserLedgerAndAccount(db, user.id);
      await assertLedgerAccess(db, user.id, ctx.ledgerId, 'editor');
      ledgerId = ctx.ledgerId;
    }

    const paymentRes = await db.execute({
      sql: `SELECT dp.id, dp.expense_id
            FROM debt_payments dp
            JOIN debts d ON d.id = dp.debt_id
            WHERE dp.id = ? AND dp.debt_id = ?
              AND (d.ledger_id = ? OR (d.ledger_id IS NULL AND d.user_id = ?))
            LIMIT 1`,
      args: [paymentId, id, ledgerId, user.id],
    });
    const row = paymentRes.rows[0];
    if (!row) {
      return NextResponse.json({ error: 'Không tìm thấy lịch sử thanh toán.' }, { status: 404 });
    }

    const linkedExpenseId = row.expense_id !== null && row.expense_id !== undefined ? Number(row.expense_id) : null;
    const tx = await db.transaction('write');
    try {
      await tx.execute({
        sql: 'DELETE FROM debt_payments WHERE id = ? AND debt_id = ?',
        args: [paymentId, id],
      });

      if (deleteExpense && linkedExpenseId) {
        await tx.execute({
          sql: 'DELETE FROM expenses WHERE id = ?',
          args: [linkedExpenseId],
        });
      }

      const debtRes = await tx.execute({
        sql: 'SELECT total_amount FROM debts WHERE id = ?',
        args: [id],
      });
      const paidRes = await tx.execute({
        sql: `SELECT COALESCE(SUM(CASE WHEN COALESCE(payment_kind, 'principal') != 'interest' THEN amount ELSE 0 END), 0) AS sum
              FROM debt_payments
              WHERE debt_id = ?`,
        args: [id],
      });
      const totalAmount = Number(debtRes.rows[0]?.total_amount || 0);
      const totalPaid = Number(paidRes.rows[0]?.sum || 0);
      const status = totalPaid >= totalAmount ? 'completed' : 'active';

      await tx.execute({
        sql: 'UPDATE debts SET status = ? WHERE id = ?',
        args: [status, id],
      });

      await tx.commit();
      return NextResponse.json({ ok: true, status, totalPaid });
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
  } catch (error) {
    if (error instanceof LedgerAccessError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('[DELETE /api/debts/[id]/payments/[paymentId]]', error);
    return NextResponse.json({ error: 'Không thể xóa thanh toán.' }, { status: 500 });
  }
}
