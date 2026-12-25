import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@libsql/client';
import { buildMonthTasks, comparePlans, getPlanProgress, parseSavedPlan, runPlan, splitPayment, suggestBudgets, suggestTrims, type PlanDebt } from '../src/features/debts/debt-plan.ts';
import { debtPlanKey, loadDebtPlan } from '../src/features/debts/debt-plan-queries.ts';
import { simulateDebtPayoff } from '../src/features/debts/debt-simulator.ts';
import { initializeDatabase } from '../src/server/schema.ts';

const base = { remainingNow: 0, totalAmount: 0, dueDate: null, paid: { interest: 0, installment: 0, principal: 0 } };
const card: PlanDebt = { ...base, id: 'card', name: 'Thẻ', debtType: 'credit', remaining: 20_000_000, interestRateAnnual: 24 };
const friend: PlanDebt = { ...base, id: 'friend', name: 'Bạn', debtType: 'standard', remaining: 6_000_000, interestRateAnnual: 0, dueMonth: '2027-03' };
const run = (debts: PlanDebt[], monthlyBudget: number, extraFirstMonth = 0) =>
  simulateDebtPayoff({ debts, monthlyBudget, strategy: 'avalanche', startMonth: '2026-12', extraFirstMonth });

test('kế hoạch dành tiền cho khoản có hạn, dù ưu tiên lãi cao', () => {
  const plan = run([card, friend], 4_000_000);
  const paid = plan.perDebtPayoff.find((item) => item.id === 'friend');
  assert.equal(paid?.payoffMonthLabel, '2027-03');
  assert.equal(paid?.monthsLate, 0);
  // Lãi thẻ 400.000 + 6.000.000 / 3 tháng
  assert.equal(plan.minMonthlyRequired, 2_400_000);
  assert.deepEqual(plan.firstMonth.map((item) => [item.id, item.amount, item.interest]), [['card', 2_000_000, 400_000], ['friend', 2_000_000, 0]]);
  assert.equal(run([card, friend], 1_500_000).perDebtPayoff.some((item) => item.monthsLate > 0), true);
});

test('thiếu tiền thì ưu tiên lãi, kỳ trả góp, khoản quá hạn rồi mới tới khoản có hạn', () => {
  const phone: PlanDebt = { ...base, id: 'phone', name: 'Điện thoại', debtType: 'installment', remaining: 10_000_000, interestRateAnnual: 0, minMonthlyPayment: 1_000_000 };
  const overdue: PlanDebt = { ...friend, id: 'overdue', name: 'Quá hạn', remaining: 1_500_000, dueMonth: '2026-10' };
  const plan = run([card, friend, phone, overdue], 3_000_000);
  const paid = Object.fromEntries(plan.firstMonth.map((item) => [item.id, item.amount]));
  assert.deepEqual(paid, { card: 400_000, phone: 1_000_000, overdue: 1_500_000, friend: 100_000 });
});

test('khoản quá hạn được báo trễ, khoản trả thêm chỉ dùng tháng đầu', () => {
  assert.ok(run([{ ...friend, dueMonth: '2026-11' }], 3_000_000).perDebtPayoff[0].monthsLate >= 2);
  const plan = run([{ ...friend, dueMonth: undefined }], 1_000_000, 3_000_000);
  assert.equal(plan.schedule[0].totalPaid, 4_000_000);
  assert.equal(plan.schedule[1].totalPaid, 1_000_000);
  assert.equal(plan.monthsRequired, 3);
});

test('trả nhỉnh hơn tiền lãi một chút thì báo chưa hết nợ thay vì hẹn 30 năm', () => {
  assert.match(run([card], 400_100).warning ?? '', /vẫn chưa hết nợ/);
  assert.equal(run([card], 2_000_000).warning, undefined);
});

test('suggestBudgets theo tiền còn lại, không gợi ý thấp hơn mức tối thiểu', () => {
  assert.deepEqual(suggestBudgets(2_400_000, { months: 3, income: 30_000_000, living: 20_000_000 }).map((option) => option.amount), [2_500_000, 6_000_000, 8_500_000]);
  assert.deepEqual(suggestBudgets(2_400_000, { months: 3, income: 10_000_000, living: 12_000_000 }).map((option) => option.level), ['minimum']);
  assert.equal(suggestBudgets(2_400_000, null).length, 3);
});

