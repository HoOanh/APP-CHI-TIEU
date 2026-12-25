'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { splitPayment, type MonthTask } from '@/features/debts/debt-plan';
import { useToast } from '@/hooks/useToast';
import { notifyTransactionsChanged } from '@/lib/transaction-events';
import { formatCurrency, formatMoneyInput, getVietnamToday, parseMoneyInput } from '@/lib/utils';

const KIND_LABELS = { interest: 'Tiền lãi', installment: 'Kỳ trả góp', principal: 'Trả gốc' };

export function PayDebtDialog({ task, month, onClose }: { task: MonthTask; month: string; onClose: () => void }) {
  const { showToast } = useToast();
  const [amountText, setAmountText] = useState(() => formatMoneyInput(task.due));
  const [isSaving, setIsSaving] = useState(false);
  const amount = parseMoneyInput(amountText);
  const max = task.interestDue + Math.round(task.debt.remainingNow);
  const parts = splitPayment(task, amount);

  async function pay() {
    setIsSaving(true);
    let recorded = 0;
    try {
      for (const part of parts) {
        const response = await fetch(`/api/debts/${task.debt.id}/payments`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ amount: part.amount, payment_date: getVietnamToday(), payment_kind: part.kind, period_month: month, sync_to_expense: true }),
        });
        if (!response.ok) {
          const body = await response.json().catch(() => ({})) as { error?: string };
          throw new Error(body.error ?? 'Chưa ghi được khoản trả');
        }
        recorded += part.amount;
      }
      showToast(`Đã ghi trả ${formatCurrency(recorded)} cho ${task.debt.name}`, 'success');
      onClose();
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Chưa ghi được khoản trả';
      // Lãi và gốc là hai lần ghi; nói rõ phần nào đã vào sổ để không ghi trùng.
      showToast(recorded > 0 ? `Mới ghi được ${formatCurrency(recorded)}. ${reason}` : reason, 'error');
      if (recorded > 0) onClose();
    } finally {
      if (recorded > 0) notifyTransactionsChanged();
      setIsSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !isSaving) onClose(); }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Đã trả {task.debt.name}</DialogTitle>
          <DialogDescription>App ghi một khoản chi hôm nay và trừ vào số nợ.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => { event.preventDefault(); void pay(); }}>
          <Label htmlFor="pay-amount" className="text-[13px] text-slate-700">Số tiền đã trả</Label>
          <Input id="pay-amount" inputMode="numeric" autoFocus value={amountText} onChange={(event) => setAmountText(formatMoneyInput(event.target.value))} className="mt-1.5 h-12 rounded-xl text-xl font-semibold md:text-xl" />
          {amount > max ? <p role="alert" className="mt-2 text-[13px] leading-5 text-[#d11a3f]">Khoản này chỉ còn {formatCurrency(max)}.</p> : null}
          {amount <= max && parts.length > 1 ? (
            <ul className="mt-2 space-y-0.5 text-[13px] leading-5 text-slate-600">
              {parts.map((part) => <li key={part.kind} className="flex justify-between"><span>{KIND_LABELS[part.kind]}</span><span className="tabular-nums">{formatCurrency(part.amount)}</span></li>)}
            </ul>
          ) : null}
          <Button type="submit" disabled={isSaving || amount <= 0 || amount > max} className="mt-4 h-11 w-full rounded-xl bg-[#00805a] font-semibold hover:bg-[#00704d]">
            {isSaving ? 'Đang ghi…' : 'Ghi đã trả'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
