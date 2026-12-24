import type { Client } from '@libsql/client';
import { getBudgetAlert } from '@/features/budgets/budget-alert';
import {
  cleanTransactionDescription,
  findChatTransactionDate,
  parseMultiLineChatTransactions,
  parseSimpleChatTransaction,
} from './chat-transaction-text';
import {
  hasDebtKeyword,
  matchActiveDebt,
  parseFastPathDebtMessage,
  type ActiveDebtCandidate,
  type FastPathDebtAction,
} from './debt-chat-parser';
import { createDebtWithOptionalSync, DebtPaymentConflict, recordDebtPaymentWithSync, type SyncedExpenseSummary } from '@/features/debts/debt-payments-sync';
import { estimateMonthlyInterest, type DebtPaymentKind } from '@/features/debts/debt-schedule';
import { findChatTransactions, saveChatTransactions } from './expense-chat';
import {
  normalizeMerchantKeyword,
  parseFastPathTransaction,
  parseFastPathTransfer,
  resolveExplicitImageContextCategory,
  type FastPathMerchantRule,
} from './fast-path-parser';
import { answerFinancialQuestion, isFinancialQuestion, type FinancialQaMetric } from './financial-qa';
import {
  AiRateLimitError,
  AiServiceError,
  analyzeTransactions,
  correctPendingTransactions,
  parseTransactionsText,
  parseUnifiedDebtAction,
  type ParsedTransaction,
  type PendingTransactionForCorrection,
} from '@/features/ai/gemini';
import { assertLedgerAccess, LedgerAccessError, notifyOtherLedgerMembers } from '@/server/ledger-access';
import { ensureUserLedgerAndAccount } from '@/server/ledger-context';
import { parseSavingsChat } from './savings-chat';
import { SAVINGS_TRANSFER_UNAVAILABLE, savingsTransferGuard } from '@/features/savings/savings-transfer';
import { UNCLASSIFIED_EXPENSE } from '@/server/schema';
import { parseSmartSplitMessage } from './smart-split';
import { extractHashtagsFromText, syncExpenseTags } from '@/features/transactions/tags';
import { formatCurrency, getVietnamToday } from '@/lib/utils';
import { sendPushToUser } from '@/features/pwa/web-push';

export const MAX_CHAT_IMAGES = 6;
export const MAX_CHAT_IMAGE_BYTES = 5 * 1024 * 1024;

export interface ChatImagePayload {
  base64Data: string;
  mimeType: string;
  size: number;
}

export interface ChatPipelineInput {
  db: Client;
  userId: number;
  userName?: string;
  message: string;
  images: ChatImagePayload[];
  mode?: 'auto' | 'expense' | 'debt';
  accountId?: number | null;
  requestId?: string | null;
  correctionContext?: PendingTransactionForCorrection[];
  source?: 'chat' | 'voice' | 'shortcut';
}

export interface ChatDebtReceiptData {
  action?: 'created_payable' | 'created_receivable' | 'paid_principal' | 'paid_interest' | 'paid_installment' | 'collected_receivable';
  debt_id: number;
  debt_name: string;
  creditor: string;
  direction: 'payable' | 'receivable';
  debt_type?: 'standard' | 'credit' | 'installment';
  interest_rate?: number;
  interest_rate_period?: 'monthly' | 'yearly';
  statement_day?: number;
  payment_due_day?: number;
  installment_months?: number;
  installment_amount?: number;
  payment_kind?: DebtPaymentKind;
  period_month?: string;
  amount: number;
  paid_amount: number;
  remaining: number;
  status: 'active' | 'completed';
  account_name: string | null;
}

export interface ChatPipelineOutput {
  status: number;
  body: {
    saved?: boolean;
    intent?: 'expense' | 'income' | 'transfer' | 'debt' | 'question' | 'split';
    fast_path?: boolean;
    message?: string;
    answer?: string;
    qaMetrics?: FinancialQaMetric[];
    transactions?: unknown[];
    budgetAlerts?: unknown[];
    splitReceipt?: {
      totalAmount: number;
      peopleCount: number;
      myShare: number;
      receivableAmount: number;
      debtId: number;
      debtName: string;
      creditor: string;
    };
    receiptData?: ChatDebtReceiptData;
    correction?: boolean;
    error?: string;
  };
  headers?: Record<string, string>;
}

