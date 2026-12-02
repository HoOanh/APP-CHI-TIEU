'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import dynamic from 'next/dynamic';
import {
  BellRing,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Hash,
  Landmark,
  Layers,
  ReceiptText,
  TrendingDown,
  TrendingUp,
  WalletCards,
} from 'lucide-react';
import { CategoryIcon } from '@/components/CategoryIcon';
import { MonthPicker } from '@/components/MonthPicker';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { onTransactionsChanged } from '@/lib/transaction-events';
import { cn, formatCurrency, formatDate, formatShortDate, getCurrentMonth, getPercentage } from '@/lib/utils';

const StatsCharts = dynamic(
  () => import('@/components/StatsCharts').then((module) => module.StatsCharts),
  { loading: () => <div className="h-[205px] animate-pulse rounded-2xl bg-slate-200/70" /> },
);

interface CategoryPoint {
  category_name: string;
  category_icon?: string;
  category_color: string;
  total: number;
  count: number;
}
interface DatePoint {
  date: string;
  total: number;
  income_total?: number;
  count?: number;
}
interface TagPnlPoint {
  tag_id: number;
  tag_name: string;
  tag_color: string;
  income: number;
  expense: number;
  net: number;
  count: number;
}
interface CreditLoanStatus {
  id: string;
  name: string;
  creditor: string;
  remaining: number;
  statement_day: number;
  payment_due_day: number;
  monthly_interest_estimate: number;
  interest_paid_for_month: number;
  paid_for_month: boolean;
  severity: string;
}
interface InstallmentLoanStatus {
  id: string;
  name: string;
  creditor: string;
  total_months: number;
  paid_months: number;
  monthly_amount: number;
  next_due_date: string | null;
  paid_for_month: boolean;
  severity: string;
}
interface PaymentReminderItem {
  id: string;
  source: 'debt' | 'recurring';
  debt_id: string | null;
  title: string;
  subtitle: string;
  kind: string;
  due_date: string;
  days_until_due: number;
  amount: number;
  severity: string;
  href: string;
}
interface StatsResponse {
  total: number;
  income_total?: number;
  net_savings?: number;
  saving_rate_percent?: number;
  liquid_balance?: number;
  runway_months?: number | null;
  ledgerKind?: 'personal' | 'family' | 'business';
  ledgerName?: string;
  tagsEnabled?: boolean;
  pnl?: {
    revenue: number;
    operating_expense: number;
    gross_profit: number;
    margin_percent: number | null;
    pending_reimburse_total: number;
    pending_reimburse_count: number;
    settled_reimburse_total: number;
    by_tag: TagPnlPoint[];
  };
  count: number;
  daily_average: number;
  today_expense?: number;
  by_category: CategoryPoint[];
  by_date: DatePoint[];
  previous_total: number;
  comparison_label: string;
  debt_overview?: {
    target_month: string;
    payable_total: number;
    payable_paid: number;
    payable_remaining: number;
    payable_active_count: number;
    payable_completed_count: number;
    receivable_total: number;
    receivable_paid: number;
    receivable_remaining: number;
    receivable_active_count: number;
    interest_paid_in_period: number;
    credit_loans: CreditLoanStatus[];
    installment_loans: InstallmentLoanStatus[];
  };
  payment_reminders?: PaymentReminderItem[];
}
interface TagOption {
  id: number;
  name: string;
  color: string;
  usage_count: number;
}
type Period = 'daily' | 'monthly' | 'quarterly' | 'yearly';

