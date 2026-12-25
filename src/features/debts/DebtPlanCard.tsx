'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { CardHeader, Meter, SectionCard } from '@/components/shared/SectionCard';
import { getPlanProgress, type DebtPlanResponse, type SavedDebtPlan } from '@/features/debts/debt-plan';
import { useDebtPlan } from '@/features/debts/use-debt-plan';
import { cn, formatCurrency, getMonthLabel } from '@/lib/utils';

/** Lối vào kế hoạch trả nợ ở trang Công nợ: đã lưu thì báo tiến độ, chưa thì mời lập. */
export function DebtPlanCard() {
  const { data } = useDebtPlan();
  if (!data || data.debts.every((debt) => debt.remainingNow <= 0)) return null;

  if (!data.saved) {
    return (
      <Link href="/debts/plan" className="flex items-center gap-3 rounded-[22px] border border-slate-200 bg-white p-[18px] shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-[#00805a]">
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold leading-6 text-slate-900">Lập kế hoạch trả nợ</span>
          <span className="block text-[13px] leading-5 text-slate-600">Biết mỗi tháng trả khoản nào bao nhiêu và khi nào hết nợ</span>
        </span>
        <ChevronRight className="size-[18px] shrink-0 text-slate-500" aria-hidden />
      </Link>
    );
  }
  return (
    <SectionCard>
      <CardHeader title="Kế hoạch trả nợ" href="/debts/plan" linkLabel="Xem kế hoạch" />
      <PlanProgressView data={data} plan={data.saved} />
    </SectionCard>
  );
}

function PlanProgressView({ data, plan }: { data: DebtPlanResponse; plan: SavedDebtPlan }) {
  const progress = getPlanProgress(plan, data.debts, data.month, data.paidThisMonth);
  const { monthsBehind, remainingThisMonth } = progress;

  return (
    <div className="mt-2">
      <p className="text-[15px] leading-[22px] text-slate-700">
        {progress.isUnpayable ? (
          <span className="font-semibold text-[#d11a3f]">Mức {formatCurrency(plan.monthlyBudget)}/tháng không còn đủ để trả hết nợ. Hãy lập lại kế hoạch.</span>
        ) : (
          <>
            Dự kiến hết nợ <span className="font-semibold text-slate-900">{getMonthLabel(progress.currentTarget).toLowerCase()}</span>
            {monthsBehind === 0 ? ', đúng kế hoạch.' : (
              <>, <span className={cn('font-semibold', monthsBehind > 0 ? 'text-[#c2410c]' : 'text-[#007a55]')}>{monthsBehind > 0 ? 'trễ' : 'sớm'} {Math.abs(monthsBehind)} tháng</span> so với lúc lập.</>
            )}
          </>
        )}
      </p>
      <Meter className="mb-1.5 mt-2.5" percent={(data.paidThisMonth / Math.max(1, data.paidThisMonth + remainingThisMonth)) * 100} />
      <div className="flex flex-wrap justify-between gap-x-3 text-[13px] leading-5 text-slate-600">
        <span>Tháng này đã trả {formatCurrency(data.paidThisMonth)}</span>
        <span>{remainingThisMonth > 0 ? `Còn ${formatCurrency(remainingThisMonth)}` : 'Đã đủ mức tháng này'}</span>
      </div>
    </div>
  );
}
