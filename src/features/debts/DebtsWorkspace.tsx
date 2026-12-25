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
  Plus,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { DebtDeleteDialog } from '@/features/debts/DebtDeleteDialog';
import { DebtPlanCard } from '@/features/debts/DebtPlanCard';
import { DebtTable } from '@/features/debts/DebtTable';
import type { DebtRow, QuickPayInput } from '@/features/debts/types';
import { DebtFormDialog, type DebtAccountOption, type DebtEditableItem } from '@/features/debts/DebtFormDialog';
import { useToast } from '@/hooks/useToast';
import {
  diffCalendarDays,
  estimateMonthlyInterest,
  type DebtDirection,
  type DebtReminderItem,
  type DebtType,
} from '@/features/debts/debt-schedule';
import { notifyTransactionsChanged, onTransactionsChanged } from '@/lib/transaction-events';
import {
  cn,
  formatCurrency,
  formatDate,
  getCurrentMonth,
  getPercentage,
  getVietnamToday,
} from '@/lib/utils';

interface DebtsMetaResponse {
  debts: DebtRow[];
  accounts: DebtAccountOption[];
  reminders: DebtReminderItem[];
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

  const handleQuickMonthlyConfirm = async (input: QuickPayInput) => {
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
          <Button type="button" onClick={openCreate} size="sm" className="h-9 rounded-xl bg-[#00bc7c] px-3.5 text-xs font-semibold text-white hover:bg-[#00a970]">
            <Plus className="size-4" /> Thêm
          </Button>
        </div>
      </header>

      {/* Executive Summary Bento Card */}
      {!isLoading && !error ? (
        <section className="relative overflow-hidden rounded-[22px] bg-[#00a36c] bg-gradient-to-br from-[#00c482] via-[#00bc7c] to-[#00a36c] p-4 text-white shadow-[0_18px_36px_-22px_rgba(0,188,124,0.7)] sm:p-5">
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

      <DebtPlanCard />

      {/* Upcoming & Overdue Payment Reminders */}
      {!isLoading && reminders.length > 0 ? (
        <section className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-amber-900">
              <BellRing className="size-3.5 text-amber-600" />
              Nhắc hẹn thanh toán ({reminders.length})
            </p>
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
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="grid grid-cols-2 rounded-xl border border-slate-200 bg-white p-1 sm:inline-flex sm:self-start">
          <button
            type="button"
            onClick={() => setDirectionFilter('payable')}
            className={cn(
              'flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition sm:text-sm',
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
              'flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition sm:text-sm',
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
        <div className="@container min-w-0">
          <div className="grid min-w-0 gap-3.5 @[600px]:grid-cols-2 @[720px]:hidden">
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
                      <div className="-mr-2 -mt-1 flex shrink-0 items-center">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Sửa ${debt.name}`}
                          onClick={() => openEdit(debt)}
                          className="size-10 text-slate-500"
                        >
                          <Edit className="size-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Xóa ${debt.name}`}
                          onClick={() => setDeletingDebt({ id: debt.id, name: debt.name })}
                          className="size-10 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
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

          <DebtTable
            debts={filteredDebts}
            today={today}
            currentMonth={currentMonth}
            payingKey={quickPayingId}
            onPay={(input) => void handleQuickMonthlyConfirm(input)}
            onEdit={openEdit}
            onDelete={(debt) => setDeletingDebt({ id: debt.id, name: debt.name })}
          />
        </div>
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
