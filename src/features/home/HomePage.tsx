'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { Plus, Settings } from 'lucide-react';
import { CategoryBreakdown } from '@/features/home/CategoryBreakdown';
import { FirstRun } from '@/features/home/FirstRun';
import { HeroCard } from '@/features/home/HeroCard';
import { OverspentJars } from '@/features/home/OverspentJars';
import { RecentTransactions } from '@/features/home/RecentTransactions';
import { SpendingCalendar } from '@/features/home/SpendingCalendar';
import { TodayCard } from '@/features/home/TodayCard';
import type { DashboardResponse } from '@/features/home/types';
import { UpcomingCard } from '@/features/home/UpcomingCard';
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
  const showWallets = Boolean(data && (data.modules.multi_account || data.accounts.length > 1));

  return (
    <div className="flex flex-col gap-3.5 lg:grid lg:grid-cols-12 lg:items-start lg:gap-5">
      <div className={cn('order-1 lg:self-stretch', isCurrentMonth ? 'lg:col-span-7' : 'lg:col-span-12')}>
        <HeroCard summary={data?.summary ?? null} month={month} isCurrentMonth={isCurrentMonth} onMonthChange={onMonthChange} />
      </div>
      {isCurrentMonth ? (
        <div className="order-2 lg:col-span-5 lg:self-stretch">
          {data ? <TodayCard plan={data.dailyPlan} dailySpending={data.dailySpending} today={today} /> : <Skeleton className="h-80 rounded-[22px]" />}
        </div>
      ) : null}
      {data ? (
        <>
          <div className="contents lg:order-3 lg:col-span-7 lg:flex lg:flex-col lg:gap-5">
            <div className="order-5 lg:order-none"><CategoryBreakdown items={data.categorySpending} month={month} /></div>
            <div className="order-6 empty:hidden lg:order-none"><OverspentJars jars={data.jarAlerts.filter((jar) => jar.kind === 'over')} /></div>
            <div className="order-7 lg:order-none">
              <RecentTransactions transactions={data.recent} dailySpending={data.dailySpending} today={today} showCreator={data.ledger.isShared} />
            </div>
            {isCurrentMonth ? <div className="order-9 lg:order-none"><WeeklyInsightCard initialInsight={data.latestInsight} /></div> : null}
          </div>
          <div className="contents lg:order-4 lg:col-span-5 lg:flex lg:flex-col lg:gap-5">
            <div className="order-4 lg:order-none"><SpendingCalendar month={month} today={today} dailySpending={data.dailySpending} /></div>
            {isCurrentMonth ? (
              <div className="order-3 empty:hidden lg:order-none">
                <UpcomingCard jarAlerts={data.jarAlerts} debts={data.debtReminders} today={today} isViewer={isViewer} />
              </div>
            ) : null}
            {showWallets ? (
              <div className="order-8 lg:order-none"><WalletsCard accounts={data.accounts} total={data.summary.walletBalance} /></div>
            ) : null}
          </div>
        </>
      ) : <Skeleton className="order-3 h-72 rounded-[22px] lg:col-span-12" />}
    </div>
  );
}
