import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createClient } from '@libsql/client';
import {
  hasDebtKeyword,
  parseFastPathDebtMessage,
  type ActiveDebtCandidate,
} from '../src/features/chat/debt-chat-parser.ts';
import {
  createDebtWithOptionalSync,
  recordDebtPaymentWithSync,
} from '../src/features/debts/debt-payments-sync.ts';
import {
  buildDebtReminders,
  buildInstallmentPlan,
  clampDayToMonth,
  computeDebtCycleStatus,
  estimateMonthlyInterest,
} from '../src/features/debts/debt-schedule.ts';
import { simulateDebtPayoff } from '../src/features/debts/debt-simulator.ts';
import { initializeDatabase, SCHEMA_VERSION } from '../src/server/schema.ts';

test('initializeDatabase creates v2.4 debt columns and indexes cleanly', async () => {
  const db = createClient({ url: ':memory:' });
  await initializeDatabase(db);

  const versionRes = await db.execute("SELECT value FROM settings WHERE key = 'schema_version'");
  assert.equal(versionRes.rows[0]?.value, SCHEMA_VERSION);

  const debtCols = await db.execute('PRAGMA table_info(debts)');
  const debtColNames = new Set(debtCols.rows.map((r) => String(r.name)));
  for (const col of [
    'debt_type',
    'interest_rate_period',
    'statement_day',
    'payment_due_day',
    'installment_months',
    'installment_amount',
    'remind_days_before',
    'initial_expense_id',
  ]) {
    assert.ok(debtColNames.has(col), `Missing column debts.${col}`);
  }

  const paymentCols = await db.execute('PRAGMA table_info(debt_payments)');
  const paymentColNames = new Set(paymentCols.rows.map((r) => String(r.name)));
  for (const col of ['payment_kind', 'period_month', 'installment_index']) {
    assert.ok(paymentColNames.has(col), `Missing column debt_payments.${col}`);
  }
});

