'use client';

import { useState } from 'react';
import { SectionCard } from '@/components/shared/SectionCard';
import { useToast } from '@/hooks/useToast';
import { formatShortDate } from '@/lib/utils';

export interface Insight {
  id: number;
  period_start: string;
  period_end: string;
  content: string;
  created_at: string;
}

export function WeeklyInsightCard({ initialInsight }: { initialInsight: Insight | null }) {
  const [generatedInsight, setGeneratedInsight] = useState<Insight | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const { showToast } = useToast();
  const insight = generatedInsight ?? initialInsight;

  async function generateInsight() {
    setIsGenerating(true);
    try {
      const response = await fetch('/api/insights/generate', { method: 'POST' });
      const result = await response.json() as Insight | { error?: string };
      if (!response.ok || !('content' in result)) {
        throw new Error('error' in result ? result.error : 'Không thể tạo phân tích.');
      }
      setGeneratedInsight(result);
      showToast('Đã cập nhật phân tích tuần', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Không thể tạo phân tích.', 'error');
    } finally {
      setIsGenerating(false);
    }
  }

  return (
    <SectionCard>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold leading-6 tracking-[-0.01em] text-slate-900">Tổng kết tuần</h2>
        <button
          type="button"
          disabled={isGenerating}
          onClick={() => void generateInsight()}
          className="-my-2.5 min-h-11 shrink-0 text-[13px] font-semibold text-[#00805a] hover:underline disabled:text-slate-500 disabled:no-underline"
        >
          {isGenerating ? 'Đang viết…' : insight ? 'Cập nhật' : 'Viết tổng kết'}
        </button>
      </div>
      {insight ? (
        <>
          <p className="mt-0.5 text-[13px] leading-5 text-slate-500">{formatShortDate(insight.period_start)} đến {formatShortDate(insight.period_end)}</p>
          <p className="mt-2 whitespace-pre-wrap break-words text-[15px] leading-6 text-slate-700">{insight.content.replace(/^#{1,6}\s+/gm, '').replace(/\*{1,3}/g, '').replace(/_{1,2}/g, '')}</p>
        </>
      ) : (
        <p className="mt-2 text-sm leading-[22px] text-slate-500">Chưa có tổng kết. Bấm “Viết tổng kết” để xem nhận xét chi tiêu 7 ngày qua.</p>
      )}
    </SectionCard>
  );
}
