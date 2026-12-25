'use client';

import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, ChevronRight, Minus, Plus } from 'lucide-react';
import { CategoryIcon } from '@/components/shared/CategoryIcon';
import { HERO_SURFACE, HeroWatermark } from '@/components/shared/HeroSurface';
import { Ring } from '@/components/shared/Ring';
import { CardHeader, SectionCard } from '@/components/shared/SectionCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  buildMonthTasks,
  comparePlans,
  monthDueDate,
  runPlan,
  suggestBudgets,
  suggestTrims,
  type BudgetLevel,
  type DebtPlanResponse,
  type MonthTask,
  type PlanDebt,
  type PlanGain,
  type TrimIdea,
} from '@/features/debts/debt-plan';
import { debtKind } from '@/features/debts/debt-kind';
import { DebtRoadmap } from '@/features/debts/DebtRoadmap';
import { diffCalendarDays, type DebtType } from '@/features/debts/debt-schedule';
import type { DebtSimulationOutput, PayoffStrategy } from '@/features/debts/debt-simulator';
import { PayDebtDialog } from '@/features/debts/PayDebtDialog';
import { planLayout, visibleRows, type PlanSlot } from '@/features/debts/plan-layout';
import { useDebtPlan } from '@/features/debts/use-debt-plan';
import { useToast } from '@/hooks/useToast';
import { NOTE_COLORS } from '@/lib/money-colors';
import { cn, formatCompactCurrency, formatCurrency, formatMoneyInput, getMonthLabel, getVietnamToday, parseMoneyInput } from '@/lib/utils';

const STEP = 100_000;
const BONUS_PRESETS = [1_000_000, 5_000_000, 10_000_000];
const BUDGET_LABELS: Record<BudgetLevel, string> = { minimum: 'Tối thiểu', comfortable: 'Vừa sức', fast: 'Trả nhanh' };
const STRATEGIES: Array<{ value: PayoffStrategy; title: string; detail: string }> = [
  { value: 'avalanche', title: 'Lãi cao trước', detail: 'Tốn ít tiền lãi nhất' },
  { value: 'snowball', title: 'Khoản nhỏ trước', detail: 'Sớm xong từng khoản' },
];
const monthText = (month: string) => getMonthLabel(month).toLowerCase();

function duration(months: number): string {
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return [years > 0 ? `${years} năm` : '', rest > 0 || years === 0 ? `${rest} tháng` : ''].filter(Boolean).join(' ');
}

function gainText({ monthsSaved, interestSaved }: PlanGain): string {
  return [monthsSaved > 0 ? `xong sớm ${duration(monthsSaved)}` : '', interestSaved > 0 ? `đỡ ${formatCompactCurrency(interestSaved)} tiền lãi` : ''].filter(Boolean).join(', ');
}

export function DebtPlanPage() {
  const { data, error, mutate } = useDebtPlan();

  return (
    <div className="mx-auto min-h-screen w-full max-w-[1400px] px-4 pb-nav pt-5 md:px-8 md:py-8 xl:px-10">
      <header className="mb-4 md:mb-6">
        <Link href="/debts" className="-ml-1 inline-flex min-h-11 items-center gap-1.5 text-[13px] font-semibold text-slate-600 hover:text-slate-900">
          <ArrowLeft className="size-4" aria-hidden /> Công nợ
        </Link>
        <h1 className="text-xl font-semibold leading-7 tracking-[-0.03em] text-slate-900 md:text-2xl md:leading-8">Kế hoạch trả nợ</h1>
      </header>
      {error && !data ? (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <p>Không tải được kế hoạch trả nợ.</p>
          <Button variant="outline" onClick={() => void mutate()}>Thử lại</Button>
        </div>
      ) : !data ? <Skeleton className="h-96 rounded-[22px]" /> : data.debts.every((debt) => debt.remainingNow <= 0) ? (
        <SectionCard className="py-12 text-center">
          <h2 className="text-base font-semibold text-slate-900">{data.debts.length > 0 ? 'Đã trả hết nợ' : 'Không có khoản nào phải trả'}</h2>
          <p className="mt-1 text-sm leading-[22px] text-slate-500">Khi thêm khoản vay, app sẽ tính giúp lộ trình trả.</p>
        </SectionCard>
      ) : <Planner data={data} onSaved={() => void mutate()} />}
    </div>
  );
}