export async function processChatSubmission(input: ChatPipelineInput): Promise<ChatPipelineOutput> {
  const {
    db,
    userId,
    message,
    images,
    requestId = null,
    correctionContext = [],
    source = 'chat',
  } = input;

  if (images.length > MAX_CHAT_IMAGES) {
    return {
      status: 413,
      body: { error: `Tối đa ${MAX_CHAT_IMAGES} ảnh mỗi lần gửi.` },
    };
  }
  if (images.some((img) => img.size > MAX_CHAT_IMAGE_BYTES)) {
    return {
      status: 413,
      body: { error: 'Mỗi ảnh không được vượt quá 5MB.' },
    };
  }

  try {
    const ctx = await ensureUserLedgerAndAccount(db, userId);
    const grant = await assertLedgerAccess(db, userId, ctx.ledgerId, 'viewer');
    const getActorName = async () => {
      if (input.userName) return input.userName;
      const uRes = await db.execute({ sql: 'SELECT name FROM users WHERE id = ? LIMIT 1', args: [userId] });
      return String(uRes.rows[0]?.name || 'Thành viên');
    };

    if (requestId) {
      if (!/^[a-z0-9_-]{8,80}$/i.test(requestId)) {
        return { status: 400, body: { error: 'Mã yêu cầu không hợp lệ.' } };
      }
      const saved = await findChatTransactions(db, userId, requestId);
      if (saved) {
        return {
          status: 200,
          body: { saved: true, intent: saved[0]?.type === 'transfer' ? 'transfer' : 'expense', transactions: saved },
        };
      }
    }

    if (!message && !images.length) {
      return {
        status: 400,
        body: { error: 'Hãy nhập giao dịch, câu hỏi hoặc gửi ảnh biên lai.' },
      };
    }

    const today = getVietnamToday();

    // 1. Check Financial Q&A branch first (pure text question)
    if (!images.length && !correctionContext.length && isFinancialQuestion(message)) {
      const qa = await answerFinancialQuestion(db, userId, ctx.ledgerId, message);
      return {
        status: 200,
        body: {
          saved: false,
          intent: 'question',
          answer: qa.answer,
          qaMetrics: qa.metrics,
        },
      };
    }

    // 2. Enforce editor access before any write / parsing path
    await assertLedgerAccess(db, userId, ctx.ledgerId, 'editor');

    // 3. Reject ambiguous edit-old-transaction instructions via chat
    if (
      requestId
      && !images.length
      && /^(?:sửa|đổi|chỉnh(?: sửa)?|cập nhật|xo[áảa])\s+(?:lại\s+)?(?:giao dịch|khoản (?:chi|thu|vừa)|số tiền|danh mục|ngày giao dịch)(?=\s|$)/iu.test(message)
    ) {
      return {
        status: 422,
        body: { error: 'Dùng nút Sửa trên giao dịch đã lưu để cập nhật.' },
      };
    }

    // 4. Load active accounts and active debts in one batch
    const [accountsRes, activeDebtsRes] = await db.batch(
      [
        {
          sql: `SELECT id, name, type, is_default
                FROM accounts
                WHERE ledger_id = ? AND archived = 0
                ORDER BY is_default DESC, id ASC`,
          args: [ctx.ledgerId],
        },
        {
          sql: `SELECT d.id, d.name, d.creditor, d.direction, d.debt_type,
                       d.total_amount, d.interest_rate, d.interest_rate_period,
                       d.installment_amount, d.installment_months,
                       COALESCE((
                         SELECT SUM(CASE WHEN COALESCE(dp.payment_kind, 'principal') != 'interest' THEN dp.amount ELSE 0 END)
                         FROM debt_payments dp WHERE dp.debt_id = d.id
                       ), 0) AS paid_amount
                FROM debts d
                WHERE (d.ledger_id = ? OR (d.ledger_id IS NULL AND d.user_id = ?))
                  AND d.status = 'active'
                ORDER BY d.created_at DESC`,
          args: [ctx.ledgerId, userId],
        },
      ],
      'read',
    );

    const accounts = accountsRes.rows.map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      type: String(r.type),
      isDefault: Number(r.is_default) === 1,
    }));
    const explicitAccountId = accounts.find((account) => account.id === input.accountId)?.id;
    const selectedAccountId = explicitAccountId ?? ctx.defaultAccountId;

    const activeDebts: ActiveDebtCandidate[] = activeDebtsRes.rows.map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      creditor: String(r.creditor || ''),
      direction: r.direction === 'receivable' ? 'receivable' : 'payable',
      debtType: r.debt_type === 'credit' || r.debt_type === 'installment' ? r.debt_type : 'standard',
      totalAmount: Number(r.total_amount) || 0,
      paidAmount: Number(r.paid_amount) || 0,
      interestRate: Number(r.interest_rate) || 0,
      interestRatePeriod: r.interest_rate_period === 'monthly' ? 'monthly' : 'yearly',
      installmentAmount: Number(r.installment_amount) || 0,
      installmentMonths: Number(r.installment_months) || 0,
    }));

    const isCorrection = !images.length && correctionContext.length > 0;
    const isNewText = !images.length && !isCorrection;
    const hashtagInfo = isNewText
      ? extractHashtagsFromText(message)
      : { tags: [], cleanedText: message, hasReimburseHint: false };
    const parsedMessage = hashtagInfo.cleanedText || message;
    const defaultReimburseStatus: 'none' | 'pending' = hashtagInfo.hasReimburseHint ? 'pending' : 'none';

    const dateMention = isNewText ? findChatTransactionDate(parsedMessage, today) : undefined;
    if (dateMention?.date === null) {
      return { status: 422, body: { error: 'Ngày giao dịch không hợp lệ. Kiểm tra lại ngày/tháng.' } };
    }

    // Check savings and wallet transfers before parsing debts or ordinary expenses.
    if (isNewText) {
      const savings = parseSavingsChat({ message: parsedMessage, today, accounts, accountId: input.accountId });
      if (savings && 'error' in savings) return { status: 422, body: { error: savings.error } };

      const transfer = savings?.transfer ?? parseFastPathTransfer({ message: parsedMessage, today, accounts });
      if (transfer) {
        const reqKey = requestId ? `chat:${requestId}:0` : null;
        const savingsGuard = savings ? savingsTransferGuard({
          action: savings.action,
          ledgerId: ctx.ledgerId,
          fromAccountId: transfer.fromAccountId,
          toAccountId: transfer.toAccountId,
          amount: transfer.amount,
        }) : null;
        const [insertResult] = await db.batch([
          {
            sql: `INSERT INTO expenses
                    (user_id, ledger_id, account_id, to_account_id, created_by_user_id, source, amount, description, note, category_id, expense_date, type, client_request_id)
                  SELECT ?, ?, ?, ?, ?, ?, ?, ?, '', NULL, ?, 'transfer', ?
                  ${savingsGuard?.sql ?? 'WHERE 1'}
                  ON CONFLICT(user_id, client_request_id) WHERE client_request_id IS NOT NULL DO NOTHING`,
            args: [
              userId,
              ctx.ledgerId,
              transfer.fromAccountId,
              transfer.toAccountId,
              userId,
              source,
              transfer.amount,
              transfer.description,
              transfer.date,
              reqKey,
              ...(savingsGuard?.args ?? []),
            ],
          },
          ...(requestId ? [{
            sql: `INSERT INTO expense_chat_requests (user_id, request_id)
                  SELECT ?, ? WHERE EXISTS (
                    SELECT 1 FROM expenses WHERE user_id = ? AND client_request_id = ? AND ledger_id = ?
                  )
                  ON CONFLICT(user_id, request_id) DO NOTHING`,
            args: [userId, requestId, userId, reqKey, ctx.ledgerId],
          }] : []),
        ], 'write');
        if (insertResult.rowsAffected === 0) {
          const saved = requestId ? await findChatTransactions(db, userId, requestId) : null;
          if (saved) return { status: 200, body: { saved: true, intent: 'transfer', transactions: saved } };
          return { status: 409, body: { error: SAVINGS_TRANSFER_UNAVAILABLE } };
        }

        const createdId = Number(insertResult.lastInsertRowid);
        void notifyOtherLedgerMembers(db, sendPushToUser, {
          ledgerId: ctx.ledgerId,
          actorUserId: userId,
          actorName: await getActorName(),
          title: `Sổ "${grant.ledgerName}" vừa chuyển ví`,
          body: `${transfer.description} (${formatCurrency(transfer.amount)})`,
          url: '/expenses',
        }).catch(() => {});
        return {
          status: 201,
          body: {
            saved: true,
            intent: 'transfer',
            fast_path: true,
            message: savings ? `Đã chuyển ${formatCurrency(transfer.amount)} từ ${transfer.fromAccountName} sang ${transfer.toAccountName}.` : undefined,
            transactions: [{
              id: createdId,
              amount: transfer.amount,
              description: transfer.description,
              note: '',
              category_id: null,
              category_name: 'Chuyển ví',
              account_id: transfer.fromAccountId,
              account_name: transfer.fromAccountName,
              to_account_id: transfer.toAccountId,
              to_account_name: transfer.toAccountName,
              expense_date: transfer.date,
              type: 'transfer',
            }],
            budgetAlerts: [],
          },
        };
      }
    }

    // Parse debt and lending intent before ordinary transactions.
    if (isNewText && parsedMessage) {
      const fastDebt = parseFastPathDebtMessage(parsedMessage, today, activeDebts);
      if (fastDebt) {
        const fastDebtOut = await executeFastPathDebtAction({
          db,
          userId,
          ledgerId: ctx.ledgerId,
          defaultAccountId: ctx.defaultAccountId,
          accountId: explicitAccountId,
          action: fastDebt,
          requestId,
          source,
          fastPath: true,
        });
        if (fastDebtOut) {
          if (fastDebtOut.status === 201) notifyDebtUpdate({
            db,
            ledgerId: ctx.ledgerId,
            ledgerName: grant.ledgerName,
            userId,
            getActorName,
            message: fastDebtOut.body.message || '',
          });
          return fastDebtOut;
        }
      }
    }

    const hasDebtIntent = Boolean(parsedMessage && hasDebtKeyword(parsedMessage));
    if (!isCorrection && (input.mode === 'debt' || hasDebtIntent)) {
      const debtSummaries = activeDebts.map((d) => {
        const dir = d.direction === 'receivable' ? 'Cho vay' : 'Đi vay';
        const kind = d.debtType === 'credit' ? 'Tín dụng' : d.debtType === 'installment' ? 'Trả góp' : 'Thường';
        return `[${dir}/${kind}] ${d.name} (${d.creditor}) - còn ${formatCurrency(Math.max(0, d.totalAmount - d.paidAmount))}`;
      });
      let aiDebtFailed = false;
      const aiDebt = await parseUnifiedDebtAction(
        parsedMessage || message,
        debtSummaries,
        userId,
        images.map((img) => ({ base64Data: img.base64Data, mimeType: img.mimeType })),
      ).catch((err: unknown) => {
        if (err instanceof AiRateLimitError) throw err;
        console.warn('[chat] parseUnifiedDebtAction failed:', err);
        aiDebtFailed = true;
        return null;
      });

      if (aiDebt && aiDebt.action !== 'none') {
        const aiOut = await executeAiDebtAction({
          db,
          userId,
          ledgerId: ctx.ledgerId,
          defaultAccountId: ctx.defaultAccountId,
          accountId: explicitAccountId,
          aiDebt,
          activeDebts,
          requestId,
          source,
          rawMessage: message,
        });
        if (aiOut) {
          if (aiOut.status === 201) notifyDebtUpdate({
            db,
            ledgerId: ctx.ledgerId,
            ledgerName: grant.ledgerName,
            userId,
            getActorName,
            message: aiOut.body.message || '',
          });
          return aiOut;
        }
      }

      if (aiDebtFailed && hasDebtIntent) {
        return {
          status: 502,
          body: {
            error: 'AI chưa phân tích được ghi chú công nợ lúc này. Hãy thử lại hoặc kiểm tra API key AI trong Cài đặt.',
          },
        };
      }
    }

    // 7. Load categories, budget jars (active ledger & current month), merchant_rules & recent history
    const currentMonth = today.slice(0, 7);
    const [categoriesResult, budgetCategoriesResult, rulesResult, historyResult] = await db.batch([
      {
        sql: 'SELECT id, name, color, kind FROM categories WHERE user_id IS NULL OR user_id = ?',
        args: [userId],
      },
      {
        sql: `SELECT DISTINCT c.id, c.name, c.color
              FROM budget_jars b
              JOIN categories c ON c.id = b.category_id
              WHERE (b.ledger_id = ? OR (b.ledger_id IS NULL AND b.user_id = ?))
                AND b.month = ?
                AND (c.user_id IS NULL OR c.user_id = b.user_id)
              ORDER BY c.name COLLATE NOCASE ASC`,
        args: [ctx.ledgerId, userId, currentMonth],
      },
      {
        sql: `SELECT mr.id, mr.keyword, mr.category_id, mr.type, mr.account_id,
                     c.name AS category_name, c.color AS category_color
              FROM merchant_rules mr
              JOIN categories c ON c.id = mr.category_id
              WHERE mr.ledger_id = ? OR (mr.user_id = ?)
              ORDER BY mr.hit_count DESC, mr.id DESC`,
        args: [ctx.ledgerId, userId],
      },
      {
        sql: `SELECT e.description, e.note, e.type, e.category_id, e.account_id,
                     c.name AS category_name, c.color AS category_color
              FROM expenses e
              LEFT JOIN categories c ON c.id = e.category_id
              WHERE (e.ledger_id = ? OR (e.ledger_id IS NULL AND e.user_id = ?))
                AND e.type IN ('income', 'expense')
              ORDER BY e.expense_date DESC, e.created_at DESC
              LIMIT 50`,
        args: [ctx.ledgerId, userId],
      },
    ], 'read');

    const categories = categoriesResult.rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      color: String(row.color),
      kind: String(row.kind || 'expense'),
    }));
    const budgetCategories = budgetCategoriesResult.rows.map((row) => String(row.name));
    const merchantRules: FastPathMerchantRule[] = rulesResult.rows.map((row) => ({
      id: Number(row.id),
      keyword: String(row.keyword),
      categoryId: String(row.category_id),
      categoryName: String(row.category_name),
      categoryColor: String(row.category_color || '#64748b'),
      type: row.type === 'income' ? 'income' : 'expense',
      accountId: row.account_id !== null && row.account_id !== undefined ? Number(row.account_id) : null,
    }));
    const expenseCategories = categories.filter((c) => c.kind !== 'income' && c.name !== 'Thu nhập');
    let unclassifiedExpense = expenseCategories.find((c) => c.name === UNCLASSIFIED_EXPENSE);
    if (!unclassifiedExpense) {
      await db.execute({
        sql: `INSERT OR IGNORE INTO categories (user_id, name, icon, color, kind, budget_group)
              VALUES (NULL, ?, 'tag', '#64748B', 'expense', 'wants')`,
        args: [UNCLASSIFIED_EXPENSE],
      }).catch(() => {});
      const ensured = await db.execute({
        sql: 'SELECT id, name, color, kind FROM categories WHERE lower(name) = lower(?) AND (user_id IS NULL OR user_id = ?) LIMIT 1',
        args: [UNCLASSIFIED_EXPENSE, userId],
      });
      if (ensured.rows[0]) {
        unclassifiedExpense = {
          id: String(ensured.rows[0].id),
          name: String(ensured.rows[0].name),
          color: String(ensured.rows[0].color || '#64748B'),
          kind: String(ensured.rows[0].kind || 'expense'),
        };
        expenseCategories.push(unclassifiedExpense);
      }
    }
    const defaultIncome = categories.find((c) => c.name === 'Thu nhập') ?? categories.find((c) => c.kind === 'income');

    // 7b. SMART SPLIT 0ms ("lẩu 800k chia 4, mình trả" -> expense 200k + receivable debt 600k)
    if (isNewText && requestId) {
      const splitMatch = parseSmartSplitMessage(parsedMessage, today);
      if (splitMatch) {
        const fastHistoryForSplit = historyResult.rows.flatMap((row) => {
          if (!row.category_id || !row.category_name) return [];
          return [{
            description: String(row.description),
            categoryId: String(row.category_id),
            categoryName: String(row.category_name),
            categoryColor: String(row.category_color || '#64748b'),
            type: (row.type === 'income' ? 'income' : 'expense') as 'income' | 'expense',
            accountId: row.account_id !== null && row.account_id !== undefined ? Number(row.account_id) : null,
          }];
        });
        const guessed = parseFastPathTransaction({
          message: `${splitMatch.expenseDescription} ${splitMatch.myShare}`,
          today,
          categories,
          budgetCategories,
          merchantRules,
          historyRows: fastHistoryForSplit,
          preferredAccountId: input.accountId ?? null,
        });
        const splitCategoryId = guessed?.categoryId
          ?? expenseCategories.find((c) => c.name === 'Ăn uống')?.id
          ?? unclassifiedExpense?.id
          ?? expenseCategories[0]?.id;

        if (splitCategoryId) {
          const dueDate = addUtcDays(splitMatch.expenseDate, 14);
          const finalAccountId = guessed?.accountId ?? selectedAccountId;
          const reqKey = `chat:${requestId}:0`;

          const batchRes = await db.batch([
            {
              sql: `INSERT INTO expenses
                      (user_id, ledger_id, account_id, created_by_user_id, source, reimburse_status, amount, description, note, category_id, expense_date, type, client_request_id)
                    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'expense', ?
                    WHERE NOT EXISTS (SELECT 1 FROM expense_chat_requests WHERE user_id = ? AND request_id = ?)`,
              args: [
                userId,
                ctx.ledgerId,
                finalAccountId,
                userId,
                source,
                defaultReimburseStatus,
                splitMatch.myShare,
                splitMatch.expenseDescription,
                `Chia ${splitMatch.peopleCount} người từ tổng ${formatCurrency(splitMatch.totalAmount)}`,
                splitCategoryId,
                splitMatch.expenseDate,
                reqKey,
                userId,
                requestId,
              ],
            },
            {
              sql: `INSERT INTO debts
                      (user_id, ledger_id, account_id, name, creditor, direction, total_amount, interest_rate, start_date, due_date, note, status)
                    SELECT ?, ?, ?, ?, ?, 'receivable', ?, 0, ?, ?, ?, 'active'
                    WHERE NOT EXISTS (SELECT 1 FROM expense_chat_requests WHERE user_id = ? AND request_id = ?)`,
              args: [
                userId,
                ctx.ledgerId,
                finalAccountId,
                splitMatch.debtName,
                splitMatch.creditor,
                splitMatch.receivableAmount,
                splitMatch.expenseDate,
                dueDate,
                `Phải thu bạn bè (${splitMatch.peopleCount - 1}/${splitMatch.peopleCount} phần từ ${formatCurrency(splitMatch.totalAmount)})`,
                userId,
                requestId,
              ],
            },
            {
              sql: `INSERT INTO expense_chat_requests (user_id, request_id) VALUES (?, ?)
                    ON CONFLICT(user_id, request_id) DO NOTHING`,
              args: [userId, requestId],
            },
          ], 'write');

          const expenseId = Number(batchRes[0].lastInsertRowid) || 0;
          const debtId = Number(batchRes[1].lastInsertRowid) || 0;

          if (expenseId > 0 && hashtagInfo.tags.length > 0) {
            await syncExpenseTags(db, ctx.ledgerId, expenseId, hashtagInfo.tags);
          }

          const savedRows = await findChatTransactions(db, userId, requestId);
          const budgetAlerts = expenseId > 0
            ? await evaluateBudgetAlerts(db, userId, ctx.ledgerId, [{
                categoryId: splitCategoryId,
                expenseDate: splitMatch.expenseDate,
                addedAmount: splitMatch.myShare,
              }])
            : [];

          if (expenseId > 0) {
            void notifyOtherLedgerMembers(db, sendPushToUser, {
              ledgerId: ctx.ledgerId,
              actorUserId: userId,
              actorName: await getActorName(),
              title: `Sổ "${grant.ledgerName}" vừa chia tiền nhóm`,
              body: `${splitMatch.expenseDescription}: Phần bạn ${formatCurrency(splitMatch.myShare)} · Phải thu ${formatCurrency(splitMatch.receivableAmount)}`,
              url: '/expenses',
            }).catch(() => {});
          }

          return {
            status: expenseId > 0 ? 201 : 200,
            body: {
              saved: true,
              intent: 'split',
              fast_path: true,
              message: `Đã chia ${formatCurrency(splitMatch.totalAmount)} cho ${splitMatch.peopleCount} người: chi của bạn ${formatCurrency(splitMatch.myShare)} + phải thu ${formatCurrency(splitMatch.receivableAmount)}.`,
              transactions: savedRows ?? [],
              splitReceipt: {
                totalAmount: splitMatch.totalAmount,
                peopleCount: splitMatch.peopleCount,
                myShare: splitMatch.myShare,
                receivableAmount: splitMatch.receivableAmount,
                debtId,
                debtName: splitMatch.debtName,
                creditor: splitMatch.creditor,
              },
              budgetAlerts,
            },
          };
        }
      }
    }

    const fastHistory = historyResult.rows.flatMap((row) => {
      if (!row.category_id || !row.category_name) return [];
      return [{
        description: String(row.description),
        categoryId: String(row.category_id),
        categoryName: String(row.category_name),
        categoryColor: String(row.category_color || '#64748b'),
        type: (row.type === 'income' ? 'income' : 'expense') as 'income' | 'expense',
        accountId: row.account_id !== null && row.account_id !== undefined ? Number(row.account_id) : null,
      }];
    });

    // 8. FAST-PATH 0ms check (skip LLM completely when 100% confident!)
    if (isNewText && requestId) {
      const fastMatch = parseFastPathTransaction({
        message: parsedMessage,
        today,
        categories,
        budgetCategories,
        merchantRules,
        historyRows: fastHistory,
        preferredAccountId: input.accountId ?? null,
      });

      if (fastMatch) {
        const finalAccountId = fastMatch.accountId ?? selectedAccountId;
        const saved = await saveChatTransactions(
          db,
          userId,
          requestId,
          [{
            amount: fastMatch.amount,
            description: fastMatch.description.slice(0, 160),
            note: '',
            category_id: fastMatch.categoryId,
            expense_date: fastMatch.date,
            type: fastMatch.type,
            account_id: finalAccountId,
            reimburse_status: fastMatch.type === 'expense' ? defaultReimburseStatus : 'none',
          }],
          { ledgerId: ctx.ledgerId, accountId: finalAccountId, source },
        );

        if (saved.inserted && hashtagInfo.tags.length > 0) {
          for (const row of saved.transactions) {
            const txId = Number(row.id);
            if (txId > 0) await syncExpenseTags(db, ctx.ledgerId, txId, hashtagInfo.tags);
          }
        }

        const budgetAlerts = saved.inserted && fastMatch.type === 'expense'
          ? await evaluateBudgetAlerts(db, userId, ctx.ledgerId, [{
              categoryId: fastMatch.categoryId,
              expenseDate: fastMatch.date,
              addedAmount: fastMatch.amount,
            }])
          : [];

        if (saved.inserted) {
          const sign = fastMatch.type === 'income' ? '+' : '−';
          void notifyOtherLedgerMembers(db, sendPushToUser, {
            ledgerId: ctx.ledgerId,
            actorUserId: userId,
            actorName: await getActorName(),
            title: `Sổ "${grant.ledgerName}" vừa có giao dịch mới`,
            body: `${fastMatch.description} (${sign}${formatCurrency(fastMatch.amount)})`,
            url: '/expenses',
          }).catch(() => {});
        }

        const inBudgetJar = fastMatch.type === 'expense' && budgetCategories.includes(fastMatch.categoryName);
        const fastTransactions = saved.transactions.map((tx) => ({
          ...tx,
          category_name: String(tx.category_name || UNCLASSIFIED_EXPENSE),
          in_budget_jar: inBudgetJar,
          is_unplanned: fastMatch.type === 'expense' && !inBudgetJar,
        }));

        return {
          status: saved.inserted ? 201 : 200,
          body: {
            saved: true,
            intent: fastMatch.type,
            fast_path: true,
            transactions: fastTransactions,
            budgetAlerts,
          },
        };
      }
    }

    // 9. Full AI parsing path
    const seenHistoryKeys = new Set<string>();
    const historyLines: string[] = [];
    for (const row of historyResult.rows) {
      const typeStr = String(row.type);
      const descStr = String(row.description).trim();
      const key = `${typeStr}:${normalizeMerchantKeyword(descStr)}`;
      if (!descStr || seenHistoryKeys.has(key)) continue;
      seenHistoryKeys.add(key);
      historyLines.push(`- [${typeStr}] ${descStr} | note: ${String(row.note || '')} => ${String(row.category_name || 'Khác')}`);
      if (historyLines.length >= 25) break;
    }
    const historyContext = historyLines.join('\n');
    const categoryPolicy = {
      expenseCategories: expenseCategories.map((c) => c.name),
      preferredExpenseCategories: budgetCategories,
      unclassifiedExpense: UNCLASSIFIED_EXPENSE,
      incomeCategories: categories.map((c) => c.name),
    };

    const simpleInput = isNewText ? parseSimpleChatTransaction(parsedMessage, today) : null;
    const simpleFallback: ParsedTransaction[] = simpleInput
      ? [{
          ...simpleInput,
          category: guessSimpleFallbackCategory(simpleInput.description, expenseCategories, categories),
          type: /^(?:nhận|thu|lương|thưởng|hoàn tiền)\b/iu.test(simpleInput.description) ? 'income' : 'expense',
          merchant: '',
        }]
      : [];

    const multiLineFallback: ParsedTransaction[] = isNewText && !simpleFallback.length
      ? parseMultiLineChatTransactions(parsedMessage, today).map((item) => {
          const fast = item.description !== 'Chi tiêu'
            ? parseFastPathTransaction({
                message: `${item.description} ${item.amount}`,
                today: item.date,
                categories,
                budgetCategories,
                merchantRules,
                historyRows: fastHistory,
                preferredAccountId: input.accountId ?? null,
              })
            : null;
          return {
            amount: item.amount,
            description: item.description,
            category: fast?.categoryName
              ?? (item.description !== 'Chi tiêu'
                ? guessSimpleFallbackCategory(item.description, expenseCategories, categories)
                : UNCLASSIFIED_EXPENSE),
            merchant: '',
            date: item.date,
            type: fast?.type ?? 'expense',
          };
        })
      : [];
    const deterministicFallback = simpleFallback.length ? simpleFallback : multiLineFallback;

    const parsedTransactions = isCorrection
      ? await correctPendingTransactions(message, correctionContext, categoryPolicy, historyContext, userId)
      : images.length
        ? await analyzeTransactions(
            images.map((img) => ({ base64Data: img.base64Data, mimeType: img.mimeType })),
            message,
            categoryPolicy,
            historyContext,
            userId,
          )
        : await parseTransactionsText(parsedMessage, categoryPolicy, historyContext, userId).catch((err: unknown) => {
            if (err instanceof AiRateLimitError || !deterministicFallback.length) throw err;
            console.warn('[chat] AI text parsing failed, using deterministic fallback:', err instanceof Error ? err.message : err);
            return deterministicFallback;
          });

    const parsed = parsedTransactions.length ? parsedTransactions : deterministicFallback;
    if (!parsed.length) {
      return { status: 400, body: { error: 'Không thể xác định giao dịch. Vui lòng thử lại.' } };
    }
    if (isCorrection && parsed.length !== correctionContext.length) {
      return { status: 422, body: { error: 'Không thể áp dụng chỉnh sửa cho các giao dịch chờ lưu.' } };
    }

    const explicitImageCategory = images.length && message
      ? resolveExplicitImageContextCategory(message, expenseCategories)
      : null;

    const invalidTransactions: string[] = [];
    const transactions = parsed.flatMap((transaction) => {
      const explicit = parsed.length === 1 ? simpleInput : null;
      const amount = explicit?.amount ?? transaction.amount;
      const description = cleanTransactionDescription(explicit?.description ?? transaction.description, amount, today)
        || (parsed.length === 1 ? cleanTransactionDescription(parsedMessage, amount, today) : '')
        || (transaction.type === 'income' ? 'Thu nhập' : 'Chi tiêu');
      const normalizedCategory = transaction.category.trim().toLocaleLowerCase('vi');
      const allowedCategories = transaction.type === 'expense' ? expenseCategories : categories;
      const matchedCategory =
        (transaction.type === 'expense' && explicitImageCategory)
          ? explicitImageCategory
          : allowedCategories.find((row) => row.name.trim().toLocaleLowerCase('vi') === normalizedCategory)
            ?? (transaction.type === 'expense' ? unclassifiedExpense : defaultIncome);

      if (!Number.isSafeInteger(amount) || amount <= 0) {
        invalidTransactions.push(transaction.description || transaction.category || 'Giao dịch chưa xác định');
        return [];
      }

      const categoryId = matchedCategory ? matchedCategory.id : null;
      const categoryName = matchedCategory ? matchedCategory.name : UNCLASSIFIED_EXPENSE;
      const categoryColor = matchedCategory ? matchedCategory.color : '#64748B';
      const inBudgetJar = transaction.type === 'expense' && budgetCategories.includes(categoryName);

      const merchant = cleanTransactionDescription(transaction.merchant, amount, today);
      const supplementalNote = cleanTransactionDescription((transaction.note ?? '').replace(/^nội dung:\s*/iu, ''), amount, today);
      const contextTag = explicitImageCategory && message && !supplementalNote && !description.toLocaleLowerCase('vi').includes(message.toLocaleLowerCase('vi'))
        ? message.trim().slice(0, 120)
        : '';
      const note = [
        merchant && merchant.toLocaleLowerCase('vi') !== description.toLocaleLowerCase('vi') ? `Đối tác: ${merchant}` : '',
        supplementalNote.toLocaleLowerCase('vi') !== description.toLocaleLowerCase('vi') ? supplementalNote : '',
        contextTag,
      ].filter(Boolean).join(' · ');

      return [{
        amount,
        description: description.slice(0, 160),
        note: note.slice(0, 500),
        category_id: categoryId,
        category_name: categoryName,
        category_color: categoryColor,
        expense_date: explicit?.date ?? transaction.date,
        merchant: transaction.merchant,
        type: transaction.type,
        account_id: selectedAccountId,
        in_budget_jar: inBudgetJar,
        is_unplanned: transaction.type === 'expense' && !inBudgetJar,
        category_source: transaction.type === 'income'
          ? 'income_category'
          : inBudgetJar
            ? 'budget_jar'
            : 'unplanned',
      }];
    });

    if (invalidTransactions.length || !transactions.length) {
      return {
        status: 422,
        body: { error: `Không thể xác định số tiền hoặc danh mục hợp lệ cho: ${invalidTransactions.join(', ')}.` },
      };
    }

    if (!requestId) {
      return { status: 200, body: { transactions, correction: isCorrection } };
    }

    const saved = await saveChatTransactions(
      db,
      userId,
      requestId,
      transactions.map((t) => ({
        ...t,
        reimburse_status: t.type === 'expense' ? defaultReimburseStatus : 'none',
      })),
      {
        ledgerId: ctx.ledgerId,
        accountId: selectedAccountId,
        source,
      },
    );

    if (saved.inserted && hashtagInfo.tags.length > 0) {
      for (const row of saved.transactions) {
        const txId = Number(row.id);
        if (txId > 0) await syncExpenseTags(db, ctx.ledgerId, txId, hashtagInfo.tags);
      }
    }

    const budgetAlerts = saved.inserted
      ? await evaluateBudgetAlerts(
          db,
          userId,
          ctx.ledgerId,
          transactions
            .filter((t): t is typeof t & { category_id: string } => t.type === 'expense' && typeof t.category_id === 'string' && t.category_id.length > 0)
            .map((t) => ({ categoryId: t.category_id, expenseDate: t.expense_date, addedAmount: t.amount })),
        )
      : [];

    const savedWithBudgetFlags = saved.transactions.map((tx) => {
      const catName = String(tx.category_name || UNCLASSIFIED_EXPENSE);
      const isExpense = tx.type === 'expense';
      const inBudgetJar = isExpense && budgetCategories.includes(catName);
      return {
        ...tx,
        category_name: catName,
        in_budget_jar: inBudgetJar,
        is_unplanned: isExpense && !inBudgetJar,
      };
    });

    if (saved.inserted && transactions.length > 0) {
      const first = transactions[0];
      const sign = first.type === 'income' ? '+' : '−';
      const extra = transactions.length > 1 ? ` (+${transactions.length - 1} khoản khác)` : '';
      void notifyOtherLedgerMembers(db, sendPushToUser, {
        ledgerId: ctx.ledgerId,
        actorUserId: userId,
        actorName: await getActorName(),
        title: `Sổ "${grant.ledgerName}" vừa có giao dịch mới`,
        body: `${first.description} (${sign}${formatCurrency(first.amount)})${extra}`,
        url: '/expenses',
      }).catch(() => {});
    }

    return {
      status: saved.inserted ? 201 : 200,
      body: {
        saved: true,
        intent: transactions[0]?.type === 'income' ? 'income' : 'expense',
        fast_path: false,
        transactions: savedWithBudgetFlags,
        budgetAlerts,
      },
    };
  } catch (error) {
    if (error instanceof LedgerAccessError) {
      return {
        status: error.status,
        body: { error: error.message },
      };
    }
    if (error instanceof DebtPaymentConflict) {
      return { status: 409, body: { error: error.message } };
    }
    if (error instanceof AiRateLimitError) {
      return {
        status: 429,
        body: { error: error.message },
        headers: { 'Retry-After': String(error.retryAfterSeconds) },
      };
    }
    if (error instanceof AiServiceError) {
      return {
        status: error.status,
        body: { error: error.message },
      };
    }
    throw error;
  }
}

