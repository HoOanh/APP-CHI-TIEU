'use client';

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { formatCurrency, formatShortDate } from '@/lib/utils';

interface DatePoint {
  date: string;
  total: number;
  income_total?: number;
}
interface StatsChartsProps {
  byDate: DatePoint[];
  period: 'daily' | 'monthly' | 'quarterly' | 'yearly';
  total: number;
  incomeTotal?: number;
}

function formatAxis(value: string, period: StatsChartsProps['period']) {
  if (period === 'daily') return value.slice(-2);
  if (period === 'monthly' && /^\d{4}-\d{2}$/.test(value)) return `T${Number(value.slice(5))}`;
  return value;
}

export function StatsCharts({ byDate, period, total, incomeTotal = 0 }: StatsChartsProps) {
  const nonZeroDays = byDate.filter((point) => point.total > 0 || (point.income_total ?? 0) > 0).length;
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-start justify-between gap-2 px-4 pb-1 pt-4">
        <div>
          <h2 className="text-[15px] font-semibold text-slate-800">Xu hướng thu &amp; chi</h2>
          <p className="mt-0.5 text-xs text-slate-400">{nonZeroDays} kỳ có phát sinh giao dịch</p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-[#00a970]">
            <span className="size-2 rounded-full bg-[#00bc7c]" />
            +{formatCurrency(incomeTotal)}
          </span>
          <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-[#f15b64]">
            <span className="size-2 rounded-full bg-[#f15b64]" />
            −{formatCurrency(total)}
          </span>
        </div>
      </div>
      <div className="h-[205px] px-1 pb-2 pt-3">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={byDate} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}>
            <defs>
              <linearGradient id="income-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#00bc7c" stopOpacity={0.18} />
                <stop offset="95%" stopColor="#00bc7c" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="spending-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#f15b64" stopOpacity={0.22} />
                <stop offset="95%" stopColor="#f15b64" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="#edf1f2" strokeDasharray="3 3" />
            <XAxis
              dataKey="date"
              tickFormatter={(value: string) => formatAxis(value, period)}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 10, fill: '#94a3b8' }}
              dy={8}
              minTickGap={period === 'daily' ? 24 : 10}
            />
            <Tooltip
              cursor={{ stroke: '#94a3b8', strokeOpacity: 0.35 }}
              contentStyle={{ backgroundColor: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', fontSize: '12px' }}
              formatter={(value, name) => [
                formatCurrency(Number(value)),
                name === 'income_total' ? 'Thu nhập' : 'Chi tiêu',
              ]}
              labelFormatter={(label) =>
                period === 'daily'
                  ? `Ngày ${formatShortDate(String(label))}`
                  : period === 'monthly' && /^\d{4}-\d{2}$/.test(String(label))
                    ? `Tháng ${Number(String(label).slice(5))}/${String(label).slice(0, 4)}`
                    : String(label)
              }
            />
            <Area
              type="monotone"
              dataKey="income_total"
              stroke="#00bc7c"
              strokeWidth={2}
              fill="url(#income-fill)"
              activeDot={{ r: 4, fill: '#00bc7c', stroke: '#fff', strokeWidth: 2 }}
            />
            <Area
              type="monotone"
              dataKey="total"
              stroke="#f15b64"
              strokeWidth={2.5}
              fill="url(#spending-fill)"
              activeDot={{ r: 4, fill: '#f15b64', stroke: '#fff', strokeWidth: 2 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
