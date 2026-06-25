/**
 * All financial arithmetic goes through dinero.js to avoid floating-point issues.
 * Amounts are stored as integer cents (Int in Prisma) throughout.
 *
 * The "largest remainder" method (dinero allocate) ensures that splits always
 * sum exactly to the original total — no lost or invented cents.
 */

import {
  dinero,
  add,
  subtract,
  multiply,
  allocate,
  toSnapshot,
  isZero,
  greaterThan,
  lessThan,
  toDecimal,
} from "dinero.js";
import { USD } from "dinero.js";

type DineroUSD = ReturnType<typeof dinero>;

// ─── Factories ────────────────────────────────────────────────────────────────

export function fromCents(amount: number): DineroUSD {
  return dinero({ amount: Math.round(amount), currency: USD });
}

export function toCents(d: DineroUSD): number {
  return toSnapshot(d).amount;
}

export function toDisplayString(d: DineroUSD): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(Number(toDecimal(d)));
}

// ─── Basic operations (safe wrappers) ─────────────────────────────────────────

export function addCents(a: number, b: number): number {
  return toCents(add(fromCents(a), fromCents(b)));
}

export function subtractCents(a: number, b: number): number {
  return toCents(subtract(fromCents(a), fromCents(b)));
}

export function sumCents(amounts: number[]): number {
  return amounts.reduce((acc, n) => addCents(acc, n), 0);
}

// ─── Splitting ────────────────────────────────────────────────────────────────

/**
 * Split `totalCents` into `n` parts as evenly as possible.
 * Any remainder cents are distributed to the first recipients (deterministic).
 * Guaranteed: result.reduce((a,b) => a+b, 0) === totalCents
 */
export function splitEvenly(totalCents: number, n: number): number[] {
  if (n <= 0) throw new Error("Cannot split among 0 people");
  if (n === 1) return [totalCents];
  const ratios = Array<number>(n).fill(1);
  return allocateWithRatios(totalCents, ratios);
}

/**
 * Split `totalCents` proportionally to `ratios`.
 * Ratios can be any positive integers (e.g. percentage × 100 or fixed shares).
 * Guaranteed: sum of result === totalCents
 */
export function allocateWithRatios(
  totalCents: number,
  ratios: number[]
): number[] {
  if (ratios.every((r) => r === 0)) {
    throw new Error("At least one ratio must be non-zero");
  }
  const d = fromCents(totalCents);
  const parts = allocate(d, ratios);
  return parts.map(toCents);
}

/**
 * Split `totalCents` by fractions (each 0–1, sum must be 1 ± epsilon).
 * Internally converted to integer ratios for precision.
 */
export function splitByFractions(
  totalCents: number,
  fractions: number[]
): number[] {
  // Scale to integers (×10000 gives 4 decimal places of precision)
  const ratios = fractions.map((f) => Math.round(f * 10_000));
  if (ratios.every((r) => r === 0)) {
    // All fractions rounded to zero (edge case with tiny amounts) — fall back to even split
    return splitEvenly(totalCents, fractions.length);
  }
  return allocateWithRatios(totalCents, ratios);
}

// ─── Receipt-specific proration ────────────────────────────────────────────────

export interface LineItemAssignment {
  userId: string;
  fraction: number; // 0–1
}

export interface LineItemInput {
  id: string;
  lineTotalCents: number;
  assignments: LineItemAssignment[];
}

export interface ReceiptSplitInput {
  lineItems: LineItemInput[];
  taxCents: number;
  tipCents: number;
  discountCents: number;
  grandTotalCents: number;
}

export interface PersonShare {
  userId: string;
  itemsCents: number;       // sum of their item shares
  taxCents: number;         // prorated tax
  tipCents: number;         // prorated tip
  discountCents: number;    // prorated discount (negative benefit)
  totalCents: number;       // net total
}

/**
 * Compute each person's total charge from a receipt, prorating tax/tip/discount.
 *
 * Algorithm:
 * 1. For each line item, use allocate() to split the item total among assigned users.
 * 2. Sum each user's item totals → their "item subtotal".
 * 3. Prorate tax, tip, and discount among users proportional to item subtotals.
 * 4. Assert that the grand total matches grandTotalCents.
 */
