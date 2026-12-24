'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { ChevronRight } from 'lucide-react';
import { CardHeader, HomeCard } from '@/features/home/HomeCard';
import type { HomeDebtReminder } from '@/features/home/types';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/useToast';
import { shiftDate, type JarAlert } from '@/features/home/dashboard-metrics';
import { notifyTransactionsChanged } from '@/lib/transaction-events';
import { cn, formatCurrency, formatMoneyInput, formatShortDate, getWeekdayLabel, parseMoneyInput } from '@/lib/utils';

interface PendingOccurrence {
  id: number;
  due_date: string;
  title: string;
  amount: number;
  account_name: string | null;
}

interface UpcomingCardProps {
  jarAlerts: JarAlert[];
  debts: HomeDebtReminder[];
  today: string;
  isViewer: boolean;
}

const PERIOD_LABELS: Record<string, string> = { day: 'Hôm nay', week: 'Tuần này', month: 'Tháng này' };

const fetchPending = async (url: string): Promise<PendingOccurrence[]> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Không thể tải khoản định kỳ');
  return response.json() as Promise<PendingOccurrence[]>;
};

function dueLabel(date: string, today: string): string {
  if (date < today) return 'Quá hạn';
  if (date === today) return 'Hôm nay';
  if (date === shiftDate(today, 1)) return 'Ngày mai';
  const weekday = getWeekdayLabel(date);
  return weekday.charAt(0).toUpperCase() + weekday.slice(1);
}

export function UpcomingCard({ jarAlerts, debts, today, isViewer }: UpcomingCardProps) {
  const { data: pending = [], mutate } = useSWR('/api/recurring/pending', fetchPending);
  const [selected, setSelected] = useState<PendingOccurrence | null>(null);
  const overspent = jarAlerts.filter((jar) => jar.kind === 'over');
  const others = jarAlerts.filter((jar) => jar.kind !== 'over');

  if (jarAlerts.length + debts.length + pending.length === 0) return null;

  return (
    <HomeCard className="pb-1.5">
      <CardHeader title="Sắp tới và cần chú ý" />
      <ul className="mt-1.5 divide-y divide-slate-100">
        {overspent.map((jar) => (
          <Row
            key={jar.id}
            href="/budgets"
            time="Vượt mức"
            tone="danger"
            title={`Hũ ${jar.name} vượt ${formatCurrency(jar.spent - jar.budget)}`}
            detail={jar.budget > 0 ? `Đã chi ${Math.round((jar.spent / jar.budget) * 100)}% mức đặt` : `Đã chi ${formatCurrency(jar.spent)}`}
          />
        ))}
        {pending.map((item) => (
          <Row
            key={`recurring-${item.id}`}
            time={dueLabel(item.due_date, today)}
            tone={item.due_date < today ? 'danger' : 'warning'}
            title={item.title}
            detail={[formatCurrency(item.amount), item.account_name, item.due_date < today ? `hạn ${formatShortDate(item.due_date)}` : ''].filter(Boolean).join(', ')}
            action={isViewer ? null : (
              <button
                type="button"
                aria-label={`Ghi ${item.title}`}
                onClick={() => setSelected(item)}
                className="group -my-1.5 flex min-h-11 shrink-0 items-center"
              >
                <span className="flex h-8 items-center rounded-[10px] bg-[#e0f7ed] px-3.5 text-[13px] font-semibold text-[#00704d] group-hover:bg-[#cdf0e0]">Ghi</span>
              </button>
            )}
          />
        ))}
        {debts.map((debt) => (
          <Row
            key={`debt-${debt.debtId}-${debt.dueDate}`}
            href={`/debts/${debt.debtId}`}
            time={dueLabel(debt.dueDate, today)}
            tone={debt.dueDate < today ? 'danger' : 'warning'}
            title={debt.name}
            detail={[
              debt.amount > 0 ? `${debt.direction === 'receivable' ? 'Thu về ' : ''}${formatCurrency(debt.amount)}` : '',
              `hạn ${formatShortDate(debt.dueDate)}`,
            ].filter(Boolean).join(', ')}
          />
        ))}
        {others.map((jar) => jar.kind === 'frequency' ? (
          <Row
            key={jar.id}
            href="/budgets"
            time={PERIOD_LABELS[jar.period] ?? 'Tháng này'}
            tone="warning"
            title={`${jar.name} ${jar.count} lần`}
            detail={`Bạn đặt tối đa ${jar.countLimit} lần`}
          />
        ) : (
          <Row
            key={jar.id}
            href="/budgets"
            time="Sắp hết"
            tone="warning"
            title={`Hũ ${jar.name} còn ${formatCurrency(Math.max(0, jar.budget - jar.spent))}`}
            detail={`Đã chi ${Math.round((jar.spent / jar.budget) * 100)}% mức đặt`}
          />
        ))}
      </ul>
      {selected ? (
        <RecurringDialog
          item={selected}
          onClose={() => setSelected(null)}
          onResolved={() => {
            setSelected(null);
            void mutate((items) => items?.filter((item) => item.id !== selected.id), { revalidate: false });
          }}
        />
      ) : null}
    </HomeCard>
  );
}

