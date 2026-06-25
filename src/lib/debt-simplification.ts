/**
 * Debt simplification: given a list of (payer, ower, amount) ledger entries,
 * compute the minimum set of transfers that settles all debts.
 *
 * Algorithm: net-balance greedy
 * 1. Compute net balance for each person (positive = owed money, negative = owes money).
 * 2. Sort by balance. Repeatedly match the largest creditor against the largest debtor.
 * 3. Each step is one transfer; repeat until all balances are 0.
 *
 * This is optimal for number of transactions (proof: each step settles at least
 * one party to zero, so at most n-1 transfers for n people).
 */

export interface Debt {
  from: string; // userId who owes
  to: string;   // userId who is owed
  amount: number; // cents > 0
}

export interface NetBalance {
  userId: string;
  balance: number; // positive = is owed, negative = owes
}

/**
 * Compute each person's net balance across all ledger entries in a group.
 * A positive balance means the person is owed that amount in total.
 * A negative balance means they owe that amount in total.
 */
export function computeNetBalances(
  debts: Debt[]
): Map<string, number> {
  const balances = new Map<string, number>();

  for (const debt of debts) {
    balances.set(debt.from, (balances.get(debt.from) ?? 0) - debt.amount);
    balances.set(debt.to, (balances.get(debt.to) ?? 0) + debt.amount);
  }

  return balances;
}

/**
 * Given net balances, compute the minimum set of transfers to settle all debts.
 */
export function simplifyDebts(balances: Map<string, number>): Debt[] {
  if (balances.size === 0) return [];

  // Work on a mutable copy
  const entries: [string, number][] = Array.from(balances.entries()).map(
    ([id, bal]) => [id, bal]
  );

  const transfers: Debt[] = [];
  const EPSILON = 1; // 1 cent — treat balances within 1 cent as settled

  while (true) {
    // Sort: most negative first, most positive last
    entries.sort((a, b) => a[1] - b[1]);

    let lo = 0;
    let hi = entries.length - 1;

    // Skip settled entries
    while (lo < hi && entries[lo][1] >= -EPSILON) lo++;
    while (lo < hi && entries[hi][1] <= EPSILON) hi--;

    if (lo >= hi) break;

    const [debtorId, debtorBalance] = entries[lo];
    const [creditorId, creditorBalance] = entries[hi];

    const amount = Math.min(-debtorBalance, creditorBalance);
    if (amount <= 0) break;

    transfers.push({
      from: debtorId,
      to: creditorId,
      amount,
    });

    entries[lo][1] += amount;
    entries[hi][1] -= amount;
  }

  return transfers;
}

/**
 * Full pipeline: given raw ledger shares, compute simplified debt transfers.
 * Each LedgerShare represents "userId owes amountCents to payerId".
 */
export interface LedgerShareInput {
  payerId: string;
  userId: string; // the person who owes the payer
  amountCents: number;
  settled: boolean;
}

export function computeSimplifiedDebts(shares: LedgerShareInput[]): Debt[] {
  const unsettled = shares.filter((s) => !s.settled && s.userId !== s.payerId);

  const rawDebts: Debt[] = unsettled.map((s) => ({
    from: s.userId,
    to: s.payerId,
    amount: s.amountCents,
  }));

  const balances = computeNetBalances(rawDebts);
  return simplifyDebts(balances);
}

/**
 * Given all LedgerShares for a group, return the net balance for each pair
 * (useful for showing "A owes B $X" on the UI before simplification).
 */
export function computePairwiseBalances(
  shares: LedgerShareInput[]
): Map<string, Map<string, number>> {
  const pairwise = new Map<string, Map<string, number>>();

  function getOrCreate(a: string, b: string): number {
    if (!pairwise.has(a)) pairwise.set(a, new Map());
    return pairwise.get(a)!.get(b) ?? 0;
  }

  for (const share of shares) {
    if (share.settled || share.userId === share.payerId) continue;

    // share.userId owes share.payerId
    const existing = getOrCreate(share.userId, share.payerId);
    pairwise.get(share.userId)!.set(share.payerId, existing + share.amountCents);
  }

  return pairwise;
}
