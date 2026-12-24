import Link from 'next/link';
import { CardHeader, HomeCard } from '@/features/home/HomeCard';
import { getMonthRange, shiftDate } from '@/features/home/dashboard-metrics';
import { cn, formatCurrency, formatShortDate, getWeekdayLabel } from '@/lib/utils';

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const LEVELS = [
  { max: 150_000, label: 'Dưới 150k', className: 'bg-[#e2f5ed] text-slate-900' },
  { max: 500_000, label: '150–500k', className: 'bg-[#aee3cc] text-slate-900' },
  { max: 1_000_000, label: '500k–1tr', className: 'bg-[#5cc9a0] text-slate-900' },
  { max: Infinity, label: 'Trên 1tr', className: 'bg-[#00744f] text-white' },
];

export function SpendingCalendar({ month, today, dailySpending }: { month: string; today: string; dailySpending: Record<string, number> }) {
  const { start, end } = getMonthRange(month);
  const days: string[] = [];
  for (let date = start; date < end; date = shiftDate(date, 1)) days.push(date);
  const leadingBlanks = (new Date(`${start}T00:00:00Z`).getUTCDay() + 6) % 7;
  const peak = days.reduce<string | null>((best, date) => ((dailySpending[date] ?? 0) > (best ? dailySpending[best] : 0) ? date : best), null);

  return (
    <HomeCard>
      <CardHeader title="Lịch chi tiêu" note={`Tháng ${Number(month.slice(5, 7))}`} />
      <div className="mt-1.5 grid grid-cols-7 gap-1.5 text-center">
        {WEEKDAYS.map((label) => <span key={label} className="pb-0.5 text-xs leading-[18px] text-slate-500" aria-hidden>{label}</span>)}
        {Array.from({ length: leadingBlanks }, (_, index) => <span key={`blank-${index}`} aria-hidden />)}
        {days.map((date) => {
          const amount = dailySpending[date] ?? 0;
          const cell = cn(
            'flex h-11 items-center justify-center rounded-[10px] text-sm tabular-nums',
            amount > 0
              ? LEVELS.find((level) => amount < level.max)?.className
              : date > today ? 'border border-dashed border-slate-300 text-slate-500' : 'bg-slate-100 text-slate-500',
            date === today && 'font-semibold ring-2 ring-slate-900 ring-offset-2',
          );
          const day = Number(date.slice(8, 10));
          return amount > 0 ? (
            <Link
              key={date}
              href={`/expenses?month=${month}&date=${date}`}
              aria-label={`Ngày ${formatShortDate(date)}, chi ${formatCurrency(amount)}`}
              className={cn(cell, 'outline-none transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-[#00805a] focus-visible:ring-offset-2')}
            >
              {day}
            </Link>
          ) : (
            <span key={date} className={cell}>{day}</span>
          );
        })}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs leading-[18px] text-slate-600">
        {LEVELS.map((level) => (
          <li key={level.label} className="flex items-center gap-1.5">
            <span className={cn('size-3 rounded-[4px]', level.className)} aria-hidden />
            {level.label}
          </li>
        ))}
      </ul>
      {peak ? (
        <p className="mt-3 flex justify-between gap-3 border-t border-slate-100 pt-3 text-sm leading-[22px]">
          <span className="text-slate-600">Tốn nhất: {getWeekdayLabel(peak)} {formatShortDate(peak)}</span>
          <span className="font-semibold tabular-nums">{formatCurrency(dailySpending[peak])}</span>
        </p>
      ) : null}
    </HomeCard>
  );
}
