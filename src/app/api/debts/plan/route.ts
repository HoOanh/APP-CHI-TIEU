import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { runPlan, type SavedDebtPlan } from '@/features/debts/debt-plan';
import { debtPlanKey, loadDebtPlan } from '@/features/debts/debt-plan-queries';
import { getVietnamToday } from '@/lib/utils';
import { getCurrentUser } from '@/server/current-user';
import { getDb } from '@/server/db';
import { assertLedgerAccess, LedgerAccessError } from '@/server/ledger-access';
import { getUserLedgerContext } from '@/server/ledger-context';

const planSchema = z.object({
  monthlyBudget: z.number().finite().positive().max(1_000_000_000_000),
  strategy: z.enum(['avalanche', 'snowball']),
});

async function getContext() {
  const user = await getCurrentUser();
  if (!user) throw new LedgerAccessError('Unauthorized', 401);
  const db = await getDb();
  const { ledgerId } = await getUserLedgerContext(db, user.id);
  await assertLedgerAccess(db, user.id, ledgerId, 'viewer');
  return { db, userId: user.id, ledgerId, today: getVietnamToday() };
}

function toErrorResponse(error: unknown) {
  if (error instanceof LedgerAccessError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error('[debt-plan]', error);
  return NextResponse.json({ error: 'Không xử lý được kế hoạch trả nợ.' }, { status: 500 });
}

export async function GET() {
  try {
    const { db, ...input } = await getContext();
    return NextResponse.json(await loadDebtPlan(db, input), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { db, ...input } = await getContext();
    const parsed = planSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Mức trả mỗi tháng không hợp lệ.' }, { status: 400 });

    const { debts, month } = await loadDebtPlan(db, input);
    const result = runPlan(debts, month, parsed.data.monthlyBudget, parsed.data.strategy);
    if (debts.length === 0 || result.warning) {
      return NextResponse.json({ error: result.warning ?? 'Không còn khoản nợ nào để lập kế hoạch.' }, { status: 400 });
    }
    const plan: SavedDebtPlan = { ...parsed.data, savedMonth: month, targetMonth: result.debtFreeMonthLabel };
    await db.execute({
      sql: `INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)
            ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
      args: [input.userId, debtPlanKey(input.ledgerId), JSON.stringify(plan)],
    });
    return NextResponse.json(plan);
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function DELETE() {
  try {
    const { db, userId, ledgerId } = await getContext();
    await db.execute({ sql: 'DELETE FROM user_settings WHERE user_id = ? AND key = ?', args: [userId, debtPlanKey(ledgerId)] });
    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}
