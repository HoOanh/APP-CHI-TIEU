import Link from 'next/link';
import { CardHeader, SectionCard, Meter } from '@/components/shared/SectionCard';
import type { DailyJarPlan, DailyPlan } from '@/features/home/dashboard-metrics';
import { getWeekRange } from '@/features/home/dashboard-metrics';
import { shiftDate } from '@/lib/date-range';
import { cn, formatCompactCurrency, formatCurrency } from '@/lib/utils';

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const roundDown = (value: number) => Math.floor(value / 1000) * 1000;

export function TodayCard({ plan, dailySpending, today }: { plan: DailyPlan | null; dailySpending: Record<string, number>; today: string }) {
  return (
    <SectionCard>
      {plan ? <PlanSummary plan={plan} /> : <NoPlan spentToday={dailySpending[today] ?? 0} />}
      <WeekBars dailySpending={dailySpending} today={today} />
    </SectionCard>
  );
}

function PlanSummary({ plan }: { plan: DailyPlan }) {
  const isOver = plan.over > 0 && plan.remaining === 0;
  const single = plan.jars.length === 1 ? plan.jars[0] : null;

  return (
    <>
      <CardHeader title={isOver ? 'Hôm nay chi lố' : 'Hôm nay còn được chi'} note={single ? `Hũ ${single.name}` : `${plan.jars.length} hũ`} />
      <p className={cn('mt-1 text-[30px] font-semibold leading-[38px] tracking-[-0.03em] tabular-nums', isOver ? 'text-[#d11a3f]' : 'text-slate-900')}>
        {isOver ? `−${formatCurrency(plan.over)}` : formatCurrency(plan.remaining)}
      </p>
      {single ? (
        <>
          <Meter className="mb-1.5 mt-2.5" percent={(single.todaySpent / single.limit) * 100} over={isOver} />
          <div className="flex flex-wrap justify-between gap-x-3 text-[13px] leading-5 text-slate-500">
            <span>Đã chi {formatCurrency(single.todaySpent)}</span>
            <span>Mức {formatCurrency(single.limit)}/ngày</span>
          </div>
        </>
      ) : (
        <div className="mt-1 divide-y divide-slate-100">
          {plan.jars.map((jar) => <JarRow key={jar.id} jar={jar} />)}
        </div>
      )}
      <PaceRow plan={plan} />
    </>
  );
}

function JarRow({ jar }: { jar: DailyJarPlan }) {
  const isOver = jar.remaining < 0;
  return (
    <div className="py-2.5">
      <div className="flex justify-between gap-3 text-[15px] leading-[22px]">
        <span className="min-w-0 break-words font-medium">{jar.name}</span>
        <span className={cn('shrink-0 font-semibold tabular-nums', isOver && 'text-[#d11a3f]')}>
          {isOver ? 'Lố' : 'Còn'} {formatCurrency(Math.abs(jar.remaining))}
        </span>
      </div>
      <Meter className="mb-1 mt-1.5 h-1.5" percent={(jar.todaySpent / jar.limit) * 100} over={isOver} />
      <p className="text-xs leading-[18px] text-slate-500">
        {jar.todaySpent > 0 ? `Đã chi ${formatCurrency(jar.todaySpent)}` : 'Chưa chi'}, mức {formatCurrency(jar.limit)}/ngày
      </p>
    </div>
  );
}

// Cột hẹp (desktop nhỏ) tự xuống một ô mỗi hàng để số tiền không bị tràn.
const PACE_GRID = 'mt-3.5 grid grid-cols-[repeat(auto-fit,minmax(136px,1fr))] gap-2.5';

const PACE_TONES = {
  normal: { box: 'border-slate-200 bg-slate-50', value: 'text-slate-900' },
  good: { box: 'border-emerald-200 bg-emerald-50', value: 'text-[#007a55]' },
  bad: { box: 'border-rose-200 bg-rose-50', value: 'text-[#d11a3f]' },
};

