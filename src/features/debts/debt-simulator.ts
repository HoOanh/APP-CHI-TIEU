export type PayoffStrategy = 'avalanche' | 'snowball';

export interface SimulationDebtInput {
  id: string;
  name: string;
  remaining: number;
  interestRateAnnual: number;
  interestRateRaw?: number;
  interestRatePeriod?: 'monthly' | 'yearly';
  debtType?: 'standard' | 'credit' | 'installment';
  minMonthlyPayment?: number;
  /** Đã trả thật trong tháng đầu. `remaining` là số nợ trước các lần trả này. */
  paid?: { interest: number; installment: number; principal: number };
  /** Tháng phải trả xong (YYYY-MM). Kế hoạch dành đủ tiền mỗi tháng để kịp hạn. */
  dueMonth?: string;
}

export interface DebtPayoffResultItem {
  id: string;
  name: string;
  debtType: 'standard' | 'credit' | 'installment';
  initialRemaining: number;
  interestRateAnnual: number;
  interestRateRaw: number;
  interestRatePeriod: 'monthly' | 'yearly';
  payoffOrder: number;
  payoffMonthIndex: number;
  payoffMonthLabel: string;
  totalInterestPaid: number;
  /** Số tháng trễ so với hạn; 0 nếu kịp hoặc không có hạn. */
  monthsLate: number;
}

export interface PayoffAllocation {
  id: string;
  name: string;
  amount: number;
  interest: number;
  remainingAfter: number;
}

export interface PayoffScheduleRow {
  monthIndex: number;
  monthLabel: string;
  totalPaid: number;
  totalInterest: number;
  remainingTotal: number;
  /** Số trả cho từng khoản, theo id. */
  payments: Record<string, number>;
}

