'use client';

import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { ArrowLeft, Check, ChevronRight, Landmark, Minus, Plus } from 'lucide-react';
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
  runPlan,
  suggestBudgets,
  suggestTrims,
  type BudgetLevel,
  type DebtPlanResponse,
  type MonthTask,
  type PlanGain,
  type TrimIdea,
} from '@/features/debts/debt-plan';
import { diffCalendarDays } from '@/features/debts/debt-schedule';
import type { DebtSimulationOutput, PayoffStrategy } from '@/features/debts/debt-simulator';
import { PayDebtDialog } from '@/features/debts/PayDebtDialog';
import { useDebtPlan } from '@/features/debts/use-debt-plan';
import { useToast } from '@/hooks/useToast';
import { NOTE_COLORS, noteColor } from '@/lib/money-colors';
import { cn, formatCompactCurrency, formatCurrency, formatMoneyInput, getMonthLabel, getVietnamToday, parseMoneyInput } from '@/lib/utils';

const DebtRoadmapChart = dynamic(() => import('@/features/debts/DebtRoadmapChart').then((module) => module.DebtRoadmapChart), {
  loading: () => <Skeleton className="size-full rounded-xl" />,
});

const STEP = 100_000;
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
  const [monthlyBudget, setMonthlyBudget] = useState(() => saved?.monthlyBudget ?? (options.find((option) => option.level === 'comfortable') ?? options[0]).amount);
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
  const colorOf = (id: string) => noteColor(debts.findIndex((debt) => debt.id === id));
  const canPlan = monthlyBudget > 0 && !result.warning;
  // Mức đang nhập không trả nổi thì vẫn phải thấy việc của tháng, tính theo mức tối thiểu.
  const tasks = useMemo(() => buildMonthTasks(canPlan ? result : minimumPlan, debts), [canPlan, debts, minimumPlan, result]);
  const isSaved = saved?.monthlyBudget === monthlyBudget && saved.strategy === strategy;
  const payingTask = tasks.find((task) => task.debt.id === payingId);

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

  return (
    <div className="space-y-3.5 lg:space-y-5">
      <div className="grid gap-3.5 lg:grid-cols-12 lg:gap-5">
        <section className={cn(HERO_SURFACE, 'flex flex-col p-5 md:p-6 lg:col-span-7')}>
          <HeroWatermark />
          <div className="relative">
            <h2 className="text-sm font-medium">{canPlan ? 'Hết nợ vào' : 'Mức này chưa trả hết nợ được'}</h2>
            <p className="mt-1.5 text-[clamp(1.75rem,9vw,2.5rem)] font-semibold leading-[1.15] tracking-[-0.04em]">
              {canPlan ? getMonthLabel(result.debtFreeMonthLabel) : `Cần từ ${formatCompactCurrency(options[0].amount)}/tháng`}
            </p>
            <p className="mt-1 min-h-5 text-[13px] font-medium leading-5">
              {canPlan ? `${duration(result.monthsRequired)} nữa, tính cả tháng này. Tổng lãi ${formatCurrency(result.totalInterestPaid)}.` : 'Tiền trả phải lớn hơn tiền lãi mỗi tháng thì nợ mới giảm.'}
            </p>
          </div>

          <div className="relative mt-4 flex flex-1 flex-col justify-center rounded-[18px] bg-white p-4 text-slate-900 md:p-5">
            <BudgetControl value={monthlyBudget} onChange={setMonthlyBudget} options={options} />
            {gain && monthlyBudget > options[0].amount && gainText(gain) ? (
              <p className="mt-3 text-[15px] leading-[22px] text-slate-700">So với trả tối thiểu: <span className="font-semibold text-[#007a55]">{gainText(gain)}</span>.</p>
            ) : null}
            {canPlan ? <CashflowNote data={data} monthlyBudget={monthlyBudget} /> : null}
            <Button type="button" onClick={() => void savePlan()} disabled={!canPlan || isSaving || isSaved} className="mt-4 h-12 w-full rounded-xl bg-[#00805a] text-[15px] font-semibold hover:bg-[#00704d]">
              {isSaved ? <><Check className="size-4" aria-hidden /> Đang theo kế hoạch này</> : isSaving ? 'Đang lưu…' : saved ? 'Đổi sang mức này' : 'Theo kế hoạch này'}
            </Button>
          </div>
        </section>

        <div className="min-w-0 lg:col-span-5">
          <MonthTasks tasks={tasks} month={month} colorOf={colorOf} onPay={setPayingId} />
        </div>
      </div>

      {canPlan ? <Roadmap result={result} data={data} colorOf={colorOf} /> : null}

      <div className="grid items-start gap-3.5 lg:grid-cols-12 lg:gap-5">
        {trims.length > 0 ? <div className="min-w-0 lg:col-span-7"><TrimIdeas ideas={trims} onUse={(amount) => setMonthlyBudget(monthlyBudget + amount)} /></div> : null}
        <div className={cn('min-w-0', trims.length > 0 ? 'lg:col-span-5' : 'lg:col-span-12')}>
          <MoreOptions results={results} strategy={strategy} onStrategyChange={setStrategy} bonus={bonus} onBonusChange={setBonus} canPlan={canPlan} showStrategies={debts.length > 1} />
        </div>
      </div>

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
        <Input id="plan-budget" inputMode="numeric" value={formatMoneyInput(value)} onChange={(event) => onChange(parseMoneyInput(event.target.value))} className="h-12 rounded-xl text-center text-2xl font-semibold tracking-[-0.02em] md:text-2xl" />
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
            {BUDGET_LABELS[option.level]} <span className="whitespace-nowrap font-semibold">{formatCompactCurrency(option.amount)}</span>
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
  colorOf: (id: string) => string;
  onPay: (id: string) => void;
}

