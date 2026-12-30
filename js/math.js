/**
 * SplitMate Financial Math Engine
 *
 * All calculations use integer santim (1 ETB = 100 santim) internally
 * to guarantee zero floating-point rounding drift.
 */

export const CURRENCY_CODE = 'ETB';
export const CURRENCY_LABEL = 'Birr';

/**
 * Convert a decimal Birr amount (number or string) to integer santim.
 * Returns null if invalid or non-finite.
 */
export function toSantim(value) {
  if (typeof value === 'string') {
    const cleaned = value.trim().replaceAll(',', '');
    if (cleaned === '') return null;
    const num = Number(cleaned);
    if (!Number.isFinite(num)) return null;
    return Math.round(num * 100);
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.round(value * 100);
  }
  return null;
}

/**
 * Convert integer santim back to decimal Birr number (2 decimals).
 */
export function fromSantim(santim) {
  return Number((santim / 100).toFixed(2));
}

/**
 * Format Birr amount cleanly with thousand separators and 2 decimals.
 * @param {number} amountDecimal - Amount in Birr (e.g. 500 or -100.5)
 * @param {{ showSign?: boolean, unit?: 'ETB' | 'Birr' | 'none', decimals?: number }} [opts]
 */
export function formatMoney(amountDecimal, opts = {}) {
  const { showSign = false, unit = 'ETB', decimals = 2 } = opts;
  const safe = Number.isFinite(amountDecimal) ? amountDecimal : 0;
  const normalized = Math.abs(safe) < 0.005 ? 0 : safe;
  const absFormatted = Math.abs(normalized).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  let sign = '';
  if (normalized < 0) sign = '−';
  else if (showSign && normalized > 0) sign = '+';

  if (unit === 'none') return `${sign}${absFormatted}`;
  return `${sign}${absFormatted} ${unit}`;
}

/**
 * Compute an equal split across selected member IDs in integer santim.
 * Remainder santims are distributed +1 each in order so shares ALWAYS sum exactly to amountSantim.
 *
 * @param {number} amountDecimal - Total expense amount in Birr (> 0)
 * @param {string[]} memberIds - Unique selected member IDs
 * @returns {Record<string, number>} Map of memberId -> share in Birr (2 decimal places)
 */
export function calculateEqualShares(amountDecimal, memberIds) {
  const totalSantim = toSantim(amountDecimal);
  if (totalSantim === null || totalSantim <= 0) {
    throw new Error('Expense amount must be greater than zero.');
  }
  const uniqueIds = [...new Set(memberIds.filter(Boolean))];
  if (uniqueIds.length === 0) {
    throw new Error('Select at least one group member to split with.');
  }

  const base = Math.floor(totalSantim / uniqueIds.length);
  const remainder = totalSantim - base * uniqueIds.length;

  /** @type {Record<string, number>} */
  const shares = {};
  uniqueIds.forEach((id, idx) => {
    const shareSantim = base + (idx < remainder ? 1 : 0);
    shares[id] = fromSantim(shareSantim);
  });
  return shares;
}

/**
 * Validate custom shares map against an expected total amount.
 * Returns normalized 2-decimal shares map if valid.
 *
 * @param {number} amountDecimal
 * @param {Record<string, number | string>} rawShares
 * @returns {{ valid: boolean, shares: Record<string, number>, allocated: number, difference: number, error: string | null }}
 */
export function validateCustomShares(amountDecimal, rawShares) {
  const totalSantim = toSantim(amountDecimal);
  if (totalSantim === null || totalSantim <= 0) {
    return { valid: false, shares: {}, allocated: 0, difference: 0, error: 'Expense amount must be greater than zero.' };
  }

  let allocatedSantim = 0;
  /** @type {Record<string, number>} */
  const shares = {};

  for (const [memberId, rawVal] of Object.entries(rawShares || {})) {
    const s = toSantim(rawVal === '' || rawVal === null || rawVal === undefined ? 0 : rawVal);
    if (s === null || s < 0) {
      return {
        valid: false,
        shares: {},
        allocated: fromSantim(allocatedSantim),
        difference: fromSantim(totalSantim - allocatedSantim),
        error: 'Custom shares must be valid non-negative numbers.',
      };
    }
    if (s > 0) {
      shares[memberId] = fromSantim(s);
    }
    allocatedSantim += s;
  }

  const diffSantim = totalSantim - allocatedSantim;
  if (Object.keys(shares).length === 0) {
    return {
      valid: false,
      shares,
      allocated: 0,
      difference: fromSantim(totalSantim),
      error: 'Assign a share greater than zero to at least one member.',
    };
  }

  if (diffSantim !== 0) {
    const label = diffSantim > 0
      ? `${formatMoney(fromSantim(diffSantim), { unit: 'ETB' })} remaining to allocate`
      : `${formatMoney(fromSantim(Math.abs(diffSantim)), { unit: 'ETB' })} over the total amount`;
    return {
      valid: false,
      shares,
      allocated: fromSantim(allocatedSantim),
      difference: fromSantim(diffSantim),
      error: `Custom shares must match the expense total (${label}).`,
    };
  }

  return {
    valid: true,
    shares,
    allocated: fromSantim(allocatedSantim),
    difference: 0,
    error: null,
  };
}

