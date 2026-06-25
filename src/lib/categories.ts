export interface CategoryDef {
  slug: string;
  name: string;
  icon: string;
  color: string;
  parentSlug?: string;
  keywords: string[];
}

export const CATEGORIES: CategoryDef[] = [
  // ── Top-level ──────────────────────────────────────────────
  {
    slug: "groceries",
    name: "Groceries",
    icon: "🛒",
    color: "#22c55e",
    keywords: ["grocery", "supermarket", "market", "food", "store"],
  },
  {
    slug: "household",
    name: "Household",
    icon: "🏠",
    color: "#f59e0b",
    keywords: ["household", "cleaning", "supplies", "home", "soap", "detergent"],
  },
  {
    slug: "rent",
    name: "Rent",
    icon: "🏡",
    color: "#6366f1",
    keywords: ["rent", "housing", "lease", "apartment"],
  },
  {
    slug: "utilities",
    name: "Utilities",
    icon: "⚡",
    color: "#eab308",
    keywords: ["electric", "electricity", "water", "gas", "internet", "wifi", "phone", "utility"],
  },
  {
    slug: "subscriptions",
    name: "Subscriptions",
    icon: "📱",
    color: "#8b5cf6",
    keywords: ["netflix", "spotify", "amazon prime", "hulu", "disney", "subscription", "monthly", "annual"],
  },
  {
    slug: "dining",
    name: "Dining Out",
    icon: "🍽️",
    color: "#f97316",
    keywords: ["restaurant", "cafe", "coffee", "pizza", "burger", "sushi", "dine", "eat"],
  },
  {
    slug: "transport",
    name: "Transport",
    icon: "🚗",
    color: "#3b82f6",
    keywords: ["uber", "lyft", "taxi", "gas", "fuel", "parking", "metro", "transit", "train", "bus"],
  },
  {
    slug: "beauty",
    name: "Beauty & Personal Care",
    icon: "💄",
    color: "#ec4899",
    keywords: ["shampoo", "conditioner", "lotion", "moisturizer", "makeup", "skincare", "beauty", "hair", "nail"],
  },
  {
    slug: "entertainment",
    name: "Entertainment",
    icon: "🎬",
    color: "#a855f7",
    keywords: ["movie", "cinema", "concert", "show", "game", "ticket", "event"],
  },
  {
    slug: "health",
    name: "Health & Medical",
    icon: "💊",
    color: "#ef4444",
    keywords: ["medicine", "pharmacy", "doctor", "hospital", "dental", "medical", "vitamin", "supplement"],
  },
  {
    slug: "other",
    name: "Other",
    icon: "📦",
    color: "#94a3b8",
    keywords: [],
  },

  // ── Grocery sub-categories ────────────────────────────────
  {
    slug: "dairy",
    name: "Dairy",
    icon: "🥛",
    color: "#86efac",
    parentSlug: "groceries",
    keywords: ["milk", "cheese", "yogurt", "butter", "cream", "dairy", "curd", "paneer"],
  },
  {
    slug: "vegetables",
    name: "Vegetables",
    icon: "🥦",
    color: "#4ade80",
    parentSlug: "groceries",
    keywords: ["vegetable", "veggie", "tomato", "onion", "potato", "carrot", "broccoli", "spinach", "lettuce", "cabbage"],
  },
  {
    slug: "meat",
    name: "Meat & Seafood",
    icon: "🥩",
    color: "#fb7185",
    parentSlug: "groceries",
    keywords: ["chicken", "beef", "pork", "lamb", "fish", "shrimp", "salmon", "tuna", "meat", "seafood"],
  },
  {
    slug: "bakery",
    name: "Bakery",
    icon: "🍞",
    color: "#fde68a",
    parentSlug: "groceries",
    keywords: ["bread", "cake", "cookie", "muffin", "bagel", "bakery", "pastry", "donut"],
  },
  {
    slug: "beverages",
    name: "Beverages",
    icon: "🥤",
    color: "#7dd3fc",
    parentSlug: "groceries",
    keywords: ["juice", "soda", "water", "drink", "beverage", "coffee", "tea", "beer", "wine", "alcohol"],
  },
  {
    slug: "snacks",
    name: "Snacks",
    icon: "🍿",
    color: "#fbbf24",
    parentSlug: "groceries",
    keywords: ["chips", "snack", "candy", "chocolate", "nuts", "crackers", "popcorn"],
  },
  {
    slug: "frozen",
    name: "Frozen Foods",
    icon: "🧊",
    color: "#93c5fd",
    parentSlug: "groceries",
    keywords: ["frozen", "ice cream", "pizza frozen", "fries"],
  },
  {
    slug: "pantry",
    name: "Pantry / Dry Goods",
    icon: "🧂",
    color: "#d6d3d1",
    parentSlug: "groceries",
    keywords: ["rice", "pasta", "flour", "sugar", "oil", "sauce", "spice", "seasoning", "cereal", "grain"],
  },
];

const categoryBySlug = new Map(CATEGORIES.map((c) => [c.slug, c]));

export function getCategoryBySlug(slug: string): CategoryDef | undefined {
  return categoryBySlug.get(slug);
}

export function getTopLevelCategories(): CategoryDef[] {
  return CATEGORIES.filter((c) => !c.parentSlug);
}

export function getSubCategories(parentSlug: string): CategoryDef[] {
  return CATEGORIES.filter((c) => c.parentSlug === parentSlug);
}

/**
 * Auto-categorize a line item name by keyword matching.
 * Returns the most specific matching category slug, or "other".
 */
export function autoCategorize(itemName: string): string {
  const lower = itemName.toLowerCase();

  // Check sub-categories first (more specific)
  for (const cat of CATEGORIES.filter((c) => c.parentSlug)) {
    if (cat.keywords.some((kw) => lower.includes(kw))) {
      return cat.slug;
    }
  }

  // Then top-level categories
  for (const cat of CATEGORIES.filter((c) => !c.parentSlug && c.slug !== "other")) {
    if (cat.keywords.some((kw) => lower.includes(kw))) {
      return cat.slug;
    }
  }

  return "other";
}
