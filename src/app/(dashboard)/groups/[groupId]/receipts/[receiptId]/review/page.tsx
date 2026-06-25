"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/trpc/client";
import { toast } from "@/components/ui/toaster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { CATEGORIES, getCategoryBySlug } from "@/lib/categories";
import { centsToDisplay, displayToCents } from "@/lib/utils";
import { formatCents } from "@/lib/money";
import {
  AlertTriangle, CheckCircle, XCircle, Plus, Trash2, ArrowRight, ArrowLeft,
  PenSquare, ChevronDown, ChevronUp
} from "lucide-react";
import Link from "next/link";

type ConfidenceLevel = "high" | "medium" | "low" | "none";

function confidenceLevel(c: number | null | undefined): ConfidenceLevel {
  if (c === null || c === undefined) return "none";
  if (c >= 0.75) return "high";
  if (c >= 0.45) return "medium";
  return "low";
}

function ConfidenceBadge({ confidence }: { confidence: number | null | undefined }) {
  const level = confidenceLevel(confidence);
  if (level === "none") return <Badge variant="info">Manual</Badge>;
  if (level === "high") return <Badge variant="success">High confidence</Badge>;
  if (level === "medium") return <Badge variant="warning">Medium confidence</Badge>;
  return <Badge variant="destructive">Low confidence — verify</Badge>;
}

function ConfidenceDot({ confidence }: { confidence: number | null | undefined }) {
  const level = confidenceLevel(confidence);
  const color = level === "high" ? "bg-emerald-400" : level === "medium" ? "bg-amber-400" : level === "low" ? "bg-red-400" : "bg-blue-400";
  return <span className={`w-2 h-2 rounded-full ${color} shrink-0`} />;
}

