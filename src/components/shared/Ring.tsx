import type { ReactNode } from 'react';

/** Vòng tiến độ. Phần vượt 100% không vẽ thêm, nên người gọi tự đổi màu để báo. */
export function Ring({ percent, color, children }: { percent: number; color: string; children: ReactNode }) {
  const radius = 27;
  const length = 2 * Math.PI * radius;
  const filled = (Math.max(0, Math.min(100, percent)) / 100) * length;
  return (
    <span className="relative flex size-16 shrink-0 items-center justify-center" aria-hidden>
      <svg viewBox="0 0 64 64" className="absolute inset-0 -rotate-90">
        <circle cx="32" cy="32" r={radius} fill="none" stroke={color} strokeOpacity={0.16} strokeWidth="8" />
        {filled > 0 ? <circle cx="32" cy="32" r={radius} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round" strokeDasharray={`${filled} ${length}`} /> : null}
      </svg>
      <span className="text-[13px] font-semibold tabular-nums text-slate-900">{children}</span>
    </span>
  );
}
