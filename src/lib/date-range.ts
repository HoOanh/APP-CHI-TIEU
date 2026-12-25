const DAY_MS = 86_400_000;

export function toUtc(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

export function shiftDate(date: string, days: number): string {
  return new Date(toUtc(date) + days * DAY_MS).toISOString().slice(0, 10);
}

export function shiftMonth(month: string, offset: number): string {
  const [year, value] = month.split('-').map(Number);
  return new Date(Date.UTC(year, value - 1 + offset, 1)).toISOString().slice(0, 7);
}

export function getMonthRange(month: string): { start: string; end: string } {
  return { start: `${month}-01`, end: `${shiftMonth(month, 1)}-01` };
}

/** Tháng đang chạy chỉ so với cùng số ngày của tháng trước; tháng đã qua thì so trọn tháng. */
export function getComparableRange(month: string, today: string): { prevStart: string; prevEnd: string } {
  const { start, end } = getMonthRange(month);
  const prevStart = `${shiftMonth(month, -1)}-01`;
  const tomorrow = shiftDate(today, 1);
  if (month !== today.slice(0, 7) || tomorrow >= end) return { prevStart, prevEnd: start };
  const sameDay = shiftDate(prevStart, Number(today.slice(8, 10)));
  return { prevStart, prevEnd: sameDay < start ? sameDay : start };
}