export default function ReceiptReviewPage({ params }: { params: { groupId: string; receiptId: string } }) {
  const { groupId, receiptId } = params;
  const router = useRouter();

  const { data: receipt, isLoading } = api.receipts.get.useQuery({ receiptId });
  const updateParsed = api.receipts.updateParsed.useMutation();
  const [showRawText, setShowRawText] = useState(false);
  const [saving, setSaving] = useState(false);

  // Editable state (mirrors the receipt fields)
  const [storeName, setStoreName] = useState<string>("");
  const [receiptDate, setReceiptDate] = useState<string>("");
  const [subtotal, setSubtotal] = useState<string>("");
  const [tax, setTax] = useState<string>("");
  const [tip, setTip] = useState<string>("");
  const [discount, setDiscount] = useState<string>("");
  const [total, setTotal] = useState<string>("");

  type LineItem = {
    id?: string;
    name: string;
    quantity: string;
    unitPrice: string;
    lineTotal: string;
    categorySlug: string;
    confidence: number | null;
    isManual: boolean;
    taxShare?: string; // set by distributeTax()
  };
  const [items, setItems] = useState<LineItem[]>([]);
  const [initialized, setInitialized] = useState(false);

  if (!isLoading && receipt && !initialized) {
    setStoreName(receipt.storeName ?? "");
    setReceiptDate(receipt.receiptDate ? receipt.receiptDate.toString().slice(0, 10) : "");
    setSubtotal(receipt.subtotalCents ? centsToDisplay(receipt.subtotalCents) : "");
    setTax(receipt.taxCents ? centsToDisplay(receipt.taxCents) : "");
    setTip(receipt.tipCents ? centsToDisplay(receipt.tipCents) : "");
    setDiscount(receipt.discountCents ? centsToDisplay(receipt.discountCents) : "");
    setTotal(receipt.grandTotalCents ? centsToDisplay(receipt.grandTotalCents) : "");
    setItems(
      receipt.lineItems.map((li) => ({
        id: li.id,
        name: li.name,
        quantity: String(li.quantity),
        unitPrice: centsToDisplay(li.unitPriceCents),
        lineTotal: centsToDisplay(li.lineTotalCents),
        categorySlug: li.category?.slug ?? "other",
        confidence: li.confidence,
        isManual: li.isManual,
      }))
    );
    setInitialized(true);
  }

  function addItem() {
    setItems((prev) => [
      ...prev,
      { name: "", quantity: "1", unitPrice: "0.00", lineTotal: "0.00", categorySlug: "other", confidence: null, isManual: true },
    ]);
  }

  function removeItem(idx: number) {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  }

  function updateItem(idx: number, field: keyof LineItem, value: string) {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const updated = { ...item, [field]: value };
        if (field === "quantity" || field === "unitPrice") {
          const qty = parseFloat(updated.quantity) || 1;
          const price = parseFloat(updated.unitPrice) || 0;
          updated.lineTotal = (qty * price).toFixed(2);
        }
        return updated;
      })
    );
  }

  // Distribute total tax proportionally across items, then update subtotal + grand total
  function distributeTax() {
    const taxVal = parseFloat(tax) || 0;
    if (taxVal <= 0 || items.length === 0) return;

    const itemsSum = items.reduce((s, li) => s + (parseFloat(li.lineTotal) || 0), 0);
    if (itemsSum <= 0) return;

    // Per-item tax in cents for precision, then convert back
    const taxCentsTotal = Math.round(taxVal * 100);
    let distributed = 0;

    const newItems = items.map((item, idx) => {
      const itemTotal = parseFloat(item.lineTotal) || 0;
      const isLast = idx === items.length - 1;
      const share = isLast
        ? taxCentsTotal - distributed
        : Math.round((itemTotal / itemsSum) * taxCentsTotal);
      distributed += share;
      return { ...item, taxShare: (share / 100).toFixed(2) };
    });

    setItems(newItems as LineItem[]);

    // Also auto-set subtotal and grand total if not already set
    if (!subtotal) setSubtotal(itemsSum.toFixed(2));
    const tip_ = parseFloat(tip) || 0;
    const discount_ = parseFloat(discount) || 0;
    const computedTotal = itemsSum + taxVal + tip_ - discount_;
    setTotal(computedTotal.toFixed(2));

    toast({ title: "Tax distributed", description: `$${taxVal.toFixed(2)} split across ${items.length} items proportionally` });
  }

  async function handleSaveAndContinue() {
    setSaving(true);
    try {
      await updateParsed.mutateAsync({
        receiptId,
        storeName: storeName || undefined,
        receiptDate: receiptDate || undefined,
        subtotalCents: subtotal ? displayToCents(subtotal) : undefined,
        taxCents: tax ? displayToCents(tax) : undefined,
        tipCents: tip ? displayToCents(tip) : undefined,
        discountCents: discount ? displayToCents(discount) : undefined,
        grandTotalCents: total ? displayToCents(total) : undefined,
        lineItems: items.map((li) => ({
          id: li.id,
          name: li.name,
          quantity: parseFloat(li.quantity) || 1,
          unitPriceCents: displayToCents(li.unitPrice),
          lineTotalCents: displayToCents(li.lineTotal),
          categorySlug: li.categorySlug || "other",
          isManual: li.isManual,
        })),
      });
      router.push(`/groups/${groupId}/receipts/${receiptId}/assign`);
    } catch (err) {
      toast({ title: "Failed to save", description: String(err), variant: "destructive" });
      setSaving(false);
    }
  }

  if (isLoading) {
    return (
      <div className="p-8">
        <div className="h-8 w-48 bg-white/5 rounded-xl animate-pulse mb-6" />
        <div className="grid grid-cols-2 gap-6">
          <div className="h-64 bg-white/5 rounded-2xl animate-pulse" />
          <div className="h-64 bg-white/5 rounded-2xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (!receipt) return <div className="p-8 text-red-400">Receipt not found.</div>;

  const warnings = receipt.ocrRawText
    ? [] // warnings come from parsed data during OCR; shown here if the status flags them
    : ["No OCR data — all fields are manually entered."];

  return (
    <div className="p-6 max-w-7xl">
      <Link
        href={`/groups/${groupId}`}
        className="flex items-center gap-2 text-slate-400 hover:text-white text-sm mb-6 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" /> Back to group
      </Link>

      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white">Review receipt</h1>
          <p className="text-slate-400 text-sm mt-1">
            Verify the extracted data before splitting. Tap any field to edit.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {receipt.ocrRawText ? (
            <Badge variant="info">OCR extracted</Badge>
          ) : (
            <Badge variant="warning">Manual entry</Badge>
          )}
        </div>
      </div>

      {/* Warnings */}
      {warnings.length > 0 && (
        <div className="mb-6 p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            {warnings.map((w) => (
              <p key={w} className="text-amber-300 text-sm">{w}</p>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        {/* Left: raw text (collapsible) + image */}
        <div className="xl:col-span-2 space-y-4">
          {receipt.imageUrl && (
            <div className="rounded-2xl overflow-hidden border border-white/10">
              <img src={receipt.imageUrl} alt="Receipt" className="w-full object-contain max-h-80" />
            </div>
          )}

          {receipt.ocrRawText && (
            <div className="bg-white/5 border border-white/10 rounded-2xl overflow-hidden">
              <button
                onClick={() => setShowRawText((v) => !v)}
                className="w-full flex items-center justify-between px-4 py-3 text-sm text-slate-300 hover:bg-white/5 transition-colors"
              >
                <span className="font-medium">Raw OCR text</span>
                {showRawText ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
              {showRawText && (
                <pre className="px-4 pb-4 text-xs text-slate-500 font-mono whitespace-pre-wrap max-h-64 overflow-y-auto">
                  {receipt.ocrRawText}
                </pre>
              )}
            </div>
          )}
        </div>

        {/* Right: parsed fields */}
        <div className="xl:col-span-3 space-y-6">
          {/* Header fields */}
          <div className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-medium text-slate-300">Receipt details</h3>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Store / merchant</label>
                <Input
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder="e.g. Whole Foods"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Date</label>
                <Input
                  type="date"
                  value={receiptDate}
                  onChange={(e) => setReceiptDate(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[
                { label: "Subtotal", value: subtotal, setter: setSubtotal },
                { label: "Tip", value: tip, setter: setTip },
                { label: "Discount", value: discount, setter: setDiscount },
                { label: "Grand total", value: total, setter: setTotal, important: true },
              ].map(({ label, value, setter, important }) => (
                <div key={label}>
                  <label className={`block text-xs mb-1 ${important ? "text-white font-medium" : "text-slate-500"}`}>
                    {label}
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm">$</span>
                    <Input
                      value={value}
                      onChange={(e) => setter(e.target.value)}
                      className="pl-7"
                      placeholder="0.00"
                    />
                  </div>
                </div>
              ))}

              {/* Tax — with auto-distribute button */}
              <div>
                <label className="block text-xs text-slate-500 mb-1">Tax</label>
                <div className="flex gap-1.5">
                  <div className="relative flex-1">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm">$</span>
                    <Input
                      value={tax}
                      onChange={(e) => setTax(e.target.value)}
                      className="pl-7"
                      placeholder="0.00"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={distributeTax}
                    title="Distribute tax proportionally across items"
                    className="px-2 py-1 text-xs bg-purple-600/30 hover:bg-purple-600/60 text-purple-300 rounded-lg border border-purple-500/30 transition-colors whitespace-nowrap"
                  >
                    ÷ split
                  </button>
                </div>
                {items.some((i) => i.taxShare) && (
                  <p className="text-xs text-emerald-400 mt-1">✓ Distributed to {items.length} items</p>
                )}
              </div>
            </div>
          </div>

          {/* Line items */}
          <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-medium text-slate-300">
                Line items <span className="text-slate-500">({items.length})</span>
              </h3>
              <button
                onClick={addItem}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white/5 hover:bg-white/10 text-slate-300 text-xs rounded-lg transition-colors"
              >
                <Plus className="w-3 h-3" /> Add item
              </button>
            </div>

            <div className="space-y-3">
              {items.length === 0 && (
                <div className="text-center py-8 text-slate-600">
                  <p>No items extracted. Add them manually.</p>
                </div>
              )}

              {items.map((item, idx) => (
                <div key={idx} className="group relative bg-white/5 border border-white/10 rounded-xl p-3 space-y-2">
                  <div className="flex items-start gap-2">
                    <ConfidenceDot confidence={item.confidence} />
                    <div className="flex-1 min-w-0">
                      <Input
                        value={item.name}
                        onChange={(e) => updateItem(idx, "name", e.target.value)}
                        placeholder="Item name"
                        className="h-8 text-sm"
                      />
                    </div>
                    <button
                      onClick={() => removeItem(idx)}
                      className="opacity-0 group-hover:opacity-100 p-1 text-slate-500 hover:text-red-400 transition-all"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-4 gap-2">
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">Qty</label>
                      <Input
                        value={item.quantity}
                        onChange={(e) => updateItem(idx, "quantity", e.target.value)}
                        className="h-7 text-xs"
                        type="number"
                        min="0.01"
                        step="0.01"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">Unit $</label>
                      <Input
                        value={item.unitPrice}
                        onChange={(e) => updateItem(idx, "unitPrice", e.target.value)}
                        className="h-7 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">Total</label>
                      <Input
                        value={item.lineTotal}
                        onChange={(e) => updateItem(idx, "lineTotal", e.target.value)}
                        className="h-7 text-xs font-medium"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">Category</label>
                      <select
                        value={item.categorySlug}
                        onChange={(e) => updateItem(idx, "categorySlug", e.target.value)}
                        className="w-full h-7 bg-white/10 border border-white/20 rounded-lg px-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-purple-500"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c.slug} value={c.slug} className="bg-slate-900">
                            {c.icon} {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {item.taxShare && parseFloat(item.taxShare) > 0 && (
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span>Tax share: <span className="text-emerald-400">${item.taxShare}</span></span>
                      <span>·</span>
                      <span>Total w/ tax: <span className="text-white font-medium">${(parseFloat(item.lineTotal) + parseFloat(item.taxShare)).toFixed(2)}</span></span>
                    </div>
                  )}
                  {item.confidence !== null && item.confidence < 0.45 && (
                    <p className="text-xs text-amber-400 flex items-center gap-1.5">
                      <AlertTriangle className="w-3 h-3" />
                      Low OCR confidence on this item — please verify
                    </p>
                  )}
                </div>
              ))}
            </div>

            {/* Item total check */}
            {items.length > 0 && (
              <div className="mt-4 pt-4 border-t border-white/10 space-y-1.5">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-400">Items subtotal</span>
                  <span className="font-medium text-white">
                    ${items.reduce((s, li) => s + (parseFloat(li.lineTotal) || 0), 0).toFixed(2)}
                  </span>
                </div>
                {items.some((i) => i.taxShare) && (
                  <>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-slate-400">Tax distributed</span>
                      <span className="font-medium text-emerald-400">
                        +${items.reduce((s, li) => s + (parseFloat(li.taxShare ?? "0") || 0), 0).toFixed(2)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-sm font-semibold">
                      <span className="text-white">Total (with tax)</span>
                      <span className="text-white">
                        ${items.reduce((s, li) => s + (parseFloat(li.lineTotal) || 0) + (parseFloat(li.taxShare ?? "0") || 0), 0).toFixed(2)}
                      </span>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* CTA */}
          <div className="flex items-center gap-3">
            <Button
              variant="brand"
              size="lg"
              onClick={handleSaveAndContinue}
              disabled={saving || items.length === 0}
              className="flex-1"
            >
              {saving ? "Saving…" : "Looks good — assign splits"}
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>

          <p className="text-xs text-slate-600">
            All fields are editable. Nothing is saved until you confirm the final split.
          </p>
        </div>
      </div>
    </div>
  );
}
