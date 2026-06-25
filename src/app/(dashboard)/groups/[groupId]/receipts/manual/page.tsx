"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/trpc/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { CATEGORIES } from "@/lib/categories";
import { toast } from "@/components/ui/toaster";
import { displayToCents } from "@/lib/utils";
import { ArrowLeft, Plus, Trash2, ArrowRight } from "lucide-react";
import Link from "next/link";

type ManualItem = {
  name: string;
  quantity: string;
  unitPrice: string;
  lineTotal: string;
  categorySlug: string;
};

const emptyItem = (): ManualItem => ({
  name: "",
  quantity: "1",
  unitPrice: "0.00",
  lineTotal: "0.00",
  categorySlug: "other",
});

export default function ManualReceiptPage({ params }: { params: { groupId: string } }) {
  const { groupId } = params;
  const router = useRouter();

  const [storeName, setStoreName] = useState("");
  const [receiptDate, setReceiptDate] = useState(new Date().toISOString().slice(0, 10));
  const [tax, setTax] = useState("");
  const [tip, setTip] = useState("");
  const [discount, setDiscount] = useState("");
  const [items, setItems] = useState<ManualItem[]>([emptyItem()]);

  const saveOcr = api.receipts.saveOcrResult.useMutation({
    onSuccess: ({ receiptId }) => {
      router.push(`/groups/${groupId}/receipts/${receiptId}/assign`);
    },
    onError: (err) => toast({ title: "Failed to save", description: err.message, variant: "destructive" }),
  });

  function updateItem(idx: number, field: keyof ManualItem, value: string) {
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

  function addItem() {
    setItems((prev) => [...prev, emptyItem()]);
  }

  function removeItem(idx: number) {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  }

  const itemSubtotal = items.reduce((sum, li) => sum + (parseFloat(li.lineTotal) || 0), 0);
  const taxCents = tax ? displayToCents(tax) : 0;
  const tipCents = tip ? displayToCents(tip) : 0;
  const discountCents = discount ? displayToCents(discount) : 0;
  const grandTotal = itemSubtotal + taxCents / 100 + tipCents / 100 - discountCents / 100;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const validItems = items.filter((li) => li.name.trim() && parseFloat(li.lineTotal) > 0);
    if (validItems.length === 0) {
      toast({ title: "Add at least one item", variant: "destructive" });
      return;
    }

    saveOcr.mutate({
      groupId,
      imageUrl: "",
      ocrRawText: "",
      ocrStatus: "OCR_UNAVAILABLE",
      storeName: storeName || undefined,
      receiptDate: receiptDate || undefined,
      taxCents: taxCents || undefined,
      tipCents: tipCents || undefined,
      discountCents: discountCents || undefined,
      grandTotalCents: Math.round(grandTotal * 100),
      lineItems: validItems.map((li) => ({
        name: li.name.trim(),
        quantity: parseFloat(li.quantity) || 1,
        unitPriceCents: displayToCents(li.unitPrice),
        lineTotalCents: displayToCents(li.lineTotal),
        categorySlug: li.categorySlug,
        isManual: true,
      })),
    });
  }

  return (
    <div className="p-8 max-w-2xl">
      <Link href={`/groups/${groupId}/receipts/new`} className="flex items-center gap-2 text-slate-400 hover:text-white text-sm mb-8 transition-colors">
        <ArrowLeft className="w-4 h-4" /> Back to upload
      </Link>

      <div className="flex items-center gap-3 mb-6">
        <h1 className="text-2xl font-bold text-white">Enter receipt manually</h1>
        <Badge variant="info">No OCR</Badge>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Header */}
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm text-slate-400 mb-1.5">Store / merchant</label>
            <Input value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder="e.g. Target" />
          </div>
          <div>
            <label className="block text-sm text-slate-400 mb-1.5">Date</label>
            <Input type="date" value={receiptDate} onChange={(e) => setReceiptDate(e.target.value)} />
          </div>
        </div>

        {/* Line items */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <label className="text-sm text-slate-400">Line items</label>
            <button type="button" onClick={addItem} className="flex items-center gap-1.5 text-xs text-purple-400 hover:text-purple-300 transition-colors">
              <Plus className="w-3.5 h-3.5" /> Add item
            </button>
          </div>

          <div className="space-y-3">
            {items.map((item, idx) => (
              <div key={idx} className="bg-white/5 border border-white/10 rounded-xl p-3 space-y-2 group">
                <div className="flex items-center gap-2">
                  <Input
                    value={item.name}
                    onChange={(e) => updateItem(idx, "name", e.target.value)}
                    placeholder="Item name"
                    className="h-8 text-sm flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => removeItem(idx)}
                    className="opacity-0 group-hover:opacity-100 p-1 text-slate-500 hover:text-red-400 transition-all"
                    disabled={items.length === 1}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Qty</label>
                    <Input value={item.quantity} onChange={(e) => updateItem(idx, "quantity", e.target.value)} className="h-7 text-xs" type="number" min="0.01" step="0.01" />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Unit $</label>
                    <Input value={item.unitPrice} onChange={(e) => updateItem(idx, "unitPrice", e.target.value)} className="h-7 text-xs" />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Total</label>
                    <Input value={item.lineTotal} onChange={(e) => updateItem(idx, "lineTotal", e.target.value)} className="h-7 text-xs font-medium" />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Category</label>
                    <select
                      value={item.categorySlug}
                      onChange={(e) => updateItem(idx, "categorySlug", e.target.value)}
                      className="w-full h-7 bg-white/10 border border-white/20 rounded-lg px-2 text-xs text-white focus:outline-none"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c.slug} value={c.slug} className="bg-slate-900">{c.icon} {c.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Totals */}
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Tax", value: tax, setter: setTax },
            { label: "Tip", value: tip, setter: setTip },
            { label: "Discount", value: discount, setter: setDiscount },
          ].map(({ label, value, setter }) => (
            <div key={label}>
              <label className="block text-sm text-slate-400 mb-1.5">{label} (optional)</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm">$</span>
                <Input value={value} onChange={(e) => setter(e.target.value)} className="pl-7" placeholder="0.00" type="number" min="0" step="0.01" />
              </div>
            </div>
          ))}
        </div>

        {/* Grand total preview */}
        <div className="flex items-center justify-between p-4 bg-white/5 border border-white/10 rounded-xl">
          <span className="text-slate-300">Grand total</span>
          <span className="text-2xl font-bold text-white">${grandTotal.toFixed(2)}</span>
        </div>

        <Button type="submit" variant="brand" size="lg" className="w-full" disabled={saveOcr.isLoading}>
          {saveOcr.isLoading ? "Saving…" : "Assign splits"}
          <ArrowRight className="w-4 h-4" />
        </Button>
      </form>
    </div>
  );
}
