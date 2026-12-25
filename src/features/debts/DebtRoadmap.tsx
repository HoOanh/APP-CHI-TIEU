import { CheckCircle2, ChevronRight } from 'lucide-react';
import { CardHeader, SectionCard } from '@/components/shared/SectionCard';
import type { PlanDebt } from '@/features/debts/debt-plan';
import { debtKind } from '@/features/debts/debt-kind';
import type { DebtSimulationOutput } from '@/features/debts/debt-simulator';
import { visibleRows } from '@/features/debts/plan-layout';
import { cn, formatCompactCurrency, formatCurrency, getMonthLabel } from '@/lib/utils';

const shortMonth = (month: string) => `T${Number(month.slice(5))}/${month.slice(2, 4)}`;

/** Các mốc trên trục tháng, tối đa 5 mốc cách đều. */
function axisTicks(count: number): number[] {
  const steps = Math.min(4, count - 1);
  return steps <= 0 ? [0] : Array.from({ length: steps + 1 }, (_, index) => Math.round((index * (count - 1)) / steps));
}

type Tone = 'none' | 'light' | 'solid';

/** Gộp các tháng liền nhau cùng sắc độ thành một đoạn. */
function toSegments(tones: Tone[]): Array<{ tone: Tone; months: number }> {
  const segments: Array<{ tone: Tone; months: number }> = [];
  for (const tone of tones) {
    const last = segments.at(-1);
    if (last?.tone === tone) last.months += 1;
    else segments.push({ tone, months: 1 });
  }
  return segments;
}

/**
 * Mỗi khoản một dòng, kéo từ tháng này tới tháng trả xong. Đoạn đậm là các tháng khoản đó nhận nhiều tiền nhất,
 * nên nhìn từ trên xuống là thấy thứ tự dồn tiền.
 */
