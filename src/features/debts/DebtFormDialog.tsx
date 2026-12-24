'use client';

import { useEffect } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/useToast';
import { estimateMonthlyInterest, type DebtDirection, type DebtType, type InterestRatePeriod } from '@/features/debts/debt-schedule';
import { notifyTransactionsChanged } from '@/lib/transaction-events';
import { cn, formatCurrency, formatMoneyInput, getVietnamToday, parseMoneyInput } from '@/lib/utils';

const debtFormSchema = z
  .object({
    direction: z.enum(['payable', 'receivable']),
    debt_type: z.enum(['standard', 'credit', 'installment']),
    name: z.string().trim().min(1, 'Nhập tên khoản công nợ').max(120),
    creditor: z.string().trim().min(1, 'Nhập đối tác hoặc ngân hàng').max(120),
    total_amount: z.string().refine((value) => parseMoneyInput(value) > 0, 'Số tiền phải lớn hơn 0'),
    interest_rate: z.string(),
    interest_rate_period: z.enum(['monthly', 'yearly']),
    statement_day: z.string(),
    payment_due_day: z.string(),
    installment_months: z.string(),
    installment_amount: z.string(),
    remind_days_before: z.string(),
    account_id: z.string(),
    start_date: z.string().min(1, 'Chọn ngày bắt đầu'),
    due_date: z.string(),
    note: z.string().max(500, 'Ghi chú tối đa 500 ký tự'),
    sync_initial_transaction: z.boolean(),
  })
  .refine((value) => !value.due_date || value.due_date >= value.start_date, {
    path: ['due_date'],
    message: 'Hạn thanh toán phải từ ngày bắt đầu trở đi',
  });

type DebtFormValues = z.infer<typeof debtFormSchema>;

export interface DebtEditableItem {
  id: string | number;
  direction?: DebtDirection;
  debt_type?: DebtType;
  account_id?: number | null;
  name: string;
  creditor: string;
  total_amount: number;
  interest_rate?: number;
  interest_rate_period?: InterestRatePeriod;
  statement_day?: number;
  payment_due_day?: number;
  installment_months?: number;
  installment_amount?: number;
  remind_days_before?: number;
  start_date?: string;
  due_date?: string;
  note?: string;
}

export interface DebtAccountOption {
  id: number;
  name: string;
  is_default?: boolean;
}

interface DebtFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: DebtAccountOption[];
  editingDebt?: DebtEditableItem | null;
  defaultDirection?: DebtDirection;
  onSaved: (createdOrUpdatedDirection: DebtDirection) => void | Promise<void>;
}

function buildDefaultValues(
  editingDebt: DebtEditableItem | null | undefined,
  accounts: DebtAccountOption[],
  defaultDirection: DebtDirection,
): DebtFormValues {
  const defAcc = accounts.find((a) => a.is_default) ?? accounts[0];
  if (editingDebt) {
    return {
      direction: editingDebt.direction ?? 'payable',
      debt_type: editingDebt.debt_type ?? 'standard',
      name: editingDebt.name,
      creditor: editingDebt.creditor,
      total_amount: formatMoneyInput(editingDebt.total_amount),
      interest_rate: editingDebt.interest_rate ? String(editingDebt.interest_rate) : '',
      interest_rate_period: editingDebt.interest_rate_period ?? (editingDebt.debt_type === 'credit' ? 'monthly' : 'yearly'),
      statement_day: editingDebt.statement_day ? String(editingDebt.statement_day) : '',
      payment_due_day: editingDebt.payment_due_day ? String(editingDebt.payment_due_day) : '',
      installment_months: editingDebt.installment_months ? String(editingDebt.installment_months) : '',
      installment_amount: editingDebt.installment_amount ? formatMoneyInput(editingDebt.installment_amount) : '',
      remind_days_before: String(editingDebt.remind_days_before ?? 3),
      account_id: editingDebt.account_id ? String(editingDebt.account_id) : (defAcc ? String(defAcc.id) : ''),
      start_date: editingDebt.start_date || getVietnamToday(),
      due_date: editingDebt.due_date || '',
      note: editingDebt.note || '',
      sync_initial_transaction: false,
    };
  }
  return {
    direction: defaultDirection,
    debt_type: 'standard',
    name: '',
    creditor: '',
    total_amount: '',
    interest_rate: '',
    interest_rate_period: 'yearly',
    statement_day: '',
    payment_due_day: '',
    installment_months: '',
    installment_amount: '',
    remind_days_before: '3',
    account_id: defAcc ? String(defAcc.id) : '',
    start_date: getVietnamToday(),
    due_date: '',
    note: '',
    sync_initial_transaction: true,
  };
}

