'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import useSWR from 'swr';
import { ChevronLeft, ChevronRight, Hash } from 'lucide-react';
import { MonthPicker } from '@/components/shared/MonthPicker';
import { CardHeader, SectionCard } from '@/components/shared/SectionCard';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { BusinessPnl } from '@/features/stats/BusinessPnl';
import { CategoryStats } from '@/features/stats/CategoryStats';
import { EXPENSE_COLOR, INCOME_COLOR, PREVIOUS_COLOR } from '@/features/stats/chart-theme';
import { PlansCard } from '@/features/stats/PlansCard';
import { StatsHero } from '@/features/stats/StatsHero';
import { InsightsCard, RepeatsCard, TopExpensesCard, WeekdayCard } from '@/features/stats/StatsSideCards';
import { buildCumulative, buildInsights, spendingByWeekday, type FlowPoint, type StatsPeriod } from '@/features/stats/stats-metrics';
import type { StatsResponse } from '@/features/stats/types';
import { onTransactionsChanged } from '@/lib/transaction-events';
import { cn, formatCompactCurrency, formatCurrency, formatShortDate, getCurrentMonth, getWeekdayLabel } from '@/lib/utils';

const ChartLoading = () => <Skeleton className="size-full rounded-xl" />;
const CumulativeChart = dynamic(() => import('@/features/stats/StatsCharts').then((module) => module.CumulativeChart), { loading: ChartLoading });
const FlowChart = dynamic(() => import('@/features/stats/StatsCharts').then((module) => module.FlowChart), { loading: ChartLoading });

interface TagOption {
  id: number;
  name: string;
}

const PERIODS: Array<{ value: StatsPeriod; label: string }> = [
  { value: 'daily', label: 'Tháng' },
  { value: 'quarterly', label: 'Quý' },
  { value: 'monthly', label: 'Năm' },
  { value: 'yearly', label: '5 năm' },
];

const fetchJson = async <T,>(url: string): Promise<T> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Không tải được thống kê');
  return response.json() as Promise<T>;
};