export function DebtRoadmap({ result, debts }: { result: DebtSimulationOutput; debts: PlanDebt[] }) {
  const { schedule } = result;
  const byId = new Map(debts.map((debt) => [debt.id, debt]));
  const done = debts.filter((debt) => debt.remainingNow <= 0);
  const lanes = result.perDebtPayoff
    .filter((item) => (byId.get(item.id)?.remainingNow ?? 0) > 0)
    .sort((a, b) => a.payoffMonthIndex - b.payoffMonthIndex);
  // Kỳ trả góp cố định không phải là dồn tiền, nên không tính khi tìm khoản được ưu tiên.
  const focusByMonth = schedule.map((row) => Object.entries(row.payments)
    .filter(([id, amount]) => amount > (byId.get(id)?.minMonthlyPayment ?? 0) + 1)
    .sort((a, b) => b[1] - a[1])[0]?.[0]);
  const ticks = axisTicks(schedule.length);

  const shown = visibleRows(lanes.length, 10);
  const renderLane = (item: (typeof lanes)[number]) => {
    const debt = byId.get(item.id);
    const { icon: Icon, color } = debtKind(item.debtType);
    return (
      <li key={item.id} className="grid grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-3 lg:grid-cols-[2.25rem_minmax(0,15rem)_minmax(0,1fr)_9rem]">
        <span className="flex size-9 items-center justify-center rounded-[10px] text-white" style={{ backgroundColor: color }} aria-hidden>
          <Icon className="size-4" />
        </span>
        <span className="min-w-0">
          <span className="line-clamp-2 break-words text-[15px] font-medium leading-[21px] text-slate-900" title={item.name}>{item.name}</span>
          <span className="block text-[13px] leading-5 text-slate-600">Còn {formatCurrency(debt?.remainingNow ?? 0)}</span>
        </span>
        <span className="text-right lg:order-last">
          <span className="block text-[15px] font-semibold leading-[22px] text-slate-900">{getMonthLabel(item.payoffMonthLabel)}</span>
          <span className={cn('block text-[13px] leading-5', item.monthsLate > 0 ? 'font-medium text-[#d11a3f]' : 'text-slate-600')}>
            {item.monthsLate > 0
              ? `Trễ hạn ${item.monthsLate} tháng`
              : item.totalInterestPaid > 0 ? `Lãi ${formatCompactCurrency(item.totalInterestPaid)}` : 'Không tốn lãi'}
          </span>
        </span>
        <span className="col-span-3 flex h-2.5 overflow-hidden rounded-full bg-slate-100 lg:col-span-1 lg:h-3" aria-hidden>
          {toSegments(schedule.map((row, index) => (!row.payments[item.id] ? 'none' : focusByMonth[index] === item.id ? 'solid' : 'light'))).map((segment, index) => (
            <span
              key={index}
              style={{ flex: segment.months, ...(segment.tone === 'none' ? {} : { backgroundColor: color, opacity: segment.tone === 'solid' ? 1 : 0.32 }) }}
            />
          ))}
        </span>
      </li>
    );
  };

  return (
    <SectionCard>
      <CardHeader title="Lộ trình tới ngày hết nợ" note={`Còn phải trả ${formatCompactCurrency(result.totalPrincipalPaid + result.totalInterestPaid)}`} />
      <p className="mt-0.5 text-[13px] leading-5 text-slate-600">Đoạn đậm là lúc dồn tiền cho khoản đó, đoạn nhạt là chỉ trả lãi hoặc kỳ cố định</p>

      <ol className="mt-3 divide-y divide-slate-100">
        {lanes.slice(0, shown).map(renderLane)}
      </ol>

      <div className="grid text-xs leading-4 text-slate-500 lg:grid-cols-[2.25rem_minmax(0,15rem)_minmax(0,1fr)_9rem] lg:gap-x-3" aria-hidden>
        <div className="flex justify-between lg:col-start-3">
          {ticks.map((index) => <span key={index}>{shortMonth(schedule[index].monthLabel)}</span>)}
        </div>
      </div>

      {shown < lanes.length ? (
        <details className="group mt-3 border-t border-slate-100 pt-1">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-semibold text-slate-900 [&::-webkit-details-marker]:hidden">
            Xem thêm {lanes.length - shown} khoản xong sau đó
            <ChevronRight className="size-[18px] text-slate-500 transition-transform group-open:rotate-90" aria-hidden />
          </summary>
          <ol className="divide-y divide-slate-100">{lanes.slice(shown).map(renderLane)}</ol>
        </details>
      ) : null}

      {done.length > 0 ? (
        <p className="mt-3 flex gap-2 border-t border-slate-100 pt-3 text-[13px] leading-5 text-slate-600">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#007a55]" aria-hidden />
          <span>Đã xong trong tháng này: {done.map((debt) => debt.name).join(', ')}</span>
        </p>
      ) : null}

      <details className="group mt-3 border-t border-slate-100 pt-1">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-semibold text-slate-900 [&::-webkit-details-marker]:hidden">
          Xem từng tháng trả gì
          <ChevronRight className="size-[18px] text-slate-500 transition-transform group-open:rotate-90" aria-hidden />
        </summary>
        <ul className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto overscroll-contain pr-2">
          {schedule.map((row, index) => (
            <li key={row.monthLabel} className="py-3">
              <div className="flex flex-wrap justify-between gap-x-3 text-[15px] font-medium leading-[22px] text-slate-900">
                <span>{getMonthLabel(row.monthLabel)}{index === 0 ? ' (tháng này)' : ''}</span>
                <span className="tabular-nums">{formatCurrency(row.totalPaid)}</span>
              </div>
              <p className="text-[13px] leading-5 text-slate-600">
                {Object.entries(row.payments).sort((a, b) => b[1] - a[1]).map(([id, amount]) => `${byId.get(id)?.name ?? ''} ${formatCompactCurrency(amount)}`).join(', ')}
              </p>
              <p className="text-[13px] leading-5 text-slate-500">Còn nợ {formatCurrency(row.remainingTotal)}</p>
            </li>
          ))}
        </ul>
      </details>
    </SectionCard>
  );
}
