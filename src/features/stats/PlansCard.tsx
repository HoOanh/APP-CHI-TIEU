'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { ChevronRight, PiggyBank } from 'lucide-react';
import { Ring } from '@/components/shared/Ring';
import { CardHeader, SectionCard } from '@/components/shared/SectionCard';
import { getPlanProgress } from '@/features/debts/debt-plan';
import { useDebtPlan } from '@/features/debts/use-debt-plan';
import type { StatsResponse } from '@/features/stats/types';
import { EXPENSE_COLOR, INCOME_COLOR, NOTE_COLORS } from '@/lib/money-colors';
import { formatCompactCurrency, getMonthLabel } from '@/lib/utils';

const [BLUE, GOLD] = NOTE_COLORS;

/** Ngân sách, trả nợ và tiết kiệm cạnh nhau, để thấy cả tháng mà không phải mở từng trang. */
export function PlansCard({ data, month }: { data: StatsResponse; month: string }) {
  const { budget, savings } = data;
  const used = budget.amount > 0 ? Math.round((budget.spent / budget.amount) * 100) : 0;

  return (
    <SectionCard className="flex h-full flex-col">
      <CardHeader title={`Kế hoạch tháng ${Number(month.slice(5))}`} />
      <ul className="mt-1 flex flex-1 flex-col justify-evenly divide-y divide-slate-100">
        <Lane
          href="/budgets"
          title="Ngân sách"
          visual={<Ring percent={used} color={used > 100 ? EXPENSE_COLOR : used >= 85 ? GOLD : INCOME_COLOR}>{budget.jars > 0 ? `${used}%` : '–'}</Ring>}
          main={budget.jars === 0 ? 'Chưa đặt hũ nào' : budget.spent > budget.amount
            ? `Vượt ${formatCompactCurrency(budget.spent - budget.amount)}`
            : `Còn ${formatCompactCurrency(budget.amount - budget.spent)} trên ${formatCompactCurrency(budget.amount)}`}
          note={budget.jars === 0 ? 'Đặt mức để biết lúc nào nên dừng' : budget.overJars > 0 ? `${budget.overJars} trong ${budget.jars} hũ đã quá mức` : `Cả ${budget.jars} hũ đều trong mức`}
        />
        <DebtLane receivable={data.debts.receivable} />
        <Lane
          href="/savings"
          title="Tiết kiệm"
          visual={<span className="flex size-16 shrink-0 items-center justify-center rounded-full text-white" style={{ backgroundColor: GOLD }} aria-hidden><PiggyBank className="size-7" strokeWidth={1.8} /></span>}
          main={savings.accounts === 0 ? 'Chưa có hũ tiết kiệm' : `Đang có ${formatCompactCurrency(savings.balance)}`}
          note={savings.accounts === 0 ? 'Tạo một hũ cho việc cần để dành' : savings.movedThisMonth > 0 ? `Trong tháng bỏ thêm ${formatCompactCurrency(savings.movedThisMonth)}` : savings.movedThisMonth < 0 ? `Trong tháng rút ra ${formatCompactCurrency(-savings.movedThisMonth)}` : 'Trong tháng chưa bỏ thêm'}
        />
      </ul>
    </SectionCard>
  );
}

function DebtLane({ receivable }: { receivable: number }) {
  const { data } = useDebtPlan();
  const owed = data?.debts.reduce((sum, debt) => sum + debt.remainingNow, 0) ?? 0;
  const total = data?.debts.reduce((sum, debt) => sum + debt.totalAmount, 0) ?? 0;
  const lent = receivable > 0 ? `Người khác nợ ${formatCompactCurrency(receivable)}` : null;

  if (!data || owed <= 0) {
    return <Lane href="/debts" title="Công nợ" visual={<Ring percent={data ? 100 : 0} color={BLUE}>{data ? '0đ' : ''}</Ring>} main={data ? 'Không nợ ai' : 'Đang tải'} note={lent ?? 'Không có khoản nào phải trả'} />;
  }
  const paidPercent = total > 0 ? Math.floor(((total - owed) / total) * 100) : 0;
  const progress = data.saved ? getPlanProgress(data.saved, data.debts, data.month, data.paidThisMonth) : null;
  const note = !progress ? 'Chưa có kế hoạch trả'
    : progress.isUnpayable ? 'Kế hoạch không còn đủ, cần lập lại'
      : progress.remainingThisMonth > 0 ? `Tháng này còn phải trả ${formatCompactCurrency(progress.remainingThisMonth)}`
        : `Tháng này đã trả đủ, hết nợ ${getMonthLabel(progress.currentTarget).toLowerCase()}`;
  return <Lane href="/debts/plan" title="Trả nợ" visual={<Ring percent={paidPercent} color={BLUE}>{paidPercent}%</Ring>} main={`Còn nợ ${formatCompactCurrency(owed)}`} note={note} />;
}

function Lane({ href, title, visual, main, note }: { href: string; title: string; visual: ReactNode; main: string; note: string }) {
  return (
    <li>
      <Link href={href} className="flex items-center gap-4 py-3.5 hover:bg-slate-50">
        {visual}
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] leading-5 text-slate-600">{title}</span>
          <span className="block text-base font-semibold leading-6 text-slate-900">{main}</span>
          <span className="block text-[13px] leading-5 text-slate-600">{note}</span>
        </span>
        <ChevronRight className="size-[18px] shrink-0 text-slate-400" aria-hidden />
      </Link>
    </li>
  );
}
