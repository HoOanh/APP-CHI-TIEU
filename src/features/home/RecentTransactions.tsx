import Link from 'next/link';
import { ArrowRightLeft } from 'lucide-react';
import { CategoryIcon } from '@/components/shared/CategoryIcon';
import { CardHeader, SectionCard } from '@/components/shared/SectionCard';
import type { HomeTransaction } from '@/features/home/types';
import { BASE_TRANSACTIONS } from '@/features/home/dashboard-layout';
import { shiftDate } from '@/lib/date-range';
import { cn, formatCurrency, formatShortDate, getWeekdayLabel } from '@/lib/utils';

interface RecentTransactionsProps {
  transactions: HomeTransaction[];
  dailySpending: Record<string, number>;
  today: string;
  showCreator: boolean;
}

function dayLabel(date: string, today: string): string {
  if (date === today) return 'Hôm nay';
  if (date === shiftDate(today, -1)) return 'Hôm qua';
  const weekday = getWeekdayLabel(date);
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${formatShortDate(date)}`;
}

function describe(transaction: HomeTransaction, showCreator: boolean): string {
  const parts = transaction.type === 'transfer'
    ? [`${transaction.account_name || 'Ví nguồn'} sang ${transaction.to_account_name || 'ví đích'}`]
    : [transaction.category_name || 'Chưa phân loại', transaction.type === 'expense' && !transaction.in_budget_jar ? 'ngoài hũ' : ''];
  if (showCreator && transaction.created_by_name) parts.push(`${transaction.created_by_name} ghi`);
  return parts.filter(Boolean).join(', ');
}

export function RecentTransactions({ transactions, dailySpending, today, showCreator }: RecentTransactionsProps) {
  const desktopOnly = new Set(transactions.slice(BASE_TRANSACTIONS));
  const dates = [...new Set(transactions.map((transaction) => transaction.date))];

  return (
    <SectionCard className="pb-1.5">
      <CardHeader title="Giao dịch gần đây" href="/expenses" linkLabel="Xem tất cả" />
      {transactions.length === 0 ? <p className="mb-3 mt-2 text-sm leading-[22px] text-slate-500">Chưa có giao dịch nào trong tháng.</p> : null}
      {dates.map((date) => (
        <div key={date} className={cn(transactions.filter((transaction) => transaction.date === date).every((transaction) => desktopOnly.has(transaction)) && 'max-lg:hidden')}>
          <div className="flex justify-between gap-3 pb-1 pt-2 text-[13px] leading-5 text-slate-600">
            <h3>{dayLabel(date, today)}</h3>
            {dailySpending[date] ? <span className="tabular-nums">Chi {formatCurrency(dailySpending[date])}</span> : null}
          </div>
          {transactions.filter((transaction) => transaction.date === date).map((transaction) => (
            <Link
              key={transaction.id}
              href={`/expenses?month=${date.slice(0, 7)}&date=${date}`}
              className={cn('flex min-h-14 items-center gap-3 border-t border-slate-200 py-2 hover:bg-slate-50', desktopOnly.has(transaction) && 'max-lg:hidden')}
            >
              {transaction.type === 'transfer' ? (
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600" aria-hidden>
                  <ArrowRightLeft className="size-4" />
                </span>
              ) : (
                <CategoryIcon
                  name={transaction.category_name ?? undefined}
                  icon={transaction.category_icon}
                  color={transaction.category_color}
                  className="size-9 rounded-xl"
                  iconClassName="size-4"
                />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium leading-[21px] text-slate-700">{transaction.description || transaction.category_name}</span>
                <span className="block truncate text-[13px] leading-[18px] text-slate-400">{describe(transaction, showCreator)}</span>
              </span>
              <span
                className={cn(
                  'shrink-0 text-[15px] font-semibold tabular-nums',
                  transaction.type === 'transfer' ? 'text-sky-700' : transaction.type === 'income' ? 'text-[#00a970]' : 'text-[#f15b64]',
                )}
              >
                {transaction.type === 'transfer' ? '' : transaction.type === 'income' ? '+' : '−'}{formatCurrency(transaction.amount)}
              </span>
            </Link>
          ))}
        </div>
      ))}
    </SectionCard>
  );
}
