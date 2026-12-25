import { CardHeader, SectionCard } from '@/components/shared/SectionCard';
import type { StatsResponse } from '@/features/stats/types';
import { cn, formatCurrency } from '@/lib/utils';

export function BusinessPnl({ data }: { data: StatsResponse }) {
  const { income, expense } = data.summary;
  const { pendingReimburse, pendingReimburseCount, settledReimburse, byTag } = data.business;
  const profit = income - expense;

  return (
    <SectionCard>
      <CardHeader title="Kinh doanh và hoàn ứng" note={income > 0 ? `Biên lợi nhuận ${Math.round((profit / income) * 100)}%` : undefined} />
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-4">
        <Figure label="Doanh thu" value={formatCurrency(income)} />
        <Figure label="Chi phí" value={formatCurrency(expense)} />
        <Figure label={`Chờ hoàn ứng (${pendingReimburseCount})`} value={formatCurrency(pendingReimburse)} />
        <Figure label="Đã hoàn ứng" value={formatCurrency(settledReimburse)} />
      </dl>
      {byTag.length > 0 ? (
        <ul className="mt-4 grid gap-x-8 border-t border-slate-100 pt-2 md:grid-cols-2">
          {byTag.map((tag) => {
            const net = tag.income - tag.expense;
            return (
              <li key={tag.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-[15px] font-medium leading-[22px]">
                    <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} aria-hidden />
                    <span className="truncate">#{tag.name}</span>
                  </span>
                  <span className="block text-[13px] leading-5 text-slate-500">Thu {formatCurrency(tag.income)}, chi {formatCurrency(tag.expense)}</span>
                </span>
                <span className={cn('shrink-0 text-[15px] font-semibold tabular-nums', net >= 0 ? 'text-[#007a55]' : 'text-[#d11a3f]')}>
                  {net >= 0 ? '+' : '−'}{formatCurrency(Math.abs(net))}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </SectionCard>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[13px] leading-5 text-slate-600">{label}</dt>
      <dd className="text-base font-semibold leading-6">{value}</dd>
    </div>
  );
}