test('suggestTrims bớt 20% danh mục không thiết yếu và chỉ giữ gợi ý có lợi', () => {
  const plan = runPlan([card], '2026-12', 2_000_000, 'avalanche');
  const category = { icon: 'tag', color: '#64748B' };
  const ideas = suggestTrims(
    [{ ...category, id: '1', name: 'Mua sắm', monthlyAverage: 1_900_000 }, { ...category, id: '2', name: 'Cà phê', monthlyAverage: 200_000 }],
    plan,
    (budget) => runPlan([card], '2026-12', budget, 'avalanche'),
  );
  assert.deepEqual(ideas.map((idea) => [idea.category.id, idea.amount]), [['1', 350_000]]);
  assert.ok(ideas[0].monthsSaved > 0 && ideas[0].interestSaved > 0);
  assert.equal(comparePlans(runPlan([card], '2026-12', 100_000, 'avalanche'), plan), null);
});

test('buildMonthTasks trừ phần đã trả trong tháng, splitPayment tách lãi, kỳ góp và gốc', () => {
  const debt: PlanDebt = { ...card, remainingNow: 20_000_000, paid: { interest: 100_000, installment: 0, principal: 0 } };
  const phone: PlanDebt = {
    ...base, id: 'phone', name: 'Điện thoại', debtType: 'installment', remaining: 6_000_000, remainingNow: 4_000_000,
    interestRateAnnual: 0, minMonthlyPayment: 2_000_000, paid: { interest: 0, installment: 2_000_000, principal: 0 },
  };
  const tasks = buildMonthTasks(runPlan([phone, debt], '2026-12', 5_000_000, 'avalanche'), [phone, debt]);
  assert.deepEqual(tasks.map((task) => [task.debt.id, task.target, task.due]), [['card', 3_000_000, 2_900_000], ['phone', 2_000_000, 0]]);
  assert.deepEqual(splitPayment(tasks[0], 2_900_000), [{ kind: 'interest', amount: 300_000 }, { kind: 'principal', amount: 2_600_000 }]);
  assert.deepEqual(splitPayment(tasks[0], 200_000), [{ kind: 'interest', amount: 200_000 }]);
  assert.equal(splitPayment(tasks[0], 99_000_000).reduce((sum, part) => sum + part.amount, 0), 20_300_000);
});

test('getPlanProgress giữ nguyên khi trả trong tháng, báo trễ khi bỏ lỡ một tháng', () => {
  const debt: PlanDebt = { ...friend, dueMonth: undefined, remainingNow: 6_000_000 };
  const paid = { interest: 0, installment: 0, principal: 1_000_000 };
  const plan = { monthlyBudget: 1_000_000, strategy: 'avalanche' as const, savedMonth: '2026-12', targetMonth: '2027-05' };
  assert.deepEqual(getPlanProgress(plan, [debt], '2026-12'), { remainingThisMonth: 1_000_000, currentTarget: '2027-05', monthsBehind: 0, isUnpayable: false });
  assert.deepEqual(getPlanProgress(plan, [{ ...debt, paid }], '2026-12'), { remainingThisMonth: 0, currentTarget: '2027-05', monthsBehind: 0, isUnpayable: false });
  assert.equal(getPlanProgress(plan, [{ ...debt, paid: { ...paid, principal: 3_000_000 } }], '2026-12').monthsBehind, -2);
  assert.equal(getPlanProgress(plan, [{ ...debt, remaining: 5_000_000 }], '2027-01').monthsBehind, 0);
  assert.equal(getPlanProgress(plan, [debt], '2027-01').monthsBehind, 1);
  assert.equal(getPlanProgress(plan, [{ ...debt, remaining: 2_000_000 }], '2027-01').monthsBehind, -3);
});

test('khoản đã trả trong tháng không bị tính lại, tháng sau đi tiếp từ số nợ thật', () => {
  const paidOff: PlanDebt = { ...base, id: 'wife', name: 'Vợ', debtType: 'standard', remaining: 2_000_000, interestRateAnnual: 0, dueMonth: '2026-12', paid: { interest: 0, installment: 0, principal: 2_000_000 } };
  const wallet: PlanDebt = { ...base, id: 'momo', name: 'Momo', debtType: 'credit', remaining: 10_000_000, interestRateAnnual: 36, paid: { interest: 0, installment: 0, principal: 10_000_000 } };
  const credit: PlanDebt = { ...card, remainingNow: 20_000_000, paid: { interest: 400_000, installment: 0, principal: 0 } };
  const debts = [paidOff, wallet, credit];
  const plan = runPlan(debts, '2026-12', 7_000_000, 'avalanche');
  assert.deepEqual(plan.schedule[0].payments, { wife: 2_000_000, momo: 10_000_000, card: 400_000 });
  assert.equal(plan.schedule[0].remainingTotal, 20_000_000);
  assert.deepEqual(plan.schedule[1].payments, { card: 7_000_000 });
  assert.deepEqual(plan.perDebtPayoff.map((item) => [item.id, item.payoffMonthLabel, item.monthsLate]), [['wife', '2026-12', 0], ['momo', '2026-12', 0], ['card', '2027-03', 0]]);
  assert.equal(plan.totalPrincipalPaid, 20_000_000);
  assert.equal(buildMonthTasks(plan, debts).every((task) => task.due === 0), true);
});