async function recordChatRequestIdempotency(
  db: Client,
  userId: number,
  requestId: string | null,
  syncedExpenseId: number | null,
) {
  if (!requestId) return;
  const stmts: Array<{ sql: string; args: Array<string | number> }> = [
    {
      sql: `INSERT INTO expense_chat_requests (user_id, request_id) VALUES (?, ?)
            ON CONFLICT(user_id, request_id) DO NOTHING`,
      args: [userId, requestId],
    },
  ];
  if (syncedExpenseId && syncedExpenseId > 0) {
    stmts.push({
      sql: 'UPDATE expenses SET client_request_id = ? WHERE id = ? AND client_request_id IS NULL',
      args: [`chat:${requestId}:0`, syncedExpenseId],
    });
  }
  await db.batch(stmts, 'write');
}

function formatSyncedTransactionsForChat(synced: SyncedExpenseSummary | null) {
  if (!synced) return [];
  return [
    {
      id: synced.id,
      amount: synced.amount,
      description: synced.description,
      note: synced.note,
      category_id: synced.category_id,
      category_name: synced.category_name || UNCLASSIFIED_EXPENSE,
      account_id: synced.account_id,
      account_name: synced.account_name,
      expense_date: synced.expense_date,
      type: synced.type,
      in_budget_jar: false,
      is_unplanned: false,
    },
  ];
}

