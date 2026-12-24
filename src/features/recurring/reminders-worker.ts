import type { Client } from '@libsql/client';
import {
  buildDebtReminders,
  type DebtDirection,
  type DebtPaymentKind,
  type DebtPaymentScheduleInput,
  type DebtScheduleInput,
  type DebtType,
  type InterestRatePeriod,
} from '../debts/debt-schedule.ts';
import { formatCurrency, getVietnamToday } from '../../lib/utils.ts';

export type PushSender = (
  userId: number,
  payload: { title: string; body: string; url: string; tag: string },
) => Promise<{ sent: number }>;

export function advanceDueDate(currentDueDate: string, cadence: 'weekly' | 'monthly' | 'yearly', dayOfMonth = 1): string {
  const parts = currentDueDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isInteger(n))) return getVietnamToday();
  const [y, m, d] = parts;

  if (cadence === 'weekly') {
    const dt = new Date(Date.UTC(y, m - 1, d + 7));
    return dt.toISOString().slice(0, 10);
  }
  if (cadence === 'yearly') {
    const nextYear = y + 1;
    const maxDay = new Date(Date.UTC(nextYear, m, 0)).getUTCDate();
    return `${nextYear}-${String(m).padStart(2, '0')}-${String(Math.min(d, maxDay)).padStart(2, '0')}`;
  }
  // monthly
  const targetDay = Math.min(28, Math.max(1, dayOfMonth || d));
  const nextMonthDate = new Date(Date.UTC(y, m, 1));
  const ny = nextMonthDate.getUTCFullYear();
  const nm = nextMonthDate.getUTCMonth() + 1;
  const maxDay = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(targetDay, maxDay)).padStart(2, '0')}`;
}

export async function materializeDueOccurrences(db: Client, userId?: number) {
  const today = getVietnamToday();
  const res = await db.execute({
    sql: `SELECT id, user_id, title, amount, cadence, day_of_month, next_due_date, remind_days_before
          FROM recurring_rules
          WHERE enabled = 1
            ${userId ? 'AND user_id = ?' : ''}
            AND date(next_due_date, '-' || COALESCE(remind_days_before, 0) || ' days') <= ?`,
    args: userId ? [userId, today] : [today],
  });

  if (res.rows.length === 0) return [];

  const created: Array<{ ruleId: number; userId: number; title: string; amount: number; dueDate: string }> = [];
  for (const row of res.rows) {
    const ruleId = Number(row.id);
    const ownerId = Number(row.user_id);
    const dueDate = String(row.next_due_date);

    const ins = await db.execute({
      sql: `INSERT INTO recurring_occurrences (rule_id, user_id, due_date, status)
            VALUES (?, ?, ?, 'pending')
            ON CONFLICT(rule_id, due_date) DO NOTHING`,
      args: [ruleId, ownerId, dueDate],
    });
    if (ins.rowsAffected > 0) {
      created.push({
        ruleId,
        userId: ownerId,
        title: String(row.title),
        amount: Number(row.amount) || 0,
        dueDate,
      });
    }
  }
  return created;
}

export async function processRecurringReminderPushes(db: Client, sendPush: PushSender) {
  await materializeDueOccurrences(db);

  const pendingRes = await db.execute({
    sql: `SELECT o.id AS occ_id, o.user_id, o.due_date, r.title, r.amount
          FROM recurring_occurrences o
          JOIN recurring_rules r ON r.id = o.rule_id
          WHERE o.status = 'pending' AND o.notified_at IS NULL AND r.enabled = 1
          ORDER BY o.due_date ASC
          LIMIT 50`,
  });

  const rows = pendingRes.rows;
  let sent = 0;
  let failed = 0;

  // Bounded concurrency of 5 per batch
  const CHUNK_SIZE = 5;
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    await Promise.all(
      chunk.map(async (row) => {
        const occId = Number(row.occ_id);
        const ownerId = Number(row.user_id);
        const title = String(row.title);
        const amount = Number(row.amount) || 0;
        try {
          const pushResult = await sendPush(ownerId, {
            title: `Nhắc hẹn chi tiêu: ${title}`,
            body: `Đến hạn ${String(row.due_date)} · Dự kiến ${formatCurrency(amount)}. Mở app để xác nhận ghi sổ!`,
            url: '/?recurring=pending',
            tag: `recurring-${occId}`,
          });
          if (pushResult.sent > 0) {
            await db.execute({
              sql: "UPDATE recurring_occurrences SET notified_at = datetime('now') WHERE id = ?",
              args: [occId],
            });
            sent += 1;
          }
        } catch {
          failed += 1;
        }
      }),
    );
  }

  return { checked: rows.length, sent, failed };
}

export async function processDebtReminderPushes(db: Client, sendPush: PushSender) {
  const today = getVietnamToday();
  const [debtsRes, paymentsRes] = await db.batch(
    [
      {
        sql: `SELECT id, user_id, name, creditor, direction, debt_type, total_amount,
                     interest_rate, interest_rate_period, statement_day, payment_due_day,
                     installment_months, installment_amount, remind_days_before,
                     start_date, due_date, status
              FROM debts
              WHERE status = 'active'
                AND (debt_type IN ('credit', 'installment') OR due_date != '')`,
        args: [],
      },
      {
        sql: `SELECT dp.id, dp.debt_id, dp.amount, dp.payment_date, dp.payment_kind, dp.period_month, dp.installment_index
              FROM debt_payments dp
              JOIN debts d ON d.id = dp.debt_id
              WHERE d.status = 'active'`,
        args: [],
      },
    ],
    'read',
  );

  if (debtsRes.rows.length === 0) return { checked: 0, sent: 0, failed: 0 };

  const paymentsByDebt = new Map<string, DebtPaymentScheduleInput[]>();
  for (const row of paymentsRes.rows) {
    const debtId = String(row.debt_id);
    const list = paymentsByDebt.get(debtId) ?? [];
    list.push({
      id: Number(row.id),
      debt_id: debtId,
      amount: Number(row.amount) || 0,
      payment_date: String(row.payment_date || ''),
      payment_kind: (row.payment_kind === 'interest' || row.payment_kind === 'installment'
        ? row.payment_kind
        : 'principal') as DebtPaymentKind,
      period_month: String(row.period_month || ''),
      installment_index: Number(row.installment_index) || 0,
    });
    paymentsByDebt.set(debtId, list);
  }

  const debtsByUser = new Map<number, DebtScheduleInput[]>();
  for (const row of debtsRes.rows) {
    const ownerId = Number(row.user_id);
    const list = debtsByUser.get(ownerId) ?? [];
    list.push({
      id: Number(row.id),
      name: String(row.name),
      creditor: String(row.creditor || ''),
      direction: (row.direction === 'receivable' ? 'receivable' : 'payable') as DebtDirection,
      debt_type: (row.debt_type === 'credit' || row.debt_type === 'installment' ? row.debt_type : 'standard') as DebtType,
      total_amount: Number(row.total_amount) || 0,
      interest_rate: Number(row.interest_rate) || 0,
      interest_rate_period: (row.interest_rate_period === 'monthly' ? 'monthly' : 'yearly') as InterestRatePeriod,
      statement_day: Number(row.statement_day) || 0,
      payment_due_day: Number(row.payment_due_day) || 0,
      installment_months: Number(row.installment_months) || 0,
      installment_amount: Number(row.installment_amount) || 0,
      remind_days_before: Number(row.remind_days_before ?? 3),
      start_date: String(row.start_date || ''),
      due_date: String(row.due_date || ''),
      status: 'active',
    });
    debtsByUser.set(ownerId, list);
  }

  let checked = 0;
  let sent = 0;
  let failed = 0;

  for (const [ownerId, userDebts] of debtsByUser.entries()) {
    const reminders = buildDebtReminders(userDebts, paymentsByDebt, today, 7).filter(
      (r) => r.severity === 'overdue' || r.severity === 'due_soon',
    );
    for (const rem of reminders) {
      checked += 1;
      const occKey = `debt-${rem.debtId}-${rem.kind}-${rem.periodMonth}`;
      const existing = await db.execute({
        sql: `SELECT status FROM notification_deliveries
              WHERE user_id = ? AND kind = 'debt-reminder' AND occurrence_key = ? LIMIT 1`,
        args: [ownerId, occKey],
      });
      if (String(existing.rows[0]?.status) === 'sent') continue;

      const kindTitle = rem.kind === 'interest'
        ? 'Nhắc trả lãi tín dụng'
        : rem.kind === 'installment'
          ? 'Nhắc đóng kỳ trả góp'
          : 'Nhắc đến hạn công nợ';
      const timingText = rem.daysUntilDue < 0
        ? `Quá hạn ${Math.abs(rem.daysUntilDue)} ngày`
        : rem.daysUntilDue === 0
          ? 'Đến hạn hôm nay'
          : `Còn ${rem.daysUntilDue} ngày (${rem.dueDate})`;

      try {
        const res = await sendPush(ownerId, {
          title: `${kindTitle}: ${rem.debtName}`,
          body: `${timingText}${rem.expectedAmount > 0 ? ` · ${formatCurrency(rem.expectedAmount)}` : ''}. Mở app để xác nhận thanh toán.`,
          url: `/debts/${rem.debtId}`,
          tag: occKey,
        });
        if (res.sent > 0) {
          await db.execute({
            sql: `INSERT INTO notification_deliveries (user_id, kind, occurrence_key, status, sent_at)
                  VALUES (?, 'debt-reminder', ?, 'sent', datetime('now'))
                  ON CONFLICT(user_id, kind, occurrence_key) DO UPDATE SET status = 'sent', sent_at = datetime('now')`,
            args: [ownerId, occKey],
          });
          sent += 1;
        }
      } catch {
        failed += 1;
      }
    }
  }

  return { checked, sent, failed };
}
