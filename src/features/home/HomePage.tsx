'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { Plus, Settings } from 'lucide-react';
import { CategoryBreakdown } from '@/features/home/CategoryBreakdown';
import { placeFlexibleBlocks } from '@/features/home/dashboard-layout';
import { FirstRun } from '@/features/home/FirstRun';
import { HeroCard } from '@/features/home/HeroCard';
import { OverspentJars } from '@/features/home/OverspentJars';
import { RecentTransactions } from '@/features/home/RecentTransactions';
import { SpendingCalendar } from '@/features/home/SpendingCalendar';
import { TodayCard } from '@/features/home/TodayCard';
import type { DashboardResponse } from '@/features/home/types';
import { UpcomingCard, usePendingOccurrences } from '@/features/home/UpcomingCard';
import { WalletsCard } from '@/features/home/WalletsCard';
import { LedgerSwitcher } from '@/features/ledgers/LedgerSwitcher';
import { QuickEntryAccess } from '@/features/chat/QuickEntryAccess';
import { Skeleton } from '@/components/ui/skeleton';
import { WeeklyInsightCard } from '@/features/home/WeeklyInsightCard';
import { onTransactionsChanged } from '@/lib/transaction-events';
import { cn, formatShortDate, getCurrentMonth, getVietnamToday, getWeekdayLabel } from '@/lib/utils';

const fetchDashboard = async (url: string): Promise<DashboardResponse> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Không thể tải dữ liệu dashboard');
  return response.json() as Promise<DashboardResponse>;
};

export function HomePage() {
  const [pickedMonth, setPickedMonth] = useState<string | null>(null);
  const currentMonth = getCurrentMonth();
  const month = pickedMonth ?? currentMonth;
  const isCurrentMonth = month === currentMonth;
  const { data, error, mutate } = useSWR(`/api/dashboard?month=${month}`, fetchDashboard, {
    dedupingInterval: 10_000,
    revalidateOnFocus: true,
  });

  useEffect(() => onTransactionsChanged(() => void mutate()), [mutate]);

  const today = data?.today ?? getVietnamToday();
  const isViewer = data?.ledger.role === 'viewer';
  const isFirstRun = Boolean(
    data && isCurrentMonth && data.recent.length === 0 && data.summary.income === 0 && data.summary.expense === 0,
  );

  return (
    <div className="mx-auto min-h-screen w-full max-w-[1400px] overflow-x-hidden px-4 pb-nav pt-5 md:px-8 md:py-8 xl:px-10">
      <header className="mb-4 flex items-center justify-between gap-3 md:mb-6">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold leading-7 tracking-[-0.03em] text-slate-900 md:text-2xl md:leading-8">Tổng quan tài chính</h1>
          <p className="text-[13px] leading-5 text-slate-500">{data?.ledger.name ?? 'Ví cá nhân'}, {getWeekdayLabel(today)} {formatShortDate(today)}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div className="lg:hidden">
            <LedgerSwitcher compact className="w-28 sm:w-44" />
          </div>
          {isViewer ? (
            <span className="text-[13px] font-medium text-amber-800">Chỉ xem</span>
          ) : (
            <>
              <Link
                href="/chat"
                className="hidden h-10 items-center gap-1.5 rounded-xl bg-[#00805a] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#00704d] md:inline-flex"
              >
                <Plus className="size-4" aria-hidden />
                Ghi nhanh
              </Link>
              <QuickEntryAccess iconOnMobile />
            </>
          )}
          <Link
            href="/settings"
            aria-label="Cài đặt"
            className="flex size-9 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 md:hidden"
          >
            <Settings className="size-4" aria-hidden />
          </Link>
        </div>
      </header>

      {error ? (
        <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <p>Không tải được Tổng quan.</p>
          <button type="button" className="min-h-11 shrink-0 font-semibold underline" onClick={() => void mutate()}>Thử lại</button>
        </div>
      ) : null}

      {data && isFirstRun ? (
        <div className="space-y-3.5">
          <FirstRun month={month} isViewer={isViewer} />
          <div className="mx-auto max-w-xl">
            <UpcomingCard jarAlerts={data.jarAlerts} debts={data.debtReminders} today={today} isViewer={isViewer} />
          </div>
        </div>
      ) : data || !error ? (
        <DashboardSections data={data} month={month} today={today} isCurrentMonth={isCurrentMonth} isViewer={isViewer} onMonthChange={setPickedMonth} />
      ) : null}
    </div>
  );
}

