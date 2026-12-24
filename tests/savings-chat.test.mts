import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSavingsChat } from '../src/features/chat/savings-chat.ts';

const accounts = [
  { id: 1, name: 'Ví chính', type: 'cash', isDefault: true },
  { id: 2, name: 'Ngân hàng', type: 'bank' },
  { id: 3, name: 'Hũ Đám tiệc', type: 'savings' },
];
const parse = (message: string, accountId?: number) =>
  parseSavingsChat({ message, today: '2026-12-20', accounts, accountId });

test('savings chat moves money between the named jar and the default or selected wallet', () => {
  for (const message of ['tiết kiệm đám tiệc 500k', 'bỏ hủ đám tiệc 500k', 'bỏ 500k vào hũ đám tiệc']) {
    const result = parse(message);
    assert.ok(result && 'transfer' in result, message);
    assert.equal(result.action, 'deposit');
    assert.equal(result.transfer.amount, 500_000);
    assert.equal(result.transfer.fromAccountId, 1);
    assert.equal(result.transfer.toAccountId, 3);
  }

  const withdraw = parse('rút 200k từ hủ đám tiệc hôm qua', 2);
  assert.ok(withdraw && 'transfer' in withdraw);
  assert.equal(withdraw.action, 'withdraw');
  assert.equal(withdraw.transfer.amount, 200_000);
  assert.equal(withdraw.transfer.fromAccountId, 3);
  assert.equal(withdraw.transfer.toAccountId, 2);
  assert.equal(withdraw.transfer.date, '2026-12-19');

  const defaultWithdrawal = parse('rút từ hủ Đám tiệc 200k');
  assert.ok(defaultWithdrawal && 'transfer' in defaultWithdrawal);
  assert.equal(defaultWithdrawal.transfer.toAccountId, 1);
});

test('unknown jars and invalid savings requests return errors before the expense parser', () => {
  for (const message of ['bỏ hũ không có 500k', 'bỏ hũ Đám tiệc -500k', 'bỏ hũ Đám tiệc', 'rút hủ Đám tiệc 100k và 200k']) {
    const result = parse(message);
    assert.ok(result && 'error' in result, message);
  }
  assert.deepEqual(parse('ăn trưa 50k'), null);
});
