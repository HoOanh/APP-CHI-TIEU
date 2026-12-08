import { extractChatDates, extractChatMoney } from './chat-transaction-text.ts';
import { estimateMonthlyInterest, type DebtDirection, type DebtType, type InterestRatePeriod } from './debt-schedule.ts';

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
  if (!debts.length) return null;
  const normalizedHint = normalizeViText(hint);

  let pool = preferDirection ? debts.filter((d) => d.direction === preferDirection) : debts;
  if (!pool.length) pool = debts;

  if (preferType) {
    const typedPool = pool.filter((d) => d.debtType === preferType);
    if (typedPool.length === 1 && !normalizedHint) {
      return typedPool[0];
    }
  }
  if (pool.length === 1 && !normalizedHint) {
    return pool[0];
  }
  if (!normalizedHint) return null;

  let best: ActiveDebtCandidate | null = null;
  let bestScore = 0;

  for (const debt of pool) {
    const nName = normalizeViText(debt.name);
    const nCreditor = normalizeViText(debt.creditor);
    let score = 0;

    if (nCreditor && nCreditor === normalizedHint) {
      score = 220;
    } else if (nName === normalizedHint) {
      score = 180;
    } else if (nCreditor && (nCreditor.includes(normalizedHint) || normalizedHint.includes(nCreditor))) {
      score = 110 + nCreditor.split(' ').length * 20;
    } else if (nName && (nName.includes(normalizedHint) || normalizedHint.includes(nName))) {
      score = 70 + nName.split(' ').length * 10;
    } else {
      const hintTokens = normalizedHint.split(' ').filter((t) => t.length >= 2);
      const creditorTokens = new Set(nCreditor.split(' ').filter((t) => t.length >= 2));
      const nameTokens = new Set(nName.split(' ').filter((t) => t.length >= 2));
      const creditorOverlap = hintTokens.filter((t) => creditorTokens.has(t)).length;
      const nameOverlap = hintTokens.filter((t) => nameTokens.has(t)).length;
      if (creditorOverlap > 0) {
        score = 45 + creditorOverlap * 25;
      } else if (nameOverlap > 0) {
        score = 30 + nameOverlap * 15;
      }
    }

    if (score > 0 && preferType && debt.debtType === preferType) {
      score += 15;
    }

    if (score > bestScore) {
      bestScore = score;
      best = debt;
    }
  }

  return bestScore >= 30 ? best : null;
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
  if (!message || /[?;:(),\n]/u.test(message)) return null;
  // Ignore pure Q&A questions
  if (/(?<![\p{L}\p{N}])(?:bao nhiêu|mấy|còn nợ|tổng nợ|kiểm tra)(?![\p{L}\p{N}])/iu.test(message)) {
    return null;
  }

  const dates = extractChatDates(message, today);
  if (dates.some((d) => !d.date)) return null;
  const resolvedDate = dates[0]?.date ?? today;
  const withoutDates = stripMentions(message, dates);

  const moneyMatches = extractChatMoney(withoutDates);
  const amount = moneyMatches.length === 1 && Number.isSafeInteger(moneyMatches[0].amount) && moneyMatches[0].amount > 0
    ? moneyMatches[0].amount
    : 0;
  const coreText = moneyMatches.length === 1 ? stripMentions(withoutDates, moneyMatches) : withoutDates;
  const periodMonth = extractPeriodMonthFromText(coreText, resolvedDate);

  const cleanedForHint = coreText
    .replace(/(?:trong\s+)?tháng\s+(?:này|trước|sau|\d{1,2}(?:\s*[/\-]\s*\d{4})?)/giu, '')
    .replace(/\bt\s*\d{1,2}(?:\s*[/\-]\s*\d{4})?\b/giu, '')
    .replace(/\s+/g, ' ')
    .trim();

  // 1. Pay Interest / Đáo hạn thẻ tín dụng: "trả lãi ...", "đóng lãi ...", "đáo ...", "đáo hạn ...", "thanh toán thẻ ..."
  if (/(?<![\p{L}\p{N}])(?:(?:đã\s+)?(?:trả|đóng|thanh\s+toán)\s+(?:tiền\s+)?(?:lãi|thẻ)|đáo(?:\s+(?:hạn|thẻ))?)(?![\p{L}\p{N}])/iu.test(cleanedForHint)) {
    const hint = cleanedForHint
      .replace(/(?:đã\s+)?(?:trả|đóng|thanh\s+toán)\s+(?:tiền\s+)?(?:lãi|thẻ)(?:\s+(?:tín\s+dụng|tính\s+dụng|khoản|cho|của))?/giu, '')
      .replace(/đáo(?:\s+(?:hạn|thẻ))?(?:\s+(?:thẻ|tín\s+dụng|tính\s+dụng|khoản|cho|của))?/giu, '')
      .trim();
    const matched = matchActiveDebt(hint, activeDebts, 'payable', 'credit');
    const inferredAmount = amount > 0
      ? amount
      : matched
        ? estimateMonthlyInterest(
            Math.max(0, matched.totalAmount - matched.paidAmount),
            matched.interestRate,
            matched.interestRatePeriod,
          )
        : 0;
    if (matched && inferredAmount > 0) {
      return {
        action: 'pay_interest',
        matchedDebt: matched,
        hintText: hint,
        amount: inferredAmount,
        date: resolvedDate,
        periodMonth,
        note: `Trả lãi kỳ ${periodMonth} qua chat`,
      };
    }
    if (amount > 0) {
      return {
        action: 'pay_interest',
        matchedDebt: matched,
        hintText: hint,
        amount,
        date: resolvedDate,
        periodMonth,
        note: `Trả lãi kỳ ${periodMonth} qua chat`,
      };
    }
    return null;
  }

  // 2. Pay Installment: "đã thanh toán trả góp iPhone tháng này", "đóng trả góp xe 2tr"
  // Defer new installment purchases ("mua trả góp", "12 tháng", "mỗi tháng") to AI.
  if (
    /(?<![\p{L}\p{N}])(?:(?:đã\s+)?(?:thanh toán|trả|đóng)\s+(?:khoản\s+|tiền\s+)?)?trả\s+góp(?![\p{L}\p{N}])/iu.test(cleanedForHint)
    && !/(?<![\p{L}\p{N}])(?:mua\s+trả\s+góp|\d+\s*(?:tháng|kỳ)|mỗi\s+tháng|hàng\s+tháng)(?![\p{L}\p{N}])/iu.test(message)
  ) {
    const hint = cleanedForHint
      .replace(/(?:đã\s+)?(?:thanh toán|trả|đóng)\s+(?:khoản\s+|tiền\s+)?/giu, '')
      .replace(/trả\s+góp(?:\s+(?:khoản|cho|của))?/giu, '')
      .trim();
    const matched = matchActiveDebt(hint, activeDebts, 'payable', 'installment');
    const inferredAmount = amount > 0
      ? amount
      : matched && matched.installmentAmount > 0
        ? Math.round(matched.installmentAmount)
        : 0;
    if (matched && inferredAmount > 0) {
      return {
        action: 'pay_installment',
        matchedDebt: matched,
        hintText: hint,
        amount: inferredAmount,
        date: resolvedDate,
        periodMonth,
        note: `Thanh toán trả góp kỳ ${periodMonth} qua chat`,
      };
    }
    if (amount > 0) {
      return {
        action: 'pay_installment',
        matchedDebt: matched,
        hintText: hint,
        amount,
        date: resolvedDate,
        periodMonth,
        note: `Thanh toán trả góp kỳ ${periodMonth} qua chat`,
      };
    }
    return null;
  }

  // 3. Collect Receivable: "thu nợ ...", "đòi nợ ...", or "<person> trả <money>" matching receivable
  if (/(?<![\p{L}\p{N}])(?:thu\s+nợ|nhận\s+(?:tiền\s+)?(?:trả\s+)?nợ|đòi\s+nợ)(?![\p{L}\p{N}])/iu.test(cleanedForHint)) {
    if (amount <= 0) return null;
    const hint = cleanedForHint
      .replace(/(?:thu\s+nợ|nhận\s+(?:tiền\s+)?(?:trả\s+)?nợ|đòi\s+nợ)(?:\s+(?:từ|của))?/giu, '')
      .trim();
    const matched = matchActiveDebt(hint, activeDebts, 'receivable');
    return {
      action: 'collect_receivable',
      matchedDebt: matched,
      hintText: hint,
      amount,
      date: resolvedDate,
      periodMonth,
      note: 'Thu nợ qua chat',
    };
  }

  // 4. Pay Principal Debt: "trả nợ vợ 1tr", "góp nợ ...", "thanh toán nợ ..."
  if (/(?<![\p{L}\p{N}])(?:trả\s+nợ|góp\s+nợ|thanh\s+toán\s+nợ|đóng\s+tiền\s+nợ|trả\s+tiền\s+(?:mượn|vay))(?![\p{L}\p{N}])/iu.test(cleanedForHint)) {
    if (amount <= 0) return null;
    const hint = cleanedForHint
      .replace(/(?:trả\s+nợ|góp\s+nợ|thanh\s+toán\s+nợ|đóng\s+tiền\s+nợ|trả\s+tiền\s+(?:mượn|vay))(?:\s+(?:cho|của))?/giu, '')
      .trim();
    const matched = matchActiveDebt(hint, activeDebts, 'payable');
    return {
      action: 'pay_principal',
      matchedDebt: matched,
      hintText: hint,
      amount,
      date: resolvedDate,
      periodMonth,
      note: 'Trả nợ qua chat',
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