export interface DebtSimulationOutput {
  strategy: PayoffStrategy;
  monthlyBudget: number;
  minMonthlyRequired: number;
  monthsRequired: number;
  debtFreeMonthLabel: string;
  /** Gốc và lãi còn phải trả, không gồm phần đã trả thật. */
  totalPrincipalPaid: number;
  totalInterestPaid: number;
  perDebtPayoff: DebtPayoffResultItem[];
  schedule: PayoffScheduleRow[];
  /** Tháng đầu trả khoản nào bao nhiêu, gồm cả phần đã trả thật. */
  firstMonth: PayoffAllocation[];
  warning?: string;
  advisory?: string;
}

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat('vi-VN').format(Math.round(amount))}đ`;
}

function monthsBetween(from: string, to: string): number {
  const [fromYear, fromMonth] = from.split('-').map(Number);
  const [toYear, toMonth] = to.split('-').map(Number);
  return (toYear - fromYear) * 12 + toMonth - fromMonth;
}

function addMonthsLabel(startMonth: string, offset: number): string {
  const [y, m] = startMonth.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function sortDebtsForStrategy<T extends { balance: number; rate: number }>(debts: T[], strategy: PayoffStrategy): T[] {
  return [...debts].sort((a, b) => {
    if (strategy === 'avalanche') {
      if (b.rate !== a.rate) return b.rate - a.rate;
      return a.balance - b.balance;
    }
    if (a.balance !== b.balance) return a.balance - b.balance;
    return b.rate - a.rate;
  });
}

export function simulateDebtPayoff(input: {
  debts: SimulationDebtInput[];
  monthlyBudget: number;
  strategy: PayoffStrategy;
  startMonth: string;
  /** Khoản tiền có thêm một lần, dùng trong tháng đầu. */
  extraFirstMonth?: number;
}): DebtSimulationOutput {
  const activeDebts = input.debts
    .filter((d) => d.remaining > 0)
    .map((d) => ({
      id: d.id,
      name: d.name,
      paidInterest: d.paid?.interest ?? 0,
      paidTotal: (d.paid?.interest ?? 0) + (d.paid?.installment ?? 0) + (d.paid?.principal ?? 0),
      debtType: d.debtType ?? 'standard',
      initialRemaining: d.remaining,
      balance: Math.max(0, d.remaining - (d.paid?.installment ?? 0) - (d.paid?.principal ?? 0)),
      rate: Math.max(0, d.interestRateAnnual),
      interestRateRaw: Math.max(0, d.interestRateRaw ?? d.interestRateAnnual),
      interestRatePeriod: d.interestRatePeriod ?? 'yearly',
      minMonthlyPayment: Math.max(0, d.minMonthlyPayment ?? 0),
      // Hạn đã tới hoặc đã qua thì không chia đều được nữa, chỉ báo trễ.
      dueIndex: d.dueMonth ? monthsBetween(input.startMonth, d.dueMonth) : null,
      interestPaid: 0,
      payoffOrder: 0,
      payoffMonthIndex: 0,
      payoffMonthLabel: '',
    }));

  if (activeDebts.length === 0 || input.monthlyBudget <= 0) {
    return {
      strategy: input.strategy,
      monthlyBudget: input.monthlyBudget,
      minMonthlyRequired: 0,
      monthsRequired: 0,
      debtFreeMonthLabel: input.startMonth,
      totalPrincipalPaid: 0,
      totalInterestPaid: 0,
      perDebtPayoff: [],
      schedule: [],
      firstMonth: [],
    };
  }

  const MAX_MONTHS = 360;
  const totalPrincipal = activeDebts.reduce((sum, d) => sum + d.balance, 0);
  const firstMonthInterest = activeDebts.reduce((sum, d) => sum + (d.balance * d.rate) / 100 / 12, 0);
  /** Số phải trả trong tháng, `owed` đã gồm lãi: kỳ trả góp, hoặc phần chia đều để kịp hạn. */
  const requiredPayment = (d: (typeof activeDebts)[number], owed: number, monthIndex: number) => {
    const installment = d.debtType === 'installment' ? d.minMonthlyPayment : 0;
    const byDueDate = d.dueIndex !== null && d.dueIndex >= monthIndex ? owed / (d.dueIndex - monthIndex + 1) : 0;
    return Math.min(owed, Math.max(installment, byDueDate));
  };
  const minMonthlyRequired = Math.round(
    activeDebts.reduce((sum, d) => {
      const interest = (d.balance * d.rate) / 100 / 12;
      // Khoản đã trả trong tháng này thì phần còn lại chia cho các tháng sau.
      const fromMonth = d.paidTotal > 0 && d.dueIndex !== null && d.dueIndex > 1 ? 2 : 1;
      return sum + Math.max(interest, requiredPayment(d, d.balance + interest, fromMonth));
    }, 0),
  );
  const alreadyPaid = activeDebts.reduce((sum, d) => sum + d.paidTotal, 0);

  if (input.monthlyBudget <= firstMonthInterest) {
    return {
      strategy: input.strategy,
      monthlyBudget: input.monthlyBudget,
      minMonthlyRequired,
      monthsRequired: MAX_MONTHS,
      debtFreeMonthLabel: addMonthsLabel(input.startMonth, MAX_MONTHS),
      totalPrincipalPaid: Math.round(totalPrincipal),
      totalInterestPaid: Math.round(firstMonthInterest * MAX_MONTHS),
      perDebtPayoff: [],
      schedule: [],
      firstMonth: [],
      warning: `Ngân sách hàng tháng (${formatVnd(input.monthlyBudget)}) nhỏ hơn hoặc bằng tiền lãi phát sinh tháng đầu (~${formatVnd(firstMonthInterest)}). Hãy tăng mức trả định kỳ.`,
    };
  }

  const schedule: PayoffScheduleRow[] = [];
  let firstMonth: PayoffAllocation[] = [];
  let month = 0;
  let payoffSeq = 0;

  while (month < MAX_MONTHS && (month === 0 || activeDebts.some((d) => d.balance > 0.5))) {
    month += 1;
    const monthLabel = addMonthsLabel(input.startMonth, month);
    let monthInterest = 0;
    const monthInterestById = new Map<string, number>();
    const paidThisMonthById = new Map<string, number>();
    const isFirstMonth = month === 1;

    for (const d of activeDebts) {
      if (isFirstMonth && d.paidTotal > 0) paidThisMonthById.set(d.id, d.paidTotal);
      if (d.balance <= 0) {
        if (isFirstMonth) {
          d.payoffMonthIndex = month;
          d.payoffMonthLabel = monthLabel;
          payoffSeq += 1;
          d.payoffOrder = payoffSeq;
        }
        continue;
      }
      const accrued = (d.balance * d.rate) / 100 / 12;
      // Lãi app tính chỉ là ước lượng; đã trả gần đủ thì coi như xong lãi tháng này.
      const interest = !isFirstMonth ? accrued : d.paidInterest >= accrued * 0.8 ? 0 : accrued - d.paidInterest;
      d.balance += interest;
      d.interestPaid += interest;
      monthInterest += interest;
      monthInterestById.set(d.id, interest);
    }

    const requiredById = new Map(activeDebts.map((d) => [d.id, requiredPayment(d, d.balance + (isFirstMonth ? d.paidTotal : 0), month)]));

    let available = input.monthlyBudget;
    let paidThisMonth = 0;
    if (isFirstMonth) {
      // Trả gốc nhiều hơn mức không làm mất phần bắt buộc còn thiếu: lãi, kỳ trả góp, khoản đến hạn trong tháng.
      const unmet = activeDebts.reduce((sum, d) => {
        const required = d.dueIndex === month || d.debtType === 'installment'
          ? Math.min(d.balance, Math.max(0, (requiredById.get(d.id) ?? 0) - d.paidTotal))
          : 0;
        return sum + Math.max(monthInterestById.get(d.id) ?? 0, required);
      }, 0);
      const left = Math.max(0, input.monthlyBudget - alreadyPaid);
      available = (alreadyPaid > 0 && unmet <= input.monthlyBudget ? Math.max(left, unmet) : left) + Math.max(0, input.extraFirstMonth ?? 0);
      paidThisMonth = alreadyPaid;
    }
    const ordered = sortDebtsForStrategy(
      activeDebts.filter((d) => d.balance > 0),
      input.strategy,
    );

    const applyPayment = (state: (typeof activeDebts)[number], desiredAmount: number) => {
      if (available <= 0 || state.balance <= 0 || desiredAmount <= 0) return;
      const payment = Math.min(state.balance, available, desiredAmount);
      if (payment <= 0) return;
      state.balance -= payment;
      available -= payment;
      paidThisMonth += payment;
      paidThisMonthById.set(state.id, (paidThisMonthById.get(state.id) ?? 0) + payment);
      if (state.balance <= 0.5) {
        state.balance = 0;
        if (!state.payoffMonthIndex) {
          state.payoffMonthIndex = month;
          state.payoffMonthLabel = monthLabel;
          payoffSeq += 1;
          state.payoffOrder = payoffSeq;
        }
      }
    };

    // Pass 1: Cover monthly accrued interest first so credit/loan interest does not compound
    for (const target of ordered) {
      if (available <= 0) break;
      applyPayment(target, monthInterestById.get(target.id) ?? 0);
    }

    // Pass 2: Cover installments, then overdue debts, then due-date commitments, before extra snowball/avalanche principal
    const urgency = (d: (typeof activeDebts)[number]) =>
      d.debtType === 'installment' ? 0 : d.dueIndex === null ? 3 : d.dueIndex < month ? 1 : 2;
    for (const target of [...ordered].sort((a, b) => urgency(a) - urgency(b))) {
      if (available <= 0) break;
      if (urgency(target) === 1) {
        applyPayment(target, target.balance);
        continue;
      }
      applyPayment(target, (requiredById.get(target.id) ?? 0) - (paidThisMonthById.get(target.id) ?? 0));
    }

    // Pass 3: Apply all remaining monthly budget strictly in chosen strategy priority order
    for (const target of ordered) {
      if (available <= 0) break;
      applyPayment(target, target.balance);
    }

    const remainingTotal = activeDebts.reduce((sum, d) => sum + d.balance, 0);
    schedule.push({
      monthIndex: month,
      monthLabel,
      totalPaid: Math.round(paidThisMonth),
      totalInterest: Math.round(monthInterest),
      remainingTotal: Math.round(remainingTotal),
      payments: Object.fromEntries(
        [...paidThisMonthById].filter(([, amount]) => amount > 0).map(([id, amount]) => [id, Math.round(amount)]),
      ),
    });
    if (month === 1) {
      firstMonth = activeDebts.map((d) => ({
        id: d.id,
        name: d.name,
        amount: Math.round(paidThisMonthById.get(d.id) ?? 0),
        interest: Math.round(Math.min(paidThisMonthById.get(d.id) ?? 0, d.paidInterest + (monthInterestById.get(d.id) ?? 0))),
        remainingAfter: Math.round(d.balance),
      }));
    }
  }

  const isUnfinished = activeDebts.some((d) => d.balance > 0.5);
  const totalInterestPaid = Math.round(activeDebts.reduce((sum, d) => sum + d.interestPaid, 0));
  const advisory = minMonthlyRequired > firstMonthInterest && input.monthlyBudget < minMonthlyRequired
    ? `Ngân sách ${formatVnd(input.monthlyBudget)} đang thấp hơn tổng nghĩa vụ tối thiểu/tháng (~${formatVnd(minMonthlyRequired)} gồm lãi, kỳ trả góp và khoản đến hạn).`
    : undefined;

  return {
    strategy: input.strategy,
    monthlyBudget: input.monthlyBudget,
    minMonthlyRequired,
    monthsRequired: month,
    debtFreeMonthLabel: addMonthsLabel(input.startMonth, month),
    totalPrincipalPaid: Math.round(totalPrincipal),
    totalInterestPaid,
    advisory,
    warning: isUnfinished ? `Với ${formatVnd(input.monthlyBudget)} mỗi tháng thì sau ${MAX_MONTHS / 12} năm vẫn chưa hết nợ. Hãy tăng mức trả.` : undefined,
    firstMonth,
    perDebtPayoff: activeDebts
      .map((d) => ({
        id: d.id,
        name: d.name,
        debtType: d.debtType,
        initialRemaining: Math.round(d.initialRemaining),
        interestRateAnnual: Number(d.rate.toFixed(2)),
        interestRateRaw: d.interestRateRaw,
        interestRatePeriod: d.interestRatePeriod,
        payoffOrder: d.payoffOrder || activeDebts.length + 1,
        payoffMonthIndex: d.payoffMonthIndex || month,
        payoffMonthLabel: d.payoffMonthLabel || addMonthsLabel(input.startMonth, month),
        totalInterestPaid: Math.round(d.interestPaid),
        monthsLate: d.dueIndex === null ? 0 : Math.max(0, (d.payoffMonthIndex || month) - d.dueIndex),
      }))
      .sort((a, b) => a.payoffOrder - b.payoffOrder || a.payoffMonthIndex - b.payoffMonthIndex),
    schedule,
  };
}