function Planner({ data, onSaved }: { data: DebtPlanResponse; onSaved: () => void }) {
  const { debts, month, cashflow, saved } = data;
  const { showToast } = useToast();
  const options = useMemo(() => suggestBudgets(runPlan(debts, month, Number.MAX_SAFE_INTEGER, 'avalanche').minMonthlyRequired, cashflow), [cashflow, debts, month]);
  const startBudget = saved?.monthlyBudget ?? (options.find((option) => option.level === 'comfortable') ?? options[0]).amount;
  const [monthlyBudget, setMonthlyBudget] = useState(startBudget);
  const [bonus, setBonus] = useState(0);
  const [strategy, setStrategy] = useState<PayoffStrategy>(saved?.strategy ?? 'avalanche');
  const [isSaving, setIsSaving] = useState(false);
  const [payingId, setPayingId] = useState<string | null>(null);

  const results = useMemo(() => ({
    avalanche: runPlan(debts, month, monthlyBudget, 'avalanche', bonus),
    snowball: runPlan(debts, month, monthlyBudget, 'snowball', bonus),
  }), [bonus, debts, month, monthlyBudget]);
  const result = results[strategy];
  const minimumPlan = useMemo(() => runPlan(debts, month, options[0].amount, strategy), [debts, month, options, strategy]);
  const gain = comparePlans(minimumPlan, result);
  const trims = useMemo(() => suggestTrims(data.trimmable, result, (budget) => runPlan(debts, month, budget, strategy, bonus)), [bonus, data.trimmable, debts, month, result, strategy]);
  const canPlan = monthlyBudget > 0 && !result.warning;
  // Mức đang nhập không trả nổi thì vẫn phải thấy việc của tháng, tính theo mức tối thiểu.
  const tasks = useMemo(() => buildMonthTasks(canPlan ? result : minimumPlan, debts), [canPlan, debts, minimumPlan, result]);
  const lateCount = monthlyBudget < options[0].amount ? result.perDebtPayoff.filter((item) => item.monthsLate > 0).length : 0;
  const nextMonth = canPlan ? result.schedule[1] : undefined;
  const isSaved = saved?.monthlyBudget === monthlyBudget && saved.strategy === strategy;
  const payingTask = tasks.find((task) => task.debt.id === payingId);

  // Chỉ tính lại khi dữ liệu đổi, để kéo thanh số tiền không làm các card nhảy chỗ.
  const layout = useMemo(() => {
    const base = runPlan(debts, month, startBudget, saved?.strategy ?? 'avalanche');
    const baseTasks = buildMonthTasks(base, debts);
    const openTasks = baseTasks.filter((task) => task.due > 0).length;
    return planLayout({
      debts: debts.length,
      openTasks,
      doneTasks: baseTasks.length - openTasks,
      nextMonthItems: Object.values(base.schedule[1]?.payments ?? {}).filter((amount) => amount > 0).length,
      trimIdeas: suggestTrims(data.trimmable, base, (budget) => runPlan(debts, month, budget, saved?.strategy ?? 'avalanche')).length,
    });
  }, [data.trimmable, debts, month, saved, startBudget]);

  async function savePlan() {
    setIsSaving(true);
    try {
      const response = await fetch('/api/debts/plan', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ monthlyBudget, strategy }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(body.error ?? 'Chưa lưu được kế hoạch, thử lại sau.');
      }
      showToast('Đã lưu kế hoạch trả nợ', 'success');
      onSaved();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Chưa lưu được kế hoạch, thử lại sau.', 'error');
    } finally {
      setIsSaving(false);
    }
  }

  const inSlot = (slot: PlanSlot) => (
    <>
      {trims.length > 0 && layout.trims === slot ? (
        <div key="trims" className="order-4 flex min-w-0 flex-col *:flex-1 lg:last:flex-1"><TrimIdeas ideas={trims} onUse={(amount) => setMonthlyBudget(monthlyBudget + amount)} /></div>
      ) : null}
      {layout.options === slot ? (
        <div key="options" className="order-5 flex min-w-0 flex-col *:flex-1 lg:last:flex-1">
          <MoreOptions results={results} strategy={strategy} onStrategyChange={setStrategy} bonus={bonus} onBonusChange={setBonus} canPlan={canPlan} showStrategies={debts.length > 1} strategiesOpen={layout.showStrategies} wide={slot === 'bottom' && (trims.length === 0 || layout.trims !== 'bottom')} />
        </div>
      ) : null}
    </>
  );

  return (
    <div className="flex flex-col gap-3.5 lg:gap-5">
      {/* Mobile xếp một cột theo order. Desktop chia hai cột theo planLayout, card cuối mỗi cột giãn cho đáy thẳng hàng, trừ khi có mục đang mở. */}
      <div className="contents lg:grid lg:grid-cols-12 lg:gap-5 lg:has-[details[open]]:items-start">
        <div className="contents lg:col-span-6 lg:flex xl:col-span-7 lg:min-w-0 lg:flex-col lg:gap-5">
          <section className={cn(HERO_SURFACE, 'order-1 flex flex-col p-5 md:p-6 lg:last:flex-1')}>
            <HeroWatermark />
            <div className="relative">
              <h2 className="text-sm font-medium">{canPlan ? 'Hết nợ vào' : 'Mức này chưa trả hết nợ được'}</h2>
              <p className="mt-1.5 text-[clamp(1.75rem,9vw,2.5rem)] font-semibold leading-[1.15] tracking-[-0.04em]">
                {canPlan ? getMonthLabel(result.debtFreeMonthLabel) : `Cần từ ${formatCompactCurrency(options[0].amount)}/tháng`}
              </p>
              <p className="mt-1 min-h-5 text-[13px] font-medium leading-5">
                {canPlan
                  ? `${result.monthsRequired > 1 ? `Còn ${duration(result.monthsRequired - 1)} nữa` : 'Xong ngay trong tháng này'}, tiền lãi còn phải trả ${formatCurrency(result.totalInterestPaid)}.`
                  : 'Tiền trả phải lớn hơn tiền lãi mỗi tháng thì nợ mới giảm.'}
              </p>
            </div>

            <div className="relative mt-4 flex flex-1 flex-col rounded-[18px] bg-white p-4 text-slate-900 md:p-5">
              <BudgetControl value={monthlyBudget} onChange={setMonthlyBudget} options={options} />
              {gain && monthlyBudget > options[0].amount && gainText(gain) ? (
                <p className="mt-3 text-[15px] leading-[22px] text-slate-700">So với trả tối thiểu: <span className="font-semibold text-[#007a55]">{gainText(gain)}</span>.</p>
              ) : null}
              {canPlan && lateCount > 0 ? (
                <p className="mt-3 text-[15px] leading-[22px] text-slate-700">Mức này sẽ trễ hạn {lateCount} khoản. <span className="font-semibold text-[#d11a3f]">Cần khoảng {formatCompactCurrency(options[0].amount)}/tháng để kịp hạn.</span></p>
              ) : null}
              {canPlan ? <CashflowNote data={data} monthlyBudget={monthlyBudget} /> : null}
              <Button type="button" onClick={() => void savePlan()} disabled={!canPlan || isSaving || isSaved} className="mt-4 h-12 w-full rounded-xl bg-[#00805a] text-[15px] font-semibold hover:bg-[#00704d]">
                {isSaved ? <><Check className="size-4" aria-hidden /> Đang theo kế hoạch này</> : isSaving ? 'Đang lưu…' : saved ? 'Đổi sang mức này' : 'Theo kế hoạch này'}
              </Button>
            </div>
          </section>
          {inSlot('left')}
        </div>

        <div className="contents lg:col-span-6 lg:flex xl:col-span-5 lg:min-w-0 lg:flex-col lg:gap-5">
          <div className="order-2 flex min-w-0 flex-col *:flex-1 lg:last:flex-1">
            <MonthTasks tasks={tasks} month={month} debts={debts} nextMonth={layout.showNextMonth || tasks.every((task) => task.due <= 0) ? nextMonth : undefined} onPay={setPayingId} />
          </div>
          {inSlot('right')}
        </div>
      </div>

      {canPlan ? <div className="order-3 min-w-0"><DebtRoadmap result={result} debts={debts} /></div> : null}
      <div className={cn('contents', layout.options === 'bottom' && layout.trims === 'bottom' && trims.length > 0 && 'lg:order-4 lg:grid lg:grid-cols-2 lg:gap-5')}>{inSlot('bottom')}</div>

      {payingTask ? <PayDebtDialog key={payingTask.debt.id} task={payingTask} month={month} onClose={() => setPayingId(null)} /> : null}
    </div>
  );
}

