"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { api } from "@/lib/trpc/client";
import { toast } from "@/components/ui/toaster";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { formatCents } from "@/lib/money";
import { computeReceiptSplit } from "@/lib/money";
import { cn, generateAvatarColor, getInitials } from "@/lib/utils";
import { ArrowLeft, CheckSquare, Users, Zap, ListChecks, ChevronRight } from "lucide-react";
import Link from "next/link";

// Assignment state: lineItemId → Map<userId, fraction>
type Assignments = Record<string, Record<string, number>>;

export default function AssignPage({ params }: { params: { groupId: string; receiptId: string } }) {
  const { groupId, receiptId } = params;
  const router = useRouter();
  const { data: session } = useSession();

  const { data: receipt, isLoading } = api.receipts.get.useQuery({ receiptId });
  const { data: group } = api.groups.get.useQuery({ groupId });
  const { data: suggestions } = api.receipts.getSuggestedAssignments.useQuery({ receiptId });
  const confirm = api.receipts.confirm.useMutation();

  const [assignments, setAssignments] = useState<Assignments>({});
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [splitMode, setSplitMode] = useState<"QUICK" | "GRID" | "WIZARD">("QUICK");
  const [wizardStep, setWizardStep] = useState(0);
  const [initialized, setInitialized] = useState(false);

  const members = group?.members ?? [];

  useEffect(() => {
    if (!receipt || initialized) return;
    // Pre-select the current user
    if (session?.user?.id) setSelectedMemberIds([session.user.id]);

    // Apply rule suggestions
    if (suggestions) {
      const auto: Assignments = {};
      for (const [itemId, match] of Object.entries(suggestions)) {
        if (match) {
          auto[itemId] = Object.fromEntries(
            match.assignments.map((a: { userId: string; fraction: number }) => [a.userId, a.fraction])
          );
        }
      }
      if (Object.keys(auto).length > 0) setAssignments(auto);
    }
    setInitialized(true);
  }, [receipt, suggestions, session, initialized]);

  // ── Quick split helpers ─────────────────────────────────────────────────

  function applyQuickSplit() {
    if (!receipt || selectedMemberIds.length === 0) return;
    const n = selectedMemberIds.length;
    const frac = 1 / n;
    const newAssignments: Assignments = {};
    for (const item of receipt.lineItems) {
      newAssignments[item.id] = Object.fromEntries(selectedMemberIds.map((id) => [id, frac]));
    }
    setAssignments(newAssignments);
  }

  // ── Grid toggle helpers ─────────────────────────────────────────────────

  function toggleAssignee(itemId: string, userId: string) {
    setAssignments((prev) => {
      const current = { ...(prev[itemId] ?? {}) };
      if (current[userId]) {
        delete current[userId];
      } else {
        current[userId] = 1; // placeholder; normalized below
      }
      // Re-distribute equal fractions among assigned users
      const assigned = Object.keys(current);
      if (assigned.length === 0) return { ...prev, [itemId]: {} };
      const frac = 1 / assigned.length;
      return { ...prev, [itemId]: Object.fromEntries(assigned.map((id) => [id, frac])) };
    });
  }

  function assignAll(userId: string) {
    if (!receipt) return;
    setAssignments((prev) => {
      const updated = { ...prev };
      for (const item of receipt.lineItems) {
        const current = { ...(updated[item.id] ?? {}) };
        current[userId] = 1;
        const assigned = Object.keys(current);
        const frac = 1 / assigned.length;
        updated[item.id] = Object.fromEntries(assigned.map((id) => [id, frac]));
      }
      return updated;
    });
  }

  function copyPrevious(currentIdx: number) {
    if (!receipt || currentIdx === 0) return;
    const prevId = receipt.lineItems[currentIdx - 1].id;
    const currentId = receipt.lineItems[currentIdx].id;
    setAssignments((prev) => ({ ...prev, [currentId]: { ...(prev[prevId] ?? {}) } }));
  }

  // ── Financial preview ───────────────────────────────────────────────────

  function computePreview() {
    if (!receipt) return [];
    try {
      return computeReceiptSplit({
        lineItems: receipt.lineItems.map((li) => ({
          id: li.id,
          lineTotalCents: li.lineTotalCents,
          assignments: Object.entries(assignments[li.id] ?? {}).map(([userId, fraction]) => ({
            userId,
            fraction,
          })),
        })),
        taxCents: receipt.taxCents ?? 0,
        tipCents: receipt.tipCents ?? 0,
        discountCents: receipt.discountCents ?? 0,
        grandTotalCents: receipt.grandTotalCents ?? 0,
      });
    } catch {
      return [];
    }
  }

  const preview = computePreview();
  const totalAssigned = preview.reduce((sum, p) => sum + p.totalCents, 0);
  const grandTotal = receipt?.grandTotalCents ?? 0;
  const isBalanced = Math.abs(totalAssigned - grandTotal) <= 1;

  // ── Submission ──────────────────────────────────────────────────────────

  async function handleConfirm() {
    if (!receipt || !isBalanced) return;

    try {
      await confirm.mutateAsync({
        receiptId,
        splitMode,
        assignments: receipt.lineItems
          .filter((li) => assignments[li.id] && Object.keys(assignments[li.id]).length > 0)
          .map((li) => ({
            lineItemId: li.id,
            shares: Object.entries(assignments[li.id]).map(([userId, fraction]) => ({
              userId,
              fraction,
            })),
          })),
      });
      router.push(`/groups/${groupId}`);
    } catch (err) {
      toast({ title: "Failed to confirm", description: String(err), variant: "destructive" });
    }
  }

  // ── Unassigned items warning ────────────────────────────────────────────
  const unassignedCount = receipt?.lineItems.filter(
    (li) => !assignments[li.id] || Object.keys(assignments[li.id]).length === 0
  ).length ?? 0;

  if (isLoading) {
    return (
      <div className="p-8">
        <div className="h-64 bg-white/5 rounded-2xl animate-pulse" />
      </div>
    );
  }
  if (!receipt) return <div className="p-8 text-red-400">Receipt not found.</div>;

  return (
    <div className="p-6 max-w-7xl">
      <Link
        href={`/groups/${groupId}/receipts/${receiptId}/review`}
        className="flex items-center gap-2 text-slate-400 hover:text-white text-sm mb-6 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" /> Back to review
      </Link>

      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white">Assign splits</h1>
          <p className="text-slate-400 text-sm mt-1">
            {receipt.storeName ?? "Receipt"} · {receipt.lineItems.length} items · {formatCents(receipt.grandTotalCents ?? 0)}
          </p>
        </div>
        {Object.keys(suggestions ?? {}).some((k) => suggestions![k]) && (
          <Badge variant="purple">Rules auto-applied</Badge>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main assignment area */}
        <div className="lg:col-span-2">
          <Tabs value={splitMode} onValueChange={(v) => setSplitMode(v as "QUICK" | "GRID" | "WIZARD")}>
            <TabsList className="mb-4">
              <TabsTrigger value="QUICK"><Zap className="w-3.5 h-3.5 mr-1.5" />Quick Split</TabsTrigger>
              <TabsTrigger value="GRID"><ListChecks className="w-3.5 h-3.5 mr-1.5" />Assign Grid</TabsTrigger>
              <TabsTrigger value="WIZARD"><ChevronRight className="w-3.5 h-3.5 mr-1.5" />Item Wizard</TabsTrigger>
            </TabsList>

            {/* ── Quick Split ──────────────────────────────────── */}
            <TabsContent value="QUICK">
              <div className="bg-white/5 border border-white/10 rounded-2xl p-6 space-y-5">
                <p className="text-slate-300 text-sm">
                  Select who shared this receipt. The total will be split evenly among them.
                </p>

                <div className="space-y-2">
                  {members.map((m) => {
                    const selected = selectedMemberIds.includes(m.user.id);
                    return (
                      <button
                        key={m.user.id}
                        onClick={() => {
                          setSelectedMemberIds((prev) =>
                            prev.includes(m.user.id)
                              ? prev.filter((id) => id !== m.user.id)
                              : [...prev, m.user.id]
                          );
                        }}
                        className={cn(
                          "w-full flex items-center gap-3 p-3 rounded-xl border transition-all",
                          selected
                            ? "bg-purple-600/20 border-purple-500/50 text-white"
                            : "bg-white/5 border-white/10 text-slate-400 hover:border-white/20"
                        )}
                      >
                        <div
                          className={cn(
                            "w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0",
                            generateAvatarColor(m.user.name ?? m.user.email)
                          )}
                        >
                          {getInitials(m.user.name ?? m.user.email)}
                        </div>
                        <span className="font-medium">
                          {m.user.name ?? m.user.email.split("@")[0]}
                        </span>
                        {selected && <CheckSquare className="w-4 h-4 text-purple-400 ml-auto" />}
                      </button>
                    );
                  })}
                </div>

                <Button
                  variant="brand"
                  className="w-full"
                  disabled={selectedMemberIds.length === 0}
                  onClick={applyQuickSplit}
                >
                  <Zap className="w-4 h-4" />
                  Split evenly among {selectedMemberIds.length} {selectedMemberIds.length === 1 ? "person" : "people"}
                </Button>
              </div>
            </TabsContent>

            {/* ── Assign Grid ──────────────────────────────────── */}
            <TabsContent value="GRID">
              <div className="bg-white/5 border border-white/10 rounded-2xl overflow-hidden">
                {/* Column headers */}
                <div className="flex items-center border-b border-white/10 p-3 gap-2">
                  <div className="flex-1 text-xs font-medium text-slate-400 uppercase tracking-wider">Item</div>
                  {members.map((m) => (
                    <div key={m.user.id} className="w-20 text-center">
                      <button
                        onClick={() => assignAll(m.user.id)}
                        title={`Select all for ${m.user.name}`}
                        className={cn(
                          "w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white mx-auto transition-all hover:ring-2 hover:ring-purple-400",
                          generateAvatarColor(m.user.name ?? m.user.email)
                        )}
                      >
                        {getInitials(m.user.name ?? m.user.email)}
                      </button>
                      <p className="text-xs text-slate-500 mt-1 truncate">
                        {(m.user.name ?? m.user.email.split("@")[0]).split(" ")[0]}
                      </p>
                    </div>
                  ))}
                  <div className="w-16 text-xs font-medium text-slate-400 text-right">Total</div>
                </div>

                {/* Item rows */}
                <div className="divide-y divide-white/5">
                  {receipt.lineItems.map((item, idx) => {
                    const itemAssignments = assignments[item.id] ?? {};
                    const hasRule = suggestions?.[item.id];
                    return (
                      <div key={item.id} className="flex items-center p-3 gap-2 hover:bg-white/3">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-white truncate">{item.name}</p>
                          <div className="flex items-center gap-2">
                            <p className="text-xs text-slate-500">
                              {item.quantity > 1 ? `×${item.quantity} ` : ""}
                            </p>
                            {hasRule && (
                              <Badge variant="purple" className="text-xs">rule</Badge>
                            )}
                            <button
                              onClick={() => copyPrevious(idx)}
                              className="text-xs text-slate-600 hover:text-slate-400 transition-colors"
                              title="Copy assignments from previous item"
                            >
                              same as prev
                            </button>
                          </div>
                        </div>

                        {members.map((m) => {
                          const assigned = !!itemAssignments[m.user.id];
                          return (
                            <div key={m.user.id} className="w-20 flex justify-center">
                              <button
                                onClick={() => toggleAssignee(item.id, m.user.id)}
                                className={cn(
                                  "w-8 h-8 rounded-lg border transition-all",
                                  assigned
                                    ? "bg-purple-600 border-purple-500 text-white"
                                    : "bg-white/5 border-white/10 text-transparent hover:border-purple-500/50"
                                )}
                              >
                                <CheckSquare className="w-4 h-4 mx-auto" />
                              </button>
                            </div>
                          );
                        })}

                        <div className="w-16 text-right">
                          <p className="text-sm font-medium text-white">
                            {formatCents(item.lineTotalCents)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </TabsContent>

            {/* ── Item Wizard ──────────────────────────────────── */}
            <TabsContent value="WIZARD">
              {receipt.lineItems[wizardStep] && (
                <div className="bg-white/5 border border-white/10 rounded-2xl p-6 space-y-5">
                  <div className="flex items-center justify-between">
                    <Badge variant="info">
                      {wizardStep + 1} of {receipt.lineItems.length}
                    </Badge>
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={wizardStep === 0}
                        onClick={() => setWizardStep((s) => s - 1)}
                      >
                        Prev
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={wizardStep === receipt.lineItems.length - 1}
                        onClick={() => setWizardStep((s) => s + 1)}
                      >
                        Next
                      </Button>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-xl font-semibold text-white">
                      {receipt.lineItems[wizardStep].name}
                    </h3>
                    <p className="text-2xl font-bold text-purple-400 mt-1">
                      {formatCents(receipt.lineItems[wizardStep].lineTotalCents)}
                    </p>
                  </div>

                  <p className="text-slate-400 text-sm">Who shared this?</p>

                  <div className="space-y-2">
                    {members.map((m) => {
                      const itemId = receipt.lineItems[wizardStep].id;
                      const selected = !!assignments[itemId]?.[m.user.id];
                      return (
                        <button
                          key={m.user.id}
                          onClick={() => toggleAssignee(itemId, m.user.id)}
                          className={cn(
                            "w-full flex items-center gap-3 p-3 rounded-xl border transition-all",
                            selected
                              ? "bg-purple-600/20 border-purple-500/50 text-white"
                              : "bg-white/5 border-white/10 text-slate-400 hover:border-white/20"
                          )}
                        >
                          <div
                            className={cn(
                              "w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0",
                              generateAvatarColor(m.user.name ?? m.user.email)
                            )}
                          >
                            {getInitials(m.user.name ?? m.user.email)}
                          </div>
                          <span className="font-medium">
                            {m.user.name ?? m.user.email.split("@")[0]}
                          </span>
                          {selected && <CheckSquare className="w-4 h-4 text-purple-400 ml-auto" />}
                        </button>
                      );
                    })}
                  </div>

                  {wizardStep === receipt.lineItems.length - 1 && (
                    <p className="text-sm text-emerald-400 text-center">
                      Last item! Review the summary and confirm.
                    </p>
                  )}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </div>

        {/* Right: summary + confirm */}
        <div className="space-y-4">
          <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
            <h3 className="text-sm font-medium text-slate-300 mb-4">Split summary</h3>

            {preview.length === 0 ? (
              <p className="text-slate-500 text-sm">Assign items to see the breakdown</p>
            ) : (
              <div className="space-y-3">
                {preview.map((ps) => {
                  const member = members.find((m) => m.user.id === ps.userId);
                  if (!member) return null;
                  return (
                    <div key={ps.userId} className="flex items-center gap-3">
                      <div
                        className={cn(
                          "w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0",
                          generateAvatarColor(member.user.name ?? member.user.email)
                        )}
                      >
                        {getInitials(member.user.name ?? member.user.email)}
                      </div>
                      <div className="flex-1">
                        <p className="text-sm text-white font-medium">
                          {member.user.name ?? member.user.email.split("@")[0]}
                        </p>
                        <p className="text-xs text-slate-500">
                          items {formatCents(ps.itemsCents)}
                          {ps.taxCents > 0 ? ` + tax ${formatCents(ps.taxCents)}` : ""}
                          {ps.tipCents > 0 ? ` + tip ${formatCents(ps.tipCents)}` : ""}
                        </p>
                      </div>
                      <p className="text-white font-semibold">{formatCents(ps.totalCents)}</p>
                    </div>
                  );
                })}

                <div className="pt-3 border-t border-white/10 flex items-center justify-between">
                  <span className="text-sm text-slate-400">Total</span>
                  <span className={cn("font-semibold", isBalanced ? "text-emerald-400" : "text-red-400")}>
                    {formatCents(totalAssigned)}
                    {!isBalanced && ` (need ${formatCents(grandTotal)})`}
                  </span>
                </div>
              </div>
            )}
          </div>

          {unassignedCount > 0 && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-sm text-amber-300">
              {unassignedCount} item{unassignedCount > 1 ? "s" : ""} not assigned yet
            </div>
          )}

          <Button
            variant="brand"
            size="lg"
            className="w-full"
            disabled={!isBalanced || preview.length === 0 || confirm.isLoading}
            onClick={handleConfirm}
          >
            {confirm.isLoading ? "Confirming…" : "Confirm & add to ledger"}
          </Button>

          <p className="text-xs text-slate-600 text-center">
            Tax and tip are prorated proportionally to each person's items.
          </p>
        </div>
      </div>
    </div>
  );
}