test('parseFastPathDebtMessage parses borrowing, lending, repayments, credit interest, and installments', () => {
  const today = '2026-12-02';
  const activeDebts: ActiveDebtCandidate[] = [
    {
      id: 1,
      name: 'Mượn Vợ',
      creditor: 'Vợ',
      direction: 'payable',
      debtType: 'standard',
      totalAmount: 2_000_000,
      paidAmount: 0,
      interestRate: 0,
      interestRatePeriod: 'yearly',
      installmentAmount: 0,
      installmentMonths: 0,
    },
    {
      id: 2,
      name: 'Cho Bạn An mượn',
      creditor: 'Bạn An',
      direction: 'receivable',
      debtType: 'standard',
      totalAmount: 1_500_000,
      paidAmount: 0,
      interestRate: 0,
      interestRatePeriod: 'yearly',
      installmentAmount: 0,
      installmentMonths: 0,
    },
    {
      id: 3,
      name: 'Thẻ VPBank',
      creditor: 'VPBank',
      direction: 'payable',
      debtType: 'credit',
      totalAmount: 10_000_000,
      paidAmount: 0,
      interestRate: 2.5,
      interestRatePeriod: 'monthly',
      installmentAmount: 0,
      installmentMonths: 0,
    },
    {
      id: 4,
      name: 'Trả góp iPhone',
      creditor: 'Home Credit',
      direction: 'payable',
      debtType: 'installment',
      totalAmount: 24_000_000,
      paidAmount: 2_000_000,
      interestRate: 0,
      interestRatePeriod: 'yearly',
      installmentAmount: 2_000_000,
      installmentMonths: 12,
    },
  ];

  // 1. Borrow from wife
  const borrow = parseFastPathDebtMessage('mượn vợ 2tr', today, activeDebts);
  assert.equal(borrow?.action, 'create_payable');
  if (borrow?.action === 'create_payable') {
    assert.equal(borrow.amount, 2_000_000);
    assert.equal(borrow.counterparty, 'Vợ');
    assert.equal(borrow.debtName, 'Mượn Vợ');
  }

  // 2. Lend to friend
  const lend = parseFastPathDebtMessage('cho bạn An mượn 1tr5', today, activeDebts);
  assert.equal(lend?.action, 'create_receivable');
  if (lend?.action === 'create_receivable') {
    assert.equal(lend.amount, 1_500_000);
    assert.equal(lend.counterparty, 'Bạn An');
  }

  // 3. Repay principal
  const repay = parseFastPathDebtMessage('trả nợ vợ 1tr', today, activeDebts);
  assert.equal(repay?.action, 'pay_principal');
  if (repay?.action === 'pay_principal') {
    assert.equal(repay.matchedDebt?.id, 1);
    assert.equal(repay.amount, 1_000_000);
  }

  // 4. Confirm installment without repeating amount
  const installment = parseFastPathDebtMessage('đã thanh toán trả góp iPhone tháng này', today, activeDebts);
  assert.equal(installment?.action, 'pay_installment');
  if (installment?.action === 'pay_installment') {
    assert.equal(installment.matchedDebt?.id, 4);
    assert.equal(installment.amount, 2_000_000);
    assert.equal(installment.periodMonth, '2026-12');
  }

  // 5. Pay credit interest
  const interest = parseFastPathDebtMessage('đóng lãi thẻ VPBank 350k', today, activeDebts);
  assert.equal(interest?.action, 'pay_interest');
  if (interest?.action === 'pay_interest') {
    assert.equal(interest.matchedDebt?.id, 3);
    assert.equal(interest.amount, 350_000);
    assert.equal(interest.periodMonth, '2026-12');
  }

  // 6. Collect receivable from friend
  const collect = parseFastPathDebtMessage('bạn An trả 500k', today, activeDebts);
  assert.equal(collect?.action, 'collect_receivable');
  if (collect?.action === 'collect_receivable') {
    assert.equal(collect.matchedDebt?.id, 2);
    assert.equal(collect.amount, 500_000);
  }

  // 7. Simple borrow keeps working on 0ms fast-path
  const borrowSimple = parseFastPathDebtMessage('mượn a Đạt 5tr', today, activeDebts);
  assert.equal(borrowSimple?.action, 'create_payable');
  if (borrowSimple?.action === 'create_payable') {
    assert.equal(borrowSimple.amount, 5_000_000);
    assert.equal(borrowSimple.counterparty, 'A Đạt');
  }

  // 8. Complex multi-clause credit/installment & all "vay ..." notes MUST defer to AI (return null from 0ms fast-path)
  const simpleVayMsg = 'vay ACB 34tr';
  assert.equal(hasDebtKeyword(simpleVayMsg), true);
  assert.equal(parseFastPathDebtMessage(simpleVayMsg, today, activeDebts), null);

  const exactUserCreditMsg = 'Vay Tính dụng ACB 34tr lãi 1.8% tháng, sao kê ngày 20 và hạng trả ngày 5 hàng tháng';
  assert.equal(hasDebtKeyword(exactUserCreditMsg), true);
  assert.equal(parseFastPathDebtMessage(exactUserCreditMsg, today, activeDebts), null);

  const complexCreditMsg = 'vay tính dụng ACB 20tr lãi 1.8% tháng, sao kê ngày 20 và hạng trả ngày 5 tháng sau hàng tháng';
  assert.equal(hasDebtKeyword(complexCreditMsg), true);
  assert.equal(parseFastPathDebtMessage(complexCreditMsg, today, activeDebts), null);

  const complexInstallmentMsg = 'mua trả góp iPhone 24tr 12 tháng, đóng ngày 10';
  assert.equal(hasDebtKeyword(complexInstallmentMsg), true);
  assert.equal(parseFastPathDebtMessage(complexInstallmentMsg, today, activeDebts), null);
});