async function executeFastPathDebtAction(input: {
  db: Client;
  userId: number;
  ledgerId: number;
  defaultAccountId: number;
  accountId?: number;
  action: FastPathDebtAction;
  requestId: string | null;
  source: 'chat' | 'voice' | 'shortcut';
  fastPath: boolean;
}): Promise<ChatPipelineOutput | null> {
  const { db, userId, ledgerId, defaultAccountId, accountId, action, requestId, source, fastPath } = input;

  if (action.action === 'create_payable' || action.action === 'create_receivable') {
    const direction = action.action === 'create_receivable' ? 'receivable' : 'payable';
    const created = await createDebtWithOptionalSync({
      db,
      userId,
      ledgerId,
      defaultAccountId,
      accountId,
      direction,
      debtType: 'standard',
      name: action.debtName,
      creditor: action.counterparty,
      totalAmount: action.amount,
      startDate: action.date,
      dueDate: '',
      note: action.note,
      syncToExpense: true,
      source,
    });
    await recordChatRequestIdempotency(db, userId, requestId, created.initialExpenseId);

    const summaryMsg = direction === 'payable'
      ? `Đã ghi công nợ phải trả "${created.name}" (${formatCurrency(created.totalAmount)}) và cộng +${formatCurrency(created.totalAmount)} vào ví.`
      : `Đã ghi khoản cho vay "${created.name}" (${formatCurrency(created.totalAmount)}) và trừ −${formatCurrency(created.totalAmount)} khỏi ví.`;

    return {
      status: 201,
      body: {
        saved: true,
        intent: 'debt',
        fast_path: fastPath,
        message: summaryMsg,
        receiptData: {
          action: direction === 'payable' ? 'created_payable' : 'created_receivable',
          debt_id: created.debtId,
          debt_name: created.name,
          creditor: created.creditor,
          direction,
          payment_kind: 'principal',
          amount: created.totalAmount,
          paid_amount: 0,
          remaining: created.totalAmount,
          status: 'active',
          account_name: created.accountName,
        },
        transactions: formatSyncedTransactionsForChat(created.syncedExpense),
      },
    };
  }

  const payAction = action;
  if (
    payAction.action !== 'pay_principal'
    && payAction.action !== 'pay_interest'
    && payAction.action !== 'pay_installment'
    && payAction.action !== 'collect_receivable'
  ) {
    return null;
  }

  if (!payAction.matchedDebt) {
    return {
      status: 422,
      body: { error: 'Chưa xác định được khoản công nợ. Hãy ghi rõ cả tên khoản và tên người hoặc ngân hàng.' },
    };
  }
  if (payAction.amount <= 0) {
    return {
      status: 422,
      body: { error: 'Hãy nhập một số tiền thanh toán hợp lệ cho khoản này.' },
    };
  }

  const paymentKind: DebtPaymentKind =
    payAction.action === 'pay_interest'
      ? 'interest'
      : payAction.action === 'pay_installment'
        ? 'installment'
        : 'principal';

  const result = await recordDebtPaymentWithSync({
    db,
    userId,
    ledgerId,
    defaultAccountId,
    debtId: payAction.matchedDebt.id,
    amount: Math.round(payAction.amount),
    paymentDate: payAction.date,
    paymentKind,
    periodMonth: payAction.periodMonth,
    note: payAction.note,
    accountId,
    syncToExpense: true,
    source,
    chatRequestId: requestId,
    inferredAmount: payAction.inferredAmount,
  });
  if (!result) {
    const saved = requestId ? await findChatTransactions(db, userId, requestId) : null;
    return saved
      ? { status: 200, body: { saved: true, intent: 'debt', transactions: saved } }
      : { status: 404, body: { error: 'Khoản công nợ không còn khả dụng.' } };
  }

  const verb =
    paymentKind === 'interest'
      ? `Đã ghi nhận trả lãi (${payAction.periodMonth})`
      : paymentKind === 'installment'
        ? `Đã ghi nhận trả góp (${payAction.periodMonth})`
        : result.direction === 'receivable'
          ? 'Đã ghi nhận thu nợ'
          : 'Đã ghi nhận trả nợ';

  return {
    status: 201,
    body: {
      saved: true,
      intent: 'debt',
      fast_path: fastPath,
      message: `${verb} ${formatCurrency(result.amount)} cho "${result.debtName}"${result.creditor ? ` (${result.creditor})` : ''} (gốc còn ${formatCurrency(result.remaining)}).`,
      receiptData: {
        action:
          paymentKind === 'interest'
            ? 'paid_interest'
            : paymentKind === 'installment'
              ? 'paid_installment'
              : result.direction === 'receivable'
                ? 'collected_receivable'
                : 'paid_principal',
        debt_id: result.debtId,
        debt_name: result.debtName,
        creditor: result.creditor,
        direction: result.direction,
        payment_kind: paymentKind,
        period_month: result.periodMonth,
        amount: result.amount,
        paid_amount: result.totalPaid,
        remaining: result.remaining,
        status: result.status,
        account_name: result.accountName,
      },
      transactions: formatSyncedTransactionsForChat(result.syncedExpense),
    },
  };
}

