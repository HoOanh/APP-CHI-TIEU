'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BellRing,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  Edit,
  Layers,
  MessageSquare,
  MoreVertical,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { DebtDeleteDialog } from '@/features/debts/DebtDeleteDialog';
import { DebtFormDialog, type DebtAccountOption, type DebtEditableItem } from '@/features/debts/DebtFormDialog';
import { useToast } from '@/hooks/useToast';
import {
  diffCalendarDays,
  estimateMonthlyInterest,
  type DebtDirection,
  type DebtReminderItem,
  type DebtType,
  type InterestRatePeriod,
} from '@/features/debts/debt-schedule';
import type { DebtSimulationOutput, PayoffStrategy } from '@/features/debts/debt-simulator';
import { notifyTransactionsChanged, onTransactionsChanged } from '@/lib/transaction-events';
import {
  cn,
  formatCurrency,
  formatDate,
  formatMoneyInput,
  getCurrentMonth,
  getPercentage,
  getVietnamToday,
  parseMoneyInput,
} from '@/lib/utils';

interface DebtRow {
  id: number | string;
  direction?: DebtDirection;
  debt_type?: DebtType;
  account_id?: number | null;
  account_name?: string | null;
  name: string;
  creditor: string;
  total_amount: number;
  paid_amount: number;
  interest_rate: number;
  interest_rate_period?: InterestRatePeriod;
  statement_day?: number;
  payment_due_day?: number;
  installment_months?: number;
  installment_amount?: number;
  remind_days_before?: number;
  interest_paid_total?: number;
  installments_paid_count?: number;
  current_month_interest_paid?: number;
  current_month_installment_paid?: number;
  start_date?: string;
  due_date: string;
  note?: string;
  status: 'active' | 'completed';
}

interface DebtsMetaResponse {
  debts: DebtRow[];
  accounts: DebtAccountOption[];
  reminders: DebtReminderItem[];
}

interface SimulationApiResponse extends DebtSimulationOutput {
  comparison?: {
    alternateStrategy: PayoffStrategy;
    alternateMonths: number;
    alternateInterest: number;
    interestDelta: number;
  };
}

const fetchDebtsMeta = async (url: string): Promise<DebtsMetaResponse> => {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Failed to fetch debts');
  return res.json() as Promise<DebtsMetaResponse>;
};

