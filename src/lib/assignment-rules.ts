/**
 * Persistent assignment rules engine.
 * Used by both the receipt assignment flow and the recurring expense split rules.
 *
 * Rules are matched against:
 *   - ITEM_NAME: substring match on the line item name
 *   - STORE_NAME: substring match on the receipt store name
 *   - CATEGORY: exact match on the category slug
 */

export interface AssignmentRule {
  id: string;
  matchType: "ITEM_NAME" | "STORE_NAME" | "CATEGORY";
  matchValue: string;
  splitType: "EQUAL" | "PERCENTAGE" | "FIXED";
  ruleShares: RuleShare[];
  isActive: boolean;
}

export interface RuleShare {
  userId: string;
  fraction?: number | null;
  fixedAmountCents?: number | null;
}

export interface LineItemContext {
  name: string;
  categorySlug?: string | null;
}

export interface ReceiptContext {
  storeName?: string | null;
}

export interface RuleMatchResult {
  ruleId: string;
  matchType: string;
  assignments: Array<{ userId: string; fraction: number }>;
}

/**
 * Given a line item and the receipt's store name, find the first applicable rule.
 * Returns null if no rule matches.
 *
 * Precedence: ITEM_NAME > CATEGORY > STORE_NAME (most specific first).
 */
export function findMatchingRule(
  rules: AssignmentRule[],
  item: LineItemContext,
  receipt: ReceiptContext,
  groupMemberIds: string[]
): RuleMatchResult | null {
  const activeRules = rules.filter((r) => r.isActive);

  // Sort by specificity
  const ordered = [
    ...activeRules.filter((r) => r.matchType === "ITEM_NAME"),
    ...activeRules.filter((r) => r.matchType === "CATEGORY"),
    ...activeRules.filter((r) => r.matchType === "STORE_NAME"),
  ];

  for (const rule of ordered) {
    if (!ruleMatches(rule, item, receipt)) continue;

    const assignments = resolveRuleAssignments(rule, groupMemberIds);
    if (assignments.length === 0) continue;

    return {
      ruleId: rule.id,
      matchType: rule.matchType,
      assignments,
    };
  }

  return null;
}

function ruleMatches(
  rule: AssignmentRule,
  item: LineItemContext,
  receipt: ReceiptContext
): boolean {
  const pattern = rule.matchValue.toLowerCase();

  switch (rule.matchType) {
    case "ITEM_NAME":
      return item.name.toLowerCase().includes(pattern);
    case "CATEGORY":
      return item.categorySlug?.toLowerCase() === pattern;
    case "STORE_NAME":
      return !!receipt.storeName?.toLowerCase().includes(pattern);
    default:
      return false;
  }
}

function resolveRuleAssignments(
  rule: AssignmentRule,
  groupMemberIds: string[]
): Array<{ userId: string; fraction: number }> {
  // Only include shares for members who are in the group
  const validShares = rule.ruleShares.filter((s) =>
    groupMemberIds.includes(s.userId)
  );

  if (validShares.length === 0) return [];

  if (rule.splitType === "EQUAL") {
    const n = validShares.length;
    return validShares.map((s) => ({ userId: s.userId, fraction: 1 / n }));
  }

  if (rule.splitType === "PERCENTAGE") {
    const total = validShares.reduce((sum, s) => sum + (s.fraction ?? 0), 0);
    if (total === 0) return [];
    return validShares.map((s) => ({
      userId: s.userId,
      fraction: (s.fraction ?? 0) / total,
    }));
  }

  // FIXED: treat fixed amounts as ratio weights
  if (rule.splitType === "FIXED") {
    const total = validShares.reduce(
      (sum, s) => sum + (s.fixedAmountCents ?? 0),
      0
    );
    if (total === 0) return [];
    return validShares.map((s) => ({
      userId: s.userId,
      fraction: (s.fixedAmountCents ?? 0) / total,
    }));
  }

  return [];
}

/**
 * Apply rules to all line items in a receipt.
 * Returns a map of lineItemId → assignments (or null if no rule matched).
 */
export function applyRulesToReceipt(
  rules: AssignmentRule[],
  lineItems: Array<{ id: string } & LineItemContext>,
  receipt: ReceiptContext,
  groupMemberIds: string[]
): Map<string, RuleMatchResult | null> {
  const results = new Map<string, RuleMatchResult | null>();

  for (const item of lineItems) {
    const match = findMatchingRule(rules, item, receipt, groupMemberIds);
    results.set(item.id, match);
  }

  return results;
}