function BudgetControl({ value, onChange, options }: { value: number; onChange: (value: number) => void; options: ReturnType<typeof suggestBudgets> }) {
  const min = options[0].amount;
  const max = Math.max(min * 2, Math.ceil(((options.at(-1)?.amount ?? min) * 1.25) / STEP) * STEP, value);
  const percent = ((Math.min(max, Math.max(min, value)) - min) / (max - min)) * 100;

  return (
    <div>
      <Label htmlFor="plan-budget" className="text-[15px] font-semibold text-slate-900">Mỗi tháng trả</Label>
      <div className="mt-2 flex items-center gap-2">
        <Button type="button" variant="outline" aria-label="Bớt 100.000đ" disabled={value <= STEP} onClick={() => onChange(value - STEP)} className="size-12 shrink-0 rounded-xl"><Minus className="size-5" /></Button>
        <Input id="plan-budget" inputMode="numeric" value={formatMoneyInput(value)} onChange={(event) => onChange(parseMoneyInput(event.target.value))} className={cn('h-12 rounded-xl px-1 text-center text-2xl font-semibold tracking-[-0.02em] md:text-2xl', value >= 1_000_000_000 && 'text-lg md:text-xl lg:text-lg xl:text-2xl')} />
        <Button type="button" variant="outline" aria-label="Thêm 100.000đ" onClick={() => onChange(value + STEP)} className="size-12 shrink-0 rounded-xl"><Plus className="size-5" /></Button>
      </div>
      <input
        type="range"
        aria-label="Kéo để đổi số tiền trả mỗi tháng"
        min={min}
        max={max}
        step={STEP}
        value={Math.min(max, Math.max(min, value))}
        onChange={(event) => onChange(Number(event.target.value))}
        className="money-range mt-3 w-full"
        style={{ '--range-fill': `${percent}%` } as React.CSSProperties}
      />
      <div className="mt-1 flex gap-2">
        {options.map((option) => (
          <button
            key={option.level}
            type="button"
            aria-pressed={option.amount === value}
            onClick={() => onChange(option.amount)}
            className={cn('min-h-11 flex-1 rounded-xl px-1.5 text-[13px] leading-[18px]', option.amount === value ? 'bg-[#e2f5ed] font-semibold text-[#00704d]' : 'bg-slate-100 text-slate-700 hover:bg-slate-200')}
          >
            {BUDGET_LABELS[option.level]} <span className="block font-semibold">{formatCompactCurrency(option.amount)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function CashflowNote({ data, monthlyBudget }: { data: DebtPlanResponse; monthlyBudget: number }) {
  const { cashflow } = data;
  if (!cashflow) return <p className="mt-2 text-[13px] leading-5 text-slate-600">Ghi đủ thu chi một tháng để app gợi ý mức hợp với thu nhập.</p>;
  const left = cashflow.income - cashflow.living - monthlyBudget;
  return (
    <p className={cn('mt-2 text-[13px] leading-5', left < 0 ? 'font-medium text-[#c2410c]' : 'text-slate-600')}>
      {left < 0
        ? `Mức này cao hơn khả năng khoảng ${formatCompactCurrency(-left)}/tháng, theo thu chi ${cashflow.months} tháng qua.`
        : `Theo thu chi ${cashflow.months} tháng qua, trả xong vẫn còn khoảng ${formatCompactCurrency(left)}/tháng.`}
    </p>
  );
}

interface MonthTasksProps {
  tasks: MonthTask[];
  month: string;
  debts: PlanDebt[];
  nextMonth: DebtSimulationOutput['schedule'][number] | undefined;
  onPay: (id: string) => void;
}

function MonthTasks({ tasks, month, debts, nextMonth, onPay }: MonthTasksProps) {
  const today = getVietnamToday();
  const open = tasks.filter((task) => task.due > 0);
  const hidden = open.slice(visibleRows(open.length));
  const done = tasks.filter((task) => task.due <= 0);
  const due = tasks.reduce((sum, task) => sum + task.due, 0);
  const paid = tasks.reduce((sum, task) => sum + task.paid, 0);
  const percent = due + paid > 0 ? Math.floor((paid / (due + paid)) * 100) : 0;

  return (
    <SectionCard>
      <div className="flex items-center gap-4">
        <Ring percent={percent} color={NOTE_COLORS[0]}>{percent}%</Ring>
        <div className="min-w-0">
          <h2 className="text-base font-semibold leading-6 text-slate-900">Việc của tháng {Number(month.slice(5))}</h2>
          <p className="text-[15px] leading-[22px] text-slate-700">{due > 0 ? <>Còn phải trả <span className="font-semibold text-slate-900">{formatCurrency(due)}</span></> : 'Đã trả đủ tháng này'}</p>
        </div>
      </div>
      {open.length > 0 ? (
        <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
          {open.slice(0, visibleRows(open.length)).map((task) => <TaskRow key={task.debt.id} task={task} today={today} onPay={onPay} />)}
        </ul>
      ) : null}
      {hidden.length > 0 ? (
        <Details title={`Xem thêm ${hidden.length} khoản, ${formatCompactCurrency(hidden.reduce((sum, task) => sum + task.due, 0))}`}>
          <ul className="divide-y divide-slate-100">
            {hidden.map((task) => <TaskRow key={task.debt.id} task={task} today={today} onPay={onPay} />)}
          </ul>
        </Details>
      ) : null}
      {done.length > 0 ? (
        <Details title={`Đã trả ${done.length} khoản, ${formatCompactCurrency(done.reduce((sum, task) => sum + task.paid, 0))}`}>
          <ul className="space-y-2">
            {done.map((task) => (
              <li key={task.debt.id} className="flex items-baseline justify-between gap-3 text-sm leading-[22px]">
                <Link href={`/debts/${task.debt.id}`} className="min-w-0 break-words text-slate-700 hover:underline">{task.debt.name}</Link>
                <span className="shrink-0 font-medium tabular-nums text-slate-900">{formatCurrency(task.paid)}</span>
              </li>
            ))}
          </ul>
        </Details>
      ) : null}
      {nextMonth ? <NextMonth row={nextMonth} debts={debts} /> : null}
    </SectionCard>
  );
}

function TaskRow({ task, today, onPay }: { task: MonthTask; today: string; onPay: (id: string) => void }) {
  const { debt } = task;
  const isLate = debt.dueDate !== null && debt.dueDate < today;
  return (
    <li className="flex items-center gap-3 py-3">
      <DueTile date={debt.dueDate} debtType={debt.debtType} />
      <Link href={`/debts/${debt.id}`} className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words text-[15px] font-medium leading-[21px] text-slate-900" title={debt.name}>{debt.name}</span>
        <span className={cn('block text-[13px] leading-5', isLate ? 'font-medium text-[#d11a3f]' : 'text-slate-600')}>
          {taskNote(task, today)}
        </span>
      </Link>
      <span className="shrink-0 text-right">
        <span className="block text-[15px] font-semibold leading-[21px] tabular-nums text-slate-900">{formatCurrency(task.due)}</span>
        <Button type="button" variant="outline" onClick={() => onPay(debt.id)} className="mt-1 h-9 rounded-lg px-3 text-[13px] font-semibold">Đã trả</Button>
      </span>
    </li>
  );
}

/** Tháng này xong rồi thì việc có ích là biết trước tháng sau cần chuẩn bị bao nhiêu. */
function NextMonth({ row, debts }: { row: DebtSimulationOutput['schedule'][number]; debts: PlanDebt[] }) {
  const items = debts
    .flatMap((debt) => (row.payments[debt.id] ? [{ debt, amount: row.payments[debt.id], date: nextDueDate(debt, row.monthLabel) }] : []))
    .sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || b.amount - a.amount);
  const shown = visibleRows(items.length);
  const renderItem = ({ debt, amount, date }: (typeof items)[number]) => (
    <li key={debt.id} className="flex items-center gap-3 py-2.5">
      <DueTile date={date} debtType={debt.debtType} />
      <span className="line-clamp-2 min-w-0 flex-1 break-words text-[15px] leading-[21px] text-slate-900" title={debt.name}>{debt.name}</span>
      <span className="shrink-0 text-[15px] font-semibold tabular-nums text-slate-900">{formatCurrency(amount)}</span>
    </li>
  );
  return (
    <div className="mt-3 border-t border-slate-100 pt-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[15px] font-semibold leading-[22px] text-slate-900">Chuẩn bị cho tháng {Number(row.monthLabel.slice(5))}</h3>
        <span className="shrink-0 text-[15px] font-semibold tabular-nums text-slate-900">{formatCurrency(row.totalPaid)}</span>
      </div>
      <ul className="mt-1 divide-y divide-slate-100">
        {items.slice(0, shown).map(renderItem)}
      </ul>
      {shown < items.length ? (
        <Details title={`Xem thêm ${items.length - shown} khoản, ${formatCompactCurrency(items.slice(shown).reduce((sum, item) => sum + item.amount, 0))}`}>
          <ul className="divide-y divide-slate-100">{items.slice(shown).map(renderItem)}</ul>
        </Details>
      ) : null}
    </div>
  );
}

function nextDueDate(debt: PlanDebt, month: string): string | null {
  if (!debt.dueDate || debt.debtType === 'standard') return debt.dueDate;
  return monthDueDate(month, Number(debt.dueDate.slice(8)));
}

function taskNote(task: MonthTask, today: string): string {
  const { dueDate } = task.debt;
  const days = dueDate ? diffCalendarDays(dueDate, today) : null;
  const when = days === null ? 'Không có hạn cố định'
    : days < 0 ? `Quá hạn ${-days} ngày`
      : days === 0 ? 'Hạn hôm nay'
        : days <= 31 ? `Còn ${days} ngày` : `Trả dần tới ${monthText(dueDate?.slice(0, 7) ?? '')}`;
  return task.interestDue > 0 ? `${when}, gồm ${formatCompactCurrency(task.interestDue)} lãi` : when;
}

/** Tờ lịch nhỏ ghi hạn trả, cùng màu với loại nợ ở lộ trình. */
function DueTile({ date, debtType }: { date: string | null; debtType: DebtType }) {
  const { icon: Icon, color } = debtKind(debtType);
  if (!date) {
    return <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-[10px] text-white" style={{ backgroundColor: color }}><Icon className="size-5" /></span>;
  }
  return (
    <span aria-hidden className="flex size-11 shrink-0 flex-col overflow-hidden rounded-[10px] border bg-white" style={{ borderColor: color }}>
      <span className="text-center text-[10px] font-semibold leading-[15px] text-white" style={{ backgroundColor: color }}>Th{Number(date.slice(5, 7))}</span>
      <span className="flex flex-1 items-center justify-center text-[17px] font-semibold leading-none text-slate-900">{Number(date.slice(8))}</span>
    </span>
  );
}

function TrimIdeas({ ideas, onUse }: { ideas: TrimIdea[]; onUse: (amount: number) => void }) {
  return (
    <SectionCard className="pb-2">
      <CardHeader title="Bớt một chút, xong sớm hơn" />
      <p className="mt-0.5 text-[13px] leading-5 text-slate-600">Bớt khoảng 20% mỗi tháng để dồn vào trả nợ</p>
      <ul className="mt-1 divide-y divide-slate-100">
        {ideas.map((idea) => (
          <li key={idea.category.id} className="flex items-center gap-3 py-3">
            <CategoryIcon name={idea.category.name} icon={idea.category.icon} color={idea.category.color} className="size-11" />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium leading-[21px] text-slate-900">{idea.category.name}: bớt {formatCompactCurrency(idea.amount)}</span>
              <span className="block text-[13px] font-medium leading-5 text-[#007a55]">{gainText(idea).replace(/^./, (letter) => letter.toUpperCase())}</span>
              <span className="block text-[13px] leading-5 text-slate-600">Đang chi {formatCompactCurrency(idea.category.monthlyAverage)}/tháng</span>
            </span>
            <Button type="button" variant="outline" onClick={() => onUse(idea.amount)} className="h-10 shrink-0 rounded-xl px-3.5 text-[13px] font-semibold">Dồn vào</Button>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

interface MoreOptionsProps {
  results: Record<PayoffStrategy, DebtSimulationOutput>;
  strategy: PayoffStrategy;
  onStrategyChange: (strategy: PayoffStrategy) => void;
  bonus: number;
  onBonusChange: (bonus: number) => void;
  canPlan: boolean;
  showStrategies: boolean;
  strategiesOpen: boolean;
  /** Đứng một mình hết bề ngang thì chia đôi card. */
  wide: boolean;
}

function MoreOptions({ results, strategy, onStrategyChange, bonus, onBonusChange, canPlan, showStrategies, strategiesOpen, wide }: MoreOptionsProps) {
  return (
    <SectionCard className={wide && showStrategies ? 'lg:grid lg:grid-cols-2 lg:items-start lg:gap-8 lg:[&_details]:mt-0 lg:[&_details]:border-t-0' : undefined}>
      <div>
        <Label htmlFor="plan-bonus" className="text-base font-semibold text-slate-900">Có thêm một khoản tháng này?</Label>
        <p className="mt-0.5 text-[13px] leading-5 text-slate-600">Tiền thưởng, bán đồ. Nhập để xem thử, không lưu vào kế hoạch.</p>
        <Input id="plan-bonus" inputMode="numeric" placeholder="0" value={bonus > 0 ? formatMoneyInput(bonus) : ''} onChange={(event) => onBonusChange(parseMoneyInput(event.target.value))} className="mt-2 h-11 rounded-xl text-base" />
        <div className="mt-2 flex gap-2">
          {BONUS_PRESETS.map((amount) => (
            <button key={amount} type="button" aria-pressed={bonus === amount} onClick={() => onBonusChange(bonus === amount ? 0 : amount)} className={cn('min-h-11 flex-1 rounded-xl text-[13px] font-semibold', bonus === amount ? 'bg-[#e2f5ed] text-[#00704d]' : 'bg-slate-100 text-slate-700 hover:bg-slate-200')}>
              {formatCompactCurrency(amount)}
            </button>
          ))}
        </div>
      </div>
      {showStrategies ? (
        <Details title="Đổi cách ưu tiên khoản nợ" pinned={strategiesOpen}>
          <fieldset className="space-y-2">
            <legend className="sr-only">Trả khoản nào trước</legend>
            {STRATEGIES.map((item) => (
              <label key={item.value} className={cn('flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#00805a]', strategy === item.value ? 'border-[#00805a]' : 'border-slate-200 hover:border-slate-400')}>
                <input type="radio" name="strategy" checked={strategy === item.value} onChange={() => onStrategyChange(item.value)} className="size-4 shrink-0 accent-[#00805a]" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium leading-[22px] text-slate-900">{item.title}</span>
                  <span className="block text-[13px] leading-5 text-slate-600">{item.detail}</span>
                </span>
                {canPlan ? (
                  <span className="shrink-0 text-right text-[13px] leading-5 text-slate-600">
                    <span className="block font-semibold text-slate-900">{getMonthLabel(results[item.value].debtFreeMonthLabel)}</span>
                    lãi {formatCompactCurrency(results[item.value].totalInterestPaid)}
                  </span>
                ) : null}
              </label>
            ))}
          </fieldset>
        </Details>
      ) : null}
    </SectionCard>
  );
}

/** `pinned`: luôn mở, chỉ còn tiêu đề. */
function Details({ title, children, pinned = false }: { title: string; children: ReactNode; pinned?: boolean }) {
  if (pinned) {
    return (
      <div className="mt-3 border-t border-slate-100 pt-3">
        <h3 className="text-[15px] font-semibold leading-[22px] text-slate-900">{title}</h3>
        <div className="pt-2">{children}</div>
      </div>
    );
  }
  return (
    <details className="group mt-3 border-t border-slate-100 pt-1">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-semibold text-slate-900 [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronRight className="size-[18px] text-slate-500 transition-transform group-open:rotate-90" aria-hidden />
      </summary>
      <div className="pb-1 pt-1.5">{children}</div>
    </details>
  );
}