interface RowProps {
  time: string;
  tone: 'danger' | 'warning';
  title: string;
  detail: string;
  href?: string;
  action?: ReactNode;
}

function Row({ time, tone, title, detail, href, action }: RowProps) {
  const body = (
    <>
      <span className={cn('w-[66px] shrink-0 whitespace-nowrap text-[13px] font-semibold leading-5', tone === 'danger' ? 'text-[#d11a3f]' : 'text-[#a15c00]')}>{time}</span>
      <span className="min-w-0 flex-1">
        <span className="block break-words text-[15px] font-medium leading-[22px]">{title}</span>
        <span className="block text-[13px] leading-5 text-slate-500">{detail}</span>
      </span>
      {action ?? (href ? <ChevronRight className="size-[18px] shrink-0 text-slate-400" aria-hidden /> : null)}
    </>
  );
  const className = 'flex min-h-14 items-center gap-3 py-2.5';
  return <li>{href ? <Link href={href} className={cn(className, 'hover:bg-slate-50')}>{body}</Link> : <div className={className}>{body}</div>}</li>;
}

function RecurringDialog({ item, onClose, onResolved }: { item: PendingOccurrence; onClose: () => void; onResolved: () => void }) {
  const { showToast } = useToast();
  const [amount, setAmount] = useState(formatMoneyInput(item.amount));
  const [isBusy, setIsBusy] = useState(false);
  const parsedAmount = parseMoneyInput(amount);

  async function resolve(action: 'confirm' | 'skip') {
    setIsBusy(true);
    try {
      const response = await fetch(`/api/recurring/occurrences/${item.id}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'confirm' ? { amount: parsedAmount } : {}),
      });
      if (!response.ok) throw new Error('Không thể cập nhật khoản định kỳ');
      showToast(action === 'confirm' ? `Đã ghi ${item.title} (${formatCurrency(parsedAmount)})` : `Đã bỏ qua ${item.title} kỳ này`, 'success');
      if (action === 'confirm') notifyTransactionsChanged();
      onResolved();
    } catch {
      showToast(action === 'confirm' ? 'Chưa ghi được, thử lại sau' : 'Chưa bỏ qua được, thử lại sau', 'error');
      setIsBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !isBusy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ghi {item.title}</DialogTitle>
          <DialogDescription>
            Khoản định kỳ hạn {formatShortDate(item.due_date)}{item.account_name ? `, ví ${item.account_name}` : ''}. Sửa số tiền nếu kỳ này khác.
          </DialogDescription>
        </DialogHeader>
        <form id="recurring-form" onSubmit={(event) => { event.preventDefault(); void resolve('confirm'); }}>
          <Label htmlFor="recurring-amount">Số tiền</Label>
          <Input
            id="recurring-amount"
            inputMode="numeric"
            value={amount}
            onChange={(event) => setAmount(formatMoneyInput(event.target.value))}
            className="mt-1.5 h-11 text-base font-semibold tabular-nums"
          />
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={isBusy} onClick={() => void resolve('skip')} className="h-11 rounded-xl">Bỏ qua kỳ này</Button>
          <Button type="submit" form="recurring-form" disabled={isBusy || parsedAmount <= 0} className="h-11 rounded-xl bg-[#00805a] hover:bg-[#00704d]">Ghi</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
