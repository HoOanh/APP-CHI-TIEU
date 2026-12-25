/**
 * Màu phụ lấy từ các tờ tiền polymer, đi cùng hoa văn guilloche và xanh chủ đạo của app.
 * Thứ tự cố định và đã kiểm tra phân biệt được với người mù màu; không đảo, không lặp vòng.
 */
export const NOTE_COLORS = ['#2f74b5', '#cf8a1c', '#a8447a', '#0f9a6c', '#cc5a3c'] as const;
export const NOTE_OTHER = '#64748b';

/** Thu và chi giữ cùng một cặp màu ở mọi biểu đồ. */
export const INCOME_COLOR = '#0b9e6d';
export const EXPENSE_COLOR = '#f15b64';

export const noteColor = (index: number): string => NOTE_COLORS[index] ?? NOTE_OTHER;

function luminance(hex: string): number {
  const channel = (offset: number) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** Chữ trắng hay chữ đậm đọc rõ hơn trên nền này. Ưu tiên trắng khi đủ tương phản cho chữ lớn. */
export function inkOn(hex: string): '#ffffff' | '#0f172a' {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return '#0f172a';
  return 1.05 / (luminance(hex) + 0.05) >= 3.4 ? '#ffffff' : '#0f172a';
}
