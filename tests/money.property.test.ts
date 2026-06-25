/**
 * Property-based tests for the financial math in money.ts.
 *
 * Release gate: these must pass before shipping. They verify that:
 * 1. splitEvenly always sums to the input total (no lost/invented cents)
 * 2. allocateWithRatios always sums to the input total
 * 3. splitByFractions always sums to the input total
 * 4. computeReceiptSplit always sums to grandTotalCents
 * 5. computeRecurringSplit always sums to the input amount
 *
 * Uses fast-check for randomized inputs across wide domains.
 */

import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import {
  splitEvenly,
  allocateWithRatios,
  splitByFractions,
  computeReceiptSplit,
  computeRecurringSplit,
  sumCents,
} from "@/lib/money";

// ─── Helper: sum of array must equal total ────────────────────────────────────
function sumEquals(arr: number[], total: number): boolean {
  return arr.reduce((a, b) => a + b, 0) === total;
}

// ─── splitEvenly ──────────────────────────────────────────────────────────────
describe("splitEvenly", () => {
  it("always sums to the original total", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000_00 }), // up to $1M in cents
        fc.integer({ min: 1, max: 20 }),             // 1–20 people
        (total, n) => {
          const parts = splitEvenly(total, n);
          expect(parts.length).toBe(n);
          expect(sumEquals(parts, total)).toBe(true);
        }
      ),
      { numRuns: 2000 }
    );
  });

  it("all parts are non-negative", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100_000_00 }),
        fc.integer({ min: 1, max: 15 }),
        (total, n) => {
          const parts = splitEvenly(total, n);
          expect(parts.every((p) => p >= 0)).toBe(true);
        }
      ),
      { numRuns: 1000 }
    );
  });

  it("handles zero total", () => {
    for (const n of [1, 2, 5, 10]) {
      const parts = splitEvenly(0, n);
      expect(parts.every((p) => p === 0)).toBe(true);
      expect(sumEquals(parts, 0)).toBe(true);
    }
  });

  it("handles 1 person", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100_000_00 }), (total) => {
        const [part] = splitEvenly(total, 1);
        expect(part).toBe(total);
      })
    );
  });

  it("parts differ by at most 1 cent", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_00 }),
        fc.integer({ min: 2, max: 20 }),
        (total, n) => {
          const parts = splitEvenly(total, n);
          const min = Math.min(...parts);
          const max = Math.max(...parts);
          expect(max - min).toBeLessThanOrEqual(1);
        }
      ),
      { numRuns: 500 }
    );
  });
});

// ─── allocateWithRatios ───────────────────────────────────────────────────────
describe("allocateWithRatios", () => {
  it("always sums to the original total", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000_00 }),
        fc.array(fc.integer({ min: 0, max: 1000 }), { minLength: 1, maxLength: 20 }).filter((ratios) =>
          ratios.some((r) => r > 0)
        ),
        (total, ratios) => {
          const parts = allocateWithRatios(total, ratios);
          expect(parts.length).toBe(ratios.length);
          expect(sumEquals(parts, total)).toBe(true);
        }
      ),
      { numRuns: 2000 }
    );
  });

  it("all parts are non-negative", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100_000_00 }),
        fc.array(fc.integer({ min: 0, max: 100 }), { minLength: 1, maxLength: 10 }).filter((r) =>
          r.some((v) => v > 0)
        ),
        (total, ratios) => {
          const parts = allocateWithRatios(total, ratios);
          expect(parts.every((p) => p >= 0)).toBe(true);
        }
      ),
      { numRuns: 500 }
    );
  });
});

// ─── splitByFractions ─────────────────────────────────────────────────────────
describe("splitByFractions", () => {
  const fractionArray = (n: number) =>
    fc.array(fc.float({ min: Math.fround(0.01), max: Math.fround(1), noNaN: true }), { minLength: n, maxLength: n })
      .map((arr) => {
        const sum = arr.reduce((a, b) => a + b, 0);
        return arr.map((v) => v / sum); // normalize to sum=1
      });

  it("always sums to the original total for 2 people", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000_00 }),
        fractionArray(2),
        (total, fracs) => {
          const parts = splitByFractions(total, fracs);
          expect(sumEquals(parts, total)).toBe(true);
        }
      ),
      { numRuns: 2000 }
    );
  });

  it("always sums to the original total for 3–10 people", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000_00 }),
        fc.integer({ min: 3, max: 10 }).chain((n) => fractionArray(n)),
        (total, fracs) => {
          const parts = splitByFractions(total, fracs);
          expect(sumEquals(parts, total)).toBe(true);
        }
      ),
      { numRuns: 2000 }
    );
  });
});