test('createDebtWithOptionalSync and recordDebtPaymentWithSync sync wallet and preserve principal for interest payments', async (context) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'chi-tieu-debt-sync-'));
  const databasePath = path.join(directory, 'test.db');
  const db = createClient({ url: `file:${databasePath}` });
  context.after(async () => {
    db.close();
    await rm(directory, { recursive: true });
  });
  await initializeDatabase(db);
  await db.execute("INSERT INTO users (id, email, name) VALUES (1, 'debt@test.local', 'Tester')");
  await db.execute("INSERT INTO ledgers (id, owner_id, name, kind) VALUES (1, 1, 'Ví cá nhân', 'personal')");
  await db.execute("INSERT INTO accounts (id, ledger_id, user_id, name, type, initial_balance, is_default) VALUES (1, 1, 1, 'Ví chính', 'cash', 1000000, 1)");

  // 1. Create payable with empty due_date + sync income (+2tr)
  const borrowed = await createDebtWithOptionalSync({
    db,
    userId: 1,
    ledgerId: 1,
    defaultAccountId: 1,
    direction: 'payable',
    debtType: 'credit',
    name: 'Mượn Vợ',
    creditor: 'Vợ',
    totalAmount: 2_000_000,
    interestRate: 2,
    interestRatePeriod: 'monthly',
    statementDay: 15,
    paymentDueDay: 25,
    startDate: '2026-12-01',
    dueDate: '',
    syncToExpense: true,
    source: 'chat',
  });
  assert.equal(borrowed.dueDate, '');
  assert.equal(borrowed.syncedExpense?.type, 'income');
  assert.equal(borrowed.syncedExpense?.amount, 2_000_000);

  // 2. Pay interest -> should sync expense (-40k), but NOT reduce principal remaining!
  const interestPay = await recordDebtPaymentWithSync({
    db,
    userId: 1,
    ledgerId: 1,
    defaultAccountId: 1,
    debtId: borrowed.debtId,
    amount: 40_000,
    paymentDate: '2026-12-20',
    paymentKind: 'interest',
    periodMonth: '2026-12',
    syncToExpense: true,
    source: 'web',
  });
  assert.equal(interestPay?.paymentKind, 'interest');
  assert.equal(interestPay?.totalPaid, 0);
  assert.equal(interestPay?.remaining, 2_000_000);
  assert.equal(interestPay?.status, 'active');
  assert.equal(interestPay?.syncedExpense?.type, 'expense');

  // 3. Create receivable -> should sync expense (-1tr)
  const lent = await createDebtWithOptionalSync({
    db,
    userId: 1,
    ledgerId: 1,
    defaultAccountId: 1,
    direction: 'receivable',
    name: 'Cho Bạn An mượn',
    creditor: 'Bạn An',
    totalAmount: 1_000_000,
    startDate: '2026-12-02',
    dueDate: '',
    syncToExpense: true,
    source: 'chat',
  });
  assert.equal(lent.syncedExpense?.type, 'expense');
  assert.equal(lent.syncedExpense?.amount, 1_000_000);

  // 4. Verify wallet net balance: initial 1tr + 2tr (borrow) - 40k (interest) - 1tr (lend) = 1.960.000
  const balRes = await db.execute({
    sql: `SELECT (1000000 + COALESCE(SUM(CASE WHEN type = 'income' THEN amount WHEN type = 'expense' THEN -amount ELSE 0 END), 0)) AS bal
          FROM expenses WHERE ledger_id = 1`,
  });
  assert.equal(Number(balRes.rows[0]?.bal), 1_960_000);
});

test('debt-schedule handles month-end clamping, installment plans, cycle status, and reminders', () => {
  assert.equal(clampDayToMonth(2026, 2, 31), '2026-02-28');
  assert.equal(clampDayToMonth(2024, 2, 31), '2024-02-29');
  assert.equal(estimateMonthlyInterest(10_000_000, 1.8, 'monthly'), 180_000);
  assert.equal(estimateMonthlyInterest(12_000_000, 12, 'yearly'), 120_000);

  const installmentDebt = {
    id: 10,
    name: 'Trả góp MacBook',
    creditor: 'Kredivo',
    direction: 'payable' as const,
    debt_type: 'installment' as const,
    total_amount: 12_000_000,
    interest_rate: 0,
    interest_rate_period: 'yearly' as const,
    statement_day: 0,
    payment_due_day: 5,
    installment_months: 6,
    installment_amount: 2_000_000,
    remind_days_before: 3,
    start_date: '2026-11-01',
    due_date: '',
    status: 'active' as const,
  };

  const payments = [
    {
      id: 101,
      debt_id: 10,
      amount: 2_000_000,
      payment_date: '2026-11-05',
      payment_kind: 'installment' as const,
      period_month: '2026-11',
      installment_index: 1,
    },
  ];

  const plan = buildInstallmentPlan(installmentDebt, payments, '2026-12-03');
  assert.equal(plan.length, 6);
  assert.equal(plan[0].status, 'paid');
  assert.equal(plan[1].periodMonth, '2026-12');
  assert.equal(plan[1].dueDate, '2026-12-05');
  assert.equal(plan[1].status, 'due_soon');

  const cycle = computeDebtCycleStatus(installmentDebt, payments, '2026-12', '2026-12-03');
  assert.equal(cycle.isInstallmentPaidForMonth, false);
  assert.equal(cycle.nextDueDate, '2026-12-05');
  assert.equal(cycle.daysUntilDue, 2);

  const reminders = buildDebtReminders(
    [installmentDebt],
    new Map([['10', payments]]),
    '2026-12-03',
    7,
  );
  assert.equal(reminders.length, 1);
  assert.equal(reminders[0].kind, 'installment');
  assert.equal(reminders[0].severity, 'due_soon');
  assert.equal(reminders[0].expectedAmount, 2_000_000);
});

