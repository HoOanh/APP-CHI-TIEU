'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import useSWR from 'swr';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  CreditCard,
  Edit,
  FileText,
  History,
  Info,
  Layers,
  MessageSquare,
  PiggyBank,
  Plus,
  Trash2,
} from 'lucide-react';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { MonthPicker } from '@/components/shared/MonthPicker';
import { DebtDeleteDialog } from '@/features/debts/DebtDeleteDialog';
import { DebtFormDialog, type DebtAccountOption, type DebtEditableItem } from '@/features/debts/DebtFormDialog';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/useToast';
import {
  buildInstallmentPlan,
  computeDebtCycleStatus,
  type DebtDirection,
  type DebtPaymentKind,
  type DebtPaymentScheduleInput,
  type DebtScheduleInput,
  type DebtType,
  type InterestRatePeriod,
} from '@/features/debts/debt-schedule';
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

const paymentSchema = z.object({
  amount: z.string().refine((value) => parseMoneyInput(value) > 0, 'Nhập số tiền lớn hơn 0'),
  payment_kind: z.enum(['principal', 'interest', 'installment']),
  period_month: z.string().regex(/^\d{4}-\d{2}$/, 'Chọn tháng'),
  payment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Chọn ngày'),
  installment_index: z.string(),
  note: z.string().max(500),
});

const jarSchema = z.object({
  target_amount: z.string().refine((value) => parseMoneyInput(value) > 0, 'Mục tiêu phải lớn hơn 0'),
  month: z.string().regex(/^\d{4}-\d{2}$/, 'Chọn tháng hợp lệ'),
});

interface DebtDetailRecord {
  id: number | string;
  direction?: DebtDirection;
  debt_type?: DebtType;
  account_id?: number | null;
  account_name?: string | null;
  name: string;
  creditor: string;
  total_amount: number;
  paid_amount: number;
  interest_paid_total?: number;
  installments_paid_count?: number;
  due_date: string;
  start_date: string;
  status: 'active' | 'completed';
  interest_rate: number;
  interest_rate_period?: InterestRatePeriod;
  statement_day?: number;
  payment_due_day?: number;
  installment_months?: number;
  installment_amount?: number;
  remind_days_before?: number;
  note?: string;
}

interface PaymentRecord {
  id: number | string;
  debt_id?: number | string;
  amount: number;
  payment_date?: string;
  date?: string;
  payment_kind?: DebtPaymentKind;
  period_month?: string;
  installment_index?: number;
  account_name?: string | null;
  expense_id?: number | null;
  note: string;
}

interface DebtJarRecord {
  id: number | string;
  month: string;
  planned_amount?: number;
  actual_paid?: number;
  target_amount?: number;
  saved_amount?: number;
}

interface DebtDetailsResponse {
  debt: DebtDetailRecord;
  payments: PaymentRecord[];
  jars: DebtJarRecord[];
  accounts: DebtAccountOption[];
}

const fetchDebtDetails = async (url: string): Promise<DebtDetailsResponse> => {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Không tìm thấy khoản công nợ');
  return res.json() as Promise<DebtDetailsResponse>;
};

