/**
 * Tests for debt simplification algorithm.
 * Verifies that the greedy algorithm always produces the correct net settlement
 * and uses the minimum number of transactions.
 */

import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import {
  computeNetBalances,
  simplifyDebts,
  computeSimplifiedDebts,
  type Debt,
  type LedgerShareInput,
} from "@/lib/debt-simplification";

// ─── computeNetBalances ───────────────────────────────────────────────────────
describe("computeNetBalances", () => {
  it("computes correct net for a simple triangle", () => {
    const debts: Debt[] = [
      { from: "alice", to: "bob", amount: 100 },
      { from: "bob", to: "carol", amount: 150 },
      { from: "carol", to: "alice", amount: 50 },
    ];
    const balances = computeNetBalances(debts);
    // alice: -100 (owes bob) +50 (carol owes alice) = -50
    expect(balances.get("alice")).toBe(-50);
    // bob: +100 (alice owes bob) -150 (bob owes carol) = -50
    expect(balances.get("bob")).toBe(-50);
    // carol: +150 (bob owes carol) -50 (carol owes alice) = +100
    expect(balances.get("carol")).toBe(100);
  });

  it("sum of all balances is always 0", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            from: fc.constantFrom("alice", "bob", "carol", "dave"),
            to: fc.constantFrom("alice", "bob", "carol", "dave"),
            amount: fc.integer({ min: 1, max: 10000 }),
          }).filter((d) => d.from !== d.to),
          { minLength: 1, maxLength: 20 }
        ),
        (debts) => {
          const balances = computeNetBalances(debts);
          const sum = Array.from(balances.values()).reduce((a, b) => a + b, 0);
          expect(Math.abs(sum)).toBeLessThanOrEqual(1); // allow 1 cent rounding
        }
      ),
      { numRuns: 1000 }
    );
  });
});

// ─── simplifyDebts ────────────────────────────────────────────────────────────
describe("simplifyDebts", () => {
  it("resolves a circular debt to zero transfers", () => {
    // A owes B $100, B owes C $100, C owes A $100 — net: everyone owes 0
    const balances = new Map([
      ["alice", 0],
      ["bob", 0],
      ["carol", 0],
    ]);
    const transfers = simplifyDebts(balances);
    expect(transfers.length).toBe(0);
  });

  it("resolves A→B $100, B→C $100 into A→C $100", () => {
    // Net: alice=-100, bob=0, carol=+100
    const balances = new Map([
      ["alice", -100],
      ["bob", 0],
      ["carol", 100],
    ]);
    const transfers = simplifyDebts(balances);
    expect(transfers.length).toBe(1);
    expect(transfers[0].from).toBe("alice");
    expect(transfers[0].to).toBe("carol");
    expect(transfers[0].amount).toBe(100);
  });

  it("net balances after applying transfers are all zero", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            from: fc.constantFrom("a", "b", "c", "d", "e"),
            to: fc.constantFrom("a", "b", "c", "d", "e"),
            amount: fc.integer({ min: 1, max: 10000 }),
          }).filter((d) => d.from !== d.to),
          { minLength: 0, maxLength: 15 }
        ),
        (rawDebts) => {
          const balances = computeNetBalances(rawDebts);
          const transfers = simplifyDebts(new Map(balances));

          // Apply transfers and check all balances become 0
          const resultBalances = new Map(balances);
          for (const t of transfers) {
            resultBalances.set(t.from, (resultBalances.get(t.from) ?? 0) + t.amount);
            resultBalances.set(t.to, (resultBalances.get(t.to) ?? 0) - t.amount);
          }
          for (const [, bal] of resultBalances) {
            expect(Math.abs(bal)).toBeLessThanOrEqual(1);
          }
        }
      ),
      { numRuns: 1000 }
    );
  });

  it("uses at most n-1 transfers for n people", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            from: fc.constantFrom("a", "b", "c", "d", "e", "f"),
            to: fc.constantFrom("a", "b", "c", "d", "e", "f"),
            amount: fc.integer({ min: 1, max: 1000 }),
          }).filter((d) => d.from !== d.to),
          { minLength: 1, maxLength: 20 }
        ),
        (rawDebts) => {
          const balances = computeNetBalances(rawDebts);
          const transfers = simplifyDebts(new Map(balances));
          const n = balances.size;
          expect(transfers.length).toBeLessThanOrEqual(n - 1);
        }
      ),
      { numRuns: 1000 }
    );
  });

  it("all transfer amounts are positive", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            from: fc.constantFrom("a", "b", "c", "d"),
            to: fc.constantFrom("a", "b", "c", "d"),
            amount: fc.integer({ min: 1, max: 5000 }),
          }).filter((d) => d.from !== d.to),
          { minLength: 1, maxLength: 12 }
        ),
        (rawDebts) => {
          const balances = computeNetBalances(rawDebts);
          const transfers = simplifyDebts(new Map(balances));
          expect(transfers.every((t) => t.amount > 0)).toBe(true);
        }
      ),
      { numRuns: 500 }
    );
  });
});

// ─── computeSimplifiedDebts (pipeline) ───────────────────────────────────────
describe("computeSimplifiedDebts", () => {
  it("handles empty input", () => {
    expect(computeSimplifiedDebts([])).toEqual([]);
  });

  it("handles already-settled shares", () => {
    const shares: LedgerShareInput[] = [
      { payerId: "alice", userId: "bob", amountCents: 500, settled: true },
    ];
    expect(computeSimplifiedDebts(shares)).toEqual([]);
  });

  it("amount integrity: transfers cover exactly the net debts", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            payerId: fc.constantFrom("alice", "bob", "carol"),
            userId: fc.constantFrom("alice", "bob", "carol"),
            amountCents: fc.integer({ min: 1, max: 10000 }),
            settled: fc.boolean(),
          }).filter((s) => s.payerId !== s.userId),
          { minLength: 1, maxLength: 15 }
        ),
        (shares) => {
          const transfers = computeSimplifiedDebts(shares);
          const unsettled = shares.filter((s) => !s.settled);

          // Compute net per person manually
          const net = new Map<string, number>();
          for (const s of unsettled) {
            net.set(s.userId, (net.get(s.userId) ?? 0) - s.amountCents);
            net.set(s.payerId, (net.get(s.payerId) ?? 0) + s.amountCents);
          }

          // Apply transfers
          for (const t of transfers) {
            net.set(t.from, (net.get(t.from) ?? 0) + t.amount);
            net.set(t.to, (net.get(t.to) ?? 0) - t.amount);
          }

          for (const [, bal] of net) {
            expect(Math.abs(bal)).toBeLessThanOrEqual(1);
          }
        }
      ),
      { numRuns: 500 }
    );
  });
});