function MonthTasks({ tasks, month, colorOf, onPay }: MonthTasksProps) {
  const today = getVietnamToday();
  const due = tasks.reduce((sum, task) => sum + task.due, 0);
  const paid = tasks.reduce((sum, task) => sum + task.paid, 0);
  const percent = due + paid > 0 ? Math.floor((paid / (due + paid)) * 100) : 0;

  return (
    <SectionCard className="h-full">
      <div className="flex items-center gap-4">
        <Ring percent={percent} color={NOTE_COLORS[0]}>{percent}%</Ring>
        <div className="min-w-0">
          <h2 className="text-base font-semibold leading-6 text-slate-900">Việc của tháng {Number(month.slice(5))}</h2>
          <p className="text-[15px] leading-[22px] text-slate-700">{due > 0 ? <>Còn phải trả <span className="font-semibold text-slate-900">{formatCurrency(due)}</span></> : 'Đã trả đủ tháng này'}</p>
        </div>
      </div>
      <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
        {tasks.map((task) => {
          const { debt } = task;
          const isDone = task.due <= 0;
          const isLate = !isDone && debt.dueDate !== null && debt.dueDate < today;
          return (
            <li key={debt.id} className="flex items-center gap-3 py-3">
              <DueTile date={debt.dueDate} color={colorOf(debt.id)} isDone={isDone} />
              <Link href={`/debts/${debt.id}`} className="min-w-0 flex-1">
                <span className="block break-words text-[15px] font-medium leading-[21px] text-slate-900">{debt.name}</span>
                <span className={cn('block text-[13px] leading-5', isLate ? 'font-medium text-[#d11a3f]' : 'text-slate-600')}>
                  {taskNote(task, today)}
                </span>
              </Link>
              {isDone ? <Check className="mr-3 size-5 shrink-0 text-[#007a55]" aria-label="Đã xong" /> : (
                <span className="shrink-0 text-right">
                  <span className="block text-[15px] font-semibold leading-[21px] tabular-nums text-slate-900">{formatCurrency(task.due)}</span>
                  <Button type="button" variant="outline" onClick={() => onPay(debt.id)} className="mt-1 h-9 rounded-lg px-3 text-[13px] font-semibold">Đã trả</Button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </SectionCard>
  );
}

function taskNote(task: MonthTask, today: string): string {
  const { dueDate } = task.debt;
  if (task.due <= 0) return `Đã trả ${formatCurrency(task.paid)}`;
  const days = dueDate ? diffCalendarDays(dueDate, today) : null;
  const when = days === null ? 'Không có hạn cố định'
    : days < 0 ? `Quá hạn ${-days} ngày`
      : days === 0 ? 'Hạn hôm nay'
        : days <= 31 ? `Còn ${days} ngày` : `Trả dần tới ${monthText(dueDate?.slice(0, 7) ?? '')}`;
  return task.interestDue > 0 ? `${when}, gồm ${formatCompactCurrency(task.interestDue)} lãi` : when;
}

/** Tờ lịch nhỏ mang màu của khoản nợ, cùng màu với biểu đồ lộ trình. */
function DueTile({ date, color, isDone }: { date: string | null; color: string; isDone: boolean }) {
  if (!date) {
    return <span aria-hidden className={cn('flex size-11 shrink-0 items-center justify-center rounded-[10px] text-white', isDone && 'opacity-50')} style={{ backgroundColor: color }}><Landmark className="size-5" /></span>;
  }
  return (
    <span aria-hidden className={cn('flex size-11 shrink-0 flex-col overflow-hidden rounded-[10px] border bg-white', isDone && 'opacity-50')} style={{ borderColor: color }}>
      <span className="text-center text-[10px] font-semibold leading-[15px] text-white" style={{ backgroundColor: color }}>Th{Number(date.slice(5, 7))}</span>
      <span className="flex flex-1 items-center justify-center text-[17px] font-semibold leading-none text-slate-900">{Number(date.slice(8))}</span>
    </span>
  );
}

function Roadmap({ result, data, colorOf }: { result: DebtSimulationOutput; data: DebtPlanResponse; colorOf: (id: string) => string }) {
  const debts = data.debts.map((debt) => ({ id: debt.id, name: debt.name, color: colorOf(debt.id) }));
  const dueById = new Map(data.debts.map((debt) => [debt.id, debt.dueMonth]));
  const milestones = [...result.perDebtPayoff].sort((a, b) => a.payoffMonthIndex - b.payoffMonthIndex);

  return (
    <SectionCard>
      <CardHeader title="Lộ trình tới ngày hết nợ" note={`Tổng trả ${formatCompactCurrency(result.totalPrincipalPaid + result.totalInterestPaid)}`} />
      <div className="mt-3 grid gap-x-8 gap-y-4 lg:grid-cols-12">
        <div className="relative min-h-60 lg:col-span-7 lg:min-h-72"><div className="absolute inset-0"><DebtRoadmapChart rows={result.schedule} debts={debts} /></div></div>
        <ol className="lg:col-span-5">
          {milestones.map((item, index) => (
            <li key={item.id} className="relative flex gap-3.5 pb-4 last:pb-0">
              {index < milestones.length - 1 ? <span className="absolute bottom-0 left-[11px] top-6 w-0.5 bg-slate-200" aria-hidden /> : null}
              <span className="relative flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white" style={{ backgroundColor: colorOf(item.id) }} aria-hidden>{index + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="flex justify-between gap-3 text-[15px] font-medium leading-6 text-slate-900">
                  <span className="min-w-0 break-words">Xong {item.name}</span>
                  <span className="shrink-0 font-semibold">{getMonthLabel(item.payoffMonthLabel)}</span>
                </span>
                <span className="block text-[13px] leading-5 text-slate-600">
                  {item.totalInterestPaid > 0 ? `Tốn ${formatCurrency(item.totalInterestPaid)} tiền lãi` : 'Không tốn lãi'}
                </span>
                {item.monthsLate > 0 ? <span className="block text-[13px] font-medium leading-5 text-[#d11a3f]">Trễ hạn {monthText(dueById.get(item.id) ?? '')}, nên tăng mức trả hoặc xin dời hạn</span> : null}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </SectionCard>
  );
}

function TrimIdeas({ ideas, onUse }: { ideas: TrimIdea[]; onUse: (amount: number) => void }) {
  return (
    <SectionCard className="pb-2">
      <CardHeader title="Bớt một chút, xong sớm hơn" />
      <p className="mt-0.5 text-[13px] leading-5 text-slate-600">Bớt khoảng 20% vài khoản không thiết yếu để dồn vào trả nợ</p>
      <ul className="mt-1 divide-y divide-slate-100">
        {ideas.map((idea) => (
          <li key={idea.category.id} className="flex items-center gap-3 py-3">
            <CategoryIcon name={idea.category.name} icon={idea.category.icon} color={idea.category.color} className="size-11" />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium leading-[21px] text-slate-900">{idea.category.name}: bớt {formatCompactCurrency(idea.amount)}/tháng</span>
              <span className="block text-[13px] font-medium leading-5 text-[#007a55]">{gainText(idea).replace(/^./, (letter) => letter.toUpperCase())}</span>
              <span className="block text-[13px] leading-5 text-slate-600">Đang chi trung bình {formatCompactCurrency(idea.category.monthlyAverage)}/tháng</span>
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
}

function MoreOptions({ results, strategy, onStrategyChange, bonus, onBonusChange, canPlan, showStrategies }: MoreOptionsProps) {
  return (
    <SectionCard>
      <Label htmlFor="plan-bonus" className="text-base font-semibold text-slate-900">Có thêm một khoản tháng này?</Label>
      <p className="mt-0.5 text-[13px] leading-5 text-slate-600">Tiền thưởng, bán đồ. Nhập để xem thử, không lưu vào kế hoạch.</p>
      <Input id="plan-bonus" inputMode="numeric" placeholder="0" value={bonus > 0 ? formatMoneyInput(bonus) : ''} onChange={(event) => onBonusChange(parseMoneyInput(event.target.value))} className="mt-2 h-11 rounded-xl text-base" />
      {showStrategies ? (
        <Details title="Đổi cách ưu tiên khoản nợ">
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
                    <span className="block font-semibold text-slate-900">{duration(results[item.value].monthsRequired)}</span>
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

function Details({ title, children }: { title: string; children: ReactNode }) {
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