export function DebtDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;

  const { data, error, isLoading, mutate } = useSWR<DebtDetailsResponse>(
    `/api/debts/${id}?include=details`,
    fetchDebtDetails,
    { dedupingInterval: 10_000, revalidateOnFocus: true },
  );

  const [selectedAccountOverride, setSelectedAccountOverride] = useState<string>('');
  const [syncToExpense, setSyncToExpense] = useState(true);
  const [isPaymentOpen, setIsPaymentOpen] = useState(false);
  const [isJarOpen, setIsJarOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [busyPeriodKey, setBusyPeriodKey] = useState<string | null>(null);
  const { showToast } = useToast();

  const today = getVietnamToday();
  const currentMonth = getCurrentMonth();

  const paymentForm = useForm<z.infer<typeof paymentSchema>>({
    resolver: zodResolver(paymentSchema),
    defaultValues: {
      amount: '',
      payment_kind: 'principal',
      period_month: currentMonth,
      payment_date: today,
      installment_index: '0',
      note: '',
    },
  });
  const jarForm = useForm<z.infer<typeof jarSchema>>({
    resolver: zodResolver(jarSchema),
    defaultValues: { target_amount: '', month: currentMonth },
  });
  const newPayment = useWatch({ control: paymentForm.control });
  const newJar = useWatch({ control: jarForm.control });

  const debt = data?.debt ?? null;
  const payments = useMemo(() => data?.payments ?? [], [data?.payments]);
  const jars = useMemo(() => data?.jars ?? [], [data?.jars]);
  const accounts = useMemo(() => data?.accounts ?? [], [data?.accounts]);

  useEffect(() => onTransactionsChanged(() => void mutate()), [mutate]);

  const paymentAccountId = selectedAccountOverride
    || (debt?.account_id ? String(debt.account_id) : '')
    || String((accounts.find((a) => a.is_default) ?? accounts[0])?.id ?? '');

  const scheduleDebt = useMemo<DebtScheduleInput | null>(() => {
    if (!debt) return null;
    return {
      id: debt.id,
      name: debt.name,
      creditor: debt.creditor,
      direction: debt.direction ?? 'payable',
      debt_type: debt.debt_type ?? 'standard',
      total_amount: debt.total_amount,
      paid_amount: Number(debt.paid_amount) || 0,
      interest_rate: Number(debt.interest_rate) || 0,
      interest_rate_period: debt.interest_rate_period ?? (debt.debt_type === 'credit' ? 'monthly' : 'yearly'),
      statement_day: Number(debt.statement_day) || 0,
      payment_due_day: Number(debt.payment_due_day) || 0,
      installment_months: Number(debt.installment_months) || 0,
      installment_amount: Number(debt.installment_amount) || 0,
      remind_days_before: Number(debt.remind_days_before ?? 3),
      start_date: debt.start_date || today,
      due_date: debt.due_date || '',
      status: debt.status,
    };
  }, [debt, today]);

  const schedulePayments = useMemo<DebtPaymentScheduleInput[]>(() => {
    return payments.map((p) => ({
      id: p.id,
      debt_id: id,
      amount: Number(p.amount) || 0,
      payment_date: p.payment_date || p.date || '',
      payment_kind: p.payment_kind ?? 'principal',
      period_month: p.period_month || '',
      installment_index: Number(p.installment_index) || 0,
    }));
  }, [payments, id]);

  const cycleStatus = useMemo(
    () => (scheduleDebt ? computeDebtCycleStatus(scheduleDebt, schedulePayments, currentMonth, today) : null),
    [scheduleDebt, schedulePayments, currentMonth, today],
  );

  const installmentPlan = useMemo(
    () => (scheduleDebt ? buildInstallmentPlan(scheduleDebt, schedulePayments, today) : []),
    [scheduleDebt, schedulePayments, today],
  );

  const openQuickPaymentModal = (preset?: {
    kind?: DebtPaymentKind;
    amount?: number;
    periodMonth?: string;
    installmentIndex?: number;
    note?: string;
  }) => {
    const defaultKind: DebtPaymentKind = preset?.kind
      ?? (debt?.debt_type === 'credit' ? 'interest' : debt?.debt_type === 'installment' ? 'installment' : 'principal');
    paymentForm.reset({
      amount: preset?.amount && preset.amount > 0 ? formatMoneyInput(preset.amount) : '',
      payment_kind: defaultKind,
      period_month: preset?.periodMonth ?? currentMonth,
      payment_date: today,
      installment_index: String(preset?.installmentIndex ?? 0),
      note: preset?.note ?? '',
    });
    setIsPaymentOpen(true);
  };

  const submitPaymentRequest = async (payload: {
    amount: number;
    payment_kind: DebtPaymentKind;
    period_month: string;
    payment_date: string;
    installment_index: number;
    note: string;
  }) => {
    const res = await fetch(`/api/debts/${id}/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: payload.amount,
        payment_kind: payload.payment_kind,
        period_month: payload.period_month,
        payment_date: payload.payment_date,
        installment_index: payload.installment_index,
        note: payload.note,
        account_id: paymentAccountId ? Number(paymentAccountId) : null,
        sync_to_expense: syncToExpense,
      }),
    });
    if (!res.ok) {
      const result = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(result.error || 'Lỗi khi ghi nhận thanh toán');
    }
    notifyTransactionsChanged();
    await mutate();
  };

  const handleAddPayment = async (values: z.infer<typeof paymentSchema>) => {
    try {
      await submitPaymentRequest({
        amount: parseMoneyInput(values.amount),
        payment_kind: values.payment_kind,
        period_month: values.period_month,
        payment_date: values.payment_date,
        installment_index: Number(values.installment_index) || 0,
        note: values.note,
      });
      showToast(syncToExpense ? 'Đã ghi nhận thanh toán & đồng bộ ví' : 'Đã ghi nhận thanh toán');
      setIsPaymentOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lỗi khi thêm thanh toán', 'error');
    }
  };

  const handleOneTapConfirm = async (input: {
    key: string;
    kind: DebtPaymentKind;
    amount: number;
    periodMonth: string;
    installmentIndex?: number;
    note: string;
  }) => {
    if (input.amount <= 0) {
      openQuickPaymentModal({
        kind: input.kind,
        periodMonth: input.periodMonth,
        installmentIndex: input.installmentIndex,
        note: input.note,
      });
      return;
    }
    setBusyPeriodKey(input.key);
    try {
      await submitPaymentRequest({
        amount: Math.round(input.amount),
        payment_kind: input.kind,
        period_month: input.periodMonth,
        payment_date: today,
        installment_index: input.installmentIndex ?? 0,
        note: input.note,
      });
      showToast(`Đã xác nhận ${input.note.toLowerCase()} (${formatCurrency(input.amount)})`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể xác nhận thanh toán', 'error');
    } finally {
      setBusyPeriodKey(null);
    }
  };

  const handleDeletePayment = async (paymentId: string | number) => {
    try {
      const res = await fetch(`/api/debts/${id}/payments/${paymentId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Không thể xóa thanh toán');
      showToast('Đã xóa bản ghi thanh toán & đồng bộ lại ví');
      notifyTransactionsChanged();
      await mutate();
    } catch {
      showToast('Không thể xóa thanh toán', 'error');
    }
  };

  const handleAddJar = async (values: z.infer<typeof jarSchema>) => {
    try {
      const res = await fetch('/api/debts/jars', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          debt_id: id,
          month: values.month,
          planned_amount: parseMoneyInput(values.target_amount),
        }),
      });
      if (res.ok) {
        showToast('Đã cập nhật kế hoạch để dành tháng');
        setIsJarOpen(false);
        jarForm.reset({ ...values, target_amount: '' });
        await mutate();
      } else {
        const result = (await res.json()) as { error?: string };
        showToast(result.error || 'Lỗi cập nhật kế hoạch', 'error');
      }
    } catch {
      showToast('Lỗi cập nhật kế hoạch', 'error');
    }
  };

  if (isLoading) {
    return <div className="flex min-h-screen items-center justify-center bg-background text-sm text-slate-500">Đang tải...</div>;
  }

  if (error || !debt) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background p-4">
        <p className="text-sm text-slate-600">Không tìm thấy khoản công nợ.</p>
        <Button variant="outline" onClick={() => router.push('/planning?tab=debts')}>Quay lại Công nợ</Button>
      </div>
    );
  }

  const paidAmount = Number(debt.paid_amount) || 0;
  const progress = getPercentage(paidAmount, debt.total_amount);
  const remaining = Math.max(0, debt.total_amount - paidAmount);
  const isReceivable = debt.direction === 'receivable';
  const actionLabel = isReceivable ? 'Thu nợ' : 'Trả nợ';
  const debtType: DebtType = debt.debt_type ?? 'standard';
  const interestPeriod: InterestRatePeriod = debt.interest_rate_period ?? (debtType === 'credit' ? 'monthly' : 'yearly');

  const radius = 45;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (progress / 100) * circumference;

  const editableDebt: DebtEditableItem = {
    id: debt.id,
    direction: debt.direction ?? 'payable',
    debt_type: debtType,
    account_id: debt.account_id ?? null,
    name: debt.name,
    creditor: debt.creditor,
    total_amount: debt.total_amount,
    interest_rate: debt.interest_rate,
    interest_rate_period: interestPeriod,
    statement_day: debt.statement_day,
    payment_due_day: debt.payment_due_day,
    installment_months: debt.installment_months,
    installment_amount: debt.installment_amount,
    remind_days_before: debt.remind_days_before,
    start_date: debt.start_date,
    due_date: debt.due_date,
    note: debt.note,
  };

  return (
    <div className="pb-nav mx-auto min-h-screen w-full max-w-6xl space-y-5 bg-background p-4 md:p-8">
      <header className="flex items-center gap-2.5 pt-1">
        <Button variant="ghost" size="icon" onClick={() => router.back()} className="size-10 shrink-0 rounded-full">
          <ArrowLeft className="size-5" />
        </Button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h1 className="truncate text-lg font-bold text-slate-900 sm:text-xl">{debt.name}</h1>
            <Badge
              variant="outline"
              className={cn(
                'text-[10px]',
                isReceivable
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : debtType === 'credit'
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : debtType === 'installment'
                      ? 'border-sky-200 bg-sky-50 text-sky-800'
                      : 'border-rose-200 bg-rose-50 text-rose-700',
              )}
            >
              {isReceivable
                ? 'Cho vay (Phải thu)'
                : debtType === 'credit'
                  ? 'Vay tín dụng'
                  : debtType === 'installment'
                    ? 'Trả góp'
                    : 'Đi vay (Phải trả)'}
            </Badge>
          </div>
          <p className="truncate text-xs text-muted-foreground sm:text-sm">
            {debt.creditor}
            {debt.account_name ? ` · Ví: ${debt.account_name}` : ''}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="Chỉnh sửa công nợ"
            onClick={() => setIsEditOpen(true)}
            className="rounded-xl"
          >
            <Edit className="size-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="Xóa công nợ"
            onClick={() => setIsDeleteOpen(true)}
            className="rounded-xl text-rose-600 hover:bg-rose-50 hover:text-rose-700"
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      </header>

      <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
        {/* Progress Overview */}
        <Card className="relative overflow-hidden rounded-2xl border-border bg-white shadow-2xs">
          <div className="pointer-events-none absolute left-0 top-0 h-28 w-full bg-gradient-to-b from-emerald-500/10 to-transparent" />
          <CardContent className="p-5">
            <div className="mb-5 flex justify-center">
              <div className="relative flex size-28 items-center justify-center">
                <svg className="size-full -rotate-90 transform" viewBox="0 0 100 100">
                  <circle cx="50" cy="50" r={radius} stroke="#e2e8f0" strokeWidth="6" fill="transparent" />
                  <circle
                    cx="50"
                    cy="50"
                    r={radius}
                    stroke="#00BC7C"
                    strokeWidth="6"
                    fill="transparent"
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeDashoffset}
                    strokeLinecap="round"
                    className="transition-all duration-700 ease-out"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-xl font-bold tabular-nums text-[#344554]">{Math.round(progress)}%</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 divide-x divide-border gap-2 text-center">
              <div>
                <p className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">{isReceivable ? 'Đã thu' : 'Gốc đã trả'}</p>
                <p className="text-sm font-semibold tabular-nums text-emerald-600">{formatCurrency(paidAmount)}</p>
              </div>
              <div>
                <p className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">Còn lại</p>
                <p className="text-sm font-semibold tabular-nums text-foreground">{formatCurrency(remaining)}</p>
              </div>
              <div>
                <p className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">{isReceivable ? 'Tổng cho vay' : 'Tổng gốc'}</p>
                <p className="text-sm font-semibold tabular-nums text-muted-foreground">{formatCurrency(debt.total_amount)}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Quick Actions */}
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Dialog open={isPaymentOpen} onOpenChange={setIsPaymentOpen}>
              <DialogTrigger asChild>
                <Button
                  type="button"
                  onClick={() => openQuickPaymentModal()}
                  className="flex h-12 w-full items-center gap-2 rounded-xl bg-[#00bc7c] text-white shadow-xs hover:bg-[#00a970]"
                >
                  <Plus className="size-4" /> {actionLabel}
                </Button>
              </DialogTrigger>
              <DialogContent className="max-h-[90dvh] max-w-sm overflow-y-auto rounded-2xl">
                <DialogHeader>
                  <DialogTitle>Ghi nhận {actionLabel.toLowerCase()}</DialogTitle>
                </DialogHeader>
                <form onSubmit={paymentForm.handleSubmit(handleAddPayment)} noValidate className="mt-2 space-y-4">
                  {!isReceivable ? (
                    <div className="space-y-1.5">
                      <Label>Loại thanh toán</Label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {[
                          { id: 'principal' as const, label: 'Trả gốc' },
                          { id: 'interest' as const, label: 'Trả lãi' },
                          { id: 'installment' as const, label: 'Trả góp' },
                        ].map((k) => (
                          <button
                            key={k.id}
                            type="button"
                            onClick={() => {
                              paymentForm.setValue('payment_kind', k.id);
                              if (k.id === 'interest' && cycleStatus?.monthlyInterestEstimate) {
                                paymentForm.setValue('amount', formatMoneyInput(cycleStatus.monthlyInterestEstimate));
                              } else if (k.id === 'installment' && debt.installment_amount) {
                                paymentForm.setValue('amount', formatMoneyInput(debt.installment_amount));
                              }
                            }}
                            className={cn(
                              'rounded-lg border py-1.5 text-xs font-semibold transition',
                              newPayment.payment_kind === k.id
                                ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                                : 'border-slate-200 bg-white text-slate-600',
                            )}
                          >
                            {k.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <div className="space-y-2">
                    <Label htmlFor="payment-amount">Số tiền</Label>
                    <Input
                      id="payment-amount"
                      type="text"
                      inputMode="numeric"
                      placeholder="500.000"
                      className="tabular-nums"
                      value={newPayment.amount ?? ''}
                      aria-invalid={Boolean(paymentForm.formState.errors.amount)}
                      onChange={(event) => paymentForm.setValue('amount', formatMoneyInput(event.target.value), { shouldValidate: true })}
                    />
                    {paymentForm.formState.errors.amount?.message ? (
                      <p role="alert" className="text-xs text-red-600">{paymentForm.formState.errors.amount.message}</p>
                    ) : null}
                  </div>

                  {newPayment.payment_kind === 'interest' || newPayment.payment_kind === 'installment' ? (
                    <div className="space-y-2">
                      <Label>Cho kỳ tháng</Label>
                      <MonthPicker
                        month={newPayment.period_month ?? currentMonth}
                        onChange={(m) => paymentForm.setValue('period_month', m, { shouldValidate: true })}
                        className="h-10 w-full bg-white"
                      />
                    </div>
                  ) : null}

                  <div className="space-y-2">
                    <DatePicker
                      id="payment-date"
                      label="Ngày thanh toán"
                      clearable={false}
                      value={newPayment.payment_date ?? today}
                      onChange={(val) => paymentForm.setValue('payment_date', val || today, { shouldValidate: true })}
                    />
                  </div>

                  {accounts.length > 0 ? (
                    <div className="space-y-2">
                      <Label htmlFor="payment-account">{isReceivable ? 'Ví nhận tiền' : 'Ví thanh toán'}</Label>
                      <Select value={paymentAccountId} onValueChange={setSelectedAccountOverride}>
                        <SelectTrigger id="payment-account" className="h-10 rounded-xl bg-white">
                          <SelectValue placeholder="Chọn ví" />
                        </SelectTrigger>
                        <SelectContent>
                          {accounts.map((acc) => (
                            <SelectItem key={acc.id} value={String(acc.id)}>{acc.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ) : null}

                  <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs">
                    <div>
                      <p className="font-medium text-slate-800">Tự động cập nhật số dư ví</p>
                      <p className="text-slate-500">{isReceivable ? 'Ghi thêm 1 giao dịch thu nhập vào ví' : 'Ghi thêm 1 giao dịch chi vào ví'}</p>
                    </div>
                    <Switch checked={syncToExpense} onCheckedChange={setSyncToExpense} />
                  </label>

                  <div className="space-y-2">
                    <Label htmlFor="payment-note">Ghi chú</Label>
                    <Input
                      id="payment-note"
                      value={newPayment.note ?? ''}
                      onChange={(event) => paymentForm.setValue('note', event.target.value, { shouldValidate: true })}
                    />
                  </div>
                  <Button type="submit" className="h-11 w-full rounded-xl font-semibold">Lưu</Button>
                </form>
              </DialogContent>
            </Dialog>

            <Link
              href="/chat"
              className={cn(
                buttonVariants({ variant: 'outline' }),
                'flex h-12 w-full items-center gap-2 rounded-xl border-emerald-500/30 text-emerald-700 shadow-xs hover:bg-emerald-500/10',
              )}
            >
              <MessageSquare className="size-4" /> Ghi bằng AI
            </Link>
          </div>

          {/* Info Grid */}
          <Card className="rounded-2xl border-border bg-white shadow-2xs">
            <CardHeader className="p-4 pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-medium">
                <Info className="size-4 text-primary" /> Thông tin chi tiết
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-1">
              <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground">Lãi suất</p>
                  <p className="font-medium">
                    {debt.interest_rate}% / {interestPeriod === 'monthly' ? 'tháng' : 'năm'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Ước tính lãi / tháng</p>
                  <p className="font-medium tabular-nums">
                    {formatCurrency(cycleStatus?.monthlyInterestEstimate ?? 0)}
                  </p>
                </div>
                <Separator className="col-span-2" />
                <div>
                  <p className="text-xs text-muted-foreground">Ngày bắt đầu</p>
                  <p className="font-medium">{formatDate(debt.start_date || today)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Hạn thanh toán</p>
                  <p className="font-medium">{debt.due_date ? formatDate(debt.due_date) : 'Không thời hạn'}</p>
                </div>
                {debt.note ? (
                  <>
                    <Separator className="col-span-2" />
                    <div className="col-span-2">
                      <p className="text-xs text-muted-foreground">Ghi chú</p>
                      <p className="text-xs text-slate-700">{debt.note}</p>
                    </div>
                  </>
                ) : null}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Credit Card / Credit Loan Monthly Interest Tracker */}
        {debtType === 'credit' && cycleStatus ? (
          <Card className="rounded-2xl border-amber-200 bg-white shadow-2xs xl:col-span-2">
            <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-amber-100 bg-amber-50/40 p-4">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold text-amber-950">
                <CreditCard className="size-4 text-amber-600" /> Theo dõi sao kê &amp; lãi tháng {currentMonth}
              </CardTitle>
              {cycleStatus.isInterestPaidForMonth ? (
                <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">
                  <CheckCircle2 className="mr-1 size-3.5" /> Đã trả lãi {currentMonth}
                </Badge>
              ) : (
                <Badge className={cn(
                  cycleStatus.reminderSeverity === 'overdue'
                    ? 'bg-rose-100 text-rose-800'
                    : 'bg-amber-100 text-amber-800',
                )}>
                  {cycleStatus.reminderSeverity === 'overdue' ? 'Quá hạn trả lãi' : 'Chưa trả lãi tháng này'}
                </Badge>
              )}
            </CardHeader>
            <CardContent className="p-4">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div>
                  <p className="text-xs text-slate-500">Ngày sao kê</p>
                  <p className="mt-0.5 text-sm font-semibold text-slate-900">
                    {debt.statement_day ? `Ngày ${debt.statement_day} hàng tháng` : 'Chưa cài'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Hạn trả lãi tháng</p>
                  <p className="mt-0.5 text-sm font-semibold text-slate-900">
                    {cycleStatus.nextDueDate ? formatDate(cycleStatus.nextDueDate) : (debt.payment_due_day ? `Ngày ${debt.payment_due_day}` : 'Chưa cài')}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Lãi ước tính tháng</p>
                  <p className="mt-0.5 text-sm font-bold tabular-nums text-amber-700">
                    {formatCurrency(cycleStatus.monthlyInterestEstimate)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Tổng lãi đã trả</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-slate-800">
                    {formatCurrency(Number(debt.interest_paid_total) || 0)}
                  </p>
                </div>
              </div>
              {!cycleStatus.isInterestPaidForMonth && debt.status === 'active' ? (
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                  <Button
                    type="button"
                    size="sm"
                    disabled={busyPeriodKey === `credit-${currentMonth}`}
                    onClick={() => void handleOneTapConfirm({
                      key: `credit-${currentMonth}`,
                      kind: 'interest',
                      amount: cycleStatus.monthlyInterestEstimate,
                      periodMonth: currentMonth,
                      note: `Thanh toán lãi tháng ${currentMonth}`,
                    })}
                    className="rounded-xl bg-amber-600 text-xs font-semibold text-white hover:bg-amber-700"
                  >
                    <CheckCircle2 className="size-3.5" />
                    {cycleStatus.monthlyInterestEstimate > 0
                      ? `Xác nhận đã trả lãi (${formatCurrency(cycleStatus.monthlyInterestEstimate)})`
                      : 'Nhập & xác nhận đã trả lãi'}
                  </Button>
                </div>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        {/* Installment Schedule */}
        {debtType === 'installment' ? (
          <Card className="rounded-2xl border-sky-200 bg-white shadow-2xs xl:col-span-2">
            <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-sky-100 bg-sky-50/40 p-4">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold text-sky-950">
                <Layers className="size-4 text-sky-600" />
                Kế hoạch trả góp ({installmentPlan.filter((i) => i.status === 'paid').length}/{installmentPlan.length} kỳ)
              </CardTitle>
              <span className="text-xs font-medium text-sky-800 tabular-nums">
                {debt.installment_amount ? `${formatCurrency(debt.installment_amount)}/tháng` : ''}
              </span>
            </CardHeader>
            <CardContent className="p-0">
              {installmentPlan.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  Chỉnh sửa khoản nợ để thiết lập số kỳ &amp; số tiền trả góp hàng tháng.
                </p>
              ) : (
                <div className="max-h-[420px] overflow-y-auto overscroll-contain">
                  <div className="divide-y divide-slate-100">
                    {installmentPlan.map((item) => {
                      const remainingPeriod = Math.max(0, item.plannedAmount - item.paidAmount);
                      const periodKey = `inst-${item.index}-${item.periodMonth}`;
                      return (
                        <div key={periodKey} className="flex items-center justify-between gap-3 px-4 py-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-slate-900">Kỳ {item.index}</span>
                              <span className="text-xs text-slate-500">({item.periodMonth})</span>
                              <span
                                className={cn(
                                  'rounded-md px-1.5 py-0.5 text-[10px] font-semibold',
                                  item.status === 'paid'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : item.status === 'overdue'
                                      ? 'bg-rose-100 text-rose-700'
                                      : item.status === 'due_soon'
                                        ? 'bg-amber-100 text-amber-800'
                                        : 'bg-slate-100 text-slate-600',
                                )}
                              >
                                {item.status === 'paid'
                                  ? 'Đã thanh toán'
                                  : item.status === 'overdue'
                                    ? 'Quá hạn'
                                    : item.status === 'due_soon'
                                      ? 'Sắp đến hạn'
                                      : 'Chưa tới kỳ'}
                              </span>
                            </div>
                            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                              <CalendarClock className="size-3" /> Hạn {formatDate(item.dueDate)}
                              {item.paidAmount > 0 && item.status !== 'paid'
                                ? ` · Đã đóng ${formatCurrency(item.paidAmount)}`
                                : ''}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="text-sm font-semibold tabular-nums text-slate-800">
                              {formatCurrency(item.plannedAmount)}
                            </span>
                            {item.status !== 'paid' && debt.status === 'active' ? (
                              <Button
                                type="button"
                                size="sm"
                                disabled={busyPeriodKey === periodKey}
                                onClick={() => void handleOneTapConfirm({
                                  key: periodKey,
                                  kind: 'installment',
                                  amount: remainingPeriod,
                                  periodMonth: item.periodMonth,
                                  installmentIndex: item.index,
                                  note: `Đã thanh toán trả góp kỳ ${item.index}/${installmentPlan.length} (${item.periodMonth})`,
                                })}
                                className="h-8 rounded-lg bg-[#00bc7c] px-2.5 text-[11px] font-semibold text-white hover:bg-[#00a970]"
                              >
                                {busyPeriodKey === periodKey ? '...' : 'Đã trả'}
                              </Button>
                            ) : (
                              <CheckCircle2 className="size-4 text-emerald-600" />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        ) : null}

        {/* Jars Section */}
        <Card className="rounded-2xl border-border bg-white shadow-2xs">
          <CardHeader className="flex flex-row items-center justify-between p-4 pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-medium">
              <PiggyBank className="size-4 text-rose-500" /> Hũ kế hoạch trả nợ theo tháng
            </CardTitle>
            <Dialog open={isJarOpen} onOpenChange={setIsJarOpen}>
              <DialogTrigger asChild>
                <Button variant="ghost" size="sm" className="h-8 rounded-lg text-xs">Cập nhật</Button>
              </DialogTrigger>
              <DialogContent className="max-w-sm rounded-2xl">
                <DialogHeader>
                  <DialogTitle>Cập nhật hũ tháng {newJar.month}</DialogTitle>
                </DialogHeader>
                <form onSubmit={jarForm.handleSubmit(handleAddJar)} noValidate className="mt-2 space-y-4">
                  <div className="space-y-2">
                    <Label>Tháng</Label>
                    <MonthPicker
                      month={newJar.month ?? currentMonth}
                      onChange={(value) => jarForm.setValue('month', value, { shouldValidate: true })}
                      className="h-11 w-full bg-white font-medium"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="jar-target">Mục tiêu để dành</Label>
                    <Input
                      id="jar-target"
                      type="text"
                      inputMode="numeric"
                      className="tabular-nums"
                      value={newJar.target_amount ?? ''}
                      aria-invalid={Boolean(jarForm.formState.errors.target_amount)}
                      onChange={(event) => jarForm.setValue('target_amount', formatMoneyInput(event.target.value), { shouldValidate: true })}
                    />
                    {jarForm.formState.errors.target_amount?.message ? (
                      <p role="alert" className="text-xs text-red-600">{jarForm.formState.errors.target_amount.message}</p>
                    ) : null}
                  </div>
                  <Button type="submit" className="h-11 w-full rounded-xl font-semibold">Lưu</Button>
                </form>
              </DialogContent>
            </Dialog>
          </CardHeader>
          <CardContent className="p-4 pt-2">
            {jars.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">Chưa có kế hoạch tiết kiệm theo tháng</p>
            ) : (
              <div className="space-y-4">
                {jars.map((jar) => {
                  const targetAmount = Number(jar.planned_amount ?? jar.target_amount) || 0;
                  const savedAmount = Number(jar.actual_paid ?? jar.saved_amount) || 0;
                  const jarProg = getPercentage(savedAmount, targetAmount);
                  return (
                    <div key={jar.id} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium">Tháng {jar.month}</span>
                        <span className="tabular-nums text-muted-foreground">{formatCurrency(savedAmount)} / {formatCurrency(targetAmount)}</span>
                      </div>
                      <Progress value={jarProg} className="h-1.5" indicatorColor="bg-rose-500" />
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Payment History */}
        <Card className="rounded-2xl border-border bg-white shadow-2xs">
          <CardHeader className="p-4 pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-medium">
              <History className="size-4 text-primary" /> Lịch sử thanh toán ({payments.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {payments.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">Chưa có lịch sử giao dịch</p>
            ) : (
              <ScrollArea className="h-[260px]">
                <div className="divide-y divide-border">
                  {payments.map((p) => {
                    const pKind = p.payment_kind ?? 'principal';
                    return (
                      <div key={p.id} className="flex items-center justify-between gap-3 p-4 transition-colors hover:bg-accent/30">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className={cn(
                            'flex size-8 shrink-0 items-center justify-center rounded-full',
                            pKind === 'interest'
                              ? 'bg-amber-500/10 text-amber-600'
                              : pKind === 'installment'
                                ? 'bg-sky-500/10 text-sky-600'
                                : 'bg-emerald-500/10 text-emerald-600',
                          )}>
                            <FileText className="size-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="truncate text-sm font-medium">{p.note || actionLabel}</p>
                              <span className={cn(
                                'rounded px-1.5 py-0.5 text-[10px] font-semibold',
                                pKind === 'interest'
                                  ? 'bg-amber-50 text-amber-800'
                                  : pKind === 'installment'
                                    ? 'bg-sky-50 text-sky-800'
                                    : 'bg-slate-100 text-slate-600',
                              )}>
                                {pKind === 'interest'
                                  ? `Lãi${p.period_month ? ` ${p.period_month}` : ''}`
                                  : pKind === 'installment'
                                    ? `Trả góp${p.installment_index ? ` #${p.installment_index}` : ''}`
                                    : 'Gốc'}
                              </span>
                            </div>
                            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="size-3" /> {formatDate(p.payment_date || p.date || '')}
                              </span>
                              {p.account_name ? <span>· {p.account_name}</span> : null}
                              {p.expense_id ? <span className="text-emerald-700">· Đã đồng bộ ví</span> : null}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <div className="text-sm font-semibold tabular-nums text-emerald-600">
                            +{formatCurrency(p.amount)}
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Xóa lần thanh toán này"
                            onClick={() => void handleDeletePayment(p.id)}
                            className="text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </ScrollArea>
            )}
          </CardContent>
        </Card>
      </div>

      <DebtFormDialog
        open={isEditOpen}
        onOpenChange={setIsEditOpen}
        accounts={accounts}
        editingDebt={editableDebt}
        onSaved={async () => {
          await mutate();
        }}
      />

      <DebtDeleteDialog
        open={isDeleteOpen}
        onOpenChange={setIsDeleteOpen}
        debtId={debt.id}
        debtName={debt.name}
        onDeleted={() => {
          router.push('/planning?tab=debts');
        }}
      />
    </div>
  );
}
