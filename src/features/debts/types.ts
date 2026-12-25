import type { DebtDirection, DebtPaymentKind, DebtType, InterestRatePeriod } from '@/features/debts/debt-schedule';

export interface DebtRow {
  id: number | string;
  direction?: DebtDirection;
  debt_type?: DebtType;
  account_id?: number | null;
  account_name?: string | null;
  name: string;
  creditor: string;
  total_amount: number;
  paid_amount: number;
  interest_rate: number;
  interest_rate_period?: InterestRatePeriod;
  statement_day?: number;
  payment_due_day?: number;
  installment_months?: number;
  installment_amount?: number;
  remind_days_before?: number;
  interest_paid_total?: number;
  installments_paid_count?: number;
  current_month_interest_paid?: number;
  current_month_installment_paid?: number;
  start_date?: string;
  due_date: string;
  note?: string;
  status: 'active' | 'completed';
}

export interface QuickPayInput {
  debtId: string | number;
  debtName: string;
  kind: 'interest' | 'installment';
  amount: number;
  periodMonth: string;
  accountId?: number | null;
  installmentIndex?: number;
}

export interface PaymentRecord {
  id: number | string;
  debt_id?: number | string;
  amount: number;
  payment_date?: string;
  date?: string;
  payment_kind?: DebtPaymentKind;
  period_month?: string;
  installment_index?: number;
  account_name?: string | null;
  expense_id?: number | null;
  note: string;
}