export default function StatsPage() {
  const [period, setPeriod] = useState<Period>('daily');
  const [month, setMonth] = useState(getCurrentMonth());
  const [year, setYear] = useState(new Date().getFullYear().toString());
  const [activeTag, setActiveTag] = useState('all');

  const { data: tagsData } = useSWR<{ tags: TagOption[] }>('/api/tags', async (url: string) => {
    const res = await fetch(url);
    if (!res.ok) return { tags: [] };
    return res.json() as Promise<{ tags: TagOption[] }>;
  });

  const tagParam = activeTag !== 'all' ? `&tag=${encodeURIComponent(activeTag)}` : '';
  const { data, error, isLoading, mutate } = useSWR<StatsResponse>(
    `/api/expenses/stats?period=${period}&month=${month}&year=${year}${tagParam}`,
    async (url: string) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error('Không tải được thống kê');
      return response.json();
    },
  );

  useEffect(() => onTransactionsChanged(() => void mutate()), [mutate]);

  const topCategory = data?.by_category[0];
  const peak = useMemo(
    () => data?.by_date.reduce<DatePoint | null>((current, point) => (!current || point.total > current.total ? point : current), null) ?? null,
    [data?.by_date],
  );
  const nonZeroBreakdown = useMemo(
    () => (data?.by_date ?? []).filter((d) => d.total > 0 || (d.income_total ?? 0) > 0).slice().reverse(),
    [data?.by_date],
  );
  const change = data?.previous_total ? ((data.total - data.previous_total) / data.previous_total) * 100 : null;

  const availableTags = tagsData?.tags ?? [];
  const showBusinessPnl = Boolean(
    data?.tagsEnabled
    || data?.ledgerKind === 'business'
    || (data?.pnl?.by_tag.length ?? 0) > 0
    || (data?.pnl?.pending_reimburse_count ?? 0) > 0,
  );
  const debtOverview = data?.debt_overview;
  const reminders = data?.payment_reminders ?? [];
  const hasDebtsOrReminders = Boolean(
    reminders.length > 0
    || (debtOverview && (debtOverview.payable_total > 0 || debtOverview.receivable_total > 0)),
  );

  return (
    <div className="mx-auto min-h-screen w-full max-w-7xl bg-[#f7f9fb] pb-nav">
      <header className="sticky top-0 z-20 border-b border-slate-200/90 bg-[#f7f9fb]/95 px-4 pb-3.5 pt-4 backdrop-blur-xl md:px-8 md:pb-5 md:pt-6">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#00a970]">
              <span className="size-1.5 rounded-full bg-[#00bc7c]" />
              Phân tích{data?.ledgerName ? ` · ${data.ledgerName}` : ''}
            </p>
            <h1 className="mt-0.5 text-xl font-bold tracking-[-0.03em] text-slate-900 md:text-2xl">Thống kê tài chính</h1>
          </div>
          <PeriodPicker period={period} month={month} year={year} onMonth={setMonth} onYear={setYear} />
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <Tabs value={period} onValueChange={(value) => setPeriod(value as Period)}>
            <TabsList className="grid w-full grid-cols-4 rounded-xl bg-slate-200/60 p-1 md:max-w-md">
              <TabsTrigger value="daily" className="rounded-lg text-xs">Theo ngày</TabsTrigger>
              <TabsTrigger value="monthly" className="rounded-lg text-xs">Theo tháng</TabsTrigger>
              <TabsTrigger value="quarterly" className="rounded-lg text-xs">Theo quý</TabsTrigger>
              <TabsTrigger value="yearly" className="rounded-lg text-xs">5 năm</TabsTrigger>
            </TabsList>
          </Tabs>
          {availableTags.length > 0 || activeTag !== 'all' ? (
            <Select value={activeTag} onValueChange={setActiveTag}>
              <SelectTrigger aria-label="Lọc thống kê theo tag" className="h-9 w-44 rounded-xl bg-white text-xs">
                <Hash className="mr-1.5 size-3.5 text-slate-500" />
                <SelectValue placeholder="Tất cả #tag" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tất cả #tag</SelectItem>
                {availableTags.map((t) => (
                  <SelectItem key={t.id} value={t.name}>#{t.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </div>
      </header>

      <main className="space-y-5 px-4 py-5 md:px-8 md:py-7 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
        {error ? (
          <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-white p-4 lg:col-span-2">
            <p className="text-sm text-rose-800">Không tải được thống kê kỳ này.</p>
            <Button variant="outline" onClick={() => void mutate()}>Thử lại</Button>
          </div>
        ) : isLoading ? (
          <div className="lg:col-span-2"><StatsSkeleton /></div>
        ) : data ? (
          <>
            <section className="relative overflow-hidden rounded-[22px] bg-gradient-to-br from-[#00c482] via-[#00bc7c] to-[#00a36c] p-5 text-white shadow-[0_18px_36px_-22px_rgba(0,188,124,0.7)]">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/80">
                Tổng chi tiêu ({period === 'daily' ? month : period === 'yearly' ? '5 năm' : year})
              </p>
              <p className="mt-2 text-[31px] font-bold leading-none tracking-[-0.04em] tabular-nums">{formatCurrency(data.total)}</p>
              <div className="mt-4 flex items-center justify-between border-t border-white/20 pt-3 text-xs">
                <span className="flex items-center gap-1.5 text-white/90">
                  {change !== null && change <= 0 ? <TrendingDown className="size-3.5 text-white" /> : <TrendingUp className="size-3.5 text-rose-100" />}
                  {change === null ? 'Chưa có kỳ đối chiếu' : `${Math.abs(change).toFixed(0)}% ${change <= 0 ? 'thấp hơn' : 'cao hơn'} ${data.comparison_label}`}
                </span>
                <span className="font-semibold text-white">{data.count} giao dịch</span>
              </div>
            </section>

            <section className="grid grid-cols-2 divide-x divide-slate-200 rounded-2xl border border-slate-200/90 bg-white py-3.5 shadow-2xs">
              <Metric
                icon={ReceiptText}
                label={period === 'daily' ? 'Hôm nay / TB ngày' : 'Trung bình'}
                value={formatCurrency(data.daily_average)}
                suffix={
                  period === 'daily'
                    ? `Hôm nay: ${formatCurrency(data.today_expense ?? 0)}`
                    : '/ kỳ'
                }
              />
              <Metric
                icon={WalletCards}
                label="Chi nhiều nhất"
                value={topCategory?.category_name || 'Chưa có'}
                suffix={topCategory ? formatCurrency(topCategory.total) : ''}
                className="pl-4"
              />
            </section>

            <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs lg:col-span-2">
              <div className="grid grid-cols-2 md:grid-cols-4">
                <div className="border-b border-r border-slate-100 p-4 md:border-b-0">
                  <p className="text-[11px] font-medium text-slate-500">Tổng thu kỳ này</p>
                  <p className="mt-1 text-base font-bold tabular-nums text-slate-900">
                    +{formatCurrency(data.income_total ?? 0)}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-400">Thu nhập ghi nhận</p>
                </div>
                <div className="border-b border-slate-100 p-4 md:border-b-0 md:border-r">
                  <p className="text-[11px] font-medium text-slate-500">Chênh lệch thu chi</p>
                  <p className={cn('mt-1 text-base font-bold tabular-nums', (data.net_savings ?? 0) >= 0 ? 'text-[#00a970]' : 'text-rose-600')}>
                    {(data.net_savings ?? 0) >= 0 ? '+' : '−'}{formatCurrency(Math.abs(data.net_savings ?? 0))}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-400">
                    {(data.net_savings ?? 0) >= 0 ? 'Thặng dư trong kỳ' : 'Chi vượt thu'}
                  </p>
                </div>
                <div className="border-r border-slate-100 p-4">
                  <p className="text-[11px] font-medium text-slate-500">Tỷ lệ giữ lại</p>
                  <p className={cn('mt-1 text-base font-bold tabular-nums', (data.saving_rate_percent ?? 0) >= 20 ? 'text-[#00a970]' : 'text-slate-900')}>
                    {data.saving_rate_percent ?? 0}%
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-400">
                    {(data.income_total ?? 0) > 0 ? 'Trên tổng thu nhập' : 'Chưa có khoản thu'}
                  </p>
                </div>
                <div className="p-4">
                  <p className="text-[11px] font-medium text-slate-500">Quỹ dự phòng</p>
                  <p className="mt-1 text-base font-bold tabular-nums text-slate-900">
                    {data.runway_months !== null && data.runway_months !== undefined ? `${data.runway_months} tháng` : '—'}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-400">
                    {data.liquid_balance !== undefined ? `Số dư: ${formatCurrency(data.liquid_balance)}` : 'Theo mức chi hiện tại'}
                  </p>
                </div>
              </div>
            </section>

            {/* Payment Reminders & Debt / Interest Status */}
            {hasDebtsOrReminders ? (
              <section className="space-y-4 lg:col-span-2">
                {reminders.length > 0 ? (
                  <div className="overflow-hidden rounded-2xl border border-amber-200 bg-white shadow-2xs">
                    <div className="flex items-center justify-between gap-2 border-b border-amber-100 bg-amber-50/70 px-4 py-3">
                      <div className="flex items-center gap-2">
                        <BellRing className="size-4 text-amber-600" />
                        <h2 className="text-sm font-semibold text-amber-950">Nhắc hẹn thanh toán ({reminders.length})</h2>
                      </div>
                      <Link href="/planning?tab=debts" className="text-xs font-semibold text-amber-800 hover:underline">
                        Quản lý công nợ →
                      </Link>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {reminders.slice(0, 6).map((rem) => {
                        const isOverdue = rem.severity === 'overdue';
                        const badgeText = isOverdue
                          ? `Quá hạn ${Math.abs(rem.days_until_due)} ngày`
                          : rem.days_until_due === 0
                            ? 'Hôm nay'
                            : `Còn ${rem.days_until_due} ngày`;
                        return (
                          <Link
                            key={rem.id}
                            href={rem.href}
                            className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-slate-50"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span
                                  className={cn(
                                    'rounded-md px-1.5 py-0.5 text-[10px] font-semibold',
                                    isOverdue
                                      ? 'bg-rose-100 text-rose-700'
                                      : rem.severity === 'due_soon'
                                        ? 'bg-amber-100 text-amber-800'
                                        : 'bg-slate-100 text-slate-600',
                                  )}
                                >
                                  {badgeText}
                                </span>
                                <span className="text-xs font-semibold text-slate-900 truncate">{rem.title}</span>
                              </div>
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                {rem.subtitle} · Hạn {formatDate(rem.due_date)}
                              </p>
                            </div>
                            <span className="shrink-0 text-sm font-bold tabular-nums text-slate-800">
                              {rem.amount > 0 ? formatCurrency(rem.amount) : '—'}
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {debtOverview && (debtOverview.payable_total > 0 || debtOverview.receivable_total > 0) ? (
                  <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Landmark className="size-4 text-[#00a970]" />
                        <div>
                          <h2 className="text-[15px] font-semibold text-slate-800">Tình trạng công nợ &amp; thanh toán lãi</h2>
                          <p className="text-xs text-slate-400">
                            Kỳ đối chiếu: tháng {debtOverview.target_month}
                            {debtOverview.interest_paid_in_period > 0
                              ? ` · Đã trả lãi trong kỳ: ${formatCurrency(debtOverview.interest_paid_in_period)}`
                              : ''}
                          </p>
                        </div>
                      </div>
                      <Link href="/planning?tab=debts" className="text-xs font-semibold text-[#00a970] hover:underline">
                        Chi tiết công nợ →
                      </Link>
                    </div>

                    <div className="grid gap-4 border-b border-slate-100 p-4 sm:grid-cols-2">
                      <div className="rounded-xl border border-rose-100 bg-rose-50/40 p-3.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-rose-900">Phải trả ({debtOverview.payable_active_count} đang theo dõi)</span>
                          <span className="font-bold tabular-nums text-rose-700">
                            Còn {formatCurrency(debtOverview.payable_remaining)}
                          </span>
                        </div>
                        <Progress
                          value={getPercentage(debtOverview.payable_paid, debtOverview.payable_total)}
                          className="mt-2 h-2"
                          indicatorColor="bg-rose-500"
                        />
                        <p className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                          Đã trả {formatCurrency(debtOverview.payable_paid)} / {formatCurrency(debtOverview.payable_total)}
                        </p>
                      </div>

                      <div className="rounded-xl border border-emerald-100 bg-emerald-50/40 p-3.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-emerald-900">Cho vay / Phải thu ({debtOverview.receivable_active_count} đang theo dõi)</span>
                          <span className="font-bold tabular-nums text-emerald-700">
                            Còn {formatCurrency(debtOverview.receivable_remaining)}
                          </span>
                        </div>
                        <Progress
                          value={getPercentage(debtOverview.receivable_paid, debtOverview.receivable_total)}
                          className="mt-2 h-2"
                          indicatorColor="bg-emerald-500"
                        />
                        <p className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                          Đã thu {formatCurrency(debtOverview.receivable_paid)} / {formatCurrency(debtOverview.receivable_total)}
                        </p>
                      </div>
                    </div>

                    {debtOverview.credit_loans.length > 0 ? (
                      <div className="border-b border-slate-100 px-4 py-3">
                        <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                          <CreditCard className="size-3.5 text-amber-600" />
                          Thanh toán lãi vay tín dụng (Tháng {debtOverview.target_month})
                        </p>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {debtOverview.credit_loans.map((loan) => (
                            <Link
                              key={loan.id}
                              href={`/debts/${loan.id}`}
                              className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-xs hover:bg-slate-50"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-slate-900">{loan.name}</p>
                                <p className="mt-0.5 text-[11px] text-slate-500">
                                  {loan.statement_day ? `Sao kê ${loan.statement_day}` : 'Tín dụng'}
                                  {loan.payment_due_day ? ` · Hạn lãi ngày ${loan.payment_due_day}` : ''}
                                  {loan.monthly_interest_estimate > 0 ? ` · ~${formatCurrency(loan.monthly_interest_estimate)}` : ''}
                                </p>
                              </div>
                              {loan.paid_for_month ? (
                                <Badge className="shrink-0 bg-emerald-100 text-emerald-800 hover:bg-emerald-100">
                                  <CheckCircle2 className="mr-1 size-3" /> Đã trả {formatCurrency(loan.interest_paid_for_month)}
                                </Badge>
                              ) : (
                                <Badge
                                  className={cn(
                                    'shrink-0',
                                    loan.severity === 'overdue'
                                      ? 'bg-rose-100 text-rose-700'
                                      : 'bg-amber-100 text-amber-800',
                                  )}
                                >
                                  {loan.severity === 'overdue' ? 'Quá hạn lãi' : 'Chưa trả lãi'}
                                </Badge>
                              )}
                            </Link>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    {debtOverview.installment_loans.length > 0 ? (
                      <div className="px-4 py-3">
                        <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                          <Layers className="size-3.5 text-sky-600" />
                          Tiến độ trả góp (Tháng {debtOverview.target_month})
                        </p>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {debtOverview.installment_loans.map((loan) => (
                            <Link
                              key={loan.id}
                              href={`/debts/${loan.id}`}
                              className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-xs hover:bg-slate-50"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-slate-900">{loan.name}</p>
                                <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                                  Đã đóng {loan.paid_months}/{loan.total_months} kỳ
                                  {loan.monthly_amount > 0 ? ` · ${formatCurrency(loan.monthly_amount)}/tháng` : ''}
                                  {loan.next_due_date ? ` · Hạn ${formatDate(loan.next_due_date)}` : ''}
                                </p>
                              </div>
                              {loan.paid_for_month ? (
                                <Badge className="shrink-0 bg-emerald-100 text-emerald-800 hover:bg-emerald-100">
                                  <CheckCircle2 className="mr-1 size-3" /> Đã đóng
                                </Badge>
                              ) : (
                                <Badge
                                  className={cn(
                                    'shrink-0',
                                    loan.severity === 'overdue'
                                      ? 'bg-rose-100 text-rose-700'
                                      : 'bg-sky-100 text-sky-800',
                                  )}
                                >
                                  {loan.severity === 'overdue' ? 'Quá hạn' : 'Chưa đóng'}
                                </Badge>
                              )}
                            </Link>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </section>
            ) : null}

            {showBusinessPnl && data.pnl ? (
              <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs lg:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                  <div>
                    <h2 className="text-[15px] font-semibold text-slate-800">
                      Doanh thu, chi phí &amp; hoàn ứng
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {data.ledgerName || 'Sổ tài chính'} · Tổng hợp thu chi theo thẻ ghi chú
                    </p>
                  </div>
                  {data.pnl.pending_reimburse_count > 0 ? (
                    <span className="rounded-md bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
                      {data.pnl.pending_reimburse_count} khoản chờ hoàn ứng ({formatCurrency(data.pnl.pending_reimburse_total)})
                    </span>
                  ) : null}
                </div>
                <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4">
                  <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                    <p className="text-[11px] text-slate-500">Doanh thu</p>
                    <p className="mt-1 text-base font-bold tabular-nums text-[#00a970]">
                      +{formatCurrency(data.pnl.revenue)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                    <p className="text-[11px] text-slate-500">Chi phí vận hành</p>
                    <p className="mt-1 text-base font-bold tabular-nums text-[#f15b64]">
                      −{formatCurrency(data.pnl.operating_expense)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                    <p className="text-[11px] text-slate-500">Lợi nhuận ròng</p>
                    <p className={cn('mt-1 text-base font-bold tabular-nums', data.pnl.gross_profit >= 0 ? 'text-[#00a970]' : 'text-[#f15b64]')}>
                      {data.pnl.gross_profit >= 0 ? '+' : '−'}{formatCurrency(Math.abs(data.pnl.gross_profit))}
                    </p>
                    {data.pnl.margin_percent !== null ? (
                      <p className="mt-0.5 text-[10px] text-slate-500">Biên lợi nhuận: {data.pnl.margin_percent}%</p>
                    ) : null}
                  </div>
                  <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                    <p className="text-[11px] text-slate-500">Hoàn ứng trong kỳ</p>
                    <p className="mt-1 text-sm font-semibold tabular-nums text-amber-700">
                      Chờ: {formatCurrency(data.pnl.pending_reimburse_total)}
                    </p>
                    <p className="mt-0.5 text-[11px] tabular-nums text-emerald-700">
                      Đã hoàn: {formatCurrency(data.pnl.settled_reimburse_total)}
                    </p>
                  </div>
                </div>
                {data.pnl.by_tag.length > 0 ? (
                  <div className="border-t border-slate-100 px-4 py-3">
                    <p className="mb-2 text-xs font-semibold text-slate-600">Hiệu quả theo `#tag`</p>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {data.pnl.by_tag.map((tag) => (
                        <div key={tag.tag_id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs">
                          <div className="min-w-0">
                            <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                              <span className="size-2 rounded-full" style={{ backgroundColor: tag.tag_color }} />
                              #{tag.tag_name}
                            </span>
                            <p className="mt-0.5 text-[10px] text-slate-400">
                              {tag.count} giao dịch · Thu {formatCurrency(tag.income)} · Chi {formatCurrency(tag.expense)}
                            </p>
                          </div>
                          <span className={cn('shrink-0 font-bold tabular-nums', tag.net >= 0 ? 'text-[#00a970]' : 'text-[#f15b64]')}>
                            {tag.net >= 0 ? '+' : '−'}{formatCurrency(Math.abs(tag.net))}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </section>
            ) : null}

            {data.total > 0 || (data.income_total ?? 0) > 0 ? (
              <>
                <div className="lg:col-span-2">
                  <StatsCharts
                    byDate={data.by_date}
                    period={period}
                    total={data.total}
                    incomeTotal={data.income_total ?? 0}
                  />
                </div>

                <section className="grid grid-cols-2 divide-x divide-slate-100 rounded-2xl border border-slate-200/90 bg-white shadow-2xs lg:col-span-2">
                  <div className="min-w-0 p-4">
                    <p className="text-[11px] font-medium text-slate-500">
                      {period === 'daily' ? 'Ngày chi cao nhất' : 'Kỳ chi cao nhất'}
                    </p>
                    <p className="mt-1 truncate text-base font-bold tabular-nums text-[#f15b64]">{peak ? formatCurrency(peak.total) : '—'}</p>
                    <p className="mt-0.5 truncate text-[11px] text-slate-400">
                      {peak ? (period === 'daily' ? formatShortDate(peak.date) : peak.date) : ''}
                    </p>
                  </div>
                  <div className="min-w-0 p-4">
                    <p className="text-[11px] font-medium text-slate-500">Tỷ trọng lớn nhất</p>
                    <p className="mt-1 truncate text-base font-bold tabular-nums text-slate-900">
                      {topCategory && data.total > 0 ? `${Math.round(getPercentage(topCategory.total, data.total))}%` : '—'}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-slate-400">{topCategory?.category_name || ''}</p>
                  </div>
                </section>

                {/* Daily / Monthly detailed breakdown */}
                {nonZeroBreakdown.length > 0 ? (
                  <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs lg:col-span-2">
                    <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                      <div className="flex items-center gap-2">
                        <CalendarDays className="size-4 text-[#00a970]" />
                        <div>
                          <h2 className="text-[15px] font-semibold text-slate-800">
                            {period === 'daily'
                              ? `Chi tiết theo ngày (${month})`
                              : period === 'monthly'
                                ? `Chi tiết theo tháng (Năm ${year})`
                                : 'Chi tiết theo kỳ'}
                          </h2>
                          <p className="text-xs text-slate-400">Thu, chi và chênh lệch ròng từng mốc thời gian</p>
                        </div>
                      </div>
                    </div>
                    <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
                      {nonZeroBreakdown.map((row) => {
                        const inc = row.income_total ?? 0;
                        const exp = row.total;
                        const net = inc - exp;
                        const rowLabel = period === 'daily'
                          ? formatDate(row.date)
                          : period === 'monthly' && /^\d{4}-\d{2}$/.test(row.date)
                            ? `Tháng ${Number(row.date.slice(5))}/${row.date.slice(0, 4)}`
                            : row.date;
                        return (
                          <div key={row.date} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-800">{rowLabel}</p>
                              <p className="text-[11px] text-slate-400">{row.count ?? 0} giao dịch</p>
                            </div>
                            <div className="flex items-center gap-3 tabular-nums">
                              {inc > 0 ? <span className="font-medium text-[#00a970]">+{formatCurrency(inc)}</span> : null}
                              {exp > 0 ? <span className="font-medium text-[#f15b64]">−{formatCurrency(exp)}</span> : null}
                              <span className={cn('min-w-20 text-right font-bold', net >= 0 ? 'text-slate-700' : 'text-rose-600')}>
                                {net >= 0 ? '+' : '−'}{formatCurrency(Math.abs(net))}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ) : null}

                {data.by_category.length > 0 ? (
                  <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs lg:col-span-2">
                    <div className="border-b border-slate-100 px-4 py-3">
                      <h2 className="text-[15px] font-semibold text-slate-800">Cơ cấu chi tiêu</h2>
                      <p className="mt-0.5 text-xs text-slate-400">Danh mục theo tỷ trọng trong kỳ đã chọn</p>
                    </div>
                    <div className="divide-y divide-slate-100 lg:grid lg:grid-cols-2 lg:divide-x lg:divide-y-0">
                      {data.by_category.map((item) => (
                        <CategoryRow key={item.category_name} item={item} total={data.total} />
                      ))}
                    </div>
                  </section>
                ) : null}
              </>
            ) : (
              <div className="lg:col-span-2"><EmptyStats /></div>
            )}
          </>
        ) : (
          <div className="lg:col-span-2"><EmptyStats /></div>
        )}
      </main>
    </div>
  );
}

function PeriodPicker({
  period,
  month,
  year,
  onMonth,
  onYear,
}: {
  period: Period;
  month: string;
  year: string;
  onMonth: (value: string) => void;
  onYear: (value: string) => void;
}) {
  if (period === 'daily') return <MonthPicker month={month} onChange={onMonth} />;
  return (
    <div className="flex h-9 items-center rounded-xl border border-slate-200 bg-white p-0.5">
      <Button variant="ghost" size="icon-sm" onClick={() => onYear(String(Number(year) - 1))}>
        <ChevronLeft className="size-4" />
      </Button>
      <span className="min-w-16 text-center text-sm font-semibold text-slate-700">
        {period === 'yearly' ? '5 năm' : year}
      </span>
      <Button variant="ghost" size="icon-sm" onClick={() => onYear(String(Number(year) + 1))}>
        <ChevronRight className="size-4" />
      </Button>
    </div>
  );
}

function Metric({
  icon: Icon,
  label,
  value,
  suffix,
  className,
}: {
  icon: typeof ReceiptText;
  label: string;
  value: string;
  suffix: string;
  className?: string;
}) {
  return (
    <div className={cn('min-w-0 px-4', className)}>
      <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
        <Icon className="size-3.5 text-[#00a970]" />{label}
      </p>
      <p className="mt-1 truncate text-[15px] font-bold text-slate-900">{value}</p>
      <p className="mt-0.5 truncate text-[11px] text-slate-400">{suffix}</p>
    </div>
  );
}

function CategoryRow({ item, total }: { item: CategoryPoint; total: number }) {
  const percentage = getPercentage(item.total, total);
  return (
    <div className="px-4 py-3.5">
      <div className="flex items-center gap-3">
        <CategoryIcon name={item.category_name} icon={item.category_icon} color={item.category_color} className="size-9 rounded-xl" iconClassName="size-4" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-slate-700">{item.category_name}</p>
          <p className="mt-0.5 text-[11px] text-slate-400">{item.count} giao dịch · {Math.round(percentage)}%</p>
        </div>
        <p className="shrink-0 text-sm font-semibold tabular-nums text-slate-700">{formatCurrency(item.total)}</p>
      </div>
      <Progress value={percentage} className="mt-2.5 h-1.5" indicatorColor="bg-[#00bc7c]" />
    </div>
  );
}

function StatsSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-36 w-full rounded-[22px]" />
      <Skeleton className="h-20 w-full rounded-2xl" />
      <Skeleton className="h-[205px] w-full rounded-2xl" />
    </div>
  );
}

function EmptyStats() {
  return (
    <div className="flex flex-col items-center py-16 text-center">
      <span className="flex size-14 items-center justify-center rounded-3xl bg-emerald-50 text-[#00a970]">
        <ReceiptText className="size-6" />
      </span>
      <h2 className="mt-4 text-base font-semibold text-slate-700">Chưa đủ dữ liệu thu chi kỳ này</h2>
      <p className="mt-1 max-w-64 text-sm leading-5 text-slate-400">
        Ghi thêm giao dịch để xem xu hướng theo ngày/tháng, danh mục lớn nhất và biến động chi tiêu.
      </p>
    </div>
  );
}