/**
 * Resolve normalized shares map for an expense object.
 */
export function resolveExpenseShares(expense) {
  if (!expense) return {};
  if (expense.splitType === 'equal') {
    const ids = Array.isArray(expense.participants) && expense.participants.length > 0
      ? expense.participants
      : Object.keys(expense.shares || {});
    if (ids.length === 0) return {};
    return calculateEqualShares(expense.amount, ids);
  }
  /** @type {Record<string, number>} */
  const normalized = {};
  for (const [id, val] of Object.entries(expense.shares || {})) {
    const s = toSantim(val);
    if (s !== null && s > 0) normalized[id] = fromSantim(s);
  }
  return normalized;
}

/**
 * Calculate comprehensive member balances and summary metrics for a single group.
 *
 * Balance identity:
 *   balance = (totalPaid - totalShare) + repaymentsSent - repaymentsReceived
 *
 * Check with the SplitMate proposal example:
 *   Nahum pays 900, share 400 -> +500
 *   Friend A pays 300, share 400 -> -100
 *   Friend B pays 0, share 400 -> -400
 *   When Friend B repays Nahum 400:
 *     Friend B: (0 - 400) + 400 = 0
 *     Nahum: (900 - 400) - 400 = +100
 *   Sum of all balances in a group is always 0.00!
 */
export function calculateGroupBalances(memberIds, expenses = [], repayments = []) {
  /** @type {Record<string, { paidSantim: number, shareSantim: number, sentSantim: number, receivedSantim: number }>} */
  const ledger = {};

  const ensureMember = (id) => {
    if (!ledger[id]) {
      ledger[id] = { paidSantim: 0, shareSantim: 0, sentSantim: 0, receivedSantim: 0 };
    }
  };

  for (const id of memberIds) ensureMember(id);

  let totalExpensesSantim = 0;
  let totalRepaymentsSantim = 0;
  /** @type {Record<string, number>} */
  const categoryTotalsSantim = {};

  for (const exp of expenses) {
    const amountSantim = toSantim(exp.amount) ?? 0;
    if (amountSantim <= 0) continue;
    totalExpensesSantim += amountSantim;

    const cat = exp.category || 'other';
    categoryTotalsSantim[cat] = (categoryTotalsSantim[cat] || 0) + amountSantim;

    ensureMember(exp.payerId);
    ledger[exp.payerId].paidSantim += amountSantim;

    const shares = resolveExpenseShares(exp);
    for (const [uid, shareAmount] of Object.entries(shares)) {
      ensureMember(uid);
      ledger[uid].shareSantim += toSantim(shareAmount) ?? 0;
    }
  }

  for (const rep of repayments) {
    const amountSantim = toSantim(rep.amount) ?? 0;
    if (amountSantim <= 0 || rep.fromUserId === rep.toUserId) continue;
    totalRepaymentsSantim += amountSantim;

    ensureMember(rep.fromUserId);
    ensureMember(rep.toUserId);
    ledger[rep.fromUserId].sentSantim += amountSantim;
    ledger[rep.toUserId].receivedSantim += amountSantim;
  }

  /** @type {Record<string, { paid: number, share: number, repaidSent: number, repaidReceived: number, balance: number, balanceSantim: number }>} */
  const members = {};
  let totalOutstandingSantim = 0;

  for (const [uid, entry] of Object.entries(ledger)) {
    const balanceSantim = (entry.paidSantim - entry.shareSantim) + entry.sentSantim - entry.receivedSantim;
    if (balanceSantim > 0) totalOutstandingSantim += balanceSantim;
    members[uid] = {
      paid: fromSantim(entry.paidSantim),
      share: fromSantim(entry.shareSantim),
      repaidSent: fromSantim(entry.sentSantim),
      repaidReceived: fromSantim(entry.receivedSantim),
      balance: fromSantim(balanceSantim),
      balanceSantim,
    };
  }

  /** @type {Record<string, number>} */
  const categoryTotals = {};
  for (const [cat, santim] of Object.entries(categoryTotalsSantim)) {
    categoryTotals[cat] = fromSantim(santim);
  }

  const settlements = simplifyDebts(members);
  const isSettled = totalOutstandingSantim === 0;

  return {
    totalExpenses: fromSantim(totalExpensesSantim),
    totalRepayments: fromSantim(totalRepaymentsSantim),
    totalOutstanding: fromSantim(totalOutstandingSantim),
    isSettled,
    members,
    categoryTotals,
    settlements,
  };
}