export function DebtsWorkspace({ embedded = false }: { embedded?: boolean }) {
  const { data, error, isLoading, mutate } = useSWR<DebtsMetaResponse>('/api/debts?withMeta=1', fetchDebtsMeta, {
    dedupingInterval: 10_000,
    revalidateOnFocus: true,
  });

  const [directionFilter, setDirectionFilter] = useState<DebtDirection>('payable');
  const [statusFilter, setStatusFilter] = useState<'active' | 'completed' | 'recurring_plans'>('active');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingDebt, setEditingDebt] = useState<DebtEditableItem | null>(null);
  const [deletingDebt, setDeletingDebt] = useState<{ id: string | number; name: string } | null>(null);
  const [quickPayingId, setQuickPayingId] = useState<string | null>(null);

  // Simulator state
  const [isSimOpen, setIsSimOpen] = useState(false);
  const [simBudget, setSimBudget] = useState('5.000.000');
  const [simStrategy, setSimStrategy] = useState<PayoffStrategy>('avalanche');
  const [simResult, setSimResult] = useState<SimulationApiResponse | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);

  const { showToast } = useToast();

  useEffect(() => onTransactionsChanged(() => void mutate()), [mutate]);

  const debts = useMemo(() => data?.debts ?? [], [data?.debts]);
  const accounts = useMemo(() => data?.accounts ?? [], [data?.accounts]);
  const reminders = useMemo(() => data?.reminders ?? [], [data?.reminders]);

  const today = getVietnamToday();
  const currentMonth = getCurrentMonth();

  const payableActive = useMemo(
    () => debts.filter((d) => (d.direction ?? 'payable') === 'payable' && d.status === 'active'),
    [debts],
  );
  const receivableActive = useMemo(
    () => debts.filter((d) => d.direction === 'receivable' && d.status === 'active'),
    [debts],
  );

  const totalPayableRemaining = useMemo(
    () => payableActive.reduce((sum, d) => sum + Math.max(0, d.total_amount - (Number(d.paid_amount) || 0)), 0),
    [payableActive],
  );
  const totalReceivableRemaining = useMemo(
    () => receivableActive.reduce((sum, d) => sum + Math.max(0, d.total_amount - (Number(d.paid_amount) || 0)), 0),
    [receivableActive],
  );
  const totalPayablePaid = useMemo(
    () => payableActive.reduce((sum, d) => sum + (Number(d.paid_amount) || 0), 0),
    [payableActive],
  );

  const monthlyDueEstimate = useMemo(() => {
    return payableActive.reduce((sum, d) => {
      if (d.debt_type === 'credit' && (Number(d.current_month_interest_paid) || 0) <= 0) {
        const rem = Math.max(0, d.total_amount - (Number(d.paid_amount) || 0));
        return sum + estimateMonthlyInterest(rem, d.interest_rate, d.interest_rate_period ?? 'monthly');
      }
      if (d.debt_type === 'installment' && (Number(d.current_month_installment_paid) || 0) <= 0) {
        const monthly = d.installment_amount && d.installment_amount > 0
          ? d.installment_amount
          : d.installment_months && d.installment_months > 0
            ? Math.round(d.total_amount / d.installment_months)
            : 0;
        return sum + monthly;
      }
      return sum;
    }, 0);
  }, [payableActive]);

  const scopedDebts = useMemo(
    () => debts.filter((d) => (d.direction ?? 'payable') === directionFilter),
    [debts, directionFilter],
  );

  const filteredDebts = useMemo(() => {
    if (statusFilter === 'completed') {
      return scopedDebts.filter((d) => d.status === 'completed');
    }
    if (statusFilter === 'recurring_plans') {
      return scopedDebts.filter(
        (d) => d.status === 'active' && (d.debt_type === 'credit' || d.debt_type === 'installment'),
      );
    }
    return scopedDebts
      .filter((d) => d.status === 'active')
      .sort((a, b) => (a.due_date || '9999-12-31').localeCompare(b.due_date || '9999-12-31'));
  }, [scopedDebts, statusFilter]);

  const openCreate = () => {
    setEditingDebt(null);
    setIsFormOpen(true);
  };

  const openEdit = (debt: DebtRow) => {
    setEditingDebt({
      id: debt.id,
      direction: debt.direction ?? 'payable',
      debt_type: debt.debt_type ?? 'standard',
      account_id: debt.account_id ?? null,
      name: debt.name,
      creditor: debt.creditor,
      total_amount: debt.total_amount,
      interest_rate: debt.interest_rate,
      interest_rate_period: debt.interest_rate_period,
      statement_day: debt.statement_day,
      payment_due_day: debt.payment_due_day,
      installment_months: debt.installment_months,
      installment_amount: debt.installment_amount,
      remind_days_before: debt.remind_days_before,
      start_date: debt.start_date,
      due_date: debt.due_date,
      note: debt.note,
    });
    setIsFormOpen(true);
  };

  const handleQuickMonthlyConfirm = async (input: {
    debtId: string | number;
    debtName: string;
    kind: 'interest' | 'installment';
    amount: number;
    periodMonth: string;
    accountId?: number | null;
    installmentIndex?: number;
  }) => {
    if (input.amount <= 0) {
      showToast('Vui lòng vào chi tiết khoản nợ để nhập số tiền thanh toán', 'warning');
      return;
    }
    const key = `${input.debtId}-${input.kind}`;
    setQuickPayingId(key);
    try {
      const res = await fetch(`/api/debts/${input.debtId}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: Math.round(input.amount),
          payment_date: today,
          payment_kind: input.kind,
          period_month: input.periodMonth,
          installment_index: input.installmentIndex ?? 0,
          account_id: input.accountId ?? null,
          sync_to_expense: true,
          note: input.kind === 'interest'
            ? `Thanh toán lãi tháng ${input.periodMonth}`
            : `Thanh toán trả góp tháng ${input.periodMonth}`,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Không thể ghi nhận thanh toán');
      }
      showToast(
        input.kind === 'interest'
          ? `Đã ghi nhận trả lãi ${formatCurrency(input.amount)} cho "${input.debtName}"`
          : `Đã xác nhận trả góp ${formatCurrency(input.amount)} cho "${input.debtName}"`,
      );
      notifyTransactionsChanged();
      await mutate();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lỗi khi ghi nhận thanh toán', 'error');
    } finally {
      setQuickPayingId(null);
    }
  };

  async function runSimulation(targetStrategy: PayoffStrategy = simStrategy) {
    const budget = parseMoneyInput(simBudget);
    if (budget <= 0) {
      showToast('Nhập ngân sách trả nợ hàng tháng lớn hơn 0', 'error');
      return;
    }
    setIsSimulating(true);
    try {
      const response = await fetch('/api/debts/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ monthlyBudget: budget, strategy: targetStrategy }),
      });
      const result = (await response.json()) as SimulationApiResponse & { error?: string };
      if (!response.ok) throw new Error(result.error || 'Không thể chạy giả lập');
      setSimResult(result);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lỗi giả lập trả nợ', 'error');
    } finally {
      setIsSimulating(false);
    }
  }

  return (
    <div
      className={cn(
        'pb-nav mx-auto w-full max-w-7xl space-y-5 bg-background',
        embedded ? 'px-4 pt-3 md:p-8' : 'min-h-screen p-4 md:p-8',
      )}
    >
      {/* Compact Header */}
      <header className="flex items-center justify-between gap-3 pt-1">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 md:text-2xl">Công nợ 2 chiều</h1>
          <p className="text-xs text-muted-foreground sm:text-sm">
            Đi vay, cho vay, lãi tín dụng &amp; kế hoạch trả góp đồng bộ ví
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {payableActive.length > 0 ? (
            <Dialog open={isSimOpen} onOpenChange={setIsSimOpen}>
              <DialogTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 rounded-xl px-3 text-xs font-medium"
                  onClick={() => void runSimulation(simStrategy)}
                >
                  <Sparkles className="size-3.5 text-emerald-600" />
                  <span className="hidden sm:inline">Giả lập</span>
                </Button>
              </DialogTrigger>
              <DialogContent className="max-h-[90dvh] w-[min(36rem,calc(100vw-1.5rem))] overflow-x-hidden overflow-y-auto rounded-2xl p-4 sm:p-5">
                <DialogHeader>
                  <DialogTitle>Giả lập lộ trình trả nợ</DialogTitle>
                </DialogHeader>
                <div className="min-w-0 space-y-4">
                  <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                    <div className="min-w-0 space-y-1.5">
                      <Label htmlFor="sim-budget">Ngân sách trả mỗi tháng</Label>
                      <Input
                        id="sim-budget"
                        inputMode="numeric"
                        value={simBudget}
                        onChange={(e) => setSimBudget(formatMoneyInput(e.target.value))}
                        className="h-10 rounded-xl tabular-nums"
                      />
                    </div>
                    <div className="min-w-0 space-y-1.5">
                      <Label>Chiến lược ưu tiên</Label>
                      <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 p-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSimStrategy('avalanche');
                            void runSimulation('avalanche');
                          }}
                          className={cn(
                            'rounded-lg px-2 py-1.5 text-[11px] font-medium transition sm:text-xs',
                            simStrategy === 'avalanche' ? 'bg-emerald-600 text-white' : 'text-slate-600',
                          )}
                        >
                          Avalanche (Lãi cao)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSimStrategy('snowball');
                            void runSimulation('snowball');
                          }}
                          className={cn(
                            'rounded-lg px-2 py-1.5 text-[11px] font-medium transition sm:text-xs',
                            simStrategy === 'snowball' ? 'bg-emerald-600 text-white' : 'text-slate-600',
                          )}
                        >
                          Snowball (Dư nhỏ)
                        </button>
                      </div>
                    </div>
                  </div>
                  <Button type="button" onClick={() => void runSimulation(simStrategy)} disabled={isSimulating} className="w-full rounded-xl">
                    {isSimulating ? 'Đang tính…' : 'Tính lại lộ trình'}
                  </Button>
                  {simResult ? (
                    <div className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-sm sm:p-4">
                      {simResult.warning ? (
                        <p className="rounded-lg bg-rose-50 p-2.5 text-xs font-medium text-rose-700">{simResult.warning}</p>
                      ) : (
                        <>
                          <div className="grid grid-cols-2 gap-3">
                            <div className="min-w-0">
                              <p className="text-xs text-slate-500">Tổng dư nợ giả lập</p>
                              <p className="truncate text-sm font-bold tabular-nums text-slate-900 sm:text-base">{formatCurrency(simResult.totalPrincipalPaid)}</p>
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs text-slate-500">Dự kiến sạch nợ</p>
                              <p className="text-sm font-bold text-emerald-700 sm:text-base">
                                {simResult.debtFreeMonthLabel}{' '}
                                <span className="text-xs font-medium text-emerald-600">({simResult.monthsRequired}t)</span>
                              </p>
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs text-slate-500">Tổng tiền lãi ước tính</p>
                              <p className="truncate text-sm font-bold tabular-nums text-amber-700 sm:text-base">{formatCurrency(simResult.totalInterestPaid)}</p>
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs text-slate-500">Nghĩa vụ tối thiểu / tháng</p>
                              <p className="truncate text-sm font-bold tabular-nums text-slate-800 sm:text-base">{formatCurrency(simResult.minMonthlyRequired)}</p>
                            </div>
                          </div>

                          {simResult.advisory ? (
                            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                              {simResult.advisory}
                            </p>
                          ) : null}

                          {simResult.comparison && simResult.comparison.interestDelta !== 0 ? (
                            <div
                              className={cn(
                                'flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs',
                                simResult.comparison.interestDelta > 0
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                  : 'border-amber-200 bg-amber-50 text-amber-900',
                              )}
                            >
                              <span className="min-w-0 flex-1">
                                {simResult.comparison.interestDelta > 0
                                  ? `Chiến lược này tiết kiệm ${formatCurrency(simResult.comparison.interestDelta)} tiền lãi so với ${simResult.comparison.alternateStrategy === 'avalanche' ? 'Avalanche' : 'Snowball'}.`
                                  : `Chuyển sang ${simResult.comparison.alternateStrategy === 'avalanche' ? 'Avalanche' : 'Snowball'} giúp tiết kiệm thêm ${formatCurrency(Math.abs(simResult.comparison.interestDelta))} tiền lãi.`}
                              </span>
                              {simResult.comparison.interestDelta < 0 ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const alt = simResult.comparison!.alternateStrategy;
                                    setSimStrategy(alt);
                                    void runSimulation(alt);
                                  }}
                                  className="shrink-0 font-semibold underline"
                                >
                                  Áp dụng
                                </button>
                              ) : null}
                            </div>
                          ) : null}

                          {simResult.perDebtPayoff.length > 0 ? (
                            <div className="min-w-0 space-y-2 border-t border-slate-200 pt-2.5">
                              <p className="text-xs font-semibold text-slate-700">Thứ tự tất toán từng khoản</p>
                              <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                                {simResult.perDebtPayoff.map((item, idx) => {
                                  const rateBadge = item.interestRateAnnual > 0
                                    ? item.interestRatePeriod === 'monthly'
                                      ? `${item.interestRateRaw}%/tháng`
                                      : `${item.interestRateRaw}%/năm`
                                    : '0%';
                                  return (
                                    <div key={item.id} className="flex min-w-0 items-start justify-between gap-2.5 overflow-hidden rounded-lg bg-white px-2.5 py-2 text-xs shadow-2xs">
                                      <div className="min-w-0 flex-1">
                                        <p className="truncate font-medium text-slate-800" title={item.name}>
                                          {idx + 1}. {item.name}
                                        </p>
                                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 tabular-nums">
                                          <span>Gốc: {formatCurrency(item.initialRemaining)}</span>
                                          <span className={item.interestRateAnnual > 0 ? 'font-medium text-amber-700' : ''}>
                                            Lãi: {rateBadge}
                                          </span>
                                          {item.totalInterestPaid > 0 ? (
                                            <span>Tiền lãi: {formatCurrency(item.totalInterestPaid)}</span>
                                          ) : null}
                                        </p>
                                      </div>
                                      <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums text-emerald-700">
                                        Tháng {item.payoffMonthLabel}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          ) : null}
                        </>
                      )}
                    </div>
                  ) : null}
                </div>
              </DialogContent>
            </Dialog>
          ) : null}
          <Button type="button" onClick={openCreate} size="sm" className="h-9 rounded-xl bg-[#00bc7c] px-3.5 text-xs font-semibold text-white hover:bg-[#00a970]">
            <Plus className="size-4" /> Thêm
          </Button>
        </div>
      </header>

      {/* Executive Summary Bento Card */}
      {!isLoading && !error ? (
        <section className="relative overflow-hidden rounded-[22px] bg-gradient-to-br from-[#00c482] via-[#00bc7c] to-[#00a36c] p-4 text-white shadow-[0_18px_36px_-22px_rgba(0,188,124,0.7)] sm:p-5">
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0 rounded-2xl bg-white/15 px-3.5 py-3 backdrop-blur-xs">
              <p className="text-[11px] font-medium text-white/85">Còn phải trả ({payableActive.length})</p>
              <p className="mt-1 truncate text-lg font-bold tabular-nums text-white sm:text-xl">
                {formatCurrency(totalPayableRemaining)}
              </p>
            </div>
            <div className="min-w-0 rounded-2xl bg-white/15 px-3.5 py-3 backdrop-blur-xs">
              <p className="text-[11px] font-medium text-white/85">Cho vay / Phải thu ({receivableActive.length})</p>
              <p className="mt-1 truncate text-lg font-bold tabular-nums text-white sm:text-xl">
                {formatCurrency(totalReceivableRemaining)}
              </p>
            </div>
          </div>
          <div className="mt-3.5 grid grid-cols-2 gap-3 border-t border-white/20 pt-3">
            <div className="min-w-0">
              <p className="text-[11px] text-white/80">Gốc đã trả</p>
              <p className="mt-0.5 truncate text-sm font-semibold tabular-nums text-white sm:text-base">
                {formatCurrency(totalPayablePaid)}
              </p>
            </div>
            <div className="min-w-0 text-right">
              <p className="text-[11px] text-white/80">Cần đóng tháng này</p>
              <p className="mt-0.5 truncate text-sm font-semibold tabular-nums text-white sm:text-base">
                {monthlyDueEstimate > 0 ? formatCurrency(monthlyDueEstimate) : '0đ'}
              </p>
            </div>
          </div>
        </section>
      ) : null}

      {/* Upcoming & Overdue Payment Reminders */}
      {!isLoading && reminders.length > 0 ? (
        <section className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-amber-900">
              <BellRing className="size-3.5 text-amber-600" />
              Nhắc hẹn thanh toán ({reminders.length})
            </p>
            <Link href="/stats" className="text-[11px] font-semibold text-amber-800 hover:underline">
              Xem thống kê →
            </Link>
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            {reminders.slice(0, 4).map((rem) => {
              const isOverdue = rem.severity === 'overdue';
              const badgeLabel = isOverdue
                ? `Quá hạn ${Math.abs(rem.daysUntilDue)} ngày`
                : rem.daysUntilDue === 0
                  ? 'Hôm nay'
                  : `Còn ${rem.daysUntilDue} ngày`;
              const kindText = rem.kind === 'interest'
                ? 'Trả lãi tín dụng'
                : rem.kind === 'installment'
                  ? 'Kỳ trả góp'
                  : 'Đáo hạn';
              const quickKey = `${rem.debtId}-${rem.kind}`;
              return (
                <div
                  key={`${rem.debtId}-${rem.kind}-${rem.periodMonth}`}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-xl border bg-white p-2.5',
                    isOverdue ? 'border-rose-300' : 'border-amber-200',
                  )}
                >
                  <Link href={`/debts/${rem.debtId}`} className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          'rounded-md px-1.5 py-0.5 text-[10px] font-semibold',
                          isOverdue ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800',
                        )}
                      >
                        {badgeLabel}
                      </span>
                      <span className="text-[11px] text-slate-500">{kindText}</span>
                    </div>
                    <p className="mt-1 truncate text-xs font-semibold text-slate-900">{rem.debtName}</p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      Hạn {formatDate(rem.dueDate)}
                      {rem.expectedAmount > 0 ? ` · ${formatCurrency(rem.expectedAmount)}` : ''}
                    </p>
                  </Link>
                  {rem.kind === 'interest' || rem.kind === 'installment' ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={quickPayingId === quickKey}
                      onClick={() => void handleQuickMonthlyConfirm({
                        debtId: rem.debtId,
                        debtName: rem.debtName,
                        kind: rem.kind === 'interest' ? 'interest' : 'installment',
                        amount: rem.expectedAmount,
                        periodMonth: rem.periodMonth,
                      })}
                      className="h-8 shrink-0 rounded-lg bg-[#00bc7c] px-2.5 text-[11px] font-semibold text-white hover:bg-[#00a970]"
                    >
                      {quickPayingId === quickKey ? '...' : 'Đã trả'}
                    </Button>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Unified Filter Bar */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="grid grid-cols-2 rounded-xl border border-slate-200 bg-white p-1 sm:inline-flex">
          <button
            type="button"
            onClick={() => setDirectionFilter('payable')}
            className={cn(
              'flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition sm:text-sm',
              directionFilter === 'payable' ? 'bg-rose-50 text-rose-700' : 'text-slate-600 hover:text-slate-900',
            )}
          >
            <ArrowUpRight className="size-3.5" /> Phải trả ({payableActive.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setDirectionFilter('receivable');
              if (statusFilter === 'recurring_plans') setStatusFilter('active');
            }}
            className={cn(
              'flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition sm:text-sm',
              directionFilter === 'receivable' ? 'bg-emerald-50 text-emerald-700' : 'text-slate-600 hover:text-slate-900',
            )}
          >
            <ArrowDownLeft className="size-3.5" /> Cho vay ({receivableActive.length})
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {[
            { id: 'active' as const, label: `Đang theo dõi (${scopedDebts.filter((d) => d.status === 'active').length})` },
            ...(directionFilter === 'payable'
              ? [{
                  id: 'recurring_plans' as const,
                  label: `Tín dụng & Trả góp (${scopedDebts.filter((d) => d.status === 'active' && (d.debt_type === 'credit' || d.debt_type === 'installment')).length})`,
                }]
              : []),
            { id: 'completed' as const, label: `Đã xong (${scopedDebts.filter((d) => d.status === 'completed').length})` },
          ].map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setStatusFilter(pill.id)}
              className={cn(
                'shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition',
                statusFilter === pill.id
                  ? 'border-emerald-200 bg-emerald-50 font-semibold text-emerald-800'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
              )}
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      {error ? (
        <div role="alert" className="flex items-center justify-between rounded-2xl border border-rose-200 bg-white p-4">
          <p className="text-sm text-rose-800">Không tải được danh sách công nợ.</p>
          <Button variant="outline" size="sm" onClick={() => void mutate()}>Thử lại</Button>
        </div>
      ) : isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-28 w-full rounded-2xl" />
          <Skeleton className="h-28 w-full rounded-2xl" />
        </div>
      ) : filteredDebts.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white px-4 py-12 text-center shadow-2xs">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-emerald-50 text-[#00a970]">
            {directionFilter === 'payable' ? <CreditCard className="size-6" /> : <ArrowDownLeft className="size-6" />}
          </span>
          <h2 className="mt-3 text-sm font-semibold text-slate-800">
            {statusFilter === 'completed'
              ? 'Chưa có khoản nào hoàn thành'
              : directionFilter === 'payable'
                ? 'Chưa có khoản phải trả nào'
                : 'Chưa có khoản cho vay / phải thu nào'}
          </h2>
          <p className="mt-1 max-w-xs text-xs text-slate-500">
            Thêm thủ công hoặc nhắn trực tiếp vào Ghi nhanh như “mượn vợ 2tr”, “cho bạn An mượn 500k”.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button type="button" size="sm" onClick={openCreate} className="rounded-xl bg-[#00bc7c] text-white hover:bg-[#00a970]">
              <Plus className="size-4" /> Thêm khoản mới
            </Button>
            <Link href="/chat">
              <Button type="button" size="sm" variant="outline" className="rounded-xl">
                <MessageSquare className="size-3.5" /> Ghi bằng Chat AI
              </Button>
            </Link>
          </div>
        </div>
      ) : (
        <>
          {/* Mobile Cards (< 768px) */}
          <div className="grid min-w-0 gap-3.5 md:hidden">
            {filteredDebts.map((debt) => {
              const paid = Number(debt.paid_amount) || 0;
              const remaining = Math.max(0, debt.total_amount - paid);
              const progress = getPercentage(paid, debt.total_amount);
              const debtType: DebtType = debt.debt_type ?? 'standard';
              const isCredit = debtType === 'credit';
              const isInstallment = debtType === 'installment';
              const daysRemaining = debt.due_date ? diffCalendarDays(debt.due_date, today) : null;
              const monthlyInterestEst = isCredit
                ? estimateMonthlyInterest(remaining, debt.interest_rate, debt.interest_rate_period ?? 'monthly')
                : 0;
              const isInterestPaid = (Number(debt.current_month_interest_paid) || 0) > 0;
              const isInstallmentPaid = (Number(debt.current_month_installment_paid) || 0) > 0;
              const monthlyInstallmentAmt = debt.installment_amount && debt.installment_amount > 0
                ? debt.installment_amount
                : debt.installment_months && debt.installment_months > 0
                  ? Math.round(debt.total_amount / debt.installment_months)
                  : 0;

              return (
                <Card key={debt.id} className="rounded-2xl border-slate-200 bg-white shadow-2xs">
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <Link href={`/debts/${debt.id}`} className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <DebtTypeBadge debtType={debtType} direction={debt.direction ?? 'payable'} />
                          {debt.status === 'completed' ? (
                            <Badge variant="secondary" className="rounded-md bg-emerald-100 px-1.5 py-0 text-[10px] text-emerald-800">
                              Hoàn thành
                            </Badge>
                          ) : daysRemaining !== null ? (
                            <Badge
                              variant="outline"
                              className={cn(
                                'rounded-md border-0 px-1.5 py-0 text-[10px] font-semibold',
                                daysRemaining < 0
                                  ? 'bg-rose-100 text-rose-700'
                                  : daysRemaining <= 7
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-slate-100 text-slate-600',
                              )}
                            >
                              <CalendarDays className="mr-1 size-2.5" />
                              {daysRemaining < 0 ? `Quá hạn ${Math.abs(daysRemaining)} ngày` : `Còn ${daysRemaining} ngày`}
                            </Badge>
                          ) : (
                            <span className="text-[10px] font-medium text-slate-400">Không thời hạn</span>
                          )}
                        </div>
                        <h3 className="mt-1.5 truncate text-base font-semibold text-slate-900">{debt.name}</h3>
                        <p className="truncate text-xs text-slate-500">
                          {debt.creditor}
                          {debt.account_name ? ` · ${debt.account_name}` : ''}
                        </p>
                      </Link>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label={`Thao tác ${debt.name}`} className="-mr-1 text-slate-400">
                            <MoreVertical className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="rounded-xl">
                          <DropdownMenuItem asChild className="cursor-pointer rounded-lg">
                            <Link href={`/debts/${debt.id}`}>Xem chi tiết</Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => openEdit(debt)} className="cursor-pointer rounded-lg">
                            <Edit className="mr-2 size-3.5" /> Chỉnh sửa
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => setDeletingDebt({ id: debt.id, name: debt.name })}
                            className="cursor-pointer rounded-lg text-rose-600 focus:bg-rose-50 focus:text-rose-700"
                          >
                            <Trash2 className="mr-2 size-3.5" /> Xóa công nợ
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>

                    <div className="mt-3 space-y-1.5">
                      <div className="flex items-baseline justify-between text-xs">
                        <span className="text-slate-500">
                          {debt.direction === 'receivable' ? 'Đã thu: ' : 'Đã trả: '}
                          <strong className="tabular-nums text-emerald-700">{formatCurrency(paid)}</strong>
                        </span>
                        <span className="font-semibold tabular-nums text-slate-900">
                          Còn {formatCurrency(remaining)}
                        </span>
                      </div>
                      <Progress value={progress} className="h-2 rounded-full" indicatorColor="bg-[#00bc7c]" />
                    </div>

                    {/* Credit monthly interest strip */}
                    {isCredit && debt.status === 'active' ? (
                      <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-amber-900">
                            {isInterestPaid ? `Đã trả lãi ${currentMonth}` : `Lãi ${currentMonth}: ~${formatCurrency(monthlyInterestEst)}`}
                          </p>
                          <p className="text-[11px] text-amber-800/80">
                            {debt.statement_day ? `Sao kê ngày ${debt.statement_day}` : 'Chưa đặt ngày sao kê'}
                            {debt.payment_due_day ? ` · Hạn ngày ${debt.payment_due_day}` : ''}
                          </p>
                        </div>
                        {isInterestPaid ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-100 px-2 py-1 text-[11px] font-semibold text-emerald-800">
                            <CheckCircle2 className="size-3.5" /> Đã trả
                          </span>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            disabled={quickPayingId === `${debt.id}-interest`}
                            onClick={() => void handleQuickMonthlyConfirm({
                              debtId: debt.id,
                              debtName: debt.name,
                              kind: 'interest',
                              amount: monthlyInterestEst,
                              periodMonth: currentMonth,
                              accountId: debt.account_id,
                            })}
                            className="h-7 shrink-0 rounded-lg bg-amber-600 px-2.5 text-[11px] font-semibold text-white hover:bg-amber-700"
                          >
                            Trả lãi
                          </Button>
                        )}
                      </div>
                    ) : null}

                    {/* Installment monthly strip */}
                    {isInstallment && debt.status === 'active' ? (
                      <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-sky-200/80 bg-sky-50/70 px-3 py-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-sky-900">
                            Kỳ {Math.min((Number(debt.installments_paid_count) || 0) + (isInstallmentPaid ? 0 : 1), debt.installment_months || 1)}/{debt.installment_months || '?'}
                            {monthlyInstallmentAmt > 0 ? ` · ${formatCurrency(monthlyInstallmentAmt)}/tháng` : ''}
                          </p>
                          <p className="text-[11px] text-sky-800/80">
                            {debt.payment_due_day ? `Đóng ngày ${debt.payment_due_day} hàng tháng` : 'Trả góp hàng tháng'}
                          </p>
                        </div>
                        {isInstallmentPaid ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-100 px-2 py-1 text-[11px] font-semibold text-emerald-800">
                            <CheckCircle2 className="size-3.5" /> Đã đóng {currentMonth.slice(5)}
                          </span>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            disabled={quickPayingId === `${debt.id}-installment`}
                            onClick={() => void handleQuickMonthlyConfirm({
                              debtId: debt.id,
                              debtName: debt.name,
                              kind: 'installment',
                              amount: monthlyInstallmentAmt,
                              periodMonth: currentMonth,
                              accountId: debt.account_id,
                              installmentIndex: (Number(debt.installments_paid_count) || 0) + 1,
                            })}
                            className="h-7 shrink-0 rounded-lg bg-sky-600 px-2.5 text-[11px] font-semibold text-white hover:bg-sky-700"
                          >
                            Xác nhận trả
                          </Button>
                        )}
                      </div>
                    ) : null}

                    <Link
                      href={`/debts/${debt.id}`}
                      className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2 text-xs font-medium text-slate-500 hover:text-emerald-700"
                    >
                      <span>Tổng gốc: {formatCurrency(debt.total_amount)}</span>
                      <span className="inline-flex items-center text-emerald-700">
                        Chi tiết &amp; Lịch sử <ChevronRight className="ml-0.5 size-3.5" />
                      </span>
                    </Link>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {/* Desktop & Tablet Data Table (>= 768px) */}
          <section className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs md:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-b border-slate-200/80 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Khoản công nợ</th>
                    <th className="px-4 py-3">Tiến độ gốc</th>
                    <th className="px-4 py-3">Lãi suất &amp; Chu kỳ</th>
                    <th className="px-4 py-3 text-right">Còn lại</th>
                    <th className="w-36 px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredDebts.map((debt) => {
                    const paid = Number(debt.paid_amount) || 0;
                    const remaining = Math.max(0, debt.total_amount - paid);
                    const pct = Math.round(getPercentage(paid, debt.total_amount));
                    const debtType: DebtType = debt.debt_type ?? 'standard';
                    const isCredit = debtType === 'credit';
                    const isInstallment = debtType === 'installment';
                    const daysRemaining = debt.due_date ? diffCalendarDays(debt.due_date, today) : null;
                    const overdue = debt.status === 'active' && daysRemaining !== null && daysRemaining < 0;
                    const monthlyInterestEst = isCredit
                      ? estimateMonthlyInterest(remaining, debt.interest_rate, debt.interest_rate_period ?? 'monthly')
                      : 0;
                    const isInterestPaid = (Number(debt.current_month_interest_paid) || 0) > 0;
                    const isInstallmentPaid = (Number(debt.current_month_installment_paid) || 0) > 0;
                    const monthlyInstallmentAmt = debt.installment_amount && debt.installment_amount > 0
                      ? debt.installment_amount
                      : debt.installment_months && debt.installment_months > 0
                        ? Math.round(debt.total_amount / debt.installment_months)
                        : 0;

                    return (
                      <tr key={debt.id} className="group transition-colors hover:bg-slate-50/80">
                        <td className="px-5 py-3.5 align-middle">
                          <div className="flex items-start gap-2.5">
                            <span className="mt-0.5 shrink-0">
                              <DebtTypeBadge debtType={debtType} direction={debt.direction ?? 'payable'} />
                            </span>
                            <div className="min-w-0">
                              <Link
                                href={`/debts/${debt.id}`}
                                title={debt.name}
                                className="block max-w-[260px] truncate font-semibold text-slate-900 hover:text-emerald-700"
                              >
                                {debt.name}
                              </Link>
                              <p className="mt-0.5 truncate text-xs text-slate-500">
                                {debt.creditor}
                                {debt.account_name ? ` · ${debt.account_name}` : ''}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="min-w-44 px-4 py-3.5 align-middle">
                          <div className="flex items-center gap-2.5">
                            <Progress
                              value={pct}
                              className="h-2 flex-1"
                              indicatorColor={debt.status === 'active' ? 'bg-[#00bc7c]' : 'bg-slate-400'}
                            />
                            <span className="w-9 text-right text-xs font-medium tabular-nums text-slate-500">{pct}%</span>
                          </div>
                          <p className="mt-1 text-xs tabular-nums text-slate-500">
                            {formatCurrency(paid)} / {formatCurrency(debt.total_amount)}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 align-middle text-xs">
                          {isCredit ? (
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="font-medium text-slate-800">
                                  {debt.interest_rate > 0
                                    ? `${debt.interest_rate}%/${debt.interest_rate_period === 'monthly' ? 'tháng' : 'năm'}`
                                    : 'Tín dụng'}
                                  {monthlyInterestEst > 0 ? ` · ~${formatCurrency(monthlyInterestEst)}/th` : ''}
                                </p>
                                <p className="mt-0.5 text-[11px] text-slate-500">
                                  {debt.statement_day ? `SK ngày ${debt.statement_day}` : 'Chưa đặt SK'}
                                  {debt.payment_due_day ? ` · Hạn ${debt.payment_due_day}` : ''}
                                </p>
                              </div>
                              {debt.status === 'active' ? (
                                isInterestPaid ? (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                                    <CheckCircle2 className="size-3" /> Đã trả lãi
                                  </span>
                                ) : (
                                  <Button
                                    type="button"
                                    size="sm"
                                    disabled={quickPayingId === `${debt.id}-interest`}
                                    onClick={() => void handleQuickMonthlyConfirm({
                                      debtId: debt.id,
                                      debtName: debt.name,
                                      kind: 'interest',
                                      amount: monthlyInterestEst,
                                      periodMonth: currentMonth,
                                      accountId: debt.account_id,
                                    })}
                                    className="h-7 rounded-lg bg-amber-600 px-2.5 text-[11px] font-semibold text-white hover:bg-amber-700"
                                  >
                                    Trả lãi
                                  </Button>
                                )
                              ) : null}
                            </div>
                          ) : isInstallment ? (
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="font-medium text-slate-800">
                                  Kỳ {Math.min((Number(debt.installments_paid_count) || 0) + (isInstallmentPaid ? 0 : 1), debt.installment_months || 1)}/{debt.installment_months || '?'}
                                  {monthlyInstallmentAmt > 0 ? ` · ${formatCurrency(monthlyInstallmentAmt)}/th` : ''}
                                </p>
                                <p className="mt-0.5 text-[11px] text-slate-500">
                                  {debt.payment_due_day ? `Đóng ngày ${debt.payment_due_day} hàng tháng` : 'Trả góp hàng tháng'}
                                </p>
                              </div>
                              {debt.status === 'active' ? (
                                isInstallmentPaid ? (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                                    <CheckCircle2 className="size-3" /> Đã đóng {currentMonth.slice(5)}
                                  </span>
                                ) : (
                                  <Button
                                    type="button"
                                    size="sm"
                                    disabled={quickPayingId === `${debt.id}-installment`}
                                    onClick={() => void handleQuickMonthlyConfirm({
                                      debtId: debt.id,
                                      debtName: debt.name,
                                      kind: 'installment',
                                      amount: monthlyInstallmentAmt,
                                      periodMonth: currentMonth,
                                      accountId: debt.account_id,
                                      installmentIndex: (Number(debt.installments_paid_count) || 0) + 1,
                                    })}
                                    className="h-7 rounded-lg bg-sky-600 px-2.5 text-[11px] font-semibold text-white hover:bg-sky-700"
                                  >
                                    Đã trả kỳ
                                  </Button>
                                )
                              ) : null}
                            </div>
                          ) : (
                            <div>
                              {debt.due_date ? (
                                <p className={cn('font-medium', overdue ? 'text-rose-700' : 'text-slate-700')}>
                                  {formatDate(debt.due_date)}
                                  {daysRemaining !== null && debt.status === 'active' ? (
                                    <span className={cn('ml-1.5 text-[11px]', overdue ? 'font-semibold text-rose-600' : 'text-slate-500')}>
                                      ({overdue ? `Quá hạn ${Math.abs(daysRemaining)}n` : `Còn ${daysRemaining}n`})
                                    </span>
                                  ) : null}
                                </p>
                              ) : (
                                <span className="text-slate-400">Không thời hạn</span>
                              )}
                              {debt.interest_rate > 0 ? (
                                <p className="mt-0.5 text-[11px] text-amber-700">
                                  Lãi {debt.interest_rate}%/{debt.interest_rate_period === 'monthly' ? 'tháng' : 'năm'}
                                </p>
                              ) : null}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right align-middle font-bold tabular-nums text-slate-900">
                          {formatCurrency(remaining)}
                        </td>
                        <td className="px-4 py-3.5 text-right align-middle">
                          <div className="inline-flex items-center gap-1">
                            <Link href={`/debts/${debt.id}`} className="rounded-lg px-2 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-50">
                              Chi tiết
                            </Link>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Sửa ${debt.name}`}
                              onClick={() => openEdit(debt)}
                              className="text-slate-400 hover:text-slate-700"
                            >
                              <Edit className="size-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Xóa ${debt.name}`}
                              onClick={() => setDeletingDebt({ id: debt.id, name: debt.name })}
                              className="text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      <DebtFormDialog
        open={isFormOpen}
        onOpenChange={setIsFormOpen}
        accounts={accounts}
        editingDebt={editingDebt}
        defaultDirection={directionFilter}
        onSaved={async (savedDir) => {
          setDirectionFilter(savedDir);
          await mutate();
        }}
      />

      <DebtDeleteDialog
        open={Boolean(deletingDebt)}
        onOpenChange={(next) => { if (!next) setDeletingDebt(null); }}
        debtId={deletingDebt?.id ?? null}
        debtName={deletingDebt?.name ?? ''}
        onDeleted={async () => {
          await mutate();
        }}
      />
    </div>
  );
}

function DebtTypeBadge({ debtType, direction }: { debtType: DebtType; direction: DebtDirection }) {
  if (direction === 'receivable') {
    return (
      <Badge variant="outline" className="rounded-md border-emerald-200 bg-emerald-50 px-1.5 py-0 text-[10px] font-semibold text-emerald-700">
        Cho vay
      </Badge>
    );
  }
  if (debtType === 'credit') {
    return (
      <Badge variant="outline" className="rounded-md border-amber-200 bg-amber-50 px-1.5 py-0 text-[10px] font-semibold text-amber-800">
        <CreditCard className="mr-1 size-2.5" /> Tín dụng
      </Badge>
    );
  }
  if (debtType === 'installment') {
    return (
      <Badge variant="outline" className="rounded-md border-sky-200 bg-sky-50 px-1.5 py-0 text-[10px] font-semibold text-sky-800">
        <Layers className="mr-1 size-2.5" /> Trả góp
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="rounded-md border-rose-200 bg-rose-50 px-1.5 py-0 text-[10px] font-semibold text-rose-700">
      Phải trả
    </Badge>
  );
}
