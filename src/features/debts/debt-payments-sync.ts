import type { Client } from '@libsql/client';
import type { DebtDirection, DebtPaymentKind, DebtType, InterestRatePeriod } from './debt-schedule.ts';
import { UNCLASSIFIED_EXPENSE } from '../../server/schema.ts';
import { getVietnamToday } from '../../lib/utils.ts';

export interface CreateDebtWithSyncInput {
  db: Client;
  userId: number;
  ledgerId?: number;
  defaultAccountId?: number;
  accountId?: number | null;
  direction: DebtDirection;
  debtType?: DebtType;
  name: string;
  creditor: string;
  totalAmount: number;
  interestRate?: number;
  interestRatePeriod?: InterestRatePeriod;
  statementDay?: number;
  paymentDueDay?: number;
  installmentMonths?: number;
  installmentAmount?: number;
  remindDaysBefore?: number;
  startDate?: string;
  dueDate?: string;
  note?: string;
  syncToExpense?: boolean;
  source?: 'web' | 'chat' | 'voice' | 'shortcut';
}

export interface SyncedExpenseSummary {
  id: number;
  amount: number;
  description: string;
  note: string;
  category_id: number | null;
  category_name: string;
  account_id: number | null;
  account_name: string | null;
  expense_date: string;
  type: 'income' | 'expense';
}

export interface CreateDebtWithSyncResult {
  debtId: number;
  ledgerId: number;
  accountId: number | null;
  accountName: string | null;
  direction: DebtDirection;
  debtType: DebtType;
  name: string;
  creditor: string;
  totalAmount: number;
  interestRate: number;
  interestRatePeriod: InterestRatePeriod;
  statementDay: number;
  paymentDueDay: number;
  installmentMonths: number;
  installmentAmount: number;
  remindDaysBefore: number;
  startDate: string;
  dueDate: string;
  note: string;
  status: 'active';
  initialExpenseId: number | null;
  syncedExpense: SyncedExpenseSummary | null;
}

export interface RecordDebtPaymentInput {
  db: Client;
  userId: number;
  ledgerId?: number;
  defaultAccountId?: number;
  debtId: string | number;
  amount: number;
  paymentDate?: string;
  paymentKind?: DebtPaymentKind;
  periodMonth?: string;
  installmentIndex?: number;
  note?: string;
  accountId?: number | null;
  syncToExpense?: boolean;
  source?: 'web' | 'chat' | 'voice' | 'shortcut';
  chatRequestId?: string | null;
  inferredAmount?: boolean;
}

export class DebtPaymentConflict extends Error {}

export interface RecordDebtPaymentResult {
  paymentId: number;
  expenseId: number | null;
  syncedExpense: SyncedExpenseSummary | null;
  debtId: number;
  debtName: string;
  creditor: string;
  direction: DebtDirection;
  paymentKind: DebtPaymentKind;
  periodMonth: string;
  installmentIndex: number;
  amount: number;
  totalAmount: number;
  totalPaid: number;
  remaining: number;
  status: 'active' | 'completed';
  accountName: string | null;
}