/**
 * Compute minimal settlement transfers ("who owes whom") using greedy debtor/creditor matching.
 *
 * @param {Record<string, { balanceSantim: number }>} memberBalances
 * @returns {Array<{ fromUserId: string, toUserId: string, amount: number, amountSantim: number }>}
 */
export function simplifyDebts(memberBalances) {
  const debtors = [];
  const creditors = [];

  for (const [userId, info] of Object.entries(memberBalances)) {
    const bal = info.balanceSantim;
    if (bal < 0) debtors.push({ userId, remaining: Math.abs(bal) });
    else if (bal > 0) creditors.push({ userId, remaining: bal });
  }

  // Largest amounts first for minimal transfer count
  debtors.sort((a, b) => b.remaining - a.remaining || a.userId.localeCompare(b.userId));
  creditors.sort((a, b) => b.remaining - a.remaining || a.userId.localeCompare(b.userId));

  const transfers = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i];
    const creditor = creditors[j];
    const amountSantim = Math.min(debtor.remaining, creditor.remaining);

    if (amountSantim > 0) {
      transfers.push({
        fromUserId: debtor.userId,
        toUserId: creditor.userId,
        amount: fromSantim(amountSantim),
        amountSantim,
      });
    }

    debtor.remaining -= amountSantim;
    creditor.remaining -= amountSantim;

    if (debtor.remaining === 0) i += 1;
    if (creditor.remaining === 0) j += 1;
  }

  return transfers;
}

/**
 * Compute a single user's personal balance impact on an expense.
 * Positive = user lent money (paid more than share).
 * Negative = user owes money (paid less than share).
 * Zero = settled or not involved.
 */
export function getUserExpenseImpact(expense, userId) {
  if (!expense || !userId) return { paid: 0, share: 0, net: 0, involved: false };
  const amountSantim = toSantim(expense.amount) ?? 0;
  const shares = resolveExpenseShares(expense);
  const shareSantim = shares[userId] ? (toSantim(shares[userId]) ?? 0) : 0;
  const paidSantim = expense.payerId === userId ? amountSantim : 0;
  const netSantim = paidSantim - shareSantim;
  return {
    paid: fromSantim(paidSantim),
    share: fromSantim(shareSantim),
    net: fromSantim(netSantim),
    involved: paidSantim > 0 || shareSantim > 0,
  };
}

/**
 * Compute overall dashboard summary across all groups a user belongs to.
 */
export function calculateUserOverview(userId, groups, allExpenses, allRepayments) {
  const userGroups = groups.filter((g) => Array.isArray(g.memberIds) && g.memberIds.includes(userId));
  let netSantim = 0;
  let owedToYouSantim = 0;
  let youOweSantim = 0;
  let totalGroupSpendingSantim = 0;
  let pendingSettlementsCount = 0;
  /** @type {Record<string, number>} */
  const categoryTotalsSantim = {};

  const groupSummaries = userGroups.map((group) => {
    const gExpenses = allExpenses.filter((e) => e.groupId === group.id);
    const gRepayments = allRepayments.filter((r) => r.groupId === group.id);
    const calc = calculateGroupBalances(group.memberIds, gExpenses, gRepayments);
    const userEntry = calc.members[userId] || { paid: 0, share: 0, repaidSent: 0, repaidReceived: 0, balance: 0, balanceSantim: 0 };

    netSantim += userEntry.balanceSantim;
    if (userEntry.balanceSantim > 0) owedToYouSantim += userEntry.balanceSantim;
    if (userEntry.balanceSantim < 0) youOweSantim += Math.abs(userEntry.balanceSantim);

    totalGroupSpendingSantim += toSantim(calc.totalExpenses) ?? 0;
    pendingSettlementsCount += calc.settlements.length;

    for (const [cat, val] of Object.entries(calc.categoryTotals)) {
      categoryTotalsSantim[cat] = (categoryTotalsSantim[cat] || 0) + (toSantim(val) ?? 0);
    }

    return {
      group,
      expenseCount: gExpenses.length,
      repaymentCount: gRepayments.length,
      ...calc,
      userBalance: userEntry.balance,
      userBalanceSantim: userEntry.balanceSantim,
    };
  });

  /** @type {Record<string, number>} */
  const categoryTotals = {};
  for (const [cat, s] of Object.entries(categoryTotalsSantim)) {
    categoryTotals[cat] = fromSantim(s);
  }

  return {
    netBalance: fromSantim(netSantim),
    owedToYou: fromSantim(owedToYouSantim),
    youOwe: fromSantim(youOweSantim),
    totalGroupSpending: fromSantim(totalGroupSpendingSantim),
    groupCount: userGroups.length,
    pendingSettlementsCount,
    categoryTotals,
    groupSummaries,
  };
}