function PaceRow({ plan }: { plan: DailyPlan }) {
  const { averagePerDay, limit, surplus, todaySpent } = plan;

  if (plan.over > 0 && plan.nextSafePerDay !== null) {
    const surplusAfterToday = surplus + limit - todaySpent;
    const nextSafe = roundDown(plan.nextSafePerDay);
    return (
      <dl className={PACE_GRID}>
        <PaceStat
          label={surplusAfterToday >= 0 ? 'Còn dư tháng này' : 'Đang hụt tháng này'}
          value={formatCurrency(Math.abs(surplusAfterToday))}
          note="So với mức đặt"
          tone={surplusAfterToday >= 0 ? 'normal' : 'bad'}
        />
        <PaceStat label="Từ mai nên chi" value={formatCurrency(nextSafe)} perDay note="Để không vượt hũ tháng" tone={nextSafe > 0 ? 'good' : 'bad'} />
      </dl>
    );
  }

  const averageGap = averagePerDay === null ? 0 : averagePerDay - limit;
  const averageNote = averagePerDay === null
    ? 'Có sau ngày đầu tiên'
    : averageGap === 0 ? 'Bằng mức đặt' : `${averageGap > 0 ? 'Cao' : 'Thấp'} hơn mức ${formatCurrency(Math.abs(averageGap))}`;
  const safePerDay = roundDown(plan.safePerDay);

  return (
    <dl className={PACE_GRID}>
      <PaceStat label="TB chi mỗi ngày" value={averagePerDay === null ? '–' : formatCurrency(averagePerDay)} note={averageNote} tone={averageGap > 0 ? 'bad' : 'normal'} />
      <PaceStat
        label="Mức an toàn"
        value={formatCurrency(safePerDay)}
        perDay
        note={surplus >= 1000 ? `Nhờ đang dư ${formatCurrency(roundDown(surplus))}` : 'Chia đều phần còn lại'}
        tone={safePerDay > 0 ? 'good' : 'bad'}
      />
    </dl>
  );
}

function PaceStat({ label, value, perDay = false, note, tone }: { label: string; value: string; perDay?: boolean; note: string; tone: keyof typeof PACE_TONES }) {
  return (
    <div className={cn('min-w-0 rounded-2xl border px-2.5 py-2.5', PACE_TONES[tone].box)}>
      <dt className="text-[13px] leading-5 text-slate-600">{label}</dt>
      <dd className={cn('text-base font-semibold leading-6 tabular-nums', PACE_TONES[tone].value)}>{value}{perDay ? <><wbr /><span className="text-xs font-medium">/ngày</span></> : null}</dd>
      <dd className="text-xs leading-[18px] text-slate-600">{note}</dd>
    </div>
  );
}

function NoPlan({ spentToday }: { spentToday: number }) {
  return (
    <>
      <CardHeader title="Hôm nay đã chi" />
      <p className="mt-1 text-[30px] font-semibold leading-[38px] tracking-[-0.03em] tabular-nums">{formatCurrency(spentToday)}</p>
      <p className="mt-1 text-[13px] leading-5 text-slate-500">
        Đặt mức chi theo ngày để biết hôm nay còn được chi bao nhiêu.{' '}
        <Link href="/budgets" className="font-semibold text-[#00805a] hover:underline">Đặt mức chi</Link>
      </p>
    </>
  );
}

function WeekBars({ dailySpending, today }: { dailySpending: Record<string, number>; today: string }) {
  const { start } = getWeekRange(today);
  const days = WEEKDAYS.map((label, index) => {
    const date = shiftDate(start, index);
    return { label, date, amount: dailySpending[date] ?? 0 };
  });
  const max = Math.max(...days.map((day) => day.amount));
  const total = days.reduce((sum, day) => sum + day.amount, 0);

  return (
    <div className="mt-3.5 border-t border-slate-100 pt-3.5">
      <div className="flex justify-between gap-3 text-sm leading-[22px]">
        <span>Tổng chi tuần này</span>
        <span className="font-semibold tabular-nums">{formatCurrency(total)}</span>
      </div>
      <ul className="mt-3.5 flex items-end gap-1">
        {days.map((day) => {
          const isToday = day.date === today;
          return (
            <li key={day.date} className={cn('flex min-w-0 flex-1 flex-col items-center gap-[5px]', isToday ? 'font-semibold text-slate-900' : 'text-slate-500')}>
              <span className="whitespace-nowrap text-xs leading-4 tabular-nums">{day.amount > 0 ? formatCompactCurrency(day.amount) : <span className="sr-only">0đ</span>}</span>
              <span
                aria-hidden
                className={cn('w-[26px]', day.amount > 0 ? 'rounded-t-[5px]' : 'rounded-sm bg-slate-200', day.amount > 0 && (isToday ? 'bg-[#00bc7c]' : 'bg-[#aee3cc]'))}
                style={{ height: day.amount > 0 ? Math.max(4, Math.round((day.amount / max) * 76)) : 3 }}
              />
              <span className="text-[13px] leading-[18px]">{day.label}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