test('initializeDatabase auto-migrates existing v2.3 DB without losing data', async (context) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'chi-tieu-v23-upgrade-'));
  const databasePath = path.join(directory, 'v23.db');
  const db = createClient({ url: `file:${databasePath}` });
  context.after(async () => {
    db.close();
    await rm(directory, { recursive: true });
  });

  // Simulate an existing production DB at v2.3 (before debt_type & payment_kind existed)
  await db.executeMultiple(`
    CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '', avatar TEXT DEFAULT '', password_hash TEXT, onboarded_at TEXT, email_verified_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE ledgers (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id INTEGER NOT NULL, name TEXT NOT NULL DEFAULT 'Ví cá nhân', kind TEXT NOT NULL DEFAULT 'personal', currency TEXT NOT NULL DEFAULT 'VND', created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE ledger_members (ledger_id INTEGER NOT NULL, user_id INTEGER NOT NULL, role TEXT NOT NULL DEFAULT 'owner', joined_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (ledger_id, user_id));
    CREATE TABLE user_profiles (user_id INTEGER PRIMARY KEY, primary_persona TEXT NOT NULL DEFAULT 'speed_tracker', personas_json TEXT NOT NULL DEFAULT '["speed_tracker"]', enabled_modules_json TEXT NOT NULL DEFAULT '{}', active_ledger_id INTEGER, updated_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, ledger_id INTEGER NOT NULL, user_id INTEGER NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'cash', initial_balance REAL NOT NULL DEFAULT 0, credit_limit REAL NOT NULL DEFAULT 0, statement_day INTEGER NOT NULL DEFAULT 0, due_day INTEGER NOT NULL DEFAULT 0, is_default INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE categories (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, ledger_id INTEGER, name TEXT NOT NULL, icon TEXT NOT NULL DEFAULT 'tag', color TEXT NOT NULL DEFAULT '#64748b', kind TEXT NOT NULL DEFAULT 'expense', budget_group TEXT NOT NULL DEFAULT 'wants', created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE expenses (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, ledger_id INTEGER, account_id INTEGER, to_account_id INTEGER, amount REAL NOT NULL, description TEXT NOT NULL, note TEXT DEFAULT '', category_id INTEGER, expense_date TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'expense', currency TEXT NOT NULL DEFAULT 'VND', created_by_user_id INTEGER, reimburse_status TEXT NOT NULL DEFAULT 'none', source TEXT NOT NULL DEFAULT 'web', client_request_id TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE budget_jars (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, ledger_id INTEGER, category_id INTEGER NOT NULL, month TEXT NOT NULL, budget_amount REAL NOT NULL, warning_percent REAL NOT NULL DEFAULT 101, daily_limit REAL DEFAULT 0, budget_basis TEXT NOT NULL DEFAULT 'monthly', daily_amount REAL NOT NULL DEFAULT 0, budget_days INTEGER NOT NULL DEFAULT 0, frequency_limit INTEGER DEFAULT 0, frequency_period TEXT DEFAULT '', rollover_enabled INTEGER NOT NULL DEFAULT 0, rollover_mode TEXT NOT NULL DEFAULT 'positive_only', rollover_amount REAL NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE debts (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, ledger_id INTEGER, account_id INTEGER, direction TEXT NOT NULL DEFAULT 'payable', name TEXT NOT NULL, creditor TEXT NOT NULL DEFAULT '', total_amount REAL NOT NULL, interest_rate REAL NOT NULL DEFAULT 0, start_date TEXT NOT NULL, due_date TEXT NOT NULL, note TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE debt_jars (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, ledger_id INTEGER, debt_id INTEGER NOT NULL, month TEXT NOT NULL, planned_amount REAL NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE debt_payments (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, ledger_id INTEGER, account_id INTEGER, expense_id INTEGER, debt_id INTEGER NOT NULL, amount REAL NOT NULL, payment_date TEXT NOT NULL, note TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

    INSERT INTO settings (key, value) VALUES ('schema_version', '2026-11-v2.3-cat-overrides');
    INSERT INTO users (id, email, name) VALUES (1, 'old@test.local', 'Old User');
    INSERT INTO ledgers (id, owner_id, name, kind) VALUES (1, 1, 'Ví cá nhân', 'personal');
    INSERT INTO accounts (id, ledger_id, user_id, name, type, initial_balance, is_default) VALUES (1, 1, 1, 'Ví chính', 'cash', 0, 1);
    INSERT INTO debts (id, user_id, ledger_id, account_id, direction, name, creditor, total_amount, start_date, due_date) VALUES (1, 1, 1, 1, 'payable', 'Nợ cũ', 'Anh A', 500000, '2026-11-01', '2026-12-31');
  `);

  await initializeDatabase(db);

  const versionRes = await db.execute("SELECT value FROM settings WHERE key = 'schema_version'");
  assert.equal(versionRes.rows[0]?.value, SCHEMA_VERSION);

  const existing = await db.execute('SELECT id, debt_type, interest_rate_period, name FROM debts WHERE id = 1');
  assert.equal(existing.rows[0]?.name, 'Nợ cũ');
  assert.equal(existing.rows[0]?.debt_type, 'standard');
  assert.equal(existing.rows[0]?.interest_rate_period, 'yearly');

  const paymentCheck = await db.execute("SELECT COUNT(*) AS cnt FROM debt_payments WHERE COALESCE(payment_kind, 'principal') != 'interest'");
  assert.equal(Number(paymentCheck.rows[0]?.cnt), 0);
});

