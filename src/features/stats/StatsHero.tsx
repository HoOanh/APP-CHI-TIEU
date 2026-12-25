import type { ReactNode } from 'react';
import { HERO_SURFACE, HeroWatermark } from '@/components/shared/HeroSurface';
import { percentChange, splitHundredNote } from '@/features/stats/stats-metrics';
import type { StatsResponse } from '@/features/stats/types';
import { debtPaidNote } from '@/lib/debt-paid-note';
import { cn, formatCurrency } from '@/lib/utils';

function changeText(current: number, previous: number, label: string): string | null {
  const percent = percentChange(current, previous);
  if (percent === null) return null;
  if (percent === 0) return `Bằng ${label}`;
  return `${percent > 0 ? 'Nhiều' : 'Ít'} hơn ${label} ${Math.abs(percent)}%`;
}

export function StatsHero({ data, periodLabel }: { data: StatsResponse; periodLabel: string }) {
  const { income, expense, previous } = data.summary;
  const saved = income - expense;
  const months = data.averageMonthlyExpense > 0 && data.liquidBalance > 0 ? data.liquidBalance / data.averageMonthlyExpense : null;
  const segments = splitHundredNote(data.categories, income, expense);
  const debtNote = debtPaidNote(data.summary, previous);
  const comparison = previous ? changeText(expense, previous.expense, previous.label) : null;

  return (
    <section className={cn(HERO_SURFACE, 'flex h-full flex-col p-5 md:p-6')}>
      <HeroWatermark />
      <div className="relative">
        <h2 className="text-sm font-medium">Đã chi {periodLabel}</h2>
        <p className="mt-1.5 text-[clamp(1.75rem,9vw,2.5rem)] font-semibold leading-[1.15] tracking-[-0.04em]">{formatCurrency(expense)}</p>
        <p className="mt-1 text-[13px] font-medium leading-5">{comparison ?? `${data.summary.count} giao dịch`}</p>
        {debtNote ? <p className="text-[13px] leading-5">{debtNote}</p> : null}
      </div>

      <div className="relative mt-4 flex flex-1 flex-col justify-center rounded-[18px] bg-white p-4 text-slate-900">
        <h3 className="text-[15px] font-semibold leading-[22px]">Cứ 100.000đ {income >= expense ? 'kiếm được' : 'chi ra'} thì</h3>
        <div className="mt-2.5 flex h-9 gap-[3px] overflow-hidden rounded-lg" aria-hidden>
          {segments.map((segment) => (
            <span key={segment.id} className="h-full min-w-[3px]" style={{ width: `${segment.percent}%`, backgroundColor: segment.color }} />
          ))}
        </div>
        <ul className="mt-3 grid grid-cols-2 gap-x-5 gap-y-1.5 text-[13px] leading-5 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
          {segments.map((segment) => (
            <li key={segment.id} className="flex min-w-0 items-center gap-2">
              <span className="size-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: segment.color }} aria-hidden />
              <span className={cn('min-w-0 truncate', segment.isKept ? 'font-semibold text-[#007a55]' : 'text-slate-700')}>{segment.label}</span>
              <span className="ml-auto font-semibold tabular-nums">{segment.share > 0 ? <><span className="sm:hidden lg:inline xl:hidden">{segment.share / 1000}k</span><span className="hidden sm:inline lg:hidden xl:inline">{formatCurrency(segment.share)}</span></> : '< 1k'}</span>
            </li>
          ))}
        </ul>
      </div>

      <dl className="relative mt-4 grid grid-cols-3 gap-3">
        <Stat label="Thu nhập">{formatCurrency(income)}</Stat>
        <Stat label={saved >= 0 ? 'Giữ lại' : 'Chi vượt thu'}>{formatCurrency(Math.abs(saved))}</Stat>
        <Stat label="Số dư đủ chi">{months === null ? 'Chưa đủ dữ liệu' : `${months >= 100 ? 'Hơn 100' : months.toFixed(1).replace('.', ',')} tháng`}</Stat>
      </dl>
    </section>
  );
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs leading-[18px]">{label}</dt>
      <dd className="text-[clamp(12px,3.4vw,16px)] font-semibold leading-6 tabular-nums">{children}</dd>
    </div>
  );
}
