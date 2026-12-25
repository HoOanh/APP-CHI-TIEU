import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { CardHeader, SectionCard } from '@/components/shared/SectionCard';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import type { PaymentRecord } from '@/features/debts/types';
import { formatCurrency, formatDate } from '@/lib/utils';

interface PaymentHistoryProps {
  payments: PaymentRecord[];
  isReceivable: boolean;
  onDelete: (id: PaymentRecord['id']) => Promise<void>;
}

function kindLabel(payment: PaymentRecord, isReceivable: boolean): string {
  if (isReceivable) return 'Thu nợ';
  if (payment.payment_kind === 'interest') {
    const [year, month] = (payment.period_month ?? '').split('-');
    return month ? `Trả lãi tháng ${Number(month)}/${year}` : 'Trả lãi';
  }
  if (payment.payment_kind === 'installment') {
    return payment.installment_index ? `Trả góp kỳ ${payment.installment_index}` : 'Trả góp';
  }
  return 'Trả gốc';
}

export function PaymentHistory({ payments, isReceivable, onDelete }: PaymentHistoryProps) {
  const [deleting, setDeleting] = useState<PaymentRecord | null>(null);

  return (
    <SectionCard>
      <CardHeader title="Lịch sử thanh toán" note={payments.length > 0 ? `${payments.length} lần` : undefined} />
      {payments.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-slate-500">Chưa có lần thanh toán nào</p>
      ) : (
        <ul className="-mr-2 mt-2 max-h-[380px] divide-y divide-slate-100 overflow-y-auto overscroll-contain pr-2">
          {payments.map((payment) => {
            const label = kindLabel(payment, isReceivable);
            const details = [
              formatDate(payment.payment_date || payment.date || ''),
              payment.account_name,
              payment.expense_id ? null : 'không ghi vào ví',
            ].filter(Boolean);
            return (
              <li key={payment.id} className="flex items-center gap-2 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 truncate text-[15px] font-medium leading-[22px] text-slate-900">{label}</p>
                    <p className="shrink-0 text-[15px] font-semibold leading-[22px] tabular-nums text-slate-900">{formatCurrency(payment.amount)}</p>
                  </div>
                  <p className="text-[13px] leading-5 text-slate-500">{details.join(', ')}</p>
                  {payment.note ? <p className="break-words text-[13px] leading-5 text-slate-500">{payment.note}</p> : null}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Xóa lần thanh toán ${formatCurrency(payment.amount)}`}
                  onClick={() => setDeleting(payment)}
                  className="-mr-2 size-10 shrink-0 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="size-4" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      <AlertDialog open={deleting !== null} onOpenChange={(open) => { if (!open) setDeleting(null); }}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Xóa lần thanh toán này?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting ? `${formatCurrency(deleting.amount)} sẽ được tính lại vào khoản nợ.` : ''}
              {deleting?.expense_id ? ' Giao dịch tương ứng trong ví cũng bị xóa.' : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Hủy</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => { if (deleting) void onDelete(deleting.id); }}
              className="rounded-xl bg-rose-600 text-white hover:bg-rose-700"
            >
              Xóa
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SectionCard>
  );
}