test('simulateDebtPayoff preserves payoffOrder within same month and accounts for mandatory installments', () => {
  // High-interest debt must rank BEFORE 0% debt even when both finish in the exact same month
  const sameMonth = simulateDebtPayoff({
    debts: [
      { id: '1', name: 'Mượn A Đạt', remaining: 2_000_000, interestRateAnnual: 0, debtType: 'standard' },
      {
        id: '2',
        name: 'Vay tín dụng ACB',
        remaining: 2_000_000,
        interestRateAnnual: 21.6,
        interestRateRaw: 1.8,
        interestRatePeriod: 'monthly',
        debtType: 'credit',
      },
    ],
    monthlyBudget: 5_000_000,
    strategy: 'avalanche',
    startMonth: '2026-12',
  });

  assert.equal(sameMonth.perDebtPayoff[0].name, 'Vay tín dụng ACB');
  assert.equal(sameMonth.perDebtPayoff[0].payoffOrder, 1);
  assert.equal(sameMonth.perDebtPayoff[0].interestRateRaw, 1.8);
  assert.equal(sameMonth.perDebtPayoff[0].interestRatePeriod, 'monthly');
  assert.equal(sameMonth.perDebtPayoff[1].name, 'Mượn A Đạt');
  assert.equal(sameMonth.perDebtPayoff[1].payoffOrder, 2);

  // Mandatory installment allocation + advisory when budget < minimum obligation
  const tightPlan = simulateDebtPayoff({
    debts: [
      {
        id: 'c1',
        name: 'Vay tín dụng ACB',
        remaining: 20_000_000,
        interestRateAnnual: 21.6,
        interestRateRaw: 1.8,
        interestRatePeriod: 'monthly',
        debtType: 'credit',
      },
      {
        id: 'i1',
        name: 'Trả góp iPhone',
        remaining: 10_000_000,
        interestRateAnnual: 0,
        debtType: 'installment',
        minMonthlyPayment: 2_500_000,
      },
    ],
    monthlyBudget: 2_000_000,
    strategy: 'avalanche',
    startMonth: '2026-12',
  });

  assert.equal(tightPlan.minMonthlyRequired, 2_860_000);
  assert.ok(tightPlan.advisory);
});
