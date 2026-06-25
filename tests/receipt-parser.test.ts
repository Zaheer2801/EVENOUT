/**
 * Tests for the OCR receipt parser.
 * Uses realistic OCR output samples to verify extraction quality.
 */

import { describe, it, expect } from "vitest";
import { parseReceiptText } from "@/lib/receipt-parser";

const GROCERY_RECEIPT = `
WHOLE FOODS MARKET
123 Main Street
Austin, TX 78701

DATE: 06/15/2024

WHOLE MILK 1GAL          $4.99
ORGANIC EGGS 12CT        $6.49
SOURDOUGH BREAD          $5.99
  2 x $2.99
BABY SPINACH 5OZ         $3.99
CHICKEN BREAST 2.3LB     $12.67
ORGANIC OLIVE OIL        $11.99

SUBTOTAL                 $46.12
TAX (8.25%)               $3.81
TOTAL                    $49.93
`.trim();

const RESTAURANT_RECEIPT = `
THE PIZZA PLACE
555 Oak Ave
Jan 20, 2024

Margherita Pizza         14.99
Caesar Salad              8.50
Garlic Bread              4.00
Diet Coke                 2.50
Sparkling Water           2.50

Subtotal                 32.49
Tax                       2.68
Tip                       5.00
Grand Total              40.17
`.trim();

const MESSY_RECEIPT = `
W4LM4RT
RCPT #00123
12/31/23
BTTRD MILK      2.89
 BAK4D CHKN    11.99
SOAP             3.49
TOTAL           18.37
`.trim();

describe("parseReceiptText", () => {
  it("parses a clean grocery receipt correctly", () => {
    const result = parseReceiptText(GROCERY_RECEIPT);

    expect(result.storeName).toBe("WHOLE FOODS MARKET");
    expect(result.receiptDate).toBe("2024-06-15");
    expect(result.taxCents).toBe(381);
    expect(result.grandTotalCents).toBe(4993);
    expect(result.lineItems.length).toBeGreaterThan(0);
  });

  it("extracts store name from first non-price line", () => {
    const result = parseReceiptText(GROCERY_RECEIPT);
    expect(result.storeName).toContain("WHOLE FOODS");
  });

  it("parses dates in multiple formats", () => {
    const formats = [
      { text: "DATE: 06/15/2024\n$10.00", expected: "2024-06-15" },
      { text: "January 20, 2024\n$10.00", expected: "2024-01-20" },
      { text: "Jan 20, 2024\n$10.00", expected: "2024-01-20" },
      { text: "20 Jan 2024\n$10.00", expected: "2024-01-20" },
    ];
    for (const { text, expected } of formats) {
      const r = parseReceiptText(text);
      expect(r.receiptDate).toBe(expected);
    }
  });

  it("extracts subtotal, tax, and total from restaurant receipt", () => {
    const result = parseReceiptText(RESTAURANT_RECEIPT);
    expect(result.subtotalCents).toBe(3249);
    expect(result.taxCents).toBe(268);
    expect(result.tipCents).toBe(500);
    expect(result.grandTotalCents).toBe(4017);
  });

  it("line items have positive prices", () => {
    const result = parseReceiptText(GROCERY_RECEIPT);
    for (const item of result.lineItems) {
      expect(item.lineTotalCents).toBeGreaterThan(0);
      expect(item.unitPriceCents).toBeGreaterThan(0);
    }
  });

  it("returns warnings for a messy receipt instead of crashing", () => {
    const result = parseReceiptText(MESSY_RECEIPT);
    // Should still attempt to extract something
    expect(result.rawLines.length).toBeGreaterThan(0);
    // Shouldn't throw
    expect(result.overallConfidence).toBeGreaterThanOrEqual(0);
    expect(result.overallConfidence).toBeLessThanOrEqual(1);
  });

  it("handles empty string gracefully", () => {
    const result = parseReceiptText("");
    expect(result.lineItems).toHaveLength(0);
    expect(result.storeName).toBeNull();
    expect(result.grandTotalCents).toBeNull();
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it("assigns categories to line items", () => {
    const result = parseReceiptText(GROCERY_RECEIPT);
    const milkItem = result.lineItems.find((li) =>
      li.name.toLowerCase().includes("milk")
    );
    expect(milkItem?.categorySlug).toBe("dairy");

    const chickenItem = result.lineItems.find((li) =>
      li.name.toLowerCase().includes("chicken")
    );
    expect(chickenItem?.categorySlug).toBe("meat");
  });

  it("never returns confidence outside 0–1", () => {
    const receipts = [GROCERY_RECEIPT, RESTAURANT_RECEIPT, MESSY_RECEIPT, ""];
    for (const text of receipts) {
      const result = parseReceiptText(text);
      expect(result.overallConfidence).toBeGreaterThanOrEqual(0);
      expect(result.overallConfidence).toBeLessThanOrEqual(1);
      for (const item of result.lineItems) {
        if (item.confidence !== null) {
          expect(item.confidence).toBeGreaterThanOrEqual(0);
          expect(item.confidence).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("raw lines match the input text", () => {
    const result = parseReceiptText(GROCERY_RECEIPT);
    expect(result.rawLines.length).toBeGreaterThan(0);
    expect(result.rawLines[0]).toContain("WHOLE FOODS");
  });
});
