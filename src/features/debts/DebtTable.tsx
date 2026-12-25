import Link from 'next/link';
import { ArrowDownLeft, CheckCircle2, CreditCard, Edit, Eye, HandCoins, Layers, Trash2, type LucideIcon } from 'lucide-react';
import { Meter } from '@/components/shared/SectionCard';
import { Button, buttonVariants } from '@/components/ui/button';
import { diffCalendarDays, estimateMonthlyInterest } from '@/features/debts/debt-schedule';
import type { DebtRow, QuickPayInput } from '@/features/debts/types';
import { NOTE_COLORS } from '@/lib/money-colors';
import { cn, formatCurrency, formatDate, getPercentage } from '@/lib/utils';

interface DebtTableProps {
  debts: DebtRow[];
  today: string;
  currentMonth: string;
  payingKey: string | null;
  onPay: (input: QuickPayInput) => void;
  onEdit: (debt: DebtRow) => void;
  onDelete: (debt: DebtRow) => void;
}

const [BLUE, GOLD, , GREEN, BRICK] = NOTE_COLORS;

function debtKind(debt: DebtRow): { label: string; icon: LucideIcon; color: string } {
  if (debt.direction === 'receivable') return { label: 'Cho vay', icon: ArrowDownLeft, color: GREEN };
  if (debt.debt_type === 'credit') return { label: 'Tín dụng', icon: CreditCard, color: GOLD };
  if (debt.debt_type === 'installment') return { label: 'Trả góp', icon: Layers, color: BLUE };
  return { label: 'Đi vay', icon: HandCoins, color: BRICK };
}

interface PeriodInfo {
  main: string;
  sub: string;
  tone: 'normal' | 'muted' | 'late';
  /** null khi khoản này không trả theo kỳ. */
  pay: { label: string; paid: boolean; input: QuickPayInput } | null;
}

function periodInfo(debt: DebtRow, remaining: number, today: string, currentMonth: string): PeriodInfo {
  const rate = debt.interest_rate > 0
    ? `${String(debt.interest_rate).replace('.', ',')}%/${debt.interest_rate_period === 'monthly' ? 'tháng' : 'năm'}`
    : '';
  const base = { debtId: debt.id, debtName: debt.name, periodMonth: currentMonth, accountId: debt.account_id };

  if (debt.debt_type === 'credit') {
    const interest = estimateMonthlyInterest(remaining, debt.interest_rate, debt.interest_rate_period ?? 'monthly');
    return {
      main: interest > 0 ? `Lãi ~${formatCurrency(interest)}` : 'Chưa đặt lãi suất',
      sub: [rate, debt.payment_due_day ? `hạn ngày ${debt.payment_due_day}` : ''].filter(Boolean).join(', '),
      tone: interest > 0 ? 'normal' : 'muted',
      pay: {
        label: 'Trả lãi',
        paid: (Number(debt.current_month_interest_paid) || 0) > 0,
        input: { ...base, kind: 'interest', amount: interest },
      },
    };
  }

  if (debt.debt_type === 'installment') {
    const months = Number(debt.installment_months) || 0;
    const amount = Number(debt.installment_amount) || (months > 0 ? Math.round(debt.total_amount / months) : 0);
    const paidCount = Number(debt.installments_paid_count) || 0;
    const paid = (Number(debt.current_month_installment_paid) || 0) > 0;
    return {
      main: amount > 0 ? `${formatCurrency(amount)}/tháng` : 'Chưa đặt số tiền',
      sub: [
        months > 0 ? `Kỳ ${Math.min(paidCount + (paid ? 0 : 1), months)}/${months}` : '',
        debt.payment_due_day ? `hạn ngày ${debt.payment_due_day}` : '',
      ].filter(Boolean).join(', '),
      tone: amount > 0 ? 'normal' : 'muted',
      pay: { label: 'Trả kỳ này', paid, input: { ...base, kind: 'installment', amount, installmentIndex: paidCount + 1 } },
    };
  }

  if (!debt.due_date) return { main: 'Không thời hạn', sub: rate ? `Lãi ${rate}` : '', tone: 'muted', pay: null };
  const days = diffCalendarDays(debt.due_date, today) ?? 0;
  const late = debt.status === 'active' && days < 0;
  const countdown = late ? `Quá hạn ${-days} ngày` : days === 0 ? 'Hôm nay' : `Còn ${days} ngày`;
  return {
    main: `Hạn ${formatDate(debt.due_date)}`,
    sub: [debt.status === 'active' ? countdown : '', rate ? `lãi ${rate}` : ''].filter(Boolean).join(', '),
    tone: late ? 'late' : 'normal',
    pay: null,
  };
}