async function resolveLedgerAndAccount(
  db: Client,
  userId: number,
  providedLedgerId?: number,
  providedDefaultAccountId?: number,
): Promise<{ ledgerId: number; defaultAccountId: number }> {
  if (providedLedgerId && providedLedgerId > 0 && providedDefaultAccountId && providedDefaultAccountId > 0) {
    return { ledgerId: providedLedgerId, defaultAccountId: providedDefaultAccountId };
  }

  const res = await db.execute({
    sql: `SELECT l.id AS ledger_id,
                 (
                   SELECT a.id FROM accounts a
                   WHERE a.ledger_id = l.id AND a.archived = 0
                   ORDER BY a.is_default DESC, a.id ASC
                   LIMIT 1
                 ) AS default_account_id
          FROM ledgers l
          LEFT JOIN user_profiles p ON p.user_id = ?
          LEFT JOIN ledger_members lm ON lm.ledger_id = l.id AND lm.user_id = ?
          WHERE (l.owner_id = ? OR lm.user_id IS NOT NULL)
          ORDER BY CASE WHEN l.id = p.active_ledger_id THEN 0 ELSE 1 END, l.id ASC
          LIMIT 1`,
    args: [userId, userId, userId],
  });

  let ledgerId = providedLedgerId || Number(res.rows[0]?.ledger_id || 0);
  let defaultAccountId = providedDefaultAccountId || Number(res.rows[0]?.default_account_id || 0);

  if (!ledgerId) {
    const createdLedger = await db.execute({
      sql: "INSERT INTO ledgers (owner_id, name, kind, currency) VALUES (?, 'Ví cá nhân', 'personal', 'VND')",
      args: [userId],
    });
    ledgerId = Number(createdLedger.lastInsertRowid);
    await db.execute({
      sql: "INSERT INTO ledger_members (ledger_id, user_id, role) VALUES (?, ?, 'owner') ON CONFLICT(ledger_id, user_id) DO NOTHING",
      args: [ledgerId, userId],
    });
  }

  if (!defaultAccountId) {
    const accRes = await db.execute({
      sql: 'SELECT id FROM accounts WHERE ledger_id = ? AND archived = 0 ORDER BY is_default DESC, id ASC LIMIT 1',
      args: [ledgerId],
    });
    defaultAccountId = Number(accRes.rows[0]?.id || 0);
  }

  if (!defaultAccountId) {
    const createdAccount = await db.execute({
      sql: "INSERT INTO accounts (ledger_id, user_id, name, type, initial_balance, is_default) VALUES (?, ?, 'Ví chính', 'cash', 0, 1)",
      args: [ledgerId, userId],
    });
    defaultAccountId = Number(createdAccount.lastInsertRowid);
  }

  return { ledgerId, defaultAccountId };
}

async function resolveAccountInLedger(
  db: Client,
  ledgerId: number,
  targetAccountId: number | null,
  fallbackAccountId: number,
): Promise<{ accountId: number | null; accountName: string | null }> {
  const candidateId = targetAccountId || fallbackAccountId;
  if (!candidateId) return { accountId: null, accountName: null };

  const accRes = await db.execute({
    sql: 'SELECT id, name FROM accounts WHERE id = ? AND ledger_id = ? AND archived = 0 LIMIT 1',
    args: [candidateId, ledgerId],
  });
  if (accRes.rows[0]) {
    return { accountId: Number(accRes.rows[0].id), accountName: String(accRes.rows[0].name) };
  }
  if (fallbackAccountId && fallbackAccountId !== candidateId) {
    const defRes = await db.execute({
      sql: 'SELECT id, name FROM accounts WHERE id = ? AND ledger_id = ? AND archived = 0 LIMIT 1',
      args: [fallbackAccountId, ledgerId],
    });
    if (defRes.rows[0]) {
      return { accountId: Number(defRes.rows[0].id), accountName: String(defRes.rows[0].name) };
    }
  }
  return { accountId: null, accountName: null };
}

async function resolveSyncCategory(
  db: Client,
  userId: number,
  kind: 'income' | 'expense',
  preferredNames: string[],
): Promise<{ id: number | null; name: string }> {
  const catRes = await db.execute({
    sql: `SELECT id, name FROM categories
          WHERE (user_id IS NULL OR user_id = ?)
            AND kind = ?
          ORDER BY CASE WHEN user_id = ? THEN 0 ELSE 1 END, id ASC`,
    args: [userId, kind, userId],
  });
  for (const desired of preferredNames) {
    const match = catRes.rows.find((row) => String(row.name) === desired);
    if (match) return { id: Number(match.id), name: String(match.name) };
  }
  const first = catRes.rows[0];
  return first
    ? { id: Number(first.id), name: String(first.name) }
    : { id: null, name: kind === 'income' ? 'Thu nhập' : UNCLASSIFIED_EXPENSE };
}