export function DebtFormDialog({
  open,
  onOpenChange,
  accounts,
  editingDebt,
  defaultDirection = 'payable',
  onSaved,
}: DebtFormDialogProps) {
  const isEditing = Boolean(editingDebt);
  const { showToast } = useToast();

  const {
    register,
    handleSubmit,
    setValue,
    control,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<DebtFormValues>({
    resolver: zodResolver(debtFormSchema),
    defaultValues: buildDefaultValues(editingDebt, accounts, defaultDirection),
  });

  const formValues = useWatch({ control });

  useEffect(() => {
    if (open) {
      reset(buildDefaultValues(editingDebt, accounts, defaultDirection));
    }
  }, [open, editingDebt, accounts, defaultDirection, reset]);

  const totalAmountNum = parseMoneyInput(formValues.total_amount ?? '');
  const interestRateNum = Number(formValues.interest_rate || 0) || 0;
  const interestPeriod: InterestRatePeriod = formValues.interest_rate_period === 'monthly' ? 'monthly' : 'yearly';
  const monthlyInterestPreview = estimateMonthlyInterest(totalAmountNum, interestRateNum, interestPeriod);
  const monthsNum = Number(formValues.installment_months || 0) || 0;

  const handleDebtTypeChange = (nextType: DebtType) => {
    setValue('debt_type', nextType, { shouldValidate: true });
    if (nextType === 'credit') {
      setValue('interest_rate_period', 'monthly');
    } else if (nextType === 'standard' && formValues.debt_type === 'credit') {
      setValue('interest_rate_period', 'yearly');
    }
    if (nextType === 'installment' && totalAmountNum > 0 && monthsNum > 0 && !formValues.installment_amount) {
      setValue('installment_amount', formatMoneyInput(Math.round(totalAmountNum / monthsNum)));
    }
  };

  const handleFormSubmit = async (values: DebtFormValues) => {
    const payload = {
      direction: values.direction,
      debt_type: values.direction === 'receivable' ? 'standard' : values.debt_type,
      name: values.name.trim(),
      creditor: values.creditor.trim(),
      total_amount: parseMoneyInput(values.total_amount),
      interest_rate: values.interest_rate ? Number(values.interest_rate) : 0,
      interest_rate_period: values.interest_rate_period,
      statement_day: values.statement_day ? Math.min(31, Math.max(0, Number(values.statement_day))) : 0,
      payment_due_day: values.payment_due_day ? Math.min(31, Math.max(0, Number(values.payment_due_day))) : 0,
      installment_months: values.installment_months ? Math.max(0, Number(values.installment_months)) : 0,
      installment_amount: values.installment_amount ? parseMoneyInput(values.installment_amount) : 0,
      remind_days_before: values.remind_days_before ? Math.min(30, Math.max(0, Number(values.remind_days_before))) : 3,
      account_id: values.account_id ? Number(values.account_id) : null,
      start_date: values.start_date,
      due_date: values.due_date || '',
      note: values.note.trim(),
      ...(isEditing ? {} : { sync_initial_transaction: values.sync_initial_transaction }),
    };

    try {
      const url = isEditing && editingDebt ? `/api/debts/${editingDebt.id}` : '/api/debts';
      const method = isEditing ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const result = (await res.json().catch(() => ({}))) as { error?: string };
        showToast(result.error || 'Không thể lưu khoản công nợ', 'error');
        return;
      }

      showToast(
        isEditing
          ? 'Đã cập nhật khoản công nợ'
          : values.sync_initial_transaction
            ? 'Đã thêm công nợ & đồng bộ vào ví'
            : 'Đã thêm công nợ mới',
      );
      onOpenChange(false);
      notifyTransactionsChanged();
      await onSaved(values.direction);
    } catch {
      showToast('Lỗi khi lưu khoản công nợ', 'error');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="grid max-h-[calc(100dvh-1rem)] w-[min(520px,calc(100vw-1rem))] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-2xl p-0 sm:max-h-[calc(100dvh-2rem)] sm:max-w-[min(520px,calc(100vw-2rem))]">
        <DialogHeader className="border-b border-slate-200 px-5 py-4 pr-14">
          <DialogTitle>{isEditing ? 'Chỉnh sửa công nợ' : 'Thêm công nợ mới'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(handleFormSubmit)} noValidate className="grid min-h-0 grid-rows-[minmax(0,1fr)_auto]">
          <div className="min-h-0 space-y-4 overflow-y-auto px-5 py-5">
            <div className="space-y-2">
              <Label>Loại giao dịch</Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setValue('direction', 'payable', { shouldValidate: true })}
                  className={cn(
                    'rounded-xl border px-3 py-2.5 text-xs font-semibold transition',
                    formValues.direction === 'payable'
                      ? 'border-rose-300 bg-rose-50 text-rose-800'
                      : 'border-slate-200 bg-white text-slate-600',
                  )}
                >
                  Tôi đi vay (Phải trả)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setValue('direction', 'receivable', { shouldValidate: true });
                    setValue('debt_type', 'standard');
                  }}
                  className={cn(
                    'rounded-xl border px-3 py-2.5 text-xs font-semibold transition',
                    formValues.direction === 'receivable'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-white text-slate-600',
                  )}
                >
                  Tôi cho vay (Phải thu)
                </button>
              </div>
            </div>

            {formValues.direction === 'payable' ? (
              <div className="space-y-2">
                <Label>Hình thức khoản vay</Label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'standard' as const, label: 'Vay thường' },
                    { id: 'credit' as const, label: 'Vay tín dụng' },
                    { id: 'installment' as const, label: 'Trả góp' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleDebtTypeChange(opt.id)}
                      className={cn(
                        'rounded-xl border px-2.5 py-2 text-xs font-semibold transition',
                        formValues.debt_type === opt.id
                          ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="debt-name">Tên khoản công nợ</Label>
                <Input
                  id="debt-name"
                  placeholder={
                    formValues.debt_type === 'credit'
                      ? 'VD: Thẻ VPBank, Vay tín chấp...'
                      : formValues.debt_type === 'installment'
                        ? 'VD: Trả góp iPhone, Xe máy...'
                        : formValues.direction === 'receivable'
                          ? 'VD: Cho bạn An mượn...'
                          : 'VD: Mượn vợ, Vay mua xe...'
                  }
                  aria-invalid={Boolean(errors.name)}
                  {...register('name')}
                />
                {errors.name ? <FieldError message={errors.name.message} /> : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor="debt-creditor">
                  {formValues.direction === 'receivable' ? 'Người vay' : 'Chủ nợ / Ngân hàng'}
                </Label>
                <Input
                  id="debt-creditor"
                  placeholder={formValues.direction === 'receivable' ? 'VD: Bạn An, Anh Minh...' : 'VD: Vợ, VPBank, FE Credit...'}
                  aria-invalid={Boolean(errors.creditor)}
                  {...register('creditor')}
                />
                {errors.creditor ? <FieldError message={errors.creditor.message} /> : null}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="debt-total">Tổng số tiền gốc</Label>
                <Input
                  id="debt-total"
                  type="text"
                  inputMode="numeric"
                  className="tabular-nums"
                  placeholder="2.000.000"
                  aria-invalid={Boolean(errors.total_amount)}
                  value={formValues.total_amount ?? ''}
                  onChange={(event) => {
                    const formatted = formatMoneyInput(event.target.value);
                    setValue('total_amount', formatted, { shouldValidate: true });
                    if (formValues.debt_type === 'installment' && monthsNum > 0) {
                      const nextMonthly = Math.round(parseMoneyInput(formatted) / monthsNum);
                      if (nextMonthly > 0) setValue('installment_amount', formatMoneyInput(nextMonthly));
                    }
                  }}
                />
                {errors.total_amount ? <FieldError message={errors.total_amount.message} /> : null}
              </div>
              {accounts.length > 0 ? (
                <div className="space-y-2">
                  <Label htmlFor="debt-account">Ví mặc định</Label>
                  <Select value={formValues.account_id || ''} onValueChange={(v) => setValue('account_id', v)}>
                    <SelectTrigger id="debt-account" className="h-10 rounded-xl bg-white">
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
            </div>

            {/* Credit loan settings */}
            {formValues.direction === 'payable' && formValues.debt_type === 'credit' ? (
              <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50/60 p-3.5">
                <p className="text-xs font-semibold text-amber-900">Thông tin sao kê &amp; lãi tín dụng hàng tháng</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="credit-rate" className="text-xs">Lãi suất (%)</Label>
                    <div className="flex gap-1.5">
                      <Input
                        id="credit-rate"
                        type="number"
                        min="0"
                        step="0.01"
                        className="h-9 bg-white tabular-nums"
                        placeholder="1.8"
                        {...register('interest_rate')}
                      />
                      <Select
                        value={interestPeriod}
                        onValueChange={(v) => setValue('interest_rate_period', v === 'yearly' ? 'yearly' : 'monthly')}
                      >
                        <SelectTrigger className="h-9 w-[108px] shrink-0 bg-white text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="min-w-[128px]">
                          <SelectItem value="monthly">/ tháng</SelectItem>
                          <SelectItem value="yearly">/ năm</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="credit-remind" className="text-xs">Nhắc trước (ngày)</Label>
                    <Input
                      id="credit-remind"
                      type="number"
                      min="0"
                      max="30"
                      className="h-9 bg-white tabular-nums"
                      placeholder="3"
                      {...register('remind_days_before')}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="statement-day" className="text-xs">Ngày sao kê hàng tháng</Label>
                    <Input
                      id="statement-day"
                      type="number"
                      min="1"
                      max="31"
                      className="h-9 bg-white tabular-nums"
                      placeholder="VD: 15"
                      {...register('statement_day')}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="credit-due-day" className="text-xs">Ngày hạn trả lãi</Label>
                    <Input
                      id="credit-due-day"
                      type="number"
                      min="1"
                      max="31"
                      className="h-9 bg-white tabular-nums"
                      placeholder="VD: 25"
                      {...register('payment_due_day')}
                    />
                  </div>
                </div>
                {monthlyInterestPreview > 0 ? (
                  <p className="text-xs font-medium text-amber-900">
                    Ước tính tiền lãi/tháng: <strong className="tabular-nums">{formatCurrency(monthlyInterestPreview)}</strong>
                  </p>
                ) : null}
              </div>
            ) : null}

            {/* Installment plan settings */}
            {formValues.direction === 'payable' && formValues.debt_type === 'installment' ? (
              <div className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50/60 p-3.5">
                <p className="text-xs font-semibold text-sky-900">Kế hoạch trả góp hàng tháng</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="inst-months" className="text-xs">Số kỳ trả góp (tháng)</Label>
                    <Input
                      id="inst-months"
                      type="number"
                      min="1"
                      max="360"
                      className="h-9 bg-white tabular-nums"
                      placeholder="VD: 12"
                      value={formValues.installment_months ?? ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setValue('installment_months', val);
                        const m = Number(val);
                        if (m > 0 && totalAmountNum > 0) {
                          setValue('installment_amount', formatMoneyInput(Math.round(totalAmountNum / m)));
                        }
                      }}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="inst-amount" className="text-xs">Số tiền góp mỗi tháng</Label>
                    <Input
                      id="inst-amount"
                      type="text"
                      inputMode="numeric"
                      className="h-9 bg-white tabular-nums"
                      placeholder="1.500.000"
                      value={formValues.installment_amount ?? ''}
                      onChange={(e) => setValue('installment_amount', formatMoneyInput(e.target.value))}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="inst-due-day" className="text-xs">Ngày đóng hàng tháng</Label>
                    <Input
                      id="inst-due-day"
                      type="number"
                      min="1"
                      max="31"
                      className="h-9 bg-white tabular-nums"
                      placeholder="VD: 10"
                      {...register('payment_due_day')}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="inst-remind" className="text-xs">Nhắc trước (ngày)</Label>
                    <Input
                      id="inst-remind"
                      type="number"
                      min="0"
                      max="30"
                      className="h-9 bg-white tabular-nums"
                      placeholder="3"
                      {...register('remind_days_before')}
                    />
                  </div>
                </div>
              </div>
            ) : null}

            {/* Standard interest option */}
            {formValues.debt_type === 'standard' ? (
              <div className="space-y-2">
                <Label htmlFor="std-interest">Lãi suất (nếu có)</Label>
                <div className="flex gap-2">
                  <Input
                    id="std-interest"
                    type="number"
                    min="0"
                    step="0.01"
                    className="tabular-nums"
                    placeholder="0"
                    {...register('interest_rate')}
                  />
                  <Select
                    value={interestPeriod}
                    onValueChange={(v) => setValue('interest_rate_period', v === 'monthly' ? 'monthly' : 'yearly')}
                  >
                    <SelectTrigger className="w-28 shrink-0 bg-white text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="yearly">% / năm</SelectItem>
                      <SelectItem value="monthly">% / tháng</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <DatePicker
                  id="debt_start_date"
                  label="Ngày bắt đầu"
                  clearable={false}
                  value={formValues.start_date ?? getVietnamToday()}
                  onChange={(value) => setValue('start_date', value || getVietnamToday(), { shouldValidate: true })}
                  invalid={Boolean(errors.start_date)}
                />
                {errors.start_date ? <FieldError message={errors.start_date.message} /> : null}
              </div>
              <div className="space-y-2">
                <DatePicker
                  id="debt_due_date"
                  label="Hạn trả (không bắt buộc)"
                  placeholder="Để trống nếu chưa rõ"
                  value={formValues.due_date ?? ''}
                  min={formValues.start_date ?? getVietnamToday()}
                  onChange={(value) => setValue('due_date', value, { shouldValidate: true })}
                  invalid={Boolean(errors.due_date)}
                />
                {errors.due_date ? <FieldError message={errors.due_date.message} /> : null}
              </div>
            </div>

            {!isEditing ? (
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
                <div>
                  <p className="font-semibold text-slate-800">Đồng bộ giao dịch vào ví ngay</p>
                  <p className="text-slate-500">
                    {formValues.direction === 'payable'
                      ? `Cộng +${formatCurrency(totalAmountNum)} vào số dư ví`
                      : `Trừ −${formatCurrency(totalAmountNum)} khỏi số dư ví (ghi nhận khoản chi cho vay)`}
                  </p>
                </div>
                <Switch
                  checked={Boolean(formValues.sync_initial_transaction)}
                  onCheckedChange={(checked) => setValue('sync_initial_transaction', checked)}
                />
              </label>
            ) : null}

            <div className="space-y-2">
              <Label htmlFor="debt-note">Ghi chú</Label>
              <Input id="debt-note" placeholder="Thêm thông tin nếu cần" {...register('note')} />
            </div>
          </div>

          <div className="border-t border-slate-200 bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
            <Button type="submit" disabled={isSubmitting} className="h-11 w-full rounded-xl font-semibold">
              {isSubmitting ? 'Đang lưu...' : isEditing ? 'Lưu thay đổi' : 'Thêm công nợ'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FieldError({ message }: { message?: string }) {
  return message ? <p role="alert" className="text-xs font-medium text-red-600">{message}</p> : null;
}
