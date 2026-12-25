import { shiftDate, shiftMonth, toUtc } from '../../lib/date-range.ts';
import { formatCompactCurrency, formatShortDate } from '../../lib/utils.ts';

export type StatsPeriod = 'daily' | 'monthly' | 'quarterly' | 'yearly';

export interface StatsRange {
  start: string;
  end: string;
  /** Vắng mặt khi không có kỳ trước để so. */
  previous?: { start: string; end: string; label: string };
}

export interface FlowPoint {
  date: string;
  income: number;
  expense: number;
  count: number;
}

export interface CategoryStat {
  id: string;
  name: string;
  icon: string;
  color: string;
  amount: number;
  count: number;
  previous: number;
}

export interface TopExpense {
  id: string;
  description: string;
  amount: number;
  date: string;
  categoryName: string;
  categoryIcon: string;
  categoryColor: string;
}

export interface RepeatedExpense {
  description: string;
  count: number;
  amount: number;
}

/** Năm đang chạy chỉ so với cùng số ngày của năm trước, giống cách so tháng. */
export function getYearRange(year: number, today: string): StatsRange {
  const range = { start: `${year}-01-01`, end: `${year + 1}-01-01` };
  const isRunning = year === Number(today.slice(0, 4));
  // 29/2 không có ở năm thường, nên lấy ngày kế tiếp trước khi lùi năm.
  const tomorrow = shiftDate(today, 1);
  const sameDay = `${year - 1}${tomorrow.slice(4)}`.replace(/-02-29$/, '-03-01');
  const isPartial = isRunning && tomorrow < range.end;
  return {
    ...range,
    previous: {
      start: `${year - 1}-01-01`,
      end: isPartial ? sameDay : range.start,
      label: isPartial ? 'cùng kỳ năm trước' : 'năm trước',
    },
  };
}

/** Điền các mốc không có giao dịch, để biểu đồ không nối tắt qua chỗ trống. */
export function fillPeriods(rows: FlowPoint[], period: StatsPeriod, range: StatsRange): FlowPoint[] {
  const keys: string[] = [];
  if (period === 'daily') {
    for (let date = range.start; date < range.end; date = shiftDate(date, 1)) keys.push(date);
  } else if (period === 'monthly') {
    for (let month = range.start.slice(0, 7); month < range.end.slice(0, 7); month = shiftMonth(month, 1)) keys.push(month);
  } else if (period === 'quarterly') {
    keys.push('Q1', 'Q2', 'Q3', 'Q4');
  } else {
    for (let year = Number(range.start.slice(0, 4)); year < Number(range.end.slice(0, 4)); year += 1) keys.push(String(year));
  }
  const byKey = new Map(rows.map((row) => [row.date, row]));
  return keys.map((date) => byKey.get(date) ?? { date, income: 0, expense: 0, count: 0 });
}

