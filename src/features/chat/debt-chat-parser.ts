import { extractChatDates, extractChatMoney } from './chat-transaction-text.ts';
import { estimateMonthlyInterest, type DebtDirection, type DebtType, type InterestRatePeriod } from '../debts/debt-schedule.ts';

export interface ActiveDebtCandidate {
  id: number;
  name: string;
  creditor: string;
  direction: DebtDirection;
  debtType: DebtType;
  totalAmount: number;
  paidAmount: number;
  interestRate: number;
  interestRatePeriod: InterestRatePeriod;
  installmentAmount: number;
  installmentMonths: number;
}

export type FastPathDebtAction =
  | {
      action: 'create_payable' | 'create_receivable';
      counterparty: string;
      debtName: string;
      amount: number;
      date: string;
      note: string;
    }
  | {
      action: 'pay_principal' | 'pay_interest' | 'pay_installment' | 'collect_receivable';
      matchedDebt: ActiveDebtCandidate | null;
      hintText: string;
      inferredAmount?: boolean;
      amount: number;
      date: string;
      periodMonth: string;
      note: string;
    };

export function normalizeViText(value: string): string {
  return value
    .normalize('NFC')
    .toLocaleLowerCase('vi')
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function capitalizeCounterparty(raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').replace(/^[\s,.:;–—-]+|[\s,.:;–—-]+$/g, '');
  if (!cleaned) return '';
  return cleaned.charAt(0).toLocaleUpperCase('vi') + cleaned.slice(1);
}

function stripMentions(text: string, ranges: Array<{ start: number; length: number }>): string {
  return [...ranges]
    .sort((a, b) => b.start - a.start)
    .reduce((acc, item) => acc.slice(0, item.start) + ' ' + acc.slice(item.start + item.length), text)
    .replace(/\s+/g, ' ')
    .trim();
}

function extractPeriodMonthFromText(text: string, fallbackDate: string): string {
  const normalized = text.normalize('NFC').toLocaleLowerCase('vi');
  const year = Number(fallbackDate.slice(0, 4));
  const month = Number(fallbackDate.slice(5, 7));

  if (/\btháng\s+trước\b/iu.test(normalized)) {
    const dt = new Date(Date.UTC(year, month - 2, 1));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
  }
  if (/\btháng\s+sau\b/iu.test(normalized)) {
    const dt = new Date(Date.UTC(year, month, 1));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
  }
  const monthYearMatch = normalized.match(/(?:tháng|t)\s*(\d{1,2})\s*[/\-]\s*(\d{4})/iu);
  if (monthYearMatch) {
    const m = Number(monthYearMatch[1]);
    const y = Number(monthYearMatch[2]);
    if (m >= 1 && m <= 12 && y >= 2000) return `${y}-${String(m).padStart(2, '0')}`;
  }
  const monthOnlyMatch = normalized.match(/(?:^|\s)(?:tháng|t)\s*(\d{1,2})(?!\s*[/\-]\s*\d)/iu);
  if (monthOnlyMatch) {
    const m = Number(monthOnlyMatch[1]);
    if (m >= 1 && m <= 12) return `${year}-${String(m).padStart(2, '0')}`;
  }
  return fallbackDate.slice(0, 7);
}

export function matchActiveDebt(
  hint: string,
  debts: ActiveDebtCandidate[],
  preferDirection?: DebtDirection,
  preferType?: DebtType,
): ActiveDebtCandidate | null {
  const normalizedHint = normalizeViText(hint);
  const pool = debts.filter((debt) =>
    (!preferDirection || debt.direction === preferDirection)
    && (!preferType || debt.debtType === preferType),
  );
  if (!normalizedHint) return pool.length === 1 ? pool[0] : null;

  const hintTokens = normalizedHint.split(' ');
  const exact: ActiveDebtCandidate[] = [];
  const partial: ActiveDebtCandidate[] = [];
  for (const debt of pool) {
    const name = normalizeViText(debt.name);
    const creditor = normalizeViText(debt.creditor);
    if (normalizedHint === name || normalizedHint === creditor) {
      exact.push(debt);
    } else {
      const tokens = new Set(`${name} ${creditor}`.split(' '));
      if (hintTokens.every((token) => tokens.has(token))) partial.push(debt);
    }
  }
  const matches = exact.length ? exact : partial;
  return matches.length === 1 ? matches[0] : null;
}

export function hasDebtKeyword(message: string): boolean {
  return /(?<![\p{L}\p{N}])(?:mượn|vay|cho\s+vay|cho\s+mượn|trả\s+nợ|thu\s+nợ|góp\s+nợ|thanh\s+toán\s+nợ|đóng\s+tiền\s+nợ|trả\s+lãi|đóng\s+lãi|thanh\s+toán\s+lãi|thanh\s+toán\s+thẻ|đáo\s+hạn|đáo\s+thẻ|đáo|trả\s+góp|tín\s+dụng|tính\s+dụng|sao\s+kê)(?![\p{L}\p{N}])/iu.test(
    message,
  );
}

const COMPLEX_CREATE_META_PATTERN = /[,;:()\n%]|(?<![\p{L}\p{N}])(?:và|với|nhưng|để|rồi|vì|do|tín\s+dụng|tính\s+dụng|lãi|sao\s+kê|hạn|hạng|kỳ|trả\s+góp|hàng\s+tháng|mỗi\s+tháng|tháng\s+sau|hẹn|thẻ)(?![\p{L}\p{N}])/iu;

function isSimpleCounterparty(rawMessage: string, counterparty: string): boolean {
  if (!counterparty || counterparty.length > 30) return false;
  if (counterparty.split(/\s+/).length > 3) return false;
  if (rawMessage.trim().split(/\s+/).length > 6) return false;
  if (/[\d%]/.test(counterparty)) return false;
  if (COMPLEX_CREATE_META_PATTERN.test(rawMessage)) return false;
  return true;
}

export function parseFastPathDebtMessage(
  rawMessage: string,
  today: string,
  activeDebts: ActiveDebtCandidate[],
): FastPathDebtAction | null {
  const message = rawMessage.trim();
  if (!message || /[?;\n]/u.test(message)) return null;
  if (/(?<![\p{L}\p{N}])(?:chưa|đừng|không|dự định|sẽ)(?![\p{L}\p{N}])/iu.test(message)) return null;
  // Ignore pure Q&A questions
  if (/(?<![\p{L}\p{N}])(?:bao nhiêu|mấy|còn nợ|tổng nợ|kiểm tra)(?![\p{L}\p{N}])/iu.test(message)) {
    return null;
  }

  const dates = extractChatDates(message, today);
  if (dates.length > 1 || dates.some((date) => !date.date)) return null;
  const resolvedDate = dates[0]?.date ?? today;
  const periodPattern = /(?<![\p{L}\p{N}])(?:trong\s+)?(?:tháng\s+(?:này|trước|sau|\d{1,2}(?:\s*[/\-]\s*\d{4})?)|t\s*\d{1,2}\s*[/\-]\s*\d{4})(?![\p{L}\p{N}])/giu;
  const withoutDates = stripMentions(message, dates);
  const periodText = [...withoutDates.matchAll(periodPattern)].map((match) => match[0]).join(' ');
  const paymentText = withoutDates.replace(periodPattern, ' ');

  const moneyMatches = extractChatMoney(paymentText);
  const money = moneyMatches.length === 1 ? moneyMatches[0] : undefined;
  const amount = money && Number.isSafeInteger(money.amount) && money.amount > 0
    && !/[-−]\s*$/u.test(paymentText.slice(0, money.start))
    ? money.amount
    : 0;
  const coreText = money ? stripMentions(paymentText, moneyMatches) : paymentText;
  const periodMonth = extractPeriodMonthFromText(periodText, resolvedDate);
  const cleanedForHint = coreText.trim();

  const paymentPatterns = [
    {
      action: 'pay_interest',
      direction: 'payable',
      type: 'credit',
      pattern: /^(?:đã\s+)?(?:(?:trả|đóng|thanh\s+toán)\s+(?:tiền\s+)?(?:lãi\s+)?(?:thẻ(?:\s+(?:tín|tính)\s+dụng)?|(?:tín|tính)\s+dụng)|đáo(?:\s+(?:hạn|thẻ))?(?:\s+(?:thẻ\s+)?(?:tín|tính)\s+dụng)?)(?![\p{L}\p{N}])/iu,
    },
    {
      action: 'pay_interest',
      direction: 'payable',
      type: undefined,
      pattern: /^(?:đã\s+)?(?:trả|đóng|thanh\s+toán)\s+(?:tiền\s+)?lãi(?![\p{L}\p{N}])/iu,
    },
    {
      action: 'pay_installment',
      direction: 'payable',
      type: 'installment',
      pattern: /^(?:đã\s+)?(?:(?:thanh\s+toán|đóng)\s+(?:(?:khoản|tiền)\s+)?)?trả\s+góp(?![\p{L}\p{N}])/iu,
    },
    {
      action: 'collect_receivable',
      direction: 'receivable',
      type: undefined,
      pattern: /^(?:đã\s+)?(?:thu\s+nợ|nhận\s+(?:tiền\s+)?(?:trả\s+)?nợ|đòi\s+nợ)(?![\p{L}\p{N}])/iu,
    },
    {
      action: 'pay_principal',
      direction: 'payable',
      type: undefined,
      pattern: /^(?:đã\s+)?(?:trả\s+nợ|góp\s+nợ|thanh\s+toán\s+nợ|đóng\s+tiền\s+nợ|(?:trả|thanh\s+toán)\s+gốc|trả\s+tiền\s+(?:mượn|vay))(?![\p{L}\p{N}])/iu,
    },
  ] as const;

  for (const payment of paymentPatterns) {
    if (!payment.pattern.test(cleanedForHint)) continue;
    const hint = cleanedForHint.replace(payment.pattern, '')
      .replace(/^\s+(?:khoản|cho|của|từ)(?![\p{L}\p{N}])/iu, '')
      .trim();
    const inferredAmount = moneyMatches.length === 0;
    const candidates = inferredAmount && payment.action === 'pay_interest'
      ? activeDebts.filter((debt) => debt.interestRate > 0)
      : activeDebts;
    const matchedDebt = matchActiveDebt(hint, candidates, payment.direction, payment.type);
    const remaining = matchedDebt ? Math.max(0, matchedDebt.totalAmount - matchedDebt.paidAmount) : 0;
    let paymentAmount = amount;
    if (inferredAmount && matchedDebt && payment.action === 'pay_interest') {
      paymentAmount = estimateMonthlyInterest(remaining, matchedDebt.interestRate, matchedDebt.interestRatePeriod);
    }
    if (inferredAmount && matchedDebt && payment.action === 'pay_installment') {
      const scheduled = matchedDebt.installmentAmount
        || (matchedDebt.installmentMonths > 0 ? matchedDebt.totalAmount / matchedDebt.installmentMonths : 0);
      paymentAmount = Math.round(scheduled);
    }
    return {
      action: payment.action,
      matchedDebt,
      hintText: hint,
      inferredAmount,
      amount: paymentAmount,
      date: resolvedDate,
      periodMonth,
      note: `Ghi qua chat: ${message}`,
    };
  }

  if (amount <= 0) return null;

  // 5. Create Receivable (Lending): only simple 1-clause phrases ("cho bạn An mượn 1tr", "cho Hùng vay 2tr")
  const lendMatch1 = cleanedForHint.match(/^cho\s+(.+?)\s+(?:mượn|vay)(?:\s+tiền)?$/iu);
  const lendMatch2 = cleanedForHint.match(/^cho\s+(?:mượn|vay)(?:\s+tiền)?(?:\s+(?:cho))?\s+(.+)$/iu);
  const lendTarget = lendMatch1?.[1] ?? lendMatch2?.[1];
  if (lendTarget) {
    const counterparty = capitalizeCounterparty(lendTarget);
    if (isSimpleCounterparty(message, counterparty)) {
      return {
        action: 'create_receivable',
        counterparty,
        debtName: `Cho ${counterparty} mượn`,
        amount,
        date: resolvedDate,
        note: `Ghi nhận từ chat: ${message}`,
      };
    }
  }

  // 6. Create Payable (Borrowing): only ultra-simple 1-clause "mượn ..." phrases ("mượn vợ 2tr", "mượn a Đạt 5tr").
  // All "vay ..." phrases are routed to AI so bank/credit/installment/structured loans are parsed accurately.
  const borrowMatch = cleanedForHint.match(/^(?:đi\s+)?mượn(?:\s+tiền)?(?:\s+(?:của|từ))?\s+(.+)$/iu);
  if (borrowMatch) {
    const rawTarget = borrowMatch[1].replace(/^(?:của|từ)\s+/iu, '').trim();
    const counterparty = capitalizeCounterparty(rawTarget);
    if (isSimpleCounterparty(message, counterparty)) {
      return {
        action: 'create_payable',
        counterparty,
        debtName: `Mượn ${counterparty}`,
        amount,
        date: resolvedDate,
        note: `Ghi nhận từ chat: ${message}`,
      };
    }
  }

  // 7. "<person> trả [nợ/tiền] <money>" when <person> matches an active receivable
  const personRepayMatch = cleanedForHint.match(/^(.+?)\s+trả(?:\s+(?:nợ|tiền(?:\s+(?:mượn|vay))?|lại))?$/iu);
  if (personRepayMatch) {
    const hint = personRepayMatch[1].trim();
    const matchedReceivable = matchActiveDebt(hint, activeDebts, 'receivable');
    if (matchedReceivable) {
      return {
        action: 'collect_receivable',
        matchedDebt: matchedReceivable,
        hintText: hint,
        amount,
        date: resolvedDate,
        periodMonth,
        note: 'Thu nợ qua chat',
      };
    }
    const matchedPayable = matchActiveDebt(hint, activeDebts, 'payable');
    if (matchedPayable && /^trả\s+/iu.test(cleanedForHint)) {
      return {
        action: 'pay_principal',
        matchedDebt: matchedPayable,
        hintText: hint,
        amount,
        date: resolvedDate,
        periodMonth,
        note: 'Trả nợ qua chat',
      };
    }
  }

  return null;
}
