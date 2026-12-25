export type PlanSlot = 'left' | 'right' | 'bottom';

export interface PlanLayout {
  options: PlanSlot;
  trims: PlanSlot;
  /** Có hiện phần "Chuẩn bị cho tháng sau" không. */
  showNextMonth: boolean;
  /** Mở sẵn phần chọn cách ưu tiên khi cột còn chỗ. */
  showStrategies: boolean;
}

export interface PlanLayoutInput {
  debts: number;
  openTasks: number;
  doneTasks: number;
  nextMonthItems: number;
  trimIdeas: number;
}

/** Chiều cao ước lượng trên desktop (px), chỉ để chọn cách xếp; phần lệch còn lại do card cuối cột tự giãn. */
const HERO = 520;
const GAP = 20;
const OPTIONS = 188;
const STRATEGIES_CLOSED = 61;
const STRATEGIES_OPEN = 203;
const SLOTS: PlanSlot[] = ['left', 'right', 'bottom'];

const MORE_ROW = 61;

/** Số dòng hiện sẵn, phần còn lại nằm trong "Xem thêm". Không giấu nếu chỉ dư đúng một dòng. */
export const visibleRows = (total: number, limit = 6): number => (total <= limit + 1 ? total : limit);

const rowsHeight = (total: number, row: number) => visibleRows(total) * row + (visibleRows(total) < total ? MORE_ROW : 0);

const tasksHeight = (input: PlanLayoutInput, showNextMonth: boolean) => 102
  + (input.openTasks > 0 ? 13 + rowsHeight(input.openTasks, 85) : 0)
  + (input.doneTasks > 0 ? 61 : 0)
  + (showNextMonth ? 41 + rowsHeight(input.nextMonthItems, 65) : 0);

export function getPlanColumnHeights(input: PlanLayoutInput, layout: PlanLayout): { left: number; right: number } {
  const trims = input.trimIdeas > 0 ? 72 + input.trimIdeas * 87 : 0;
  const options = OPTIONS + (input.debts < 2 ? 0 : layout.showStrategies ? STRATEGIES_OPEN : STRATEGIES_CLOSED);
  const sum = (slot: PlanSlot) => (layout.options === slot ? options + GAP : 0) + (layout.trims === slot && trims > 0 ? trims + GAP : 0);
  return { left: HERO + sum('left'), right: tasksHeight(input, layout.showNextMonth) + sum('right') };
}

/** Chọn chỗ cho các card phụ để hai cột cân nhau, dù chỉ có một khoản nợ hay hơn chục khoản. */
export function planLayout(input: PlanLayoutInput): PlanLayout {
  const nextChoices = input.nextMonthItems === 0 ? [false] : input.openTasks === 0 ? [true] : [false, true];
  let best: PlanLayout = { options: 'left', trims: 'bottom', showNextMonth: nextChoices[0], showStrategies: false };
  let bestCost = Infinity;
  for (const showNextMonth of nextChoices) {
    for (const options of SLOTS) {
      for (const trims of input.trimIdeas > 0 ? SLOTS : ['bottom' as const]) {
        for (const showStrategies of input.debts < 2 ? [false] : [false, true]) {
          const layout = { options, trims, showNextMonth, showStrategies };
          const { left, right } = getPlanColumnHeights(input, layout);
          const cost = Math.abs(left - right) + (options === 'bottom' ? 15 : 0) + (showStrategies ? 15 : 0);
          if (cost < bestCost) {
            best = layout;
            bestCost = cost;
          }
        }
      }
    }
  }
  return best;
}
