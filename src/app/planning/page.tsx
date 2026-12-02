'use client';

import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

const BudgetsPage = dynamic(() => import('@/app/budgets/page'), {
  loading: () => (
    <div className="space-y-4 p-4">
      <Skeleton className="h-28 w-full rounded-2xl" />
      <Skeleton className="h-44 w-full rounded-2xl" />
    </div>
  ),
});

const DebtsWorkspace = dynamic(
  () => import('@/components/debts/DebtsWorkspace').then((mod) => mod.DebtsWorkspace),
  {
    loading: () => (
      <div className="space-y-4 p-4">
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-44 w-full rounded-2xl" />
      </div>
    ),
  },
);

function PlanningInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const activeTab = searchParams.get('tab') === 'debts' ? 'debts' : 'budgets';

  const handleTabChange = (value: string) => {
    const nextTab = value === 'debts' ? 'debts' : 'budgets';
    router.replace(`/planning?tab=${nextTab}`, { scroll: false });
  };

  return (
    <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
      <div className="sticky top-0 z-20 border-b border-slate-200/80 bg-[#f7f9fb]/95 px-4 py-2.5 backdrop-blur-xl md:px-8">
        <div className="mx-auto flex max-w-7xl items-center justify-center">
          <TabsList aria-label="Quản lý kế hoạch tài chính" className="grid h-10 w-full max-w-md grid-cols-2 rounded-xl bg-slate-200/70 p-1">
            <TabsTrigger value="budgets" className="rounded-lg text-xs font-semibold sm:text-sm">Ngân sách</TabsTrigger>
            <TabsTrigger value="debts" className="rounded-lg text-xs font-semibold sm:text-sm">Công nợ</TabsTrigger>
          </TabsList>
        </div>
      </div>
      <TabsContent value="budgets" className="mt-0 outline-none">
        <BudgetsPage />
      </TabsContent>
      <TabsContent value="debts" className="mt-0 outline-none">
        <DebtsWorkspace embedded />
      </TabsContent>
    </Tabs>
  );
}

export default function PlanningPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4 p-4">
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-2xl" />
        </div>
      }
    >
      <PlanningInner />
    </Suspense>
  );
}