test('trả gốc nhiều một khoản không làm mất tiền lãi và khoản đến hạn chưa trả', () => {
  const extra: PlanDebt = { ...base, id: 'extra', name: 'Trả dư', debtType: 'standard', remaining: 9_000_000, interestRateAnnual: 0, paid: { interest: 0, installment: 0, principal: 8_000_000 } };
  const dueNow: PlanDebt = { ...friend, id: 'due', remaining: 1_500_000, dueMonth: '2026-12' };
  const plan = runPlan([extra, card, dueNow], '2026-12', 5_000_000, 'avalanche');
  assert.deepEqual(plan.schedule[0].payments, { extra: 8_000_000, card: 400_000, due: 1_500_000 });
});

test('mức tối thiểu chia phần còn lại cho các tháng sau khi tháng này đã trả', () => {
  const debt: PlanDebt = { ...friend, remaining: 6_000_000, dueMonth: '2027-02', paid: { interest: 0, installment: 0, principal: 2_000_000 } };
  assert.equal(runPlan([debt], '2026-12', 9_000_000, 'avalanche').minMonthlyRequired, 2_000_000);
});

test('parseSavedPlan bỏ dữ liệu hỏng', () => {
  assert.equal(parseSavedPlan('{'), null);
  assert.equal(parseSavedPlan('{"monthlyBudget":0,"savedMonth":"2026-12","targetMonth":"2027-01"}'), null);
  assert.equal(parseSavedPlan('{"monthlyBudget":5,"strategy":"snowball","savedMonth":"2026-12","targetMonth":"2027-01"}')?.strategy, 'snowball');
});

test('loadDebtPlan tách tiền vay và trả nợ khỏi thu nhập, sinh hoạt', async () => {
  const db = createClient({ url: ':memory:' });
  await initializeDatabase(db);
  await db.executeMultiple(`
    INSERT INTO users (id, email, name) VALUES (1, 'plan@example.com', 'P');
    INSERT INTO ledgers (id, owner_id, name, kind) VALUES (1, 1, 'Ví', 'personal');
    INSERT INTO expenses (id, user_id, ledger_id, amount, description, expense_date, type) VALUES
      (1, 1, 1, 20000, 'Lương', '2026-11-01', 'income'),
      (2, 1, 1, 9000, 'Tiền vay về', '2026-11-02', 'income'),
      (3, 1, 1, 8000, 'Sinh hoạt', '2026-11-03', 'expense'),
      (4, 1, 1, 1000, 'Trả nợ', '2026-11-04', 'expense'),
      (5, 1, 1, 500, 'Trả nợ', '2026-12-04', 'expense');
    INSERT INTO debts (id, user_id, ledger_id, name, total_amount, start_date, due_date, initial_expense_id, interest_rate, interest_rate_period) VALUES
      (1, 1, 1, 'Vay', 9000, '2026-11-02', '2027-03-15', 2, 1.5, 'monthly');
    INSERT INTO debt_payments (user_id, ledger_id, debt_id, expense_id, amount, payment_date, payment_kind) VALUES
      (1, 1, 1, 4, 1000, '2026-11-04', 'principal'), (1, 1, 1, 5, 500, '2026-12-04', 'interest');
  `);
  await db.execute({
    sql: 'INSERT INTO user_settings (user_id, key, value) VALUES (1, ?, ?)',
    args: [debtPlanKey(1), JSON.stringify({ monthlyBudget: 5, strategy: 'avalanche', savedMonth: '2026-12', targetMonth: '2027-01' })],
  });
  const data = await loadDebtPlan(db, { userId: 1, ledgerId: 1, today: '2026-12-25' });
  assert.deepEqual(data.cashflow, { months: 1, income: 20_000, living: 8_000 });
  assert.equal(data.paidThisMonth, 500);
  assert.equal(data.debts[0].remaining, 8_000);
  assert.deepEqual(data.debts[0].paid, { interest: 500, installment: 0, principal: 0 });
  assert.equal(data.debts[0].interestRateAnnual, 18);
  assert.equal(data.debts[0].dueMonth, '2027-03');
  assert.equal(data.saved?.monthlyBudget, 5);
});
