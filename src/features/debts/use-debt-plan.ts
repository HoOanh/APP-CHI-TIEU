import { useEffect } from 'react';
import useSWR from 'swr';
import type { DebtPlanResponse } from '@/features/debts/debt-plan';
import { onTransactionsChanged } from '@/lib/transaction-events';

const fetchPlan = async (url: string): Promise<DebtPlanResponse> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Không tải được kế hoạch trả nợ');
  return response.json() as Promise<DebtPlanResponse>;
};

export function useDebtPlan() {
  const result = useSWR('/api/debts/plan', fetchPlan);
  const { mutate } = result;
  useEffect(() => onTransactionsChanged(() => void mutate()), [mutate]);
  return result;
}
