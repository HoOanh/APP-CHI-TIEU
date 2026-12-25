import type { ReactNode } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export function SectionCard({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section className={cn('min-w-0 rounded-[22px] border border-slate-200 bg-white p-[18px] shadow-[0_1px_2px_rgba(15,23,42,0.04)]', className)}>
      {children}
    </section>
  );
}

export function CardHeader({ title, note, href, linkLabel }: { title: string; note?: string; href?: string; linkLabel?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="min-w-0 text-base font-semibold leading-6 tracking-[-0.01em] text-slate-900">{title}</h2>
      {href ? (
        <Link href={href} className="-my-2.5 inline-flex min-h-11 shrink-0 items-center gap-0.5 text-[13px] font-semibold text-[#00805a] hover:underline">
          {linkLabel}
          <ChevronRight className="size-[15px]" aria-hidden />
        </Link>
      ) : note ? (
        <span className="shrink-0 text-[13px] text-slate-500">{note}</span>
      ) : null}
    </div>
  );
}

export function Meter({ percent, over = false, className }: { percent: number; over?: boolean; className?: string }) {
  return (
    <div className={cn('h-2 overflow-hidden rounded-full bg-[#eef2f6]', className)} aria-hidden>
      <div className={cn('h-full rounded-full', over ? 'bg-rose-600' : 'bg-[#00bc7c]')} style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} />
    </div>
  );
}
