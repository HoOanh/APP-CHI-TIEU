'use client';

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { PayoffScheduleRow } from '@/features/debts/debt-simulator';
import { formatCompactCurrency, formatCurrency, getMonthLabel } from '@/lib/utils';

const TICK = { fontSize: 12, fill: '#64748b' };
const shortMonth = (month: string) => `${Number(month.slice(5))}/${month.slice(2, 4)}`;

export interface RoadmapDebt {
  id: string;
  name: string;
  color: string;
}

/** Mỗi cột là một tháng, mỗi màu là một khoản nợ; màu biến mất là khoản đó đã xong. */
export function DebtRoadmapChart({ rows, debts }: { rows: PayoffScheduleRow[]; debts: RoadmapDebt[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={rows} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap={rows.length > 30 ? 1 : '18%'}>
        <CartesianGrid vertical={false} stroke="#e9eef3" />
        <XAxis dataKey="monthLabel" tickFormatter={shortMonth} tickLine={false} axisLine={false} tick={TICK} minTickGap={16} />
        <YAxis width={48} tickFormatter={(value: number) => (value === 0 ? '0' : formatCompactCurrency(value))} tickLine={false} axisLine={false} tick={TICK} tickCount={4} />
        <Tooltip
          cursor={{ fill: '#f1f5f9' }}
          content={({ active, payload }) => {
            const row = payload?.[0]?.payload as PayoffScheduleRow | undefined;
            if (!active || !row) return null;
            return (
              <div role="status" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13px] leading-5 text-slate-600 shadow-lg">
                <p className="font-semibold text-slate-900">{getMonthLabel(row.monthLabel)}</p>
                {debts.filter((debt) => row.payments[debt.id]).map((debt) => (
                  <p key={debt.id} className="flex items-center gap-2">
                    <span className="size-2 rounded-full" style={{ backgroundColor: debt.color }} />
                    {debt.name}
                    <span className="ml-auto pl-3 font-semibold tabular-nums text-slate-900">{formatCurrency(row.payments[debt.id])}</span>
                  </p>
                ))}
                <p className="mt-1 border-t border-slate-100 pt-1">Còn nợ {formatCurrency(row.remainingTotal)}</p>
              </div>
            );
          }}
        />
        {debts.map((debt) => (
          <Bar key={debt.id} dataKey={(row: PayoffScheduleRow) => row.payments[debt.id] ?? 0} stackId="debts" fill={debt.color} stroke="#fff" strokeWidth={rows.length > 30 ? 0 : 1} maxBarSize={44} isAnimationActive={false} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
