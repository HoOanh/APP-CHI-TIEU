'use client';

import type { ReactNode } from 'react';
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AXIS_TICK, EXPENSE_COLOR, GRID_COLOR, INCOME_COLOR, PREVIOUS_COLOR } from '@/features/stats/chart-theme';
import type { CumulativePoint, FlowPoint } from '@/features/stats/stats-metrics';
import { formatCompactCurrency, formatCurrency } from '@/lib/utils';

const formatTick = (value: number) => (value === 0 ? '0' : formatCompactCurrency(value));

export function periodLabel(date: string, short = false): string {
  if (/^\d{4}-\d{2}$/.test(date)) return short ? `T${Number(date.slice(5))}` : `Tháng ${Number(date.slice(5))}/${date.slice(0, 4)}`;
  if (/^Q\d$/.test(date)) return short ? date : `Quý ${date.slice(1)}`;
  return short ? date : `Năm ${date}`;
}

function TooltipBox({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="status" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13px] leading-5 shadow-lg">
      <p className="font-semibold text-slate-900">{title}</p>
      {children}
    </div>
  );
}

function TooltipRow({ color, label, value }: { color: string; label: string; value: number }) {
  return (
    <p className="flex items-center gap-2 text-slate-600">
      <span className="size-2 rounded-full" style={{ backgroundColor: color }} />
      {label}
      <span className="ml-auto pl-3 font-semibold tabular-nums text-slate-900">{formatCurrency(value)}</span>
    </p>
  );
}

/** Tổng chi cộng dồn: đường tháng này nằm trên đường tháng trước nghĩa là đang chi nhanh hơn. */
export function CumulativeChart({ points }: { points: CumulativePoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID_COLOR} />
        <XAxis dataKey="day" ticks={[1, 5, 10, 15, 20, 25, 30]} tickLine={false} axisLine={false} tick={AXIS_TICK} />
        <YAxis width={48} tickFormatter={formatTick} tickLine={false} axisLine={false} tick={AXIS_TICK} tickCount={4} />
        <Tooltip
          cursor={{ stroke: '#cbd5e1' }}
          content={({ active, label, payload }) => {
            const point = payload?.[0]?.payload as CumulativePoint | undefined;
            if (!active || !point) return null;
            return (
              <TooltipBox title={`Tới ngày ${label}`}>
                {point.current !== null
                  ? <TooltipRow color={EXPENSE_COLOR} label="Tháng này" value={point.current} />
                  : point.forecast !== null ? <TooltipRow color={EXPENSE_COLOR} label="Dự kiến" value={point.forecast} /> : null}
                {point.previous !== null ? <TooltipRow color={PREVIOUS_COLOR} label="Tháng trước" value={point.previous} /> : null}
              </TooltipBox>
            );
          }}
        />
        <Line dataKey="previous" type="linear" stroke={PREVIOUS_COLOR} strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
        <Line dataKey="forecast" type="linear" stroke={EXPENSE_COLOR} strokeWidth={2} strokeDasharray="3 5" dot={false} activeDot={false} isAnimationActive={false} />
        <Area dataKey="current" type="linear" stroke={EXPENSE_COLOR} strokeWidth={3} fill={EXPENSE_COLOR} fillOpacity={0.14} dot={false} activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }} isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function FlowChart({ points }: { points: FlowPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={points} margin={{ top: 8, right: 0, left: 0, bottom: 0 }} barGap={2} barCategoryGap="28%">
        <CartesianGrid vertical={false} stroke={GRID_COLOR} />
        <XAxis dataKey="date" tickFormatter={(value: string) => periodLabel(value, true)} tickLine={false} axisLine={false} tick={AXIS_TICK} interval={0} />
        <YAxis width={48} tickFormatter={formatTick} tickLine={false} axisLine={false} tick={AXIS_TICK} tickCount={4} />
        <Tooltip
          cursor={{ fill: '#f1f5f9' }}
          content={({ active, payload }) => {
            const point = payload?.[0]?.payload as FlowPoint | undefined;
            if (!active || !point) return null;
            const saved = point.income - point.expense;
            return (
              <TooltipBox title={periodLabel(point.date)}>
                <TooltipRow color={INCOME_COLOR} label="Thu" value={point.income} />
                <TooltipRow color={EXPENSE_COLOR} label="Chi" value={point.expense} />
                <p className="flex border-t border-slate-100 pt-1 text-slate-600">
                  {saved >= 0 ? 'Còn dư' : 'Thâm hụt'}
                  <span className="ml-auto pl-3 font-semibold tabular-nums text-slate-900">{formatCurrency(Math.abs(saved))}</span>
                </p>
              </TooltipBox>
            );
          }}
        />
        <Bar dataKey="income" fill={INCOME_COLOR} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
        <Bar dataKey="expense" fill={EXPENSE_COLOR} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
