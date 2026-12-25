import Link from 'next/link';
import { CardHeader, SectionCard } from '@/components/shared/SectionCard';
import type { HomeAccount } from '@/features/home/types';
import { cn, formatCurrency } from '@/lib/utils';

export function WalletsCard({ accounts, total }: { accounts: HomeAccount[]; total: number }) {
  const format = (value: number) => `${value < 0 ? '−' : ''}${formatCurrency(Math.abs(value))}`;
  return (
    <SectionCard className="pb-2.5">
      <CardHeader title="Ví" href="/settings/accounts" linkLabel="Quản lý" />
      <p className={cn('mb-1.5 mt-1 text-2xl font-semibold leading-8 tracking-[-0.03em] tabular-nums', total < 0 && 'text-[#be123c]')}>{format(total)}</p>
      <ul>
        {accounts.map((account) => (
          <li key={account.id}>
            <Link href={`/expenses?account_id=${account.id}`} className="flex min-h-11 items-center justify-between gap-3 text-[15px] hover:text-[#00805a]">
              <span className="min-w-0 truncate">{account.name}</span>
              <span className={cn('shrink-0 font-semibold tabular-nums', account.balance < 0 && 'text-[#be123c]')}>{format(account.balance)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}
