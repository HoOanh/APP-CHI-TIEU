import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@libsql/client';
import { parseMultiLineChatTransactions } from '../src/features/chat/chat-transaction-text.ts';
import { parseFastPathTransaction } from '../src/features/chat/fast-path-parser.ts';
import { initializeDatabase } from '../src/server/schema.ts';

test('Fast-Path 0ms matches user category and budget jar names cleanly', () => {
  const categories = [
    { id: '1', name: 'Ăn uống', color: '#FE5A61', kind: 'expense' },
    { id: '2', name: 'Vợ', color: '#EC4899', kind: 'expense' },
    { id: '3', name: 'Thể thao', color: '#06B6D4', kind: 'expense' },
    { id: '4', name: 'Chưa phân loại', color: '#64748B', kind: 'expense' },
  ];

  for (const message of [
    'đi chơi với vợ 4/12: 452k',
    'vợ 4/12 452k',
    'chi cho vợ ngày 4/12 452k',
  ]) {
    const match = parseFastPathTransaction({
      message,
      today: '2026-12-09',
      categories,
      budgetCategories: ['Vợ', 'Ăn uống'],
      merchantRules: [],
      historyRows: [],
    });
    assert.ok(match, `Expected fast-path match for: ${message}`);
    assert.equal(match.categoryName, 'Vợ');
    assert.equal(match.amount, 452_000);
    assert.equal(match.date, '2026-12-04');
    assert.equal(match.matchSource, 'category_keyword');
  }

  const sportsMatch = parseFastPathTransaction({
    message: 'đá banh 55k',
    today: '2026-12-09',
    categories,
    budgetCategories: ['Thể thao'],
    merchantRules: [],
    historyRows: [],
  });
  assert.equal(sportsMatch?.categoryName, 'Thể thao');
  assert.equal(sportsMatch?.amount, 55_000);
  assert.equal(sportsMatch?.matchSource, 'builtin_keyword');
});

test('Multi-line fallback parser splits dates and comma-separated amounts', () => {
  const items = parseMultiLineChatTransactions(
    'đi chơi với vợ 4/12: 452k\n5/12: 110k, 124k, 378k',
    '2026-12-09',
  );
  assert.deepEqual(items, [
    { amount: 452_000, description: 'đi chơi với vợ', date: '2026-12-04' },
    { amount: 110_000, description: 'Chi tiêu', date: '2026-12-05' },
    { amount: 124_000, description: 'Chi tiêu', date: '2026-12-05' },
    { amount: 378_000, description: 'Chi tiêu', date: '2026-12-05' },
  ]);

  assert.deepEqual(
    parseMultiLineChatTransactions('tháng này chi bao nhiêu 50k?', '2026-12-09'),
    [],
  );
});

test('initializeDatabase skips re-migration and preserves newer schema_version', async () => {
  const db = createClient({ url: ':memory:' });
  await initializeDatabase(db);
  await db.execute({
    sql: "UPDATE settings SET value = '2026-12-v2.9-future' WHERE key = 'schema_version'",
    args: [],
  });
  await initializeDatabase(db);
  const res = await db.execute("SELECT value FROM settings WHERE key = 'schema_version'");
  assert.equal(res.rows[0]?.value, '2026-12-v2.9-future');
  db.close();
});
