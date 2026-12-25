import Link from 'next/link';
import { ChevronRight, Lightbulb, TrendingDown, TrendingUp } from 'lucide-react';
import { CategoryIcon } from '@/components/shared/CategoryIcon';
import { CardHeader, SectionCard } from '@/components/shared/SectionCard';
import type { CategoryStat, RepeatedExpense, StatsInsight, TopExpense } from '@/features/stats/stats-metrics';
import { EXPENSE_COLOR } from '@/lib/money-colors';
import { cn, formatCompactCurrency, formatCurrency, formatShortDate } from '@/lib/utils';

const INSIGHT_ICONS = { bad: TrendingUp, good: TrendingDown, neutral: Lightbulb };
const INSIGHT_COLORS = { bad: 'bg-[#f15b64]', good: 'bg-[#0b9e6d]', neutral: 'bg-[#2f74b5]' };

interface InsightsCardProps {
  insights: StatsInsight[];
  categories: CategoryStat[];
  month: string | null;
}

export function InsightsCard({ insights, categories, month }: InsightsCardProps) {
  return (
    <SectionCard className="h-full">
      <CardHeader title="Đáng chú ý" />
      {insights.length === 0 ? <p className="mt-2 text-sm leading-[22px] text-slate-500">Chưa có biến động nào đáng kể trong kỳ này.</p> : null}
      <ul className="mt-1 divide-y divide-slate-100">
        {insights.map((insight) => {
          const Icon = INSIGHT_ICONS[insight.tone];
          const category = categories.find((item) => item.id === insight.categoryId);
          const body = (
            <>
              <span className="relative shrink-0" aria-hidden>
                {category ? <CategoryIcon name={category.name} icon={category.icon} color={category.color} className="size-10 rounded-xl" iconClassName="size-[18px]" /> : null}
                <span className={cn('flex items-center justify-center text-white', INSIGHT_COLORS[insight.tone], category ? 'absolute -bottom-1 -right-1 size-5 rounded-full ring-2 ring-white' : 'size-10 rounded-xl')}>
                  <Icon className={category ? 'size-3' : 'size-[18px]'} />
                </span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block break-words text-[15px] font-medium leading-[22px] text-slate-900">{insight.title}</span>
                <span className="block text-[13px] leading-5 text-slate-600">{insight.detail}</span>
              </span>
            </>
          );
          return (
            <li key={insight.id}>
              {insight.categoryId && month ? (
                <Link href={`/expenses?month=${month}&category_id=${insight.categoryId === '0' ? 'unclassified' : insight.categoryId}`} className="flex items-center gap-3.5 py-3 hover:bg-slate-50">
                  {body}
                  <ChevronRight className="size-[18px] shrink-0 text-slate-400" aria-hidden />
                </Link>
              ) : <div className="flex items-center gap-3.5 py-3">{body}</div>}
            </li>
          );
        })}
      </ul>
    </SectionCard>
  );
}

export function TopExpensesCard({ items, total }: { items: TopExpense[]; total: number }) {
  const sum = items.reduce((value, item) => value + item.amount, 0);
  return (
    <SectionCard className="h-full pb-2">
      <CardHeader title={items.length > 1 ? `${items.length} khoản chi lớn nhất` : 'Khoản chi lớn nhất'} note={total > 0 ? `${Math.round((sum / total) * 100)}% tổng chi` : undefined} />
      <ul className="mt-1 divide-y divide-slate-100">
        {items.map((item) => (
          <li key={item.id}>
            <Link href={`/expenses?month=${item.date.slice(0, 7)}&date=${item.date}`} className="flex min-h-14 items-center gap-3 py-2 hover:bg-slate-50">
              <CategoryIcon name={item.categoryName} icon={item.categoryIcon} color={item.categoryColor} className="size-9 rounded-xl" iconClassName="size-4" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium leading-[21px] text-slate-900">{item.description}</span>
                <span className="block truncate text-[13px] leading-[18px] text-slate-500">{item.categoryName}, {formatShortDate(item.date)}</span>
              </span>
              <span className="shrink-0 text-[15px] font-semibold tabular-nums text-slate-900">{formatCurrency(item.amount)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

export function RepeatsCard({ items }: { items: RepeatedExpense[] }) {
  return (
    <SectionCard className="h-full pb-2.5">
      <CardHeader title="Khoản lặp lại nhiều" />
      <ul className="mt-1 divide-y divide-slate-100">
        {items.map((item) => (
          <li key={item.description} className="flex items-center justify-between gap-3 py-2.5">
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-medium leading-[21px] text-slate-900">{item.description}</span>
              <span className="block text-[13px] leading-[18px] text-slate-500">{item.count} lần, TB {formatCurrency(item.amount / item.count)}</span>
            </span>
            <span className="shrink-0 text-[15px] font-semibold tabular-nums text-slate-900">{formatCurrency(item.amount)}</span>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

export function WeekdayCard({ amounts }: { amounts: number[] }) {
  const max = Math.max(...amounts);
  const top = amounts.indexOf(max);
  return (
    <SectionCard className="flex h-full flex-col">
      <CardHeader title="Thứ nào hay tốn tiền" />
      <p className="mt-0.5 text-[13px] leading-5 text-slate-600">
        {top === 6 ? 'Chủ nhật' : `Thứ ${top + 2}`} thường chi <span className="font-semibold text-[#c2410c]">{formatCompactCurrency(max)}</span>
      </p>
      <ul className="mt-3 flex min-h-48 flex-1 gap-2">
        {amounts.map((amount, index) => (
          <li key={WEEKDAYS[index]} className="flex flex-1 flex-col items-center justify-end gap-1.5 text-xs leading-4 tabular-nums text-slate-600">
            <span className={cn(index === top && 'font-semibold text-slate-900')}>{amount > 0 ? formatCompactCurrency(amount) : '0'}</span>
            <span className="w-full max-w-10 rounded-t-md" style={{ height: `${Math.max(2, (amount / max) * 72)}%`, backgroundColor: EXPENSE_COLOR, opacity: index === top ? 1 : 0.38 }} />
            <span className={cn(index === top && 'font-semibold text-slate-900')}>{WEEKDAYS[index]}</span>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}
