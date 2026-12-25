import { formatCurrency } from './utils.ts';

interface SpendingWithDebt {
  expense: number;
  debtPaid: number;
}

/** Trả nợ vẫn nằm trong "Đã chi"; câu này tách phần đó ra để % tăng giảm không bị hiểu nhầm là tiêu hoang. */
export function debtPaidNote(current: SpendingWithDebt, previous: SpendingWithDebt | null): string | null {
  if (current.debtPaid <= 0 && (previous?.debtPaid ?? 0) <= 0) return null;
  const head = current.debtPaid > 0 ? `Trong đó trả nợ ${formatCurrency(current.debtPaid)}.` : 'Kỳ này chưa trả nợ.';
  const before = previous ? previous.expense - previous.debtPaid : 0;
  if (before <= 0) return current.debtPaid > 0 ? head : null;
  const percent = Math.round(((current.expense - current.debtPaid - before) / before) * 100);
  const change = percent === 0 ? 'chi bằng kỳ trước' : `chi ${percent > 0 ? 'tăng' : 'giảm'} ${Math.abs(percent)}%`;
  return `${head} Không tính trả nợ thì ${change}.`;
}