/** Chỉ hiện khi khung chứa đủ rộng; hẹp hơn thì trang dùng thẻ. */
export function DebtTable({ debts, today, currentMonth, payingKey, onPay, onEdit, onDelete }: DebtTableProps) {
  const isReceivable = debts[0]?.direction === 'receivable';

  return (
    <section className="hidden overflow-hidden rounded-[22px] border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] @[720px]:block">
      <table className="w-full table-fixed text-left">
        <colgroup>
          <col />
          <col className="w-[168px] @[960px]:w-[220px]" />
          <col className="w-[144px] @[960px]:w-[220px]" />
          <col className="w-[222px] @[960px]:w-[240px]" />
        </colgroup>
        <thead className="border-b border-slate-200 text-[13px] text-slate-500">
          <tr className="[&>th]:py-3 [&>th]:font-medium">
            <th scope="col" className="pl-5 pr-4">Khoản nợ</th>
            <th scope="col" className="px-4">Kỳ trả</th>
            <th scope="col" className="px-4 text-right">{isReceivable ? 'Còn phải thu' : 'Còn phải trả'}</th>
            <th scope="col" className="pl-4 pr-3"><span className="sr-only">Thao tác</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {debts.map((debt) => {
            const paid = Number(debt.paid_amount) || 0;
            const remaining = Math.max(0, debt.total_amount - paid);
            const percent = Math.round(getPercentage(paid, debt.total_amount));
            const { label, icon: Icon, color } = debtKind(debt);
            const period = periodInfo(debt, remaining, today, currentMonth);
            const places = [debt.creditor, debt.account_name].filter((part) => part && part !== debt.name);

            return (
              <tr key={debt.id} className="transition-colors hover:bg-slate-50 [&>td]:py-3.5 [&>td]:align-middle">
                <td className="pl-5 pr-4">
                  <div className="flex items-center gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl text-white" style={{ backgroundColor: color }} aria-hidden>
                      <Icon className="size-[18px]" />
                    </span>
                    <div className="min-w-0">
                      <Link href={`/debts/${debt.id}`} title={debt.name} className="line-clamp-2 break-words text-[15px] font-semibold leading-[22px] text-slate-900 hover:text-[#00805a]">
                        {debt.name}
                      </Link>
                      <p className="truncate text-[13px] leading-5 text-slate-500" title={places.join(', ')}>{[label, ...places].join(', ')}</p>
                    </div>
                  </div>
                </td>
                <td className="px-4 tabular-nums">
                  <p className={cn('text-sm font-medium leading-[22px]', period.tone === 'late' ? 'text-rose-700' : period.tone === 'muted' ? 'text-slate-500' : 'text-slate-900')}>
                    {period.main}
                  </p>
                  {period.sub ? <p className={cn('text-[13px] leading-5', period.tone === 'late' ? 'text-rose-700' : 'text-slate-500')}>{period.sub}</p> : null}
                </td>
                <td className="px-4 text-right tabular-nums">
                  <p className="text-[15px] font-semibold leading-[22px] text-slate-900">{formatCurrency(remaining)}</p>
                  {paid > 0 ? (
                    <>
                      <Meter percent={percent} className="mt-1 h-1.5" />
                      <p className="mt-1 text-[13px] leading-5 text-slate-500">{isReceivable ? 'Đã thu' : 'Đã trả'} {percent}%</p>
                    </>
                  ) : (
                    <p className="text-[13px] leading-5 text-slate-500">{isReceivable ? 'Chưa thu lần nào' : 'Chưa trả gốc'}</p>
                  )}
                </td>
                <td className="pl-4 pr-3">
                  <div className="flex items-center justify-end gap-1.5">
                    {debt.status === 'completed' ? (
                      <Done label="Đã xong" />
                    ) : period.pay?.paid ? (
                      <Done label={`Đã trả T${Number(currentMonth.slice(5))}`} />
                    ) : period.pay ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={payingKey === `${debt.id}-${period.pay.input.kind}`}
                        onClick={() => period.pay && onPay(period.pay.input)}
                        className="h-9 rounded-xl px-3 text-[13px] font-semibold"
                      >
                        {period.pay.label}
                      </Button>
                    ) : null}
                    <div className="flex shrink-0 items-center">
                      <Link
                        href={`/debts/${debt.id}`}
                        aria-label={`Xem chi tiết ${debt.name}`}
                        title="Xem chi tiết"
                        className={cn(buttonVariants({ variant: 'ghost', size: 'icon-sm' }), 'size-8 text-slate-500 hover:text-slate-900')}
                      >
                        <Eye className="size-4" />
                      </Link>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Sửa ${debt.name}`}
                        title="Chỉnh sửa"
                        onClick={() => onEdit(debt)}
                        className="size-8 text-slate-500 hover:text-slate-900"
                      >
                        <Edit className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Xóa ${debt.name}`}
                        title="Xóa"
                        onClick={() => onDelete(debt)}
                        className="size-8 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function Done({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap px-1 text-[13px] font-medium text-[#00805a]">
      <CheckCircle2 className="size-4" aria-hidden /> {label}
    </span>
  );
}