export function percentChange(current: number, previous: number): number | null {
  return previous > 0 ? Math.round(((current - previous) / previous) * 100) : null;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Ước tính tổng chi cả tháng. Dùng ngày chi ở giữa (trung vị) làm nhịp cho các ngày còn lại,
 * để khoản lớn một lần như tiền nhà không bị nhân lên.
 */
export function forecastMonth(days: FlowPoint[], today: string): number | null {
  const elapsed = days.filter((day) => day.date <= today);
  const remaining = days.length - elapsed.length;
  if (elapsed.length < 7 || remaining <= 0) return null;
  const spent = elapsed.reduce((sum, day) => sum + day.expense, 0);
  if (spent <= 0) return null;
  return Math.round(spent + median(elapsed.map((day) => day.expense)) * remaining);
}

export interface CumulativePoint {
  day: number;
  current: number | null;
  previous: number | null;
  forecast: number | null;
}

/** Tổng chi cộng dồn theo ngày của tháng này và tháng trước, trên cùng trục ngày trong tháng. */
export function buildCumulative(days: FlowPoint[], previousDays: FlowPoint[], today: string): CumulativePoint[] {
  const forecast = forecastMonth(days, today);
  const lastDay = days.filter((day) => day.date <= today).length;
  const running = (points: FlowPoint[]) => {
    let sum = 0;
    return points.map((point) => (sum += point.expense));
  };
  const current = running(days);
  const previous = running(previousDays);
  const spent = lastDay > 0 ? current[lastDay - 1] : 0;

  return Array.from({ length: Math.max(days.length, previousDays.length) }, (_, index) => {
    const day = index + 1;
    return {
      day,
      current: day <= lastDay ? current[index] : null,
      previous: previous[index] ?? null,
      forecast: forecast !== null && day >= lastDay && day <= days.length
        ? Math.round(spent + ((forecast - spent) * (day - lastDay)) / (days.length - lastDay))
        : null,
    };
  });
}

export interface StatsInsight {
  id: string;
  tone: 'bad' | 'good' | 'neutral';
  title: string;
  detail: string;
  categoryId?: string;
}

interface InsightInput {
  period: StatsPeriod;
  today: string;
  income: number;
  expense: number;
  previousExpense: number;
  previousLabel: string | null;
  /** Tổng chi trọn tháng trước, để so với dự báo. */
  previousMonthExpense: number;
  days: FlowPoint[];
  categories: CategoryStat[];
  topExpenses: TopExpense[];
  repeats: RepeatedExpense[];
}

const MIN_CHANGE = 100_000;

/** Nhận xét tính thẳng từ số liệu, không qua AI. Xếp theo mức đáng để ý, tối đa bốn dòng. */
export function buildInsights(input: InsightInput): StatsInsight[] {
  const { period, today, income, expense, previousLabel, categories, topExpenses, repeats, days } = input;
  const insights: StatsInsight[] = [];
  if (expense <= 0) return insights;

  if (income > 0 && expense > income) {
    insights.push({
      id: 'deficit',
      tone: 'bad',
      title: `Chi vượt thu ${formatCompactCurrency(expense - income)}`,
      detail: `Thu ${formatCompactCurrency(income)}, chi ${formatCompactCurrency(expense)}.`,
    });
  }

  if (previousLabel && input.previousExpense > 0) {
    const changes = categories
      .map((item) => ({ item, delta: item.amount - item.previous }))
      .filter(({ item, delta }) => Math.abs(delta) >= MIN_CHANGE && Math.abs(delta) >= item.previous * 0.15);
    const up = changes.filter(({ delta }) => delta > 0).sort((a, b) => b.delta - a.delta)[0];
    const down = changes.filter(({ delta }) => delta < 0).sort((a, b) => a.delta - b.delta)[0];
    if (up) {
      insights.push({
        id: 'increase',
        tone: 'bad',
        title: `${up.item.name} tăng ${formatCompactCurrency(up.delta)}`,
        detail: up.item.previous > 0
          ? `${formatCompactCurrency(up.item.amount)}, ${previousLabel} là ${formatCompactCurrency(up.item.previous)}.`
          : `${formatCompactCurrency(up.item.amount)}, ${previousLabel} không chi khoản này.`,
        categoryId: up.item.id,
      });
    }
    if (down) {
      insights.push({
        id: 'decrease',
        tone: 'good',
        title: `${down.item.name} giảm ${formatCompactCurrency(-down.delta)}`,
        detail: `${down.item.amount > 0 ? formatCompactCurrency(down.item.amount) : 'Chưa chi'}, ${previousLabel} là ${formatCompactCurrency(down.item.previous)}.`,
        categoryId: down.item.id,
      });
    }
  }

  const forecast = period === 'daily' ? forecastMonth(days, today) : null;
  if (forecast !== null) {
    const gap = forecast - input.previousMonthExpense;
    insights.push({
      id: 'forecast',
      tone: income > 0 && forecast > income ? 'bad' : 'neutral',
      title: `Cuối tháng dự kiến chi ${formatCompactCurrency(forecast)}`,
      detail: input.previousMonthExpense > 0
        ? `${gap >= 0 ? 'Nhiều' : 'Ít'} hơn cả tháng trước ${formatCompactCurrency(Math.abs(gap))}, nếu giữ nhịp chi hiện tại.`
        : 'Nếu giữ nhịp chi hiện tại.',
    });
  }

  const repeat = repeats[0];
  if (repeat && repeat.amount >= expense * 0.03) {
    insights.push({
      id: 'repeat',
      tone: 'neutral',
      title: `${repeat.description}: ${repeat.count} lần, hết ${formatCompactCurrency(repeat.amount)}`,
      detail: `Trung bình ${formatCompactCurrency(repeat.amount / repeat.count)} mỗi lần.`,
    });
  }

  const weekend = period === 'daily' ? compareWeekend(days, topExpenses, today) : null;
  if (weekend) {
    insights.push({
      id: 'weekend',
      tone: 'neutral',
      title: `Cuối tuần chi gấp ${weekend.ratio.toFixed(1).replace('.', ',')} lần ngày thường`,
      detail: `${formatCompactCurrency(weekend.weekend)} so với ${formatCompactCurrency(weekend.weekday)} mỗi ngày, không tính 3 khoản lớn nhất.`,
    });
  }

  const biggest = topExpenses[0];
  if (biggest && biggest.amount >= expense * 0.25) {
    insights.push({
      id: 'biggest',
      tone: 'neutral',
      title: `${biggest.description} chiếm ${Math.round((biggest.amount / expense) * 100)}% tổng chi`,
      detail: `${formatCompactCurrency(biggest.amount)}, ngày ${formatShortDate(biggest.date)}.`,
    });
  }

  return insights.slice(0, 4);
}

function compareWeekend(days: FlowPoint[], topExpenses: TopExpense[], today: string) {
  const oneOff = new Map<string, number>();
  for (const item of topExpenses.slice(0, 3)) oneOff.set(item.date, (oneOff.get(item.date) ?? 0) + item.amount);
  const groups: Record<'weekend' | 'weekday', number[]> = { weekend: [], weekday: [] };
  for (const day of days) {
    if (day.date > today) continue;
    const weekday = new Date(toUtc(day.date)).getUTCDay();
    groups[weekday === 0 || weekday === 6 ? 'weekend' : 'weekday'].push(Math.max(0, day.expense - (oneOff.get(day.date) ?? 0)));
  }
  if (groups.weekend.length < 4) return null;
  const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const weekend = average(groups.weekend);
  const weekday = average(groups.weekday);
  return weekday > 0 && weekend / weekday >= 1.4 ? { weekend, weekday, ratio: weekend / weekday } : null;
}

export interface NoteSegment {
  id: string;
  label: string;
  color: string;
  percent: number;
  /** Phần của tờ 100.000đ, làm tròn nghìn; tổng các phần luôn đúng 100.000đ. */
  share: number;
  isKept: boolean;
}

const KEPT_COLOR = '#0b9e6d';
const REST_COLOR = '#94a3b8';

/** Chia một tờ 100.000đ theo nơi tiền đi. Chi vượt thu thì tính trên tổng chi. */
export function splitHundredNote(categories: CategoryStat[], income: number, expense: number, limit = 4): NoteSegment[] {
  const base = Math.max(income, expense);
  if (base <= 0) return [];
  const spent = categories.filter((item) => item.amount > 0);
  const shown = spent.length <= limit + 1 ? spent : spent.slice(0, limit);
  const rest = expense - shown.reduce((sum, item) => sum + item.amount, 0);
  const parts = [
    ...shown.map((item) => ({ id: item.id, label: item.name, color: item.color, amount: item.amount, isKept: false })),
    ...(rest > 0 ? [{ id: 'rest', label: 'Khác', color: REST_COLOR, amount: rest, isKept: false }] : []),
    ...(income > expense ? [{ id: 'kept', label: 'Giữ lại', color: KEPT_COLOR, amount: income - expense, isKept: true }] : []),
  ].map((part) => ({ ...part, percent: (part.amount / base) * 100 }));
  // Phần dư do làm tròn dồn cho các phần lẻ lớn nhất, để cộng lại đúng 100 nghìn.
  let left = 100 - parts.reduce((sum, part) => sum + Math.floor(part.percent), 0);
  const order = [...parts].sort((a, b) => (b.percent % 1) - (a.percent % 1));
  const extra = new Set(order.filter(() => left-- > 0).map((part) => part.id));
  return parts.map(({ id, label, color, percent, isKept }) => ({
    id, label, color, percent, isKept, share: (Math.floor(percent) + (extra.has(id) ? 1 : 0)) * 1000,
  }));
}

/** Mức chi thường gặp của từng thứ, từ thứ Hai. Lấy ngày ở giữa để một khoản lớn không làm lệch. */
export function spendingByWeekday(days: FlowPoint[], today: string): number[] | null {
  const elapsed = days.filter((day) => day.date <= today);
  if (elapsed.length < 14) return null;
  const buckets = Array.from({ length: 7 }, (): number[] => []);
  for (const day of elapsed) buckets[(new Date(toUtc(day.date)).getUTCDay() + 6) % 7].push(day.expense);
  return buckets.map((values) => Math.round(median(values)));
}

export interface TreemapTile<T> {
  item: T;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Xếp ô theo tỷ lệ (thuật toán squarify), toạ độ tính bằng phần trăm khung. `items` phải xếp giảm dần. */
export function layoutTreemap<T extends { amount: number }>(items: T[], aspect: number): Array<TreemapTile<T>> {
  const total = items.reduce((sum, item) => sum + item.amount, 0);
  if (total <= 0) return [];
  const areas = items.map((item) => ({ item, area: (item.amount / total) * aspect }));
  const tiles: Array<TreemapTile<T>> = [];
  let [x, y, width, height] = [0, 0, aspect, 1];
  const worst = (row: number[], side: number) => {
    const sum = row.reduce((value, area) => value + area, 0);
    return Math.max(...row.map((area) => Math.max((side * side * area) / (sum * sum), (sum * sum) / (side * side * area))));
  };
  for (let index = 0; index < areas.length;) {
    const side = Math.min(width, height);
    const row = [areas[index]];
    while (index + row.length < areas.length) {
      const next = [...row, areas[index + row.length]];
      if (worst(next.map((entry) => entry.area), side) > worst(row.map((entry) => entry.area), side)) break;
      row.push(areas[index + row.length]);
    }
    const thickness = row.reduce((sum, entry) => sum + entry.area, 0) / side;
    let offset = 0;
    for (const { item, area } of row) {
      const length = area / thickness;
      const tile = width >= height
        ? { x, y: y + offset, width: thickness, height: length }
        : { x: x + offset, y, width: length, height: thickness };
      tiles.push({ item, x: (tile.x / aspect) * 100, y: tile.y * 100, width: (tile.width / aspect) * 100, height: tile.height * 100 });
      offset += length;
    }
    if (width >= height) { x += thickness; width -= thickness; } else { y += thickness; height -= thickness; }
    index += row.length;
  }
  return tiles;
}
