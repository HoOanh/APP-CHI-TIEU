import { ArrowDownLeft, CreditCard, HandCoins, Layers, type LucideIcon } from 'lucide-react';
import type { DebtDirection, DebtType } from '@/features/debts/debt-schedule';
import { NOTE_COLORS } from '@/lib/money-colors';

const [BLUE, GOLD, , GREEN, BRICK] = NOTE_COLORS;

/** Mỗi loại nợ một icon và một màu, dùng chung cho bảng công nợ và kế hoạch trả nợ. */
export function debtKind(debtType: DebtType = 'standard', direction: DebtDirection = 'payable'): { label: string; icon: LucideIcon; color: string } {
  if (direction === 'receivable') return { label: 'Cho vay', icon: ArrowDownLeft, color: GREEN };
  if (debtType === 'credit') return { label: 'Tín dụng', icon: CreditCard, color: GOLD };
  if (debtType === 'installment') return { label: 'Trả góp', icon: Layers, color: BLUE };
  return { label: 'Đi vay', icon: HandCoins, color: BRICK };
}
