import type { HomeSummary } from '@/features/home/types';
import { MonthPicker } from '@/components/shared/MonthPicker';
import { Skeleton } from '@/components/ui/skeleton';
import { cn, formatCurrency } from '@/lib/utils';

interface HeroCardProps {
  summary: HomeSummary | null;
  month: string;
  isCurrentMonth: boolean;
  onMonthChange: (month: string) => void;
}

export const HERO_SURFACE = 'relative overflow-hidden rounded-[26px] bg-[linear-gradient(135deg,#00c482_0%,#00bc7c_50%,#00a36c_100%)] text-white shadow-[0_20px_40px_-24px_rgba(0,150,100,0.75)]';

export function HeroWatermark() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute -right-24 -top-[110px] size-[300px] bg-[url('/guilloche.svg')] bg-contain bg-no-repeat opacity-[0.16]"
    />
  );
}

function signed(value: number, sign: '+' | '−'): string {
  return value > 0 ? `${sign}${formatCurrency(value)}` : formatCurrency(0);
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
  const expenseText = summary ? signed(summary.expense, '−') : '';

  return (
    <section className={cn(HERO_SURFACE, 'flex h-full flex-col p-5 md:p-6')}>
      <HeroWatermark />
      <div className="relative flex flex-1 flex-col">
        <div className="flex items-center justify-between gap-3">
          <h2 className="whitespace-nowrap text-sm font-medium">{isCurrentMonth ? 'Đã chi tháng này' : 'Đã chi trong tháng'}</h2>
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
                expenseText.length > 13 ? 'text-[clamp(1.4rem,7.6vw,2.4rem)]' : 'text-[clamp(1.75rem,9.7vw,2.4rem)] md:text-[46px]',
              )}
            >
              {expenseText}
            </p>
            <div className="mt-2.5 flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-5">
              {summary.income > 0 ? (
                <span className={cn('rounded-full bg-white px-2.5 py-0.5 font-semibold', remaining >= 0 ? 'text-[#00704d]' : 'text-[#c8163a]')}>
                  {remaining >= 0 ? 'Đang dương' : 'Đang âm'}
                </span>
              ) : null}
              {comparison ? <span>{comparison}</span> : null}
            </div>
            <div className="mt-[18px] md:mt-auto md:pt-6">
              <div className="h-2 overflow-hidden rounded-full bg-white/30" aria-hidden>
                <div className="h-full rounded-full bg-white" style={{ width: `${Math.min(100, spentPercent ?? 0)}%` }} />
              </div>
              <p className="mt-1.5 text-[13px] leading-5">
                {spentPercent === null ? 'Chưa ghi thu nhập trong tháng' : `Đã chi ${spentPercent}% thu nhập ${isCurrentMonth ? 'tháng này' : 'trong tháng'}`}
              </p>
            </div>
          </>
        ) : (
          <div className="mt-3 flex-1 space-y-4">
            <Skeleton className="h-11 w-60 max-w-full bg-white/25" />
            <Skeleton className="h-6 w-44 bg-white/25" />
            <Skeleton className="h-2 w-full bg-white/25" />
          </div>
        )}

        <dl className="mt-4 flex flex-wrap justify-between gap-x-2 gap-y-2.5 border-t border-white/30 pt-3.5">
          <HeroStat label="Thu nhập" value={summary ? signed(summary.income, '+') : null} />
          <HeroStat label={isCurrentMonth ? 'Còn lại tháng' : 'Thu trừ chi'} value={summary ? signed(Math.abs(remaining), remaining >= 0 ? '+' : '−') : null} />
          <HeroStat label="Tổng số dư ví" value={summary ? `${summary.walletBalance < 0 ? '−' : ''}${formatCurrency(Math.abs(summary.walletBalance))}` : null} />
        </dl>
      </div>
    </section>
  );
}

function HeroStat({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-xs leading-[18px]">{label}</dt>
      <dd className="whitespace-nowrap text-[13.5px] font-semibold leading-6 tabular-nums md:text-base">
        {value ?? <Skeleton className="mt-1 h-5 w-20 bg-white/25" />}
      </dd>
    </div>
  );
}
