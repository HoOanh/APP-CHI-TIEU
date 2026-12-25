import Link from 'next/link';
import { ChevronRight, Plus, Wallet, WalletCards, type LucideIcon } from 'lucide-react';
import { HERO_SURFACE, HeroWatermark } from '@/components/shared/HeroSurface';
import { cn } from '@/lib/utils';

export function FirstRun({ month, isViewer }: { month: string; isViewer: boolean }) {
  if (isViewer) {
    return <p className="rounded-[22px] border border-slate-200 bg-white p-[18px] text-sm leading-[22px] text-slate-600">Sổ này chưa có giao dịch nào.</p>;
  }
  return (
    <div className="mx-auto max-w-xl space-y-3.5">
      <section className={cn(HERO_SURFACE, 'px-5 pb-5 pt-[22px]')}>
        <HeroWatermark />
        <div className="relative">
          <h2 className="text-2xl font-semibold leading-8 tracking-[-0.03em]">Ghi khoản chi đầu tiên của tháng {Number(month.slice(5, 7))}</h2>
          <p className="mb-[18px] mt-2 text-[15px] font-medium leading-[23px]">Gõ như nhắn tin, ví dụ “ăn trưa 45k” hoặc “đổ xăng 80k hôm qua”.</p>
          <Link href="/chat" className="flex min-h-[50px] items-center justify-center gap-1.5 rounded-2xl bg-white text-[15px] font-semibold text-[#00704d]">
            <Plus className="size-[19px]" aria-hidden />
            Ghi nhanh
          </Link>
        </div>
      </section>
      <Step href="/budgets" icon={WalletCards} title="Đặt mức chi mỗi ngày" detail="Biết hôm nay còn được chi bao nhiêu" />
      <Step href="/settings/accounts" icon={Wallet} title="Nhập số dư ví" detail="Để số dư khớp tiền đang có" />
    </div>
  );
}

function Step({ href, icon: Icon, title, detail }: { href: string; icon: LucideIcon; title: string; detail: string }) {
  return (
    <Link href={href} className="flex items-center gap-3 rounded-[22px] border border-slate-200 bg-white p-[18px] shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-emerald-300">
      <Icon className="size-[22px] shrink-0 text-[#00805a]" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold leading-[22px]">{title}</span>
        <span className="block text-[13px] leading-5 text-slate-500">{detail}</span>
      </span>
      <ChevronRight className="size-[18px] shrink-0 text-slate-500" aria-hidden />
    </Link>
  );
}
