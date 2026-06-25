/**
 * Rule-based receipt parser that operates on raw OCR text.
 *
 * Design principles:
 * - Never silently invent values not found in the text.
 * - Return a confidence score per field so the UI can flag low-confidence values.
 * - Return the raw OCR text alongside parsed fields.
 */

import { autoCategorize } from "./categories";

export interface ParsedLineItem {
  name: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  categorySlug: string;
  confidence: number; // 0–1
}

export interface ParsedReceipt {
  storeName: string | null;
  storeNameConfidence: number;
  receiptDate: string | null; // ISO date string
  dateConfidence: number;
  lineItems: ParsedLineItem[];
  subtotalCents: number | null;
  subtotalConfidence: number;
  taxCents: number | null;
  taxConfidence: number;
  tipCents: number | null;
  tipConfidence: number;
  discountCents: number | null;
  discountConfidence: number;
  grandTotalCents: number | null;
  totalConfidence: number;
  overallConfidence: number; // aggregate 0–1
  rawLines: string[];
  warnings: string[];
}

// ─── Regex patterns ──────────────────────────────────────────────────────────

// Matches prices like $12.34, 12.34, 1,234.56
const PRICE_RE = /\$?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+\.\d{1,2})/;
const PRICE_ANYWHERE = /\$?\s*(\d{1,3}(?:,\d{3})*\.\d{2})/g;