async function executeAiDebtAction(input: {
  db: Client;
  userId: number;
  ledgerId: number;
  defaultAccountId: number;
  accountId?: number;
  aiDebt: Awaited<ReturnType<typeof parseUnifiedDebtAction>>;
  activeDebts: ActiveDebtCandidate[];
  requestId: string | null;
  source: 'chat' | 'voice' | 'shortcut';
  rawMessage: string;
}): Promise<ChatPipelineOutput | null> {
  const { aiDebt, activeDebts } = input;
  if (aiDebt.action === 'none') return null;

  if (aiDebt.action === 'create_payable' || aiDebt.action === 'create_receivable') {
    if (aiDebt.amount <= 0) return null;
    const direction = aiDebt.action === 'create_receivable' ? 'receivable' : 'payable';
    const counterparty = aiDebt.counterparty || aiDebt.debt_name || 'Đối tác';
    const debtName = aiDebt.debt_name || (direction === 'payable' ? `Mượn ${counterparty}` : `Cho ${counterparty} mượn`);
    const created = await createDebtWithOptionalSync({
      db: input.db,
      userId: input.userId,
      ledgerId: input.ledgerId,
      defaultAccountId: input.defaultAccountId,
      accountId: input.accountId,
      direction,
      debtType: direction === 'receivable' ? 'standard' : aiDebt.debt_type,
      name: debtName,
      creditor: counterparty,
      totalAmount: aiDebt.amount,
      interestRate: aiDebt.interest_rate,
      interestRatePeriod: aiDebt.interest_rate_period,
      statementDay: aiDebt.statement_day,
      paymentDueDay: aiDebt.payment_due_day,
      installmentMonths: aiDebt.installment_months,
      installmentAmount: aiDebt.installment_amount,
      startDate: aiDebt.date,
      dueDate: aiDebt.due_date,
      note: aiDebt.note,
      syncToExpense: aiDebt.sync_wallet,
      source: input.source,
    });
    await recordChatRequestIdempotency(input.db, input.userId, input.requestId, created.initialExpenseId);

    const detailBits: string[] = [];
    if (created.interestRate > 0) {
      detailBits.push(`lãi ${created.interestRate}%/${created.interestRatePeriod === 'monthly' ? 'tháng' : 'năm'}`);
    }
    if (created.statementDay > 0) detailBits.push(`sao kê ngày ${created.statementDay}`);
    if (created.paymentDueDay > 0) detailBits.push(`hạn trả ngày ${created.paymentDueDay}`);
    if (created.debtType === 'installment' && created.installmentMonths > 0) {
      detailBits.push(`${created.installmentMonths} kỳ`);
    }
    const detailSuffix = detailBits.length ? ` (${detailBits.join(', ')})` : '';
    const syncText = created.syncedExpense
      ? direction === 'payable'
        ? ` và cộng +${formatCurrency(created.totalAmount)} vào ví`
        : ` và trừ −${formatCurrency(created.totalAmount)} khỏi ví`
      : '';
    const summaryMsg = direction === 'payable'
      ? `Đã ghi khoản vay "${created.name}" (${formatCurrency(created.totalAmount)})${detailSuffix}${syncText}.`
      : `Đã ghi khoản cho vay "${created.name}" (${formatCurrency(created.totalAmount)})${detailSuffix}${syncText}.`;

    return {
      status: 201,
      body: {
        saved: true,
        intent: 'debt',
        fast_path: false,
        message: summaryMsg,
        receiptData: {
          action: direction === 'payable' ? 'created_payable' : 'created_receivable',
          debt_id: created.debtId,
          debt_name: created.name,
          creditor: created.creditor,
          direction,
          debt_type: created.debtType,
          interest_rate: created.interestRate,
          interest_rate_period: created.interestRatePeriod,
          statement_day: created.statementDay,
          payment_due_day: created.paymentDueDay,
          installment_months: created.installmentMonths,
          installment_amount: created.installmentAmount,
          payment_kind: 'principal',
          amount: created.totalAmount,
          paid_amount: 0,
          remaining: created.totalAmount,
          status: 'active',
          account_name: created.accountName,
        },
        transactions: formatSyncedTransactionsForChat(created.syncedExpense),
      },
    };
  }

  const preferDirection = aiDebt.action === 'collect_receivable' ? 'receivable' : 'payable';
  const preferType = aiDebt.action === 'pay_installment' ? 'installment' : undefined;
  const matched = matchActiveDebt(
    [aiDebt.debt_name, aiDebt.counterparty].filter(Boolean).join(' '),
    activeDebts,
    preferDirection,
    preferType,
  );
  if (!matched) {
    return {
      status: 404,
      body: {
        error: aiDebt.debt_name
          ? `Không tìm thấy khoản công nợ khớp với "${aiDebt.debt_name}".`
          : 'Bạn chưa có khoản công nợ phù hợp đang theo dõi.',
      },
    };
  }

  let amount = aiDebt.amount;
  if (amount <= 0 && aiDebt.action === 'pay_installment' && matched.installmentAmount > 0) {
    amount = Math.round(matched.installmentAmount);
  }
  if (amount <= 0 && aiDebt.action === 'pay_interest') {
    amount = estimateMonthlyInterest(
      Math.max(0, matched.totalAmount - matched.paidAmount),
      matched.interestRate,
      matched.interestRatePeriod,
    );
  }
  if (amount <= 0) {
    return {
      status: 422,
      body: { error: `Chưa xác định được số tiền cho khoản "${matched.name}". Vui lòng nhập kèm số tiền.` },
    };
  }

  return executeFastPathDebtAction({
    ...input,
    fastPath: false,
    action: {
      action: aiDebt.action,
      matchedDebt: matched,
      hintText: aiDebt.debt_name,
      amount,
      date: aiDebt.date,
      periodMonth: aiDebt.period_month,
      note: aiDebt.note || `Ghi qua ${input.source === 'shortcut' ? 'Shortcuts' : 'AI Chat'}`,
    },
  });
}