// Khối cuối mỗi cột giãn ra để đáy hai cột thẳng hàng.
const COLUMN = 'contents lg:flex lg:min-w-0 lg:flex-col lg:gap-5 lg:[&>:last-child]:grow lg:[&>:last-child>section]:h-full';

interface DashboardSectionsProps {
  data: DashboardResponse | undefined;
  month: string;
  today: string;
  isCurrentMonth: boolean;
  isViewer: boolean;
  onMonthChange: (month: string) => void;
}

/** Trên mobile hai cột tan ra (`contents`) để xếp lại thứ tự khối bằng `order`. */
function DashboardSections({ data, month, today, isCurrentMonth, isViewer, onMonthChange }: DashboardSectionsProps) {
  const { data: pending = [] } = usePendingOccurrences();
  const hero = <HeroCard summary={data?.summary ?? null} month={month} isCurrentMonth={isCurrentMonth} onMonthChange={onMonthChange} />;

  if (!data) {
    return (
      <div className="flex flex-col gap-3.5 lg:grid lg:grid-cols-12 lg:items-start lg:gap-5">
        <div className={isCurrentMonth ? 'lg:col-span-6 xl:col-span-7' : 'lg:col-span-12'}>{hero}</div>
        {isCurrentMonth ? <Skeleton className="h-80 rounded-[22px] lg:col-span-6 xl:col-span-5" /> : null}
        <Skeleton className="h-72 rounded-[22px] lg:col-span-12" />
      </div>
    );
  }

  const showWallets = data.modules.multi_account || data.accounts.length > 1;
  const overspentJars = data.jarAlerts.filter((jar) => jar.kind === 'over');
  const layout = placeFlexibleBlocks({
    isCurrentMonth,
    dailyJars: data.dailyPlan?.jars.length ?? 0,
    hasSpending: data.summary.expense > 0,
    overspentJars: overspentJars.length,
    transactionDates: data.recent.map((transaction) => transaction.date),
    upcoming: isCurrentMonth ? data.jarAlerts.length + data.debtReminders.length + pending.length : 0,
    wallets: showWallets ? data.accounts.length : 0,
    insight: data.latestInsight?.content ?? '',
  });
  const overspent = overspentJars.length > 0 ? <div className="order-6 lg:order-none"><OverspentJars jars={overspentJars} /></div> : null;
  const weekly = isCurrentMonth ? <div className="order-9 lg:order-none"><WeeklyInsightCard initialInsight={data.latestInsight} /></div> : null;
  const wallets = showWallets ? <div className="order-8 lg:order-none"><WalletsCard accounts={data.accounts} total={data.summary.walletBalance} /></div> : null;

  return (
    <div className="flex flex-col gap-3.5 lg:grid lg:grid-cols-12 lg:gap-5">
      {isCurrentMonth ? null : <div className="order-1 lg:order-none lg:col-span-12">{hero}</div>}
      <div className={cn(COLUMN, 'lg:col-span-6 xl:col-span-7')}>
        {isCurrentMonth ? <div className="order-1 lg:order-none">{hero}</div> : null}
        <div className="order-5 lg:order-none"><CategoryBreakdown items={data.categorySpending} month={month} /></div>
        {layout.overspent === 'left' ? overspent : null}
        <div className="order-7 lg:order-none">
          <RecentTransactions transactions={data.recent.slice(0, layout.transactions)} dailySpending={data.dailySpending} today={today} showCreator={data.ledger.isShared} />
        </div>
        {layout.wallets === 'left' ? wallets : null}
        {layout.weekly === 'left' ? weekly : null}
      </div>
      <div className={cn(COLUMN, 'lg:col-span-6 xl:col-span-5')}>
        {isCurrentMonth ? (
          <>
            <div className="order-2 lg:order-none"><TodayCard plan={data.dailyPlan} dailySpending={data.dailySpending} today={today} /></div>
            <div className="order-3 empty:hidden lg:order-none">
              <UpcomingCard jarAlerts={data.jarAlerts} debts={data.debtReminders} today={today} isViewer={isViewer} />
            </div>
          </>
        ) : null}
        {layout.overspent === 'right' ? overspent : null}
        <div className="order-4 lg:order-none"><SpendingCalendar month={month} today={today} dailySpending={data.dailySpending} /></div>
        {layout.wallets === 'right' ? wallets : null}
        {layout.weekly === 'right' ? weekly : null}
      </div>
    </div>
  );
}
