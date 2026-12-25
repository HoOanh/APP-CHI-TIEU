import Link from 'next/link';
import { CardHeader, SectionCard } from '@/components/shared/SectionCard';
import { groupSpending, type SpendingSlice } from '@/features/home/dashboard-metrics';
import { formatCompactCurrency, formatCurrency } from '@/lib/utils';

const OTHER_COLOR = '#cbd5e1';
const SIZE = 138;
const STROKE = 18;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** Màu của danh mục; danh mục trùng màu với lát trước thì nhạt dần để vẫn phân biệt được. */
function sliceColor(items: SpendingSlice[], index: number): string {
  const color = items[index].color;
  const repeats = items.slice(0, index).filter((item) => item.color.toLowerCase() === color.toLowerCase()).length;
  return repeats === 0 ? color : `color-mix(in srgb, ${color} ${Math.max(30, 100 - repeats * 30)}%, white)`;
}

export function CategoryBreakdown({ items, month }: { items: SpendingSlice[]; month: string }) {
  const { top, otherCount, otherAmount, total } = groupSpending(items);
  if (total <= 0) {
    return (
      <SectionCard>
        <CardHeader title="Tiền đi đâu" />
        <p className="mt-2 text-sm leading-[22px] text-slate-500">Chưa có khoản chi nào trong tháng.</p>
      </SectionCard>
    );
  }

  const slices = [
    ...top.map((item, index) => ({
      key: item.id,
      name: item.name,
      amount: item.amount,
      color: sliceColor(top, index),
      href: `/expenses?month=${month}&category_id=${item.id === '0' ? 'unclassified' : item.id}`,
    })),
    ...(otherCount > 0 ? [{ key: 'other', name: `${otherCount} nhóm khác`, amount: otherAmount, color: OTHER_COLOR, href: '/stats' }] : []),
  ];
  const arcs = slices.map((slice, index) => ({
    key: slice.key,
    color: slice.color,
    length: (slice.amount / total) * CIRCUMFERENCE,
    offset: (slices.slice(0, index).reduce((sum, item) => sum + item.amount, 0) / total) * CIRCUMFERENCE,
  }));
  const gap = slices.length > 1 ? 3 : 0;
  const leader = slices[0];

  return (
    <SectionCard>
      <CardHeader title="Tiền đi đâu" href="/stats" linkLabel="Xem tất cả" />
      <div className="mt-1.5 flex items-center gap-[18px] md:mt-3.5 md:gap-10 lg:gap-[18px] xl:gap-10">
        <div className="relative size-[118px] shrink-0 min-[360px]:size-[138px] md:size-[210px] lg:size-[138px] xl:size-[210px]" aria-hidden>
          <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="size-full -rotate-90">
            {arcs.map((arc) => (
              <circle
                key={arc.key}
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={RADIUS}
                fill="none"
                stroke={arc.color}
                strokeWidth={STROKE}
                strokeDasharray={`${Math.max(1, arc.length - gap)} ${CIRCUMFERENCE}`}
                strokeDashoffset={-arc.offset}
              />
            ))}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
            <span className="text-xl font-semibold leading-[26px] tracking-[-0.03em] tabular-nums md:text-[26px] md:leading-8 lg:text-xl lg:leading-[26px] xl:text-[26px] xl:leading-8">{Math.round((leader.amount / total) * 100)}%</span>
            <span className="line-clamp-2 text-xs leading-4 text-slate-600 md:text-sm md:leading-[18px] lg:text-xs lg:leading-4 xl:text-sm xl:leading-[18px]">{leader.name}</span>
          </div>
        </div>
        <ul className="min-w-0 flex-1">
          {slices.map((slice) => (
            <li key={slice.key}>
              <Link href={slice.href} className="flex min-h-7 items-center gap-2 rounded text-sm hover:text-[#00805a] md:min-h-[34px] md:text-[15px]">
                <span className="size-[9px] shrink-0 rounded-full" style={{ backgroundColor: slice.color }} aria-hidden />
                <span className="min-w-0 flex-1 truncate" title={slice.name}>{slice.name}</span>
                <span className="shrink-0 font-semibold tabular-nums">
                  <span className="md:hidden lg:inline xl:hidden">{formatCompactCurrency(slice.amount)}</span>
                  <span className="hidden md:inline lg:hidden xl:inline">{formatCurrency(slice.amount)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </SectionCard>
  );
}
