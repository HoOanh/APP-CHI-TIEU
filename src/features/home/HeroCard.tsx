import type { HomeSummary } from '@/features/home/types';
import { HERO_SURFACE, HeroWatermark } from '@/components/shared/HeroSurface';
import { MonthPicker } from '@/components/shared/MonthPicker';
import { Skeleton } from '@/components/ui/skeleton';
import { debtPaidNote } from '@/lib/debt-paid-note';
import { cn, formatCurrency } from '@/lib/utils';

interface HeroCardProps {
  summary: HomeSummary | null;
  month: string;
  isCurrentMonth: boolean;
  onMonthChange: (month: string) => void;
}

function signed(value: number, sign: '+' | '−'): string {
  return value > 0 ? `${sign}${formatCurrency(value)}` : formatCurrency(0);
}

function balance(value: number): string {
  return `${value < 0 ? '−' : ''}${formatCurrency(Math.abs(value))}`;
}

function compareText(expense: number, prevExpense: number, isCurrentMonth: boolean): string | null {
  if (prevExpense <= 0) return null;
  const period = isCurrentMonth ? 'cùng kỳ' : 'tháng trước';
  const delta = Math.round(((expense - prevExpense) / prevExpense) * 100);
  if (delta === 0) return `Chi bằng ${period}`;
  return `Chi ${delta > 0 ? 'hơn' : 'ít hơn'} ${period} ${Math.abs(delta)}%`;
}

export function HeroCard({ summary, month, isCurrentMonth, onMonthChange }: HeroCardProps) {
  const remaining = summary ? summary.income - summary.expense : 0;
  const spentPercent = summary && summary.income > 0 ? Math.round((summary.expense / summary.income) * 100) : null;
  const comparison = summary ? compareText(summary.expense, summary.prevExpense, isCurrentMonth) : null;
  const debtNote = summary
    ? debtPaidNote(summary, { expense: summary.prevExpense, debtPaid: summary.prevDebtPaid })
    : null;
  const balanceText = summary ? balance(summary.walletBalance) : '';

  return (
    <section className={cn(HERO_SURFACE, 'p-5 md:p-6')}>
      <HeroWatermark />
      <div className="relative">
        <div className="flex items-center justify-between gap-3">
          <h2 className="whitespace-nowrap text-sm font-medium">{isCurrentMonth ? 'Tổng số dư ví' : 'Tổng số dư ví hiện tại'}</h2>
          <MonthPicker
            month={month}
            onChange={onMonthChange}
            className="-my-3 h-11 gap-1 whitespace-nowrap border-0 bg-transparent px-0 font-medium text-white shadow-none hover:bg-transparent focus-visible:ring-white/60 [&>svg:first-child]:hidden [&>svg]:text-white"
          />
        </div>

        {summary ? (
          <>
            <p
              className={cn(
                'mt-3 whitespace-nowrap font-semibold leading-[1.15] tracking-[-0.04em] tabular-nums',
                balanceText.length > 13 ? 'text-[clamp(1.4rem,7.6vw,2.4rem)]' : 'text-[clamp(1.75rem,9.7vw,2.4rem)] md:text-[46px] lg:text-[38px] xl:text-[46px]',
              )}
            >
              {balanceText}
            </p>
            <div className="mt-2.5 flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-5">
              {summary.income > 0 ? (
                <span className={cn('rounded-full bg-white px-2.5 py-0.5 font-semibold', remaining >= 0 ? 'text-[#00704d]' : 'text-[#c8163a]')}>
                  {remaining >= 0 ? 'Đang dương' : 'Đang âm'}
                </span>
              ) : null}
              {comparison ? <span>{comparison}</span> : null}
            </div>
            {debtNote ? <p className="mt-1 text-[13px] leading-5">{debtNote}</p> : null}
            <div className="mt-[18px] md:mt-6">
              <div className="h-2 overflow-hidden rounded-full bg-white/30" aria-hidden>
                <div className="h-full rounded-full bg-white" style={{ width: `${Math.min(100, spentPercent ?? 0)}%` }} />
              </div>
              <p className="mt-1.5 text-[13px] leading-5">
                {spentPercent === null ? 'Chưa ghi thu nhập trong tháng' : `Đã chi ${spentPercent}% thu nhập ${isCurrentMonth ? 'tháng này' : 'trong tháng'}`}
              </p>
            </div>
          </>
        ) : (
          <div className="mt-3 space-y-4">
            <Skeleton className="h-11 w-60 max-w-full bg-white/25" />
            <Skeleton className="h-6 w-44 bg-white/25" />
            <Skeleton className="h-2 w-full bg-white/25" />
          </div>
        )}

        <dl className="mt-4 flex flex-wrap justify-between gap-x-2 gap-y-2.5 border-t border-white/30 pt-3.5">
          <HeroStat label="Thu nhập" value={summary ? signed(summary.income, '+') : null} />
          <HeroStat label="Đã chi" value={summary ? signed(summary.expense, '−') : null} />
          <HeroStat label={isCurrentMonth ? 'Còn lại tháng' : 'Thu trừ chi'} value={summary ? signed(Math.abs(remaining), remaining >= 0 ? '+' : '−') : null} />
        </dl>
      </div>
    </section>
  );
}

function HeroStat({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-xs leading-[18px]">{label}</dt>
      <dd className="whitespace-nowrap text-[clamp(11.5px,3.3vw,13.5px)] font-semibold leading-6 tabular-nums md:text-base lg:text-[13.5px] xl:text-base">
        {value ?? <Skeleton className="mt-1 h-5 w-20 bg-white/25" />}
      </dd>
    </div>
  );
}