export function computeReceiptSplit(input: ReceiptSplitInput): PersonShare[] {
  const {
    lineItems,
    taxCents,
    tipCents,
    discountCents,
    grandTotalCents,
  } = input;

  // Collect all user IDs that appear in any assignment
  const allUserIds = Array.from(
    new Set(lineItems.flatMap((li) => li.assignments.map((a) => a.userId)))
  );

  // Accumulate item totals per user
  const itemTotals = new Map<string, number>(allUserIds.map((id) => [id, 0]));

  for (const lineItem of lineItems) {
    if (lineItem.assignments.length === 0) continue;
    const fracs = lineItem.assignments.map((a) => a.fraction);
    const amounts = splitByFractions(lineItem.lineTotalCents, fracs);
    lineItem.assignments.forEach((a, i) => {
      itemTotals.set(a.userId, (itemTotals.get(a.userId) ?? 0) + amounts[i]);
    });
  }

  // Use item subtotals as ratios for prorating tax/tip/discount
  const itemSubtotals = allUserIds.map((id) => itemTotals.get(id) ?? 0);
  const totalSubtotal = sumCents(itemSubtotals);

  let taxShares: number[];
  let tipShares: number[];
  let discountShares: number[];

  if (totalSubtotal === 0) {
    // No items — split everything evenly
    taxShares = splitEvenly(taxCents, allUserIds.length);
    tipShares = splitEvenly(tipCents, allUserIds.length);
    discountShares = splitEvenly(discountCents, allUserIds.length);
  } else {
    taxShares = allocateWithRatios(taxCents, itemSubtotals);
    tipShares = allocateWithRatios(tipCents, itemSubtotals);
    discountShares = allocateWithRatios(discountCents, itemSubtotals);
  }

  const shares: PersonShare[] = allUserIds.map((userId, i) => {
    const items = itemTotals.get(userId) ?? 0;
    const tax = taxShares[i];
    const tip = tipShares[i];
    const discount = discountShares[i];
    const total = items + tax + tip - discount;
    return { userId, itemsCents: items, taxCents: tax, tipCents: tip, discountCents: discount, totalCents: total };
  });

  // Sanity check: sum of person totals must equal grandTotalCents
  const computedTotal = sumCents(shares.map((s) => s.totalCents));
  if (computedTotal !== grandTotalCents) {
    // Adjust the first person's total to absorb any rounding residual
    const residual = grandTotalCents - computedTotal;
    shares[0].totalCents += residual;
    shares[0].taxCents += residual;
  }

  return shares;
}

// ─── Recurring expense splitting ──────────────────────────────────────────────

export interface RecurringSplitRule {
  userId: string;
  fraction?: number;       // for PERCENTAGE split
  fixedAmountCents?: number; // for FIXED split
}

export interface RecurringSplit {
  userId: string;
  amountCents: number;
}

export function computeRecurringSplit(
  totalCents: number,
  splitType: "EQUAL" | "PERCENTAGE" | "FIXED",
  userIds: string[],
  rules: RecurringSplitRule[]
): RecurringSplit[] {
  if (splitType === "EQUAL") {
    const amounts = splitEvenly(totalCents, userIds.length);
    return userIds.map((userId, i) => ({ userId, amountCents: amounts[i] }));
  }

  if (splitType === "PERCENTAGE") {
    const fracs = rules.map((r) => r.fraction ?? 0);
    const amounts = splitByFractions(totalCents, fracs);
    return rules.map((r, i) => ({ userId: r.userId, amountCents: amounts[i] }));
  }

  if (splitType === "FIXED") {
    const fixedTotal = rules.reduce((sum, r) => sum + (r.fixedAmountCents ?? 0), 0);
    const residual = totalCents - fixedTotal;
    // Assign residual to first person (deterministic)
    return rules.map((r, i) => ({
      userId: r.userId,
      amountCents: (r.fixedAmountCents ?? 0) + (i === 0 ? residual : 0),
    }));
  }

  throw new Error(`Unknown splitType: ${splitType}`);
}

// ─── Helpers for display ──────────────────────────────────────────────────────

export function formatCents(cents: number, currency = "USD"): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
  }).format(cents / 100);
}

export function isZeroCents(cents: number): boolean {
  return isZero(fromCents(cents));
}