function notifyDebtUpdate(input: {
  db: Client;
  ledgerId: number;
  ledgerName: string;
  userId: number;
  getActorName: () => Promise<string>;
  message: string;
}) {
  void (async () => {
    await notifyOtherLedgerMembers(input.db, sendPushToUser, {
      ledgerId: input.ledgerId,
      actorUserId: input.userId,
      actorName: await input.getActorName(),
      title: `Sổ "${input.ledgerName}" vừa cập nhật công nợ`,
      body: input.message,
      url: '/planning?tab=debts',
    });
  })().catch(() => {});
}

function guessSimpleFallbackCategory(
  description: string,
  expenseCategories: Array<{ name: string }>,
  allCategories: Array<{ name: string; kind: string }>,
): string {
  const lower = description.toLocaleLowerCase('vi');
  if (/^(?:nhận|thu|lương|thưởng|hoàn tiền)\b/iu.test(lower)) {
    return allCategories.find((c) => c.name === 'Thu nhập')?.name ?? 'Thu nhập';
  }
  if (/(?:ăn|cơm|phở|bún|trà sữa|cà phê|cafe|bánh|lẩu|nước)/iu.test(lower)) {
    return expenseCategories.find((c) => c.name === 'Ăn uống')?.name ?? UNCLASSIFIED_EXPENSE;
  }
  if (/(?:xăng|grab|be|taxi|xe|gửi xe)/iu.test(lower)) {
    return expenseCategories.find((c) => c.name === 'Xe & xăng')?.name ?? UNCLASSIFIED_EXPENSE;
  }
  return UNCLASSIFIED_EXPENSE;
}

async function evaluateBudgetAlerts(
  db: Client,
  userId: number,
  ledgerId: number,
  items: Array<{ categoryId: string; expenseDate: string; addedAmount: number }>,
) {
  const expenseGroups = new Map<string, { categoryId: string; expenseDate: string; addedAmount: number }>();
  for (const item of items) {
    const key = `${item.categoryId}:${item.expenseDate.slice(0, 7)}`;
    const group = expenseGroups.get(key);
    if (group) group.addedAmount += item.addedAmount;
    else expenseGroups.set(key, { ...item });
  }
  const alerts = await Promise.allSettled(
    [...expenseGroups.values()].map((group) => getBudgetAlert({ db, userId, ledgerId, ...group })),
  );
  return alerts.flatMap((alert) => alert.status === 'fulfilled' && alert.value ? [alert.value] : []);
}

function addUtcDays(dateStr: string, days: number): string {
  const dt = new Date(`${dateStr}T00:00:00Z`);
  if (!Number.isFinite(dt.getTime())) return dateStr;
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}