export function StatsPage() {
  const [period, setPeriod] = useState<StatsPeriod>('daily');
  const [month, setMonth] = useState(getCurrentMonth());
  const [year, setYear] = useState(Number(getCurrentMonth().slice(0, 4)));
  const [tag, setTag] = useState('all');
  const { data: tagData } = useSWR('/api/tags', fetchJson<{ tags?: TagOption[] }>);
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    `/api/expenses/stats?period=${period}&month=${month}&year=${year}${tag === 'all' ? '' : `&tag=${encodeURIComponent(tag)}`}`,
    fetchJson<StatsResponse>,
    { keepPreviousData: true },
  );

  useEffect(() => onTransactionsChanged(() => void mutate()), [mutate]);

  const tags = tagData?.tags ?? [];

  return (
    <div className="mx-auto min-h-screen w-full max-w-[1400px] px-4 pb-nav pt-5 md:px-8 md:py-8 xl:px-10">
      <header className="mb-4 md:mb-6">
        <h1 className="text-xl font-semibold leading-7 tracking-[-0.03em] text-slate-900 md:text-2xl md:leading-8">Thống kê</h1>
        <p className="text-[13px] leading-5 text-slate-500">{data?.ledgerName ?? 'Ví cá nhân'}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Tabs value={period} onValueChange={(value) => setPeriod(value as StatsPeriod)} className="w-full sm:w-auto">
            <TabsList aria-label="Kỳ thống kê" className="grid w-full grid-cols-4 sm:w-80">
              {PERIODS.map((item) => <TabsTrigger key={item.value} value={item.value}>{item.label}</TabsTrigger>)}
            </TabsList>
          </Tabs>
          {period === 'daily' ? <MonthPicker month={month} onChange={setMonth} /> : null}
          {period === 'monthly' || period === 'quarterly' ? <YearPicker year={year} onChange={setYear} /> : null}
          {tags.length > 0 ? (
            <Select value={tag} onValueChange={setTag}>
              <SelectTrigger aria-label="Lọc theo tag" className="h-10 w-40 rounded-xl bg-white">
                <Hash className="size-3.5 text-slate-500" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Mọi #tag</SelectItem>
                {tags.map((item) => <SelectItem key={item.id} value={item.name}>#{item.name}</SelectItem>)}
              </SelectContent>
            </Select>
          ) : null}
        </div>
      </header>

      {error ? (
        <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <p>Không tải được thống kê kỳ này.</p>
          <Button variant="outline" onClick={() => void mutate()}>Thử lại</Button>
        </div>
      ) : null}
      {data ? (
        <div className={cn('transition-opacity', isLoading && isValidating && 'opacity-60')}>
          <StatsSections data={data} period={period} />
        </div>
      ) : error ? null : (
        <div className="space-y-5">
          <Skeleton className="h-28 rounded-[22px]" />
          <Skeleton className="h-80 rounded-[22px]" />
        </div>
      )}
    </div>
  );
}

function StatsSections({ data, period }: { data: StatsResponse; period: StatsPeriod }) {
  const { summary, categories, topExpenses, repeats } = data;
  // Khi đang tải kỳ khác, số liệu cũ vẫn hiện nên lấy kỳ từ chính dữ liệu.
  const isMonth = data.previousByDate.length > 0;
  const filterMonth = isMonth ? data.byDate[0].date.slice(0, 7) : null;
  const previousLabel = summary.previous && summary.previous.expense > 0 ? summary.previous.label : null;
  const insights = useMemo(() => buildInsights({
    period: isMonth ? 'daily' : period === 'daily' ? 'monthly' : period,
    today: data.today,
    income: summary.income,
    expense: summary.expense,
    previousExpense: summary.previous?.expense ?? 0,
    previousLabel: summary.previous?.label ?? null,
    previousMonthExpense: data.previousByDate.reduce((sum, day) => sum + day.expense, 0),
    days: data.byDate,
    categories,
    topExpenses,
    repeats,
  }), [categories, data, isMonth, period, repeats, summary, topExpenses]);
  const showBusiness = data.tagsEnabled || data.business.byTag.length > 0 || data.business.pendingReimburseCount > 0;

  if (summary.income === 0 && summary.expense === 0) {
    return (
      <SectionCard className="py-12 text-center">
        <h2 className="text-base font-semibold text-slate-900">Chưa có thu chi trong kỳ này</h2>
        <p className="mt-1 text-sm leading-[22px] text-slate-500">Chọn kỳ khác, hoặc ghi giao dịch đầu tiên.</p>
        <Link href="/chat" className="mt-4 inline-flex h-11 items-center rounded-xl bg-[#00805a] px-5 text-sm font-semibold text-white hover:bg-[#00704d]">Ghi nhanh</Link>
      </SectionCard>
    );
  }

  const weekdays = isMonth ? spendingByWeekday(data.byDate, data.today) : null;

  return (
    <div className="space-y-3.5 lg:space-y-5">
      <Row>
        <div className="min-w-0 lg:col-span-7"><StatsHero data={data} periodLabel={getPeriodLabel(data, isMonth)} /></div>
        <div className="min-w-0 lg:col-span-5"><PlansCard data={data} month={filterMonth ?? data.today.slice(0, 7)} /></div>
      </Row>
      {categories.length > 0 ? <CategoryStats items={categories} total={summary.expense} previousLabel={previousLabel} month={filterMonth} /> : null}
      <Row>
        <div className="min-w-0 lg:col-span-7">
          {isMonth ? <CumulativeCard data={data} /> : <FlowCard title="Thu và chi theo kỳ" points={data.byDate} />}
        </div>
        <div className="min-w-0 lg:col-span-5"><InsightsCard insights={insights} categories={categories} month={filterMonth} /></div>
      </Row>
      {isMonth ? (
        <Row>
          <div className={cn('min-w-0', weekdays ? 'lg:col-span-7' : 'lg:col-span-12')}><FlowCard title="6 tháng gần đây" points={data.trend} /></div>
          {weekdays ? <div className="min-w-0 lg:col-span-5"><WeekdayCard amounts={weekdays} /></div> : null}
        </Row>
      ) : null}
      {topExpenses.length > 0 ? (
        <Row>
          <div className={cn('min-w-0', repeats.length > 0 ? 'lg:col-span-7' : 'lg:col-span-12')}><TopExpensesCard items={topExpenses} total={summary.expense} /></div>
          {repeats.length > 0 ? <div className="min-w-0 lg:col-span-5"><RepeatsCard items={repeats} /></div> : null}
        </Row>
      ) : null}
      {showBusiness ? <BusinessPnl data={data} /> : null}
      <FlowTable points={data.byDate} />
    </div>
  );
}

function Row({ children }: { children: ReactNode }) {
  return <div className="grid gap-3.5 lg:grid-cols-12 lg:gap-5">{children}</div>;
}

function getPeriodLabel(data: StatsResponse, isMonth: boolean): string {
  const [first, last] = [data.byDate[0]?.date ?? '', data.byDate.at(-1)?.date ?? ''];
  if (isMonth) return `tháng ${Number(first.slice(5, 7))}/${first.slice(0, 4)}`;
  if (/^\d{4}$/.test(first)) return `từ ${first} đến ${last}`;
  return /^\d{4}-/.test(first) ? `năm ${first.slice(0, 4)}` : 'cả năm';
}

function CumulativeCard({ data }: { data: StatsResponse }) {
  const points = buildCumulative(data.byDate, data.previousByDate, data.today);
  const elapsed = data.byDate.filter((day) => day.date <= data.today).length;
  const previousAtSameDay = points[Math.max(0, elapsed - 1)]?.previous ?? 0;
  const gap = data.summary.expense - previousAtSameDay;
  const hasPrevious = data.previousByDate.some((day) => day.expense > 0);
  const hasForecast = points.some((point) => point.forecast !== null);

  return (
    <SectionCard className="flex h-full flex-col">
      <CardHeader title="Tổng chi cộng dồn" />
      {hasPrevious && previousAtSameDay > 0 && gap !== 0 ? (
        <p className="mt-0.5 text-[13px] leading-5 text-slate-600">
          Tới ngày {elapsed}, chi {gap > 0 ? 'nhiều' : 'ít'} hơn tháng trước{' '}
          <span className={cn('font-semibold', gap > 0 ? 'text-[#c2410c]' : 'text-[#007a55]')}>{formatCompactCurrency(Math.abs(gap))}</span>
        </p>
      ) : null}
      <Legend items={[
        { label: 'Tháng này', color: EXPENSE_COLOR },
        ...(hasForecast ? [{ label: 'Dự kiến', color: EXPENSE_COLOR, isDashed: true }] : []),
        ...(hasPrevious ? [{ label: 'Tháng trước', color: PREVIOUS_COLOR }] : []),
      ]} />
      <div className="relative mt-2 min-h-60 flex-1"><div className="absolute inset-0"><CumulativeChart points={points} /></div></div>
    </SectionCard>
  );
}

function FlowCard({ title, points }: { title: string; points: FlowPoint[] }) {
  return (
    <SectionCard className="flex h-full flex-col">
      <CardHeader title={title} />
      <Legend items={[{ label: 'Thu', color: INCOME_COLOR }, { label: 'Chi', color: EXPENSE_COLOR }]} />
      <div className="relative mt-2 min-h-56 flex-1"><div className="absolute inset-0"><FlowChart points={points} /></div></div>
    </SectionCard>
  );
}

function Legend({ items }: { items: Array<{ label: string; color: string; isDashed?: boolean }> }) {
  return (
    <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[13px] leading-5 text-slate-600">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span className={cn('w-4 border-t-[3px]', item.isDashed && 'border-dotted')} style={{ borderColor: item.color }} aria-hidden />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

function rowLabel(date: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const weekday = getWeekdayLabel(date);
    return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${formatShortDate(date)}`;
  }
  if (/^\d{4}-\d{2}$/.test(date)) return `Tháng ${Number(date.slice(5))}`;
  return date.startsWith('Q') ? `Quý ${date.slice(1)}` : `Năm ${date}`;
}

/** Bảng số đứng sau biểu đồ, đóng sẵn cho gọn. */
function FlowTable({ points }: { points: FlowPoint[] }) {
  const rows = points.filter((point) => point.income > 0 || point.expense > 0).reverse();
  const isDaily = /^\d{4}-\d{2}-\d{2}$/.test(points[0]?.date ?? '');
  return (
    <SectionCard className="p-0">
      <details className="group">
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-[22px] px-[18px] text-base font-semibold text-slate-900 hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
          {isDaily ? 'Bảng chi tiết từng ngày' : 'Bảng chi tiết từng kỳ'}
          <ChevronRight className="size-[18px] text-slate-500 transition-transform group-open:rotate-90" aria-hidden />
        </summary>
        <div className="overflow-x-auto px-[18px] pb-3">
          <table className="w-full text-[13px] md:text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 [&>th]:py-2 [&>th]:font-medium">
                <th className="text-left">{isDaily ? 'Ngày' : 'Kỳ'}</th>
                <th className="text-right">Thu</th>
                <th className="text-right">Chi</th>
                <th className="hidden text-right sm:table-cell">Chênh lệch</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {rows.map((row) => {
                const net = row.income - row.expense;
                return (
                  <tr key={row.date} className="[&>td]:py-2.5">
                    <td className="font-medium text-slate-900">
                      {isDaily ? <Link href={`/expenses?month=${row.date.slice(0, 7)}&date=${row.date}`} className="hover:text-[#00805a] hover:underline">{rowLabel(row.date)}</Link> : rowLabel(row.date)}
                    </td>
                    <td className="text-right">{row.income > 0 ? formatCurrency(row.income) : '–'}</td>
                    <td className="text-right">{row.expense > 0 ? formatCurrency(row.expense) : '–'}</td>
                    <td className={cn('hidden text-right font-semibold sm:table-cell', net >= 0 ? 'text-[#007a55]' : 'text-[#c2410c]')}>{net >= 0 ? '+' : '−'}{formatCurrency(Math.abs(net))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
    </SectionCard>
  );
}

function YearPicker({ year, onChange }: { year: number; onChange: (year: number) => void }) {
  return (
    <div className="flex h-10 items-center rounded-xl border border-slate-200 bg-white p-0.5">
      <Button variant="ghost" size="icon-sm" aria-label="Năm trước" onClick={() => onChange(year - 1)}><ChevronLeft className="size-4" /></Button>
      <span className="min-w-14 text-center text-sm font-semibold tabular-nums">{year}</span>
      <Button variant="ghost" size="icon-sm" aria-label="Năm sau" disabled={year >= Number(getCurrentMonth().slice(0, 4))} onClick={() => onChange(year + 1)}><ChevronRight className="size-4" /></Button>
    </div>
  );
}
