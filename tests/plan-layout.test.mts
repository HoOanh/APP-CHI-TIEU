import test from 'node:test';
import assert from 'node:assert/strict';
import { getPlanColumnHeights, planLayout, visibleRows } from '../src/features/debts/plan-layout.ts';

test('hai cột cân nhau từ 1 tới 40 khoản nợ, có hay không có gợi ý bớt chi', () => {
  let worst = { gap: 0, input: '' };
  for (let debts = 1; debts <= 40; debts += 1) {
    for (let openTasks = 0; openTasks <= debts; openTasks += 1) {
      for (const nextMonthItems of [0, Math.ceil(debts / 2), debts]) {
        // Trả hết sạch nợ thì trang hiện màn hình khác, không dùng tới bố cục này.
        if (openTasks === 0 && nextMonthItems === 0) continue;
        for (let trimIdeas = 0; trimIdeas <= 3; trimIdeas += 1) {
          const input = { debts, openTasks, doneTasks: debts - openTasks, nextMonthItems, trimIdeas };
          const { left, right } = getPlanColumnHeights(input, planLayout(input));
          const gap = Math.abs(left - right);
          if (gap > worst.gap) worst = { gap, input: JSON.stringify(input) };
        }
      }
    }
  }
  assert.ok(worst.gap <= 140, `${worst.gap} ${worst.input}`);
});

test('tháng này trả đủ thì luôn hiện phần chuẩn bị tháng sau', () => {
  assert.equal(planLayout({ debts: 3, openTasks: 0, doneTasks: 3, nextMonthItems: 2, trimIdeas: 0 }).showNextMonth, true);
  assert.equal(planLayout({ debts: 2, openTasks: 2, doneTasks: 0, nextMonthItems: 0, trimIdeas: 0 }).showNextMonth, false);
});

test('danh sách dài được gom lại, không giấu khi chỉ dư một dòng', () => {
  assert.deepEqual([0, 6, 7, 8, 30].map((total) => visibleRows(total)), [0, 6, 7, 6, 6]);
});
