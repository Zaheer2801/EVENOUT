"use client";

import { useState } from "react";
import { api } from "@/lib/trpc/client";
import { useSession } from "next-auth/react";
import { formatCents } from "@/lib/money";
import { cn, generateAvatarColor, getInitials } from "@/lib/utils";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import { ArrowLeft, HandCoins, ArrowUpRight, ArrowDownLeft, CheckCircle } from "lucide-react";
import Link from "next/link";

export default function LedgerPage({ params }: { params: { groupId: string } }) {
  const { groupId } = params;
  const { data: session } = useSession();
  const [settleOpen, setSettleOpen] = useState(false);
  const [settleTarget, setSettleTarget] = useState<{ userId: string; name: string; amount: number } | null>(null);
  const [settleAmount, setSettleAmount] = useState("");
  const [settleMethod, setSettleMethod] = useState("cash");
  const [settleNote, setSettleNote] = useState("");

  const { data: entries, refetch: refetchEntries } = api.ledger.list.useQuery({ groupId, limit: 50 });
  const { data: balances, refetch: refetchBalances } = api.ledger.balances.useQuery({ groupId });
  const { data: simplified, refetch: refetchSimplified } = api.ledger.simplifiedDebts.useQuery({ groupId });

  const settle = api.ledger.settle.useMutation({
    onSuccess: () => {
      toast({ title: "Settlement recorded!", variant: "success" });
      setSettleOpen(false);
      refetchEntries();
      refetchBalances();
      refetchSimplified();
    },
    onError: (err) => toast({ title: "Failed", description: err.message, variant: "destructive" }),
  });

  function openSettle(userId: string, name: string, amount: number) {
    setSettleTarget({ userId, name, amount });
    setSettleAmount((amount / 100).toFixed(2));
    setSettleOpen(true);
  }

  function handleSettle() {
    if (!settleTarget) return;
    const cents = Math.round(parseFloat(settleAmount) * 100);
    if (cents <= 0 || isNaN(cents)) return;
    settle.mutate({
      groupId,
      toUserId: settleTarget.userId,
      amountCents: cents,
      method: settleMethod,
      notes: settleNote || undefined,
    });
  }

  return (
    <div className="p-8 max-w-4xl space-y-8">
      <Link href={`/groups/${groupId}`} className="flex items-center gap-2 text-slate-400 hover:text-white text-sm transition-colors">
        <ArrowLeft className="w-4 h-4" /> Back to group
      </Link>

      <h1 className="text-2xl font-bold text-white">Ledger</h1>

      {/* Simplified debts */}
      {simplified && simplified.length > 0 && (
        <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
          <h2 className="text-base font-semibold text-white mb-4">Settle up</h2>
          <div className="space-y-3">
            {simplified.map((debt, i) => (
              <div key={i} className="flex items-center gap-4 p-3 rounded-xl bg-white/3 border border-white/5">
                <div className={cn("w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0", generateAvatarColor(debt.from.name ?? debt.from.email))}>
                  {getInitials(debt.from.name ?? debt.from.email)}
                </div>
                <ArrowUpRight className="w-4 h-4 text-slate-500 shrink-0" />
                <div className={cn("w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0", generateAvatarColor(debt.to.name ?? debt.to.email))}>
                  {getInitials(debt.to.name ?? debt.to.email)}
                </div>
                <div className="flex-1">
                  <p className="text-sm text-white">
                    <span className="font-medium">{debt.from.name ?? debt.from.email.split("@")[0]}</span>
                    {" → "}
                    <span className="font-medium">{debt.to.name ?? debt.to.email.split("@")[0]}</span>
                  </p>
                </div>
                <p className="text-white font-semibold">{formatCents(debt.amountCents)}</p>
                {debt.from.id === session?.user?.id && (
                  <Button
                    size="sm"
                    variant="brand-outline"
                    onClick={() => openSettle(debt.to.id, debt.to.name ?? debt.to.email.split("@")[0], debt.amountCents)}
                  >
                    <HandCoins className="w-3.5 h-3.5" />
                    Settle
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Balances grid */}
      {balances && (
        <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
          <h2 className="text-base font-semibold text-white mb-4">Net balances</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {balances.map((b) => (
              <div key={b.user.id} className={cn("p-3 rounded-xl border", b.balanceCents > 0 ? "bg-emerald-900/20 border-emerald-500/20" : b.balanceCents < 0 ? "bg-red-900/20 border-red-500/20" : "bg-white/5 border-white/10")}>
                <div className="flex items-center gap-2 mb-2">
                  <div className={cn("w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0", generateAvatarColor(b.user.name ?? b.user.email))}>
                    {getInitials(b.user.name ?? b.user.email)}
                  </div>
                  <p className="text-xs text-white font-medium truncate">
                    {b.user.name ?? b.user.email.split("@")[0]}
                  </p>
                </div>
                <p className={cn("text-lg font-bold", b.balanceCents > 0 ? "text-emerald-400" : b.balanceCents < 0 ? "text-red-400" : "text-slate-400")}>
                  {b.balanceCents === 0 ? "Settled" : `${b.balanceCents > 0 ? "+" : ""}${formatCents(Math.abs(b.balanceCents))}`}
                </p>
                {b.balanceCents !== 0 && (
                  <p className="text-xs text-slate-500 mt-0.5">
                    {b.balanceCents > 0 ? "is owed" : "owes"}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* All entries */}
      <div>
        <h2 className="text-base font-semibold text-white mb-4">All transactions</h2>
        <div className="space-y-2">
          {!entries?.entries.length ? (
            <p className="text-slate-500 text-sm py-8 text-center">No transactions yet.</p>
          ) : (
            entries.entries.map((entry) => (
              <div key={entry.id} className="bg-white/5 border border-white/10 rounded-xl p-4 flex items-start gap-4">
                <div className={cn("w-10 h-10 rounded-xl flex items-center justify-center text-base shrink-0", entry.receipt ? "bg-blue-900/30" : "bg-purple-900/30")}>
                  {entry.receipt ? "🧾" : entry.category?.name === "Rent" ? "🏠" : "💳"}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-white font-medium">{entry.description}</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Paid by {entry.payer.name ?? entry.payer.id.slice(0, 8)} ·{" "}
                    {format(new Date(entry.entryDate), "MMM d, yyyy")}
                  </p>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {entry.shares.map((s) => (
                      <Badge
                        key={s.id}
                        variant={s.settled ? "success" : s.userId === session?.user?.id ? "warning" : "info"}
                        className="text-xs"
                      >
                        {s.user?.name?.split(" ")[0] ?? s.userId.slice(0, 6)} {formatCents(s.amountCents)}
                        {s.settled && " ✓"}
                      </Badge>
                    ))}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-white font-semibold">{formatCents(entry.amountCents)}</p>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Settle up dialog */}
      <Dialog open={settleOpen} onOpenChange={setSettleOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Settle up with {settleTarget?.name}</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <label className="block text-sm text-slate-400 mb-1.5">Amount</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">$</span>
                <Input value={settleAmount} onChange={(e) => setSettleAmount(e.target.value)} className="pl-7" type="number" min="0.01" step="0.01" />
              </div>
            </div>

            <div>
              <label className="block text-sm text-slate-400 mb-1.5">Method</label>
              <select
                value={settleMethod}
                onChange={(e) => setSettleMethod(e.target.value)}
                className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-2.5 text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
              >
                {["cash", "bank_transfer", "upi", "venmo", "paypal", "other"].map((m) => (
                  <option key={m} value={m} className="bg-slate-900 capitalize">{m.replace("_", " ")}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm text-slate-400 mb-1.5">Note (optional)</label>
              <Input value={settleNote} onChange={(e) => setSettleNote(e.target.value)} placeholder="e.g. Paid via bank transfer on 12/01" />
            </div>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setSettleOpen(false)}>Cancel</Button>
            <Button variant="brand" onClick={handleSettle} disabled={settle.isLoading}>
              {settle.isLoading ? "Recording…" : "Record payment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
