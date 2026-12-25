'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { ChevronRight } from 'lucide-react';
import { CardHeader, SectionCard } from '@/components/shared/SectionCard';
import type { HomeDebtReminder } from '@/features/home/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/useToast';
import type { JarAlert } from '@/features/home/dashboard-metrics';
import { notifyTransactionsChanged } from '@/lib/transaction-events';
import { cn, formatCurrency, formatMoneyInput, formatShortDate, parseMoneyInput } from '@/lib/utils';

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

export function usePendingOccurrences() {
  return useSWR('/api/recurring/pending', fetchPending);
}

function dueStatus(date: string, today: string): string {
  const days = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
  if (days < 0) return `Quá hạn ${-days} ngày`;
  if (days === 0) return 'Hôm nay';
  return days === 1 ? 'Ngày mai' : `Còn ${days} ngày`;
}

export function UpcomingCard({ jarAlerts, debts, today, isViewer }: UpcomingCardProps) {
  const { data: pending = [], mutate } = usePendingOccurrences();
  const [selected, setSelected] = useState<PendingOccurrence | null>(null);
  const overspent = jarAlerts.filter((jar) => jar.kind === 'over');
  const others = jarAlerts.filter((jar) => jar.kind !== 'over');

  if (jarAlerts.length + debts.length + pending.length === 0) return null;

  return (
    <SectionCard className="pb-2">
      <CardHeader title="Sắp tới và cần chú ý" />
      <ul className="mt-1 divide-y divide-slate-100">
        {overspent.map((jar) => (
          <Row
            key={jar.id}
            href="/budgets"
            lead={<JarTile label={jar.budget > 0 ? `${Math.round((jar.spent / jar.budget) * 100)}%` : 'Vượt'} level={100} isOver />}
            title={jar.name}
            status="Vượt mức"
            isUrgent
            detail={`Hơn mức đặt ${formatCurrency(jar.spent - jar.budget)}`}
          />
        ))}
        {pending.map((item) => (
          <Row
            key={`recurring-${item.id}`}
            lead={<DateTile date={item.due_date} today={today} />}
            title={item.title}
            status={dueStatus(item.due_date, today)}
            isUrgent={item.due_date < today}
            detail={[formatCurrency(item.amount), item.account_name].filter(Boolean).join(', ')}
            action={isViewer ? null : (
              <button
                type="button"
                aria-label={`Ghi ${item.title}`}
                onClick={() => setSelected(item)}
                className="group -my-1.5 flex min-h-11 shrink-0 items-center"
              >
                <span className="flex h-8 items-center rounded-[10px] border border-slate-300 bg-white px-3.5 text-[13px] font-semibold text-slate-900 group-hover:border-slate-900">Ghi</span>
              </button>
            )}
          />
        ))}
        {debts.map((debt) => (
          <Row
            key={`debt-${debt.debtId}-${debt.dueDate}`}
            href={`/debts/${debt.debtId}`}
            lead={<DateTile date={debt.dueDate} today={today} />}
            title={debt.name}
            status={dueStatus(debt.dueDate, today)}
            isUrgent={debt.dueDate < today}
            detail={[debt.direction === 'receivable' ? 'Thu về' : 'Phải trả', debt.amount > 0 ? formatCurrency(debt.amount) : ''].filter(Boolean).join(' ')}
          />
        ))}
        {others.map((jar) => jar.kind === 'frequency' ? (
          <Row
            key={jar.id}
            href="/budgets"
            lead={<JarTile label={`${jar.count}/${jar.countLimit}`} level={100} />}
            title={jar.name}
            status={jar.count > jar.countLimit ? 'Quá số lần' : 'Đủ số lần'}
            detail={`${PERIOD_LABELS[jar.period] ?? 'Tháng này'} ${jar.count} lần, tối đa ${jar.countLimit}`}
          />
        ) : (
          <Row
            key={jar.id}
            href="/budgets"
            lead={<JarTile label={`${Math.round((jar.spent / jar.budget) * 100)}%`} level={(jar.spent / jar.budget) * 100} />}
            title={jar.name}
            status="Sắp hết"
            detail={`Còn ${formatCurrency(Math.max(0, jar.budget - jar.spent))}`}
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
    </SectionCard>
  );
}

const TILE = 'relative flex size-11 shrink-0 flex-col overflow-hidden rounded-[10px] border text-center tabular-nums';

/** Tờ lịch: đỏ là quá hạn, đen là hôm nay, xám là chưa tới. */
function DateTile({ date, today }: { date: string; today: string }) {
  const isLate = date < today;
  const isToday = date === today;
  return (
    <span aria-hidden className={cn(TILE, isLate ? 'border-[#d11a3f]' : isToday ? 'border-slate-900' : 'border-slate-300')}>
      <span className={cn('text-[10px] font-semibold leading-[15px]', isLate ? 'bg-[#d11a3f] text-white' : isToday ? 'bg-slate-900 text-white' : 'bg-slate-200 text-slate-700')}>
        Th{Number(date.slice(5, 7))}
      </span>
      <span className={cn('flex flex-1 items-center justify-center text-[17px] font-semibold leading-none', isLate ? 'text-[#d11a3f]' : 'text-slate-900')}>{Number(date.slice(8, 10))}</span>
    </span>
  );
}

/** Hũ đầy dần theo phần đã chi; tràn mức thì đỏ đặc. */
function JarTile({ label, level, isOver = false }: { label: string; level: number; isOver?: boolean }) {
  return (
    <span aria-hidden className={cn(TILE, 'items-center justify-center', isOver ? 'border-[#d11a3f] bg-[#d11a3f] text-white' : 'border-[#c98a1b] text-slate-900')}>
      {isOver ? null : <span className="absolute inset-x-0 bottom-0 bg-[#f2cf87]" style={{ height: `${Math.min(100, level)}%` }} />}
      <span className="relative text-[13px] font-semibold tracking-[-0.02em]">{label}</span>
    </span>
  );
}

interface RowProps {
  lead: ReactNode;
  title: string;
  status: string;
  isUrgent?: boolean;
  detail: string;
  href?: string;
  action?: ReactNode;
}

function Row({ lead, title, status, isUrgent = false, detail, href, action }: RowProps) {
  const body = (
    <>
      {lead}
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="min-w-0 break-words text-[15px] font-medium leading-[22px] text-slate-900">{title}</span>
          <Badge variant="outline" className={cn('rounded-md px-1.5', isUrgent ? 'border-[#d11a3f]/40 text-[#d11a3f]' : 'border-slate-300 text-slate-700')}>{status}</Badge>
        </span>
        <span className="block text-[13px] leading-5 tabular-nums text-slate-600">{detail}</span>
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
