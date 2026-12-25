import { CardHeader, SectionCard } from '@/components/shared/SectionCard';
import type { JarAlert } from '@/features/home/dashboard-metrics';
import { Badge } from '@/components/ui/badge';
import { cn, formatCurrency } from '@/lib/utils';

export function OverspentJars({ jars }: { jars: JarAlert[] }) {
  if (jars.length === 0) return null;
  const totalOver = jars.reduce((sum, jar) => sum + jar.spent - jar.budget, 0);

  return (
    <SectionCard>
      <CardHeader title={`${jars.length} hũ chi quá mức`} href="/budgets" linkLabel="Xem hũ" />
      {jars.length > 1 ? (
        <p className="mt-0.5 text-[13px] leading-5 text-slate-500">
          Tổng cộng vượt <span className="font-semibold tabular-nums text-[#d11a3f]">{formatCurrency(totalOver)}</span> so với mức đặt
        </p>
      ) : null}
      <ul className="mt-1 divide-y divide-slate-100">
        {jars.map((jar) => (
          <li key={jar.id} className="py-3 last:pb-0">
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 break-words text-[15px] font-medium leading-[22px]">{jar.name}</span>
              <Badge className="h-6 bg-rose-50 px-2.5 font-semibold tabular-nums text-[#d11a3f]">Vượt {formatCurrency(jar.spent - jar.budget)}</Badge>
            </div>
            {/* Hai thanh cùng tỷ lệ: phần thanh đỏ dài hơn thanh xám chính là số tiền vượt. */}
            <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-[13px] leading-5">
              <CompareBar label="Mức đặt" amount={jar.budget} max={jar.spent} barClassName="bg-slate-300" />
              <CompareBar label="Đã chi" amount={jar.spent} max={jar.spent} barClassName="bg-rose-500" strong />
            </dl>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

function CompareBar({ label, amount, max, barClassName, strong = false }: { label: string; amount: number; max: number; barClassName: string; strong?: boolean }) {
  return (
    <div className="contents">
      <dt className="text-slate-500">{label}</dt>
      <dd aria-hidden><span className={cn('block h-2.5 rounded-full', barClassName)} style={{ width: `${(amount / max) * 100}%` }} /></dd>
      <dd className={cn('text-right tabular-nums', strong ? 'font-semibold text-slate-900' : 'text-slate-600')}>{formatCurrency(amount)}</dd>
    </div>
  );
}
