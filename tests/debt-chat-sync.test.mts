import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hasDebtKeyword,
  matchActiveDebt,
  parseFastPathDebtMessage,
  type ActiveDebtCandidate,
} from '../src/features/chat/debt-chat-parser.ts';

const SAMPLE_DEBTS: ActiveDebtCandidate[] = [
  {
    id: 10,
    name: 'Tính dụng',
    creditor: 'Bảng việt',
    direction: 'payable',
    debtType: 'credit',
    totalAmount: 20_000_000,
    paidAmount: 0,
    interestRate: 1.8,
    interestRatePeriod: 'monthly',
    installmentAmount: 0,
    installmentMonths: 0,
  },
  {
    id: 11,
    name: 'Tính dụng',
    creditor: 'Cake',
    direction: 'payable',
    debtType: 'credit',
    totalAmount: 45_000_000,
    paidAmount: 0,
    interestRate: 1.7,
    interestRatePeriod: 'monthly',
    installmentAmount: 0,
    installmentMonths: 0,
  },
  {
    id: 12,
    name: 'Tính dụng',
    creditor: 'Bảng việt (Cảnh)',
    direction: 'payable',
    debtType: 'credit',
    totalAmount: 20_000_000,
    paidAmount: 0,
    interestRate: 1.8,
    interestRatePeriod: 'monthly',
    installmentAmount: 0,
    installmentMonths: 0,
  },
  {
    id: 13,
    name: 'Trả góp',
    creditor: 'TP Bank góp',
    direction: 'payable',
    debtType: 'installment',
    totalAmount: 30_156_000,
    paidAmount: 12_565_000,
    interestRate: 0,
    interestRatePeriod: 'yearly',
    installmentAmount: 2_513_000,
    installmentMonths: 12,
  },
];

test('hasDebtKeyword and parseFastPathDebtMessage handle đáo/đáo hạn/trả lãi and differentiate Bảng việt (Cảnh)', () => {
  assert.equal(hasDebtKeyword('Đáo bảng việt cảnh 500k'), true);
  assert.equal(hasDebtKeyword('đáo hạn cake 765k'), true);
  assert.equal(hasDebtKeyword('ăn tối 50k'), false);

  const canh = parseFastPathDebtMessage('Đáo bảng việt cảnh 500k', '2026-12-09', SAMPLE_DEBTS);
  assert.ok(canh && canh.action === 'pay_interest');
  assert.equal(canh.matchedDebt?.id, 12);
  assert.equal(canh.amount, 500_000);
  assert.equal(canh.periodMonth, '2026-12');

  const bv = parseFastPathDebtMessage('Đáo bảng việt 360k', '2026-12-09', SAMPLE_DEBTS);
  assert.ok(bv && bv.action === 'pay_interest');
  assert.equal(bv.matchedDebt?.id, 10);
  assert.equal(bv.amount, 360_000);

  const canhNoAmount = parseFastPathDebtMessage('đáo bảng việt cảnh', '2026-12-09', SAMPLE_DEBTS);
  assert.ok(canhNoAmount && canhNoAmount.action === 'pay_interest');
  assert.equal(canhNoAmount.matchedDebt?.id, 12);
  assert.equal(canhNoAmount.amount, 360_000);

  const cake = parseFastPathDebtMessage('đáo cake', '2026-12-09', SAMPLE_DEBTS);
  assert.ok(cake && cake.action === 'pay_interest');
  assert.equal(cake.matchedDebt?.id, 11);
  assert.equal(cake.amount, 765_000);

  const directMatch = matchActiveDebt('bảng việt cảnh', SAMPLE_DEBTS, 'payable', 'credit');
  assert.equal(directMatch?.id, 12);
});

test('matches the debt and counterparty together, and leaves ambiguous payments unresolved', () => {
  const today = '2026-12-20';
  const standard = { ...SAMPLE_DEBTS[0], creditor: 'A Đạt', debtType: 'standard' } as const;
  const debts = [
    ...SAMPLE_DEBTS,
    { ...standard, id: 20, name: 'Nợ cũ' },
    { ...standard, id: 21, name: 'Tiền ĐT Kiệt' },
  ];
  const cases = [
    ['trả nợ a Đạt nợ cũ 2tr', 'pay_principal', 20, 2_000_000],
    ['thanh toán tính dụng Cake 500k', 'pay_interest', 11, 500_000],
    ['trả góp TP bank tháng này', 'pay_installment', 13, 2_513_000],
    ['đáo Bảng việt (Cảnh) 360k', 'pay_interest', 12, 360_000],
  ] as const;

  for (const [message, action, debtId, amount] of cases) {
    const payment = parseFastPathDebtMessage(message, today, debts);
    assert.ok(payment && 'matchedDebt' in payment, message);
    assert.equal(payment.action, action, message);
    assert.equal(payment.matchedDebt?.id, debtId, message);
    assert.equal(payment.amount, amount, message);
  }

  for (const message of ['trả nợ A Đạt 2tr', 'thanh toán tín dụng 500k', 'trả nợ A Đạt nợ khác 2tr']) {
    const payment = parseFastPathDebtMessage(message, today, debts);
    assert.ok(payment && 'matchedDebt' in payment, message);
    assert.equal(payment.matchedDebt, null, message);
  }

  const installment = parseFastPathDebtMessage('trả góp TP bank tháng 11/2026', today, debts);
  assert.ok(installment && 'periodMonth' in installment);
  assert.equal(installment.periodMonth, '2026-11');
  assert.equal(installment.date, today);
});
