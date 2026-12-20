export type SavingsAction = 'deposit' | 'withdraw';

export const SAVINGS_TRANSFER_UNAVAILABLE = 'Số dư nguồn không đủ hoặc ví/hũ đã được lưu trữ.';

export function savingsTransferDescription(action: SavingsAction, jarName: string) {
  return action === 'withdraw' ? `Rút tiền từ “${jarName}”` : `Bỏ tiền vào “${jarName}”`;
}

// Check the source balance in the INSERT so simultaneous transfers cannot both spend it.
export function savingsTransferGuard(input: {
  action: SavingsAction;
  ledgerId: number;
  fromAccountId: number;
  toAccountId: number;
  amount: number;
}) {
  const { action, ledgerId, fromAccountId, toAccountId, amount } = input;
  const walletTypes = "'cash', 'bank', 'ewallet'";
  const fromTypes = action === 'deposit' ? walletTypes : "'savings'";
  const toTypes = action === 'deposit' ? "'savings'" : walletTypes;
  return {
    sql: `WHERE ? <= (
      SELECT a.initial_balance + COALESCE((
        SELECT SUM(CASE WHEN e.account_id = a.id AND e.type = 'income' THEN e.amount
                        WHEN e.account_id = a.id AND e.type IN ('expense', 'transfer') THEN -e.amount
                        WHEN e.to_account_id = a.id AND e.type = 'transfer' THEN e.amount ELSE 0 END)
        FROM expenses e WHERE e.ledger_id = a.ledger_id AND (e.account_id = a.id OR e.to_account_id = a.id)
      ), 0) FROM accounts a WHERE a.id = ? AND a.ledger_id = ? AND a.archived = 0 AND a.type IN (${fromTypes})
    ) AND EXISTS (
      SELECT 1 FROM accounts WHERE id = ? AND ledger_id = ? AND archived = 0 AND type IN (${toTypes})
    )`,
    args: [amount, fromAccountId, ledgerId, toAccountId, ledgerId],
  };
}
