import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/server/current-user';
import { getDb } from '@/server/db';
import { simulateDebtPayoff } from '@/features/debts/debt-simulator';
import { ensureUserLedgerAndAccount } from '@/server/ledger-context';
import { getCurrentMonth } from '@/lib/utils';

const simulateSchema = z.object({
  monthlyBudget: z.coerce.number().finite().positive('Ngân sách trả nợ hàng tháng phải lớn hơn 0'),
  strategy: z.enum(['avalanche', 'snowball']).optional().default('avalanche'),
});

export async function POST(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const rawBody: unknown = await request.json().catch(() => null);
    const parsed = simulateSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Thông tin giả lập không hợp lệ.' },
        { status: 400 },
      );
    }

    const db = await getDb();
    const { ledgerId } = await ensureUserLedgerAndAccount(db, user.id);

    const res = await db.execute({
      sql: `SELECT d.id, d.name, d.debt_type, d.total_amount, d.interest_rate, d.interest_rate_period,
                   d.installment_amount, d.installment_months,
                   d.total_amount - COALESCE((
                     SELECT SUM(CASE WHEN COALESCE(dp.payment_kind, 'principal') != 'interest' THEN dp.amount ELSE 0 END)
                     FROM debt_payments dp
                     WHERE dp.debt_id = d.id
                   ), 0) AS remaining
            FROM debts d
            WHERE (d.ledger_id = ? OR (d.ledger_id IS NULL AND d.user_id = ?))
              AND d.direction = 'payable'
              AND d.status = 'active'`,
      args: [ledgerId, user.id],
    });

    const debts = res.rows
      .map((row) => {
        const rawRate = Number(row.interest_rate) || 0;
        const ratePeriod: 'monthly' | 'yearly' = row.interest_rate_period === 'monthly' ? 'monthly' : 'yearly';
        const annualRate = ratePeriod === 'monthly' ? rawRate * 12 : rawRate;
        const debtType: 'standard' | 'credit' | 'installment' =
          row.debt_type === 'credit' || row.debt_type === 'installment' ? row.debt_type : 'standard';
        const instAmt = Number(row.installment_amount) || 0;
        const instMonths = Number(row.installment_months) || 0;
        const totalAmt = Number(row.total_amount) || 0;
        const minMonthlyPayment = debtType === 'installment'
          ? instAmt > 0
            ? instAmt
            : instMonths > 0
              ? Math.round(totalAmt / instMonths)
              : 0
          : 0;
        return {
          id: String(row.id),
          name: String(row.name),
          debtType,
          remaining: Math.max(0, Number(row.remaining) || 0),
          interestRateAnnual: annualRate,
          interestRateRaw: rawRate,
          interestRatePeriod: ratePeriod,
          minMonthlyPayment,
        };
      })
      .filter((d) => d.remaining > 0);

    const startMonth = getCurrentMonth();
    const primary = simulateDebtPayoff({
      debts,
      monthlyBudget: parsed.data.monthlyBudget,
      strategy: parsed.data.strategy,
      startMonth,
    });
    const alternateStrategy = parsed.data.strategy === 'avalanche' ? 'snowball' : 'avalanche';
    const alternate = simulateDebtPayoff({
      debts,
      monthlyBudget: parsed.data.monthlyBudget,
      strategy: alternateStrategy,
      startMonth,
    });

    return NextResponse.json({
      ...primary,
      comparison: {
        alternateStrategy,
        alternateMonths: alternate.monthsRequired,
        alternateInterest: alternate.totalInterestPaid,
        interestDelta: alternate.totalInterestPaid - primary.totalInterestPaid,
      },
    });
  } catch (error) {
    console.error('[POST /api/debts/simulate]', error);
    return NextResponse.json({ error: 'Không thể chạy giả lập trả nợ.' }, { status: 500 });
  }
}