export async function createDebtWithOptionalSync(
  input: CreateDebtWithSyncInput,
): Promise<CreateDebtWithSyncResult> {
  const { db, userId } = input;
  const ctx = await resolveLedgerAndAccount(db, userId, input.ledgerId, input.defaultAccountId);
  const { accountId, accountName } = await resolveAccountInLedger(
    db,
    ctx.ledgerId,
    input.accountId ?? null,
    ctx.defaultAccountId,
  );

  const debtType: DebtType = input.debtType ?? 'standard';
  const interestRatePeriod: InterestRatePeriod =
    input.interestRatePeriod ?? (debtType === 'credit' ? 'monthly' : 'yearly');
  const startDate = input.startDate || getVietnamToday();
  const dueDate = input.dueDate || '';
  const note = (input.note || '').trim();
  const statementDay = Math.max(0, Math.min(31, Math.round(input.statementDay ?? 0)));
  const paymentDueDay = Math.max(0, Math.min(31, Math.round(input.paymentDueDay ?? 0)));
  const installmentMonths = Math.max(0, Math.min(600, Math.round(input.installmentMonths ?? 0)));
  const installmentAmount = Math.max(0, Number(input.installmentAmount ?? 0));
  const remindDaysBefore = Math.max(0, Math.min(30, Math.round(input.remindDaysBefore ?? 3)));
  const syncToExpense = input.syncToExpense === true;

  let syncCategory = { id: null as number | null, name: '' };
  const txType: 'income' | 'expense' = input.direction === 'payable' ? 'income' : 'expense';
  if (syncToExpense) {
    syncCategory = await resolveSyncCategory(
      db,
      userId,
      txType,
      txType === 'income' ? ['Thu nhập', 'Lương'] : ['Đào góp', UNCLASSIFIED_EXPENSE],
    );
  }

  const tx = await db.transaction('write');
  try {
    let initialExpenseId: number | null = null;
    let syncedExpense: SyncedExpenseSummary | null = null;

    if (syncToExpense && syncCategory.id !== null) {
      const prefix = input.direction === 'payable' ? 'Vay/Mượn' : 'Cho vay';
      const expDescription = `${prefix}: ${input.name}`.slice(0, 160);
      const expNote = (note || `${input.direction === 'payable' ? 'Nhận tiền vay' : 'Chi tiền cho vay'}: ${input.creditor}`).slice(0, 500);
      const expRes = await tx.execute({
        sql: `INSERT INTO expenses
                (user_id, ledger_id, account_id, created_by_user_id, source, amount, description, note, category_id, expense_date, type)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          userId,
          ctx.ledgerId,
          accountId,
          userId,
          input.source ?? 'web',
          input.totalAmount,
          expDescription,
          expNote,
          syncCategory.id,
          startDate,
          txType,
        ],
      });
      initialExpenseId = Number(expRes.lastInsertRowid);
      syncedExpense = {
        id: initialExpenseId,
        amount: input.totalAmount,
        description: expDescription,
        note: expNote,
        category_id: syncCategory.id,
        category_name: syncCategory.name,
        account_id: accountId,
        account_name: accountName,
        expense_date: startDate,
        type: txType,
      };
    }

    const debtRes = await tx.execute({
      sql: `INSERT INTO debts
              (user_id, ledger_id, account_id, direction, debt_type, name, creditor, total_amount,
               interest_rate, interest_rate_period, statement_day, payment_due_day,
               installment_months, installment_amount, remind_days_before, initial_expense_id,
               start_date, due_date, note, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
      args: [
        userId,
        ctx.ledgerId,
        accountId,
        input.direction,
        debtType,
        input.name.trim(),
        input.creditor.trim(),
        input.totalAmount,
        input.interestRate ?? 0,
        interestRatePeriod,
        statementDay,
        paymentDueDay,
        installmentMonths,
        installmentAmount,
        remindDaysBefore,
        initialExpenseId,
        startDate,
        dueDate,
        note,
      ],
    });

    await tx.commit();
    return {
      debtId: Number(debtRes.lastInsertRowid),
      ledgerId: ctx.ledgerId,
      accountId,
      accountName,
      direction: input.direction,
      debtType,
      name: input.name.trim(),
      creditor: input.creditor.trim(),
      totalAmount: input.totalAmount,
      interestRate: input.interestRate ?? 0,
      interestRatePeriod,
      statementDay,
      paymentDueDay,
      installmentMonths,
      installmentAmount,
      remindDaysBefore,
      startDate,
      dueDate,
      note,
      status: 'active',
      initialExpenseId,
      syncedExpense,
    };
  } catch (error) {
    await tx.rollback().catch(() => {});
    throw error;
  }
}

export async function recordDebtPaymentWithSync(
  input: RecordDebtPaymentInput,
): Promise<RecordDebtPaymentResult | null> {
  const { db, userId, debtId } = input;
  let amount = input.amount;
  const ctx = await resolveLedgerAndAccount(db, userId, input.ledgerId, input.defaultAccountId);

  const ownedDebtRes = await db.execute({
    sql: `SELECT d.id, d.user_id, d.ledger_id, d.account_id, d.direction, d.debt_type,
                 d.name, d.creditor, d.total_amount, d.installment_months
          FROM debts d
          WHERE d.id = ?
            AND (d.ledger_id = ? OR (d.ledger_id IS NULL AND d.user_id = ?))
          LIMIT 1`,
    args: [debtId, ctx.ledgerId, userId],
  });
  const debtRow = ownedDebtRes.rows[0];
  if (!debtRow) return null;

  const direction: DebtDirection = debtRow.direction === 'receivable' ? 'receivable' : 'payable';
  const ledgerId = Number(debtRow.ledger_id) || ctx.ledgerId;
  const paymentDate = input.paymentDate || getVietnamToday();
  const paymentKind: DebtPaymentKind = input.paymentKind ?? 'principal';
  const periodMonth = input.periodMonth && /^\d{4}-\d{2}$/.test(input.periodMonth)
    ? input.periodMonth
    : paymentDate.slice(0, 7);
  const installmentIndex = Math.max(0, Math.round(input.installmentIndex ?? 0));
  const note = (input.note || '').trim();
  const syncToExpense = input.syncToExpense !== false;

  const preferredAccountId = input.accountId
    ?? (debtRow.account_id !== null && debtRow.account_id !== undefined ? Number(debtRow.account_id) : null)
    ?? ctx.defaultAccountId;
  const { accountId: resolvedAccountId, accountName } = await resolveAccountInLedger(
    db,
    ledgerId,
    preferredAccountId,
    ctx.defaultAccountId,
  );

  // Interest payments are always an expense; receivable principal payments are income; payable principal/installment are expense.
  const txType: 'income' | 'expense' =
    paymentKind === 'interest'
      ? 'expense'
      : direction === 'receivable'
        ? 'income'
        : 'expense';

  let syncCategory = { id: null as number | null, name: '' };
  if (syncToExpense) {
    syncCategory = await resolveSyncCategory(
      db,
      userId,
      txType,
      txType === 'expense' ? ['Đào góp', UNCLASSIFIED_EXPENSE] : ['Thu nhập', 'Lương'],
    );
  }

  const debtName = String(debtRow.name);
  const creditor = String(debtRow.creditor || '').trim();
  const debtLabel = creditor && creditor.toLocaleLowerCase('vi') !== debtName.trim().toLocaleLowerCase('vi')
    ? `${debtName} (${creditor})`
    : debtName;
  const totalInstallments = Number(debtRow.installment_months) || 0;
  let expDescription = '';
  if (paymentKind === 'interest') {
    const [, m] = periodMonth.split('-');
    expDescription = `Trả lãi T${Number(m)}/${periodMonth.slice(0, 4)}: ${debtLabel}`;
  } else if (paymentKind === 'installment') {
    const idxPart = installmentIndex > 0
      ? (totalInstallments > 0 ? ` kỳ ${installmentIndex}/${totalInstallments}` : ` kỳ ${installmentIndex}`)
      : '';
    expDescription = `Trả góp${idxPart}: ${debtLabel}`;
  } else {
    expDescription = `${direction === 'payable' ? 'Trả nợ' : 'Thu nợ'}: ${debtLabel}`;
  }
  expDescription = expDescription.slice(0, 160);

  const tx = await db.transaction('write');
  try {
    if (input.chatRequestId) {
      const claimed = await tx.execute({
        sql: `INSERT INTO expense_chat_requests (user_id, request_id) VALUES (?, ?)
              ON CONFLICT(user_id, request_id) DO NOTHING`,
        args: [userId, input.chatRequestId],
      });
      if (claimed.rowsAffected === 0) {
        await tx.rollback();
        return null;
      }
    }

    if (input.source === 'chat' || input.source === 'voice' || input.source === 'shortcut') {
      const current = await tx.execute({
        sql: `SELECT d.status, d.total_amount,
                     COALESCE(SUM(CASE WHEN COALESCE(dp.payment_kind, 'principal') != 'interest' THEN dp.amount END), 0) AS paid,
                     COALESCE(SUM(CASE WHEN dp.payment_kind = ?
                       AND COALESCE(NULLIF(dp.period_month, ''), substr(dp.payment_date, 1, 7)) = ?
                       THEN dp.amount END), 0) AS period_paid
              FROM debts d LEFT JOIN debt_payments dp ON dp.debt_id = d.id
              WHERE d.id = ? GROUP BY d.id`,
        args: [paymentKind, periodMonth, debtId],
      });
      const balance = current.rows[0];
      if (!balance || balance.status !== 'active') {
        throw new DebtPaymentConflict(`Khoản "${debtLabel}" đã tất toán hoặc không còn khả dụng.`);
      }
      const remaining = Number(balance.total_amount) - Number(balance.paid);
      if (input.inferredAmount) {
        amount = Math.min(amount - Number(balance.period_paid), paymentKind === 'interest' ? amount : remaining);
        if (amount <= 0) {
          throw new DebtPaymentConflict(`Kỳ ${periodMonth} của "${debtLabel}" đã được ghi nhận đủ.`);
        }
      }
      if (paymentKind !== 'interest' && amount > remaining) {
        throw new DebtPaymentConflict(`Số tiền thanh toán vượt số gốc còn lại của "${debtLabel}".`);
      }
    }

    let expenseId: number | null = null;
    let syncedExpense: SyncedExpenseSummary | null = null;
    if (syncToExpense) {
      const expRes = await tx.execute({
        sql: `INSERT INTO expenses
                (user_id, ledger_id, account_id, created_by_user_id, source, amount, description, note, category_id, expense_date, type, client_request_id)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          userId,
          ledgerId,
          resolvedAccountId,
          userId,
          input.source ?? 'web',
          amount,
          expDescription,
          note.slice(0, 500),
          syncCategory.id,
          paymentDate,
          txType,
          input.chatRequestId ? `chat:${input.chatRequestId}:0` : null,
        ],
      });
      expenseId = Number(expRes.lastInsertRowid);
      syncedExpense = {
        id: expenseId,
        amount,
        description: expDescription,
        note: note.slice(0, 500),
        category_id: syncCategory.id,
        category_name: syncCategory.name,
        account_id: resolvedAccountId,
        account_name: accountName,
        expense_date: paymentDate,
        type: txType,
      };
    }

    const paymentRes = await tx.execute({
      sql: `INSERT INTO debt_payments
              (user_id, ledger_id, account_id, expense_id, debt_id, amount, payment_date, payment_kind, period_month, installment_index, note)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        userId,
        ledgerId,
        resolvedAccountId,
        expenseId,
        debtId,
        amount,
        paymentDate,
        paymentKind,
        periodMonth,
        installmentIndex,
        note,
      ],
    });

    const paidRes = await tx.execute({
      sql: `SELECT COALESCE(SUM(CASE WHEN COALESCE(payment_kind, 'principal') != 'interest' THEN amount ELSE 0 END), 0) AS sum
            FROM debt_payments
            WHERE debt_id = ?`,
      args: [debtId],
    });
    const totalAmount = Number(debtRow.total_amount) || 0;
    const totalPaid = Number(paidRes.rows[0]?.sum) || 0;
    const nextStatus: 'active' | 'completed' = totalPaid >= totalAmount ? 'completed' : 'active';

    await tx.execute({
      sql: 'UPDATE debts SET status = ? WHERE id = ?',
      args: [nextStatus, debtId],
    });

    await tx.commit();

    return {
      paymentId: Number(paymentRes.lastInsertRowid),
      expenseId,
      syncedExpense,
      debtId: Number(debtRow.id),
      debtName,
      creditor: String(debtRow.creditor),
      direction,
      paymentKind,
      periodMonth,
      installmentIndex,
      amount,
      totalAmount,
      totalPaid,
      remaining: Math.max(0, totalAmount - totalPaid),
      status: nextStatus,
      accountName,
    };
  } catch (error) {
    await tx.rollback().catch(() => {});
    throw error;
  }
}