const DATE_PATTERNS: Array<{ re: RegExp; parse: (m: RegExpMatchArray) => string }> =
  [
    // MM/DD/YYYY or MM-DD-YYYY
    {
      re: /\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})\b/,
      parse: (m) => {
        const year = m[3].length === 2 ? "20" + m[3] : m[3];
        return `${year}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
      },
    },
    // Month DD, YYYY
    {
      re: /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2}),?\s+(\d{4})\b/i,
      parse: (m) => {
        const months: Record<string, string> = {
          jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
          jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
        };
        const month = months[m[1].slice(0, 3).toLowerCase()];
        return `${m[3]}-${month}-${m[2].padStart(2, "0")}`;
      },
    },
    // DD Month YYYY
    {
      re: /\b(\d{1,2})\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{4})\b/i,
      parse: (m) => {
        const months: Record<string, string> = {
          jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
          jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
        };
        const month = months[m[2].slice(0, 3).toLowerCase()];
        return `${m[3]}-${month}-${m[1].padStart(2, "0")}`;
      },
    },
  ];

const SUBTOTAL_RE = /\b(sub\s?total|subtotal|sub-total)\b/i;
const TAX_RE = /\b(tax|gst|hst|pst|vat|sales\s+tax|state\s+tax)\b/i;
const TIP_RE = /\b(tip|gratuity|service\s+charge|service\s+fee)\b/i;
const TOTAL_RE = /\b(grand\s+total|total\s+due|amount\s+due|balance\s+due|total\s+amount|total)\b/i;
const DISCOUNT_RE = /\b(discount|savings?|coupon|promo|off)\b/i;

// Matches "2 x $3.50" or "2x $3.50" or "QTY 2 $3.50"
const QTY_PRICE_RE = /^(\d+(?:\.\d+)?)\s*[xX×]\s*\$?\s*(\d+\.\d{2})/;
const QTY_KEYWORD_RE = /^(?:qty|q)\s*:?\s*(\d+)/i;

// ─── Parser ───────────────────────────────────────────────────────────────────

function parsePriceCents(text: string): number | null {
  const m = text.match(PRICE_RE);
  if (!m) return null;
  const clean = m[1].replace(/,/g, "");
  const val = parseFloat(clean);
  if (isNaN(val) || val < 0) return null;
  return Math.round(val * 100);
}

function extractAllPrices(text: string): number[] {
  const prices: number[] = [];
  let m: RegExpExecArray | null;
  const re = new RegExp(PRICE_ANYWHERE.source, "g");
  while ((m = re.exec(text)) !== null) {
    const val = parseFloat(m[1].replace(/,/g, ""));
    if (!isNaN(val) && val > 0) prices.push(Math.round(val * 100));
  }
  return prices;
}

export function parseReceiptText(rawText: string): ParsedReceipt {
  const warnings: string[] = [];
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const result: ParsedReceipt = {
    storeName: null,
    storeNameConfidence: 0,
    receiptDate: null,
    dateConfidence: 0,
    lineItems: [],
    subtotalCents: null,
    subtotalConfidence: 0,
    taxCents: null,
    taxConfidence: 0,
    tipCents: null,
    tipConfidence: 0,
    discountCents: null,
    discountConfidence: 0,
    grandTotalCents: null,
    totalConfidence: 0,
    overallConfidence: 0,
    rawLines: lines,
    warnings,
  };

  if (lines.length === 0) {
    warnings.push("No text detected in OCR output.");
    return result;
  }

  // ── Store name: look at first 4 lines, pick the longest non-price line ──
  const topLines = lines.slice(0, Math.min(4, lines.length));
  const storeNameCandidates = topLines.filter(
    (l) => !PRICE_RE.test(l) && l.length > 2 && !/^\d/.test(l)
  );
  if (storeNameCandidates.length > 0) {
    result.storeName = storeNameCandidates[0];
    result.storeNameConfidence = 0.7;
  }

  // ── Date: scan all lines ───────────────────────────────────────────────
  for (const line of lines) {
    for (const pattern of DATE_PATTERNS) {
      const m = line.match(pattern.re);
      if (m) {
        try {
          result.receiptDate = pattern.parse(m);
          result.dateConfidence = 0.85;
          break;
        } catch {
          // ignore parse errors
        }
      }
    }
    if (result.receiptDate) break;
  }

  // ── Summary lines: subtotal / tax / tip / total / discount ────────────
  // Scan from the bottom up — summary lines are typically at the end
  const processedLineIndices = new Set<number>();

  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    const prices = extractAllPrices(line);
    if (prices.length === 0) continue;
    const price = prices[prices.length - 1]; // rightmost price on the line

    if (TOTAL_RE.test(line) && result.grandTotalCents === null) {
      result.grandTotalCents = price;
      result.totalConfidence = 0.9;
      processedLineIndices.add(i);
    } else if (SUBTOTAL_RE.test(line) && result.subtotalCents === null) {
      result.subtotalCents = price;
      result.subtotalConfidence = 0.9;
      processedLineIndices.add(i);
    } else if (TAX_RE.test(line) && result.taxCents === null) {
      result.taxCents = price;
      result.taxConfidence = 0.9;
      processedLineIndices.add(i);
    } else if (TIP_RE.test(line) && result.tipCents === null) {
      result.tipCents = price;
      result.tipConfidence = 0.85;
      processedLineIndices.add(i);
    } else if (DISCOUNT_RE.test(line) && result.discountCents === null) {
      result.discountCents = price;
      result.discountConfidence = 0.8;
      processedLineIndices.add(i);
    }
  }

  // ── Line items: scan remaining lines that have exactly one price ───────
  // Find the index of the first summary line to stop at
  const firstSummaryIdx =
    processedLineIndices.size > 0
      ? Math.min(...Array.from(processedLineIndices))
      : lines.length;

  // Skip store name lines and date lines
  const startIdx = storeNameCandidates.length > 0
    ? lines.indexOf(storeNameCandidates[0]) + 1
    : 0;

  for (let i = startIdx; i < firstSummaryIdx; i++) {
    if (processedLineIndices.has(i)) continue;
    const line = lines[i];

    const prices = extractAllPrices(line);
    if (prices.length === 0) continue;

    const lineTotal = prices[prices.length - 1];

    // Remove all prices from line to get the item name
    let nameText = line.replace(PRICE_ANYWHERE, "").replace(/\$\s*/g, "").trim();

    let quantity = 1;
    let unitPrice = lineTotal;

    // Try to parse quantity
    const qtyPriceMatch = nameText.match(QTY_PRICE_RE);
    if (qtyPriceMatch) {
      quantity = parseFloat(qtyPriceMatch[1]);
      unitPrice = Math.round(parseFloat(qtyPriceMatch[2]) * 100);
      nameText = nameText.replace(QTY_PRICE_RE, "").trim();
    } else {
      const qtyKwMatch = nameText.match(QTY_KEYWORD_RE);
      if (qtyKwMatch) {
        quantity = parseInt(qtyKwMatch[1], 10);
        unitPrice = quantity > 0 ? Math.round(lineTotal / quantity) : lineTotal;
        nameText = nameText.replace(QTY_KEYWORD_RE, "").trim();
      }
    }

    // Clean up name
    nameText = nameText
      .replace(/^[\-\*\.\#\s]+/, "")
      .replace(/[\-\*\.\s]+$/, "")
      .trim();

    if (!nameText || nameText.length < 2 || lineTotal <= 0) continue;

    // Skip lines that look like they're metadata (all caps abbreviations, etc.)
    if (/^\d+$/.test(nameText)) continue;

    const confidence = prices.length === 1 ? 0.8 : 0.6;

    result.lineItems.push({
      name: nameText,
      quantity,
      unitPriceCents: unitPrice,
      lineTotalCents: lineTotal,
      categorySlug: autoCategorize(nameText),
      confidence,
    });
  }

  // ── Infer missing summary fields ───────────────────────────────────────
  if (result.lineItems.length > 0) {
    const itemSum = result.lineItems.reduce(
      (acc, item) => acc + item.lineTotalCents,
      0
    );

    if (result.subtotalCents === null && result.grandTotalCents !== null) {
      const inferredSubtotal =
        result.grandTotalCents -
        (result.taxCents ?? 0) -
        (result.tipCents ?? 0) +
        (result.discountCents ?? 0);
      if (inferredSubtotal > 0) {
        result.subtotalCents = inferredSubtotal;
        result.subtotalConfidence = 0.5;
        warnings.push("Subtotal was inferred from grand total and other fields.");
      }
    }

    if (result.grandTotalCents === null && result.subtotalCents !== null) {
      result.grandTotalCents =
        result.subtotalCents +
        (result.taxCents ?? 0) +
        (result.tipCents ?? 0) -
        (result.discountCents ?? 0);
      result.totalConfidence = 0.5;
      warnings.push("Grand total was inferred from subtotal and other fields.");
    }

    // Warn if item sum doesn't match subtotal
    if (
      result.subtotalCents !== null &&
      Math.abs(itemSum - result.subtotalCents) > 5
    ) {
      warnings.push(
        `Parsed item sum ($${(itemSum / 100).toFixed(2)}) doesn't match subtotal ($${(result.subtotalCents / 100).toFixed(2)}). Some items may be missing.`
      );
    }
  }

  if (result.lineItems.length === 0) {
    warnings.push(
      "No line items could be parsed. The receipt may be unclear — please enter items manually."
    );
  }

  // ── Overall confidence ──────────────────────────────────────────────────
  const confidences = [
    result.storeNameConfidence,
    result.dateConfidence,
    result.totalConfidence,
    result.lineItems.length > 0
      ? result.lineItems.reduce((sum, li) => sum + li.confidence, 0) /
        result.lineItems.length
      : 0,
  ].filter((c) => c > 0);

  result.overallConfidence =
    confidences.length > 0
      ? confidences.reduce((a, b) => a + b, 0) / confidences.length
      : 0;

  return result;
}
