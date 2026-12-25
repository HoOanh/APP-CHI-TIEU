'use client';

import { useState, type CSSProperties, type ReactNode } from 'react';
import Link from 'next/link';
import { CategoryIcon, CategoryGlyph } from '@/components/shared/CategoryIcon';
import { CardHeader, SectionCard } from '@/components/shared/SectionCard';
import { layoutTreemap, type CategoryStat } from '@/features/stats/stats-metrics';
import { inkOn } from '@/lib/money-colors';
import { cn, formatCompactCurrency, formatCurrency } from '@/lib/utils';

const VISIBLE = 6;

interface CategoryStatsProps {
  items: CategoryStat[];
  total: number;
  previousLabel: string | null;
  /** Chỉ kỳ theo tháng mới lọc được danh sách giao dịch. */
  month: string | null;
}

export function CategoryStats({ items, total, previousLabel, month }: CategoryStatsProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const spent = items.filter((item) => item.amount > 0);
  const visible = isExpanded ? items : items.slice(0, VISIBLE);

  return (
    <SectionCard>
      <CardHeader title="Tiền đi đâu" note={`${spent.length} danh mục`} />
      <div className="mt-3 grid gap-x-8 gap-y-4 lg:grid-cols-12">
        <SpendingMap items={spent} total={total} month={month} />
        <div className="min-w-0 lg:col-span-5">
          <ul className="divide-y divide-slate-100">
            {visible.map((item) => (
              <li key={item.id}>
                <CategoryLink id={item.id} month={month} className="flex min-h-[52px] items-center gap-3 py-1.5">
                  <CategoryIcon name={item.name} icon={item.icon} color={item.color} className="size-9 rounded-xl" iconClassName="size-4" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium leading-[21px] text-slate-900">{item.name}</span>
                    <span className="block text-[13px] leading-[18px] text-slate-600">{item.count} giao dịch</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-[15px] font-semibold leading-[21px] tabular-nums text-slate-900">{formatCurrency(item.amount)}</span>
                    <span className="block text-[13px] leading-[18px]">{previousLabel ? <Delta current={item.amount} previous={item.previous} /> : `${total > 0 ? Math.round((item.amount / total) * 100) : 0}%`}</span>
                  </span>
                </CategoryLink>
              </li>
            ))}
          </ul>
          {previousLabel ? <p className="mt-1.5 text-[13px] leading-5 text-slate-500">Tăng giảm so với {previousLabel}</p> : null}
          {items.length > VISIBLE ? (
            <button type="button" onClick={() => setIsExpanded((value) => !value)} className="mt-1 min-h-11 w-full rounded-xl text-[13px] font-semibold text-[#00805a] hover:bg-slate-50">
              {isExpanded ? 'Thu gọn' : `Xem thêm ${items.length - VISIBLE} danh mục`}
            </button>
          ) : null}
        </div>
      </div>
    </SectionCard>
  );
}

const MAP_LIMIT = 9;

/** Diện tích ô là số tiền. Ô nhỏ quá thì chỉ còn icon, tên đầy đủ có ở danh sách bên cạnh. */
function SpendingMap({ items, total, month }: { items: CategoryStat[]; total: number; month: string | null }) {
  const tiles = layoutTreemap(items.slice(0, MAP_LIMIT), 1.7);
  return (
    <div className="relative min-h-[300px] overflow-hidden rounded-2xl lg:col-span-7 lg:min-h-[380px]">
      {tiles.map(({ item, x, y, width, height }) => {
        const isLarge = width >= 24 && height >= 30;
        const isMedium = width >= 20 && height >= 19;
        // Cột hẹp đủ chỗ cho chữ trên desktop, còn mobile thì chỉ vừa icon.
        const isNarrow = !isMedium && width >= 14 && height >= 24;
        const hasIcon = width >= 8 && height >= 9;
        return (
          <div key={item.id} className="absolute p-[1.5px]" style={{ left: `${x}%`, top: `${y}%`, width: `${width}%`, height: `${height}%` }}>
            <CategoryLink
              id={item.id}
              month={month}
              label={`${item.name}: ${formatCurrency(item.amount)}`}
              className={cn('flex size-full flex-col overflow-hidden rounded-lg transition-[filter] hover:brightness-95', isMedium ? 'justify-between p-2.5 md:p-3' : 'items-center justify-center', isNarrow && 'md:items-start md:justify-between md:p-3')}
              style={{ backgroundColor: item.color, color: inkOn(item.color) }}
            >
              {hasIcon ? <CategoryGlyph name={item.name} icon={item.icon} className={cn('shrink-0', isLarge ? 'size-6 md:size-7' : 'size-[18px]', isMedium && !isLarge && 'hidden md:block')} /> : null}
              {isMedium || isNarrow ? (
                <span className={cn('min-w-0 max-w-full', isNarrow && 'hidden md:block')}>
                  <span className="block truncate text-[13px] font-semibold leading-[18px] md:text-[15px] md:leading-5">{item.name}</span>
                  <span className={cn('block truncate font-semibold tracking-[-0.02em]', isLarge ? 'text-lg leading-6 md:text-2xl md:leading-8' : 'text-[13px] leading-[18px] md:text-[15px] md:leading-5')}>
                    {formatCompactCurrency(item.amount)}{isLarge ? `, ${Math.round((item.amount / total) * 100)}%` : ''}
                  </span>
                </span>
              ) : null}
            </CategoryLink>
          </div>
        );
      })}
    </div>
  );
}

interface CategoryLinkProps {
  id: string;
  month: string | null;
  className: string;
  label?: string;
  style?: CSSProperties;
  children: ReactNode;
}

function CategoryLink({ id, month, className, label, style, children }: CategoryLinkProps) {
  if (!month) return <div className={className} style={style} title={label}>{children}</div>;
  return (
    <Link href={`/expenses?month=${month}&category_id=${id === '0' ? 'unclassified' : id}`} title={label} aria-label={label} className={cn(className, 'focus-visible:outline-2 focus-visible:outline-slate-900')} style={style}>
      {children}
    </Link>
  );
}

function Delta({ current, previous }: { current: number; previous: number }) {
  const delta = current - previous;
  if (delta === 0) return <span>Không đổi</span>;
  return (
    <span className={cn('shrink-0 font-medium tabular-nums', delta > 0 ? 'text-[#c2410c]' : 'text-[#007a55]')}>
      {previous === 0 ? 'Mới có' : `${delta > 0 ? 'Tăng' : 'Giảm'} ${formatCompactCurrency(Math.abs(delta))}`}
    </span>
  );
}
