import { CardHeader, HomeCard } from '@/features/home/HomeCard';
import type { JarAlert } from '@/features/home/dashboard-metrics';
import { formatCurrency } from '@/lib/utils';

export function OverspentJars({ jars }: { jars: JarAlert[] }) {
  if (jars.length === 0) return null;
  const totalOver = jars.reduce((sum, jar) => sum + jar.spent - jar.budget, 0);
  const isSingle = jars.length === 1;

  return (
    <HomeCard>
      <CardHeader title={isSingle ? `Hũ ${jars[0].name} chi quá mức` : `${jars.length} hũ chi quá mức`} href="/budgets" linkLabel="Xem hũ" />
      <p className="mt-1.5 text-[30px] font-semibold leading-[38px] tracking-[-0.03em] tabular-nums text-[#d11a3f]">+{formatCurrency(totalOver)}</p>
      <ul className="mt-2.5 space-y-3.5">
        {jars.map((jar) => (
          <li key={jar.id}>
            {isSingle ? null : (
              <div className="flex justify-between gap-3 text-[15px] leading-[22px]">
                <span className="min-w-0 break-words font-medium">{jar.name}</span>
                <span className="shrink-0 font-semibold tabular-nums text-[#d11a3f]">+{formatCurrency(jar.spent - jar.budget)}</span>
              </div>
            )}
            <div className="flex h-[18px] items-center" aria-hidden>
              <span className="h-2 rounded-l-full bg-slate-300" style={{ width: `${(jar.budget / jar.spent) * 100}%` }} />
              <span className="h-[18px] w-0.5 shrink-0 bg-slate-900" />
              <span className="h-2 flex-1 rounded-r-full bg-rose-600" />
            </div>
            <div className="mt-1 flex flex-wrap justify-between gap-x-3 text-[13px] leading-5 text-slate-500">
              <span>Mức đặt {formatCurrency(jar.budget)}</span>
              <span>Đã chi {formatCurrency(jar.spent)}</span>
            </div>
          </li>
        ))}
      </ul>
    </HomeCard>
  );
}