// ─── computeReceiptSplit ──────────────────────────────────────────────────────
describe("computeReceiptSplit", () => {
  const memberIds = ["alice", "bob", "carol", "dave"];

  function makeReceipt(
    itemCount: number,
    assignee: string[],
    taxCents: number,
    tipCents: number,
    discountCents: number
  ) {
    const lineItems = Array.from({ length: itemCount }, (_, i) => {
      const lineTotalCents = Math.floor(Math.random() * 2000) + 100;
      const n = assignee.length;
      const frac = 1 / n;
      return {
        id: `item-${i}`,
        lineTotalCents,
        assignments: assignee.map((userId) => ({ userId, fraction: frac })),
      };
    });

    const subtotal = lineItems.reduce((sum, li) => sum + li.lineTotalCents, 0);
    const grandTotalCents = subtotal + taxCents + tipCents - discountCents;

    return {
      lineItems,
      taxCents,
      tipCents,
      discountCents,
      grandTotalCents,
    };
  }

  it("person totals always sum to grandTotalCents (equal splits)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 20 }),   // item count
        fc.integer({ min: 0, max: 1000 }), // tax
        fc.integer({ min: 0, max: 500 }),  // tip
        fc.integer({ min: 0, max: 200 }),  // discount
        (itemCount, tax, tip, discount) => {
          const assignees = memberIds.slice(0, 2 + (itemCount % 3));
          const receipt = makeReceipt(itemCount, assignees, tax, tip, discount);
          const shares = computeReceiptSplit(receipt);
          const total = shares.reduce((sum, s) => sum + s.totalCents, 0);
          expect(total).toBe(receipt.grandTotalCents);
        }
      ),
      { numRuns: 500 }
    );
  });

  it("person totals sum to grandTotal for randomized fractions", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 15 }),
        fc.integer({ min: 0, max: 2000 }),
        fc.integer({ min: 0, max: 1000 }),
        fc.integer({ min: 0, max: 500 }),
        (itemCount, tax, tip, discount) => {
          const n = 2 + (itemCount % 4);
          const assignees = memberIds.slice(0, n);

          const lineItems = Array.from({ length: itemCount }, (_, i) => {
            const lineTotalCents = 50 + (i + 1) * 137; // deterministic but varied
            // Random-ish fractions that sum to 1
            const fracs = Array(n).fill(0).map((_, j) => (j + 1));
            const fracSum = fracs.reduce((a, b) => a + b, 0);
            return {
              id: `item-${i}`,
              lineTotalCents,
              assignments: assignees.map((userId, j) => ({
                userId,
                fraction: fracs[j] / fracSum,
              })),
            };
          });

          const subtotal = lineItems.reduce((s, li) => s + li.lineTotalCents, 0);
          const grandTotalCents = Math.max(0, subtotal + tax + tip - discount);

          const shares = computeReceiptSplit({ lineItems, taxCents: tax, tipCents: tip, discountCents: discount, grandTotalCents });
          const total = shares.reduce((sum, s) => sum + s.totalCents, 0);
          expect(total).toBe(grandTotalCents);
        }
      ),
      { numRuns: 500 }
    );
  });
});

// ─── computeRecurringSplit ────────────────────────────────────────────────────
describe("computeRecurringSplit", () => {
  const userIds = ["alice", "bob", "carol"];

  it("equal split always sums to total", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000_00 }),
        fc.integer({ min: 1, max: 10 }),
        (total, n) => {
          const ids = userIds.slice(0, Math.min(n, userIds.length));
          const parts = computeRecurringSplit(total, "EQUAL", ids, []);
          const sum = parts.reduce((s, p) => s + p.amountCents, 0);
          expect(sum).toBe(total);
        }
      ),
      { numRuns: 2000 }
    );
  });

  it("percentage split always sums to total", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000_00 }),
        fc.tuple(
          fc.float({ min: Math.fround(0.01), max: Math.fround(0.99), noNaN: true }),
        ).map(([f]) => [f, 1 - f]),
        (total, fracs) => {
          const rules = userIds.slice(0, 2).map((userId, i) => ({ userId, fraction: fracs[i] }));
          const parts = computeRecurringSplit(total, "PERCENTAGE", userIds.slice(0, 2), rules);
          const sum = parts.reduce((s, p) => s + p.amountCents, 0);
          expect(sum).toBe(total);
        }
      ),
      { numRuns: 2000 }
    );
  });

  it("fixed split sums to total (residual on first person)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 10, max: 1_000_00 }),
        (total) => {
          const fixed1 = Math.floor(total / 3);
          const fixed2 = Math.floor(total / 3);
          // Residual: total - fixed1 - fixed2 goes to person 0
          const rules = [
            { userId: "alice", fixedAmountCents: fixed1 },
            { userId: "bob", fixedAmountCents: fixed2 },
          ];
          const parts = computeRecurringSplit(total, "FIXED", ["alice", "bob"], rules);
          const sum = parts.reduce((s, p) => s + p.amountCents, 0);
          expect(sum).toBe(total);
        }
      ),
      { numRuns: 1000 }
    );
  });
});

// ─── sumCents sanity ─────────────────────────────────────────────────────────
describe("sumCents", () => {
  it("matches plain reduce for integers", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: -10_000_00, max: 10_000_00 }), { maxLength: 100 }),
        (amounts) => {
          expect(sumCents(amounts)).toBe(amounts.reduce((a, b) => a + b, 0));
        }
      ),
      { numRuns: 1000 }
    );
  });
});
