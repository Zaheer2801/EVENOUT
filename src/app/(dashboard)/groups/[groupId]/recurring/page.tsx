"use client";

import { useState } from "react";
import { api } from "@/lib/trpc/client";
import { formatCents } from "@/lib/money";
import { cn, generateAvatarColor, getInitials } from "@/lib/utils";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/toaster";
import { CATEGORIES } from "@/lib/categories";
import { ArrowLeft, Plus, RefreshCcw, Trash2, Zap } from "lucide-react";
import Link from "next/link";

export default function RecurringPage({ params }: { params: { groupId: string } }) {
  const { groupId } = params;
  const [createOpen, setCreateOpen] = useState(false);

  const { data: expenses, refetch } = api.recurring.list.useQuery({ groupId });
  const { data: group } = api.groups.get.useQuery({ groupId });

  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [categorySlug, setCategorySlug] = useState("utilities");
  const [frequency, setFrequency] = useState<"WEEKLY" | "MONTHLY" | "YEARLY">("MONTHLY");
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [splitType, setSplitType] = useState<"EQUAL" | "PERCENTAGE" | "FIXED">("EQUAL");

  const create = api.recurring.create.useMutation({
    onSuccess: () => {
      toast({ title: "Recurring expense created" });
      setCreateOpen(false);
      setName("");
      setAmount("");
      refetch();
    },
    onError: (err) => toast({ title: "Failed", description: err.message, variant: "destructive" }),
  });

  const deleteExp = api.recurring.delete.useMutation({
    onSuccess: () => {
      toast({ title: "Expense deleted" });
      refetch();
    },
  });

  const generateCharge = api.recurring.generateCharge.useMutation({
    onSuccess: () => {
      toast({ title: "Charge generated!" });
      refetch();
    },
  });

  function handleCreate() {
    const cents = Math.round(parseFloat(amount) * 100);
    if (!name || isNaN(cents) || cents <= 0) return;
    create.mutate({ groupId, name, amountCents: cents, categorySlug, frequency, startDate, splitType });
  }

  const freqLabel: Record<string, string> = { WEEKLY: "Weekly", MONTHLY: "Monthly", YEARLY: "Yearly" };
  const freqIcon: Record<string, string> = { WEEKLY: "📅", MONTHLY: "🗓️", YEARLY: "📆" };

  return (
    <div className="p-8 max-w-3xl space-y-8">
      <Link href={`/groups/${groupId}`} className="flex items-center gap-2 text-slate-400 hover:text-white text-sm transition-colors">
        <ArrowLeft className="w-4 h-4" /> Back to group
      </Link>

      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Recurring expenses</h1>
          <p className="text-slate-400 text-sm mt-1">Rent, utilities, subscriptions — auto-charged each cycle</p>
        </div>
        <Button variant="brand" onClick={() => setCreateOpen(true)}>
          <Plus className="w-4 h-4" /> Add recurring
        </Button>
      </div>

      {!expenses?.length ? (
        <div className="border-2 border-dashed border-white/10 rounded-2xl p-12 text-center">
          <RefreshCcw className="w-10 h-10 text-slate-600 mx-auto mb-3" />
          <p className="text-slate-400 mb-4">No recurring expenses yet</p>
          <Button variant="brand" onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" /> Add your first
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {expenses.map((exp) => {
            const category = CATEGORIES.find((c) => c.slug === exp.category?.slug);
            const dueDate = new Date(exp.nextDueDate);
            const isOverdue = dueDate < new Date();
            return (
              <div key={exp.id} className="bg-white/5 border border-white/10 rounded-2xl p-5">
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 rounded-xl bg-purple-900/30 border border-purple-500/20 flex items-center justify-center text-2xl shrink-0">
                    {category?.icon ?? "💳"}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold text-white">{exp.name}</h3>
                      <Badge variant="purple">{freqLabel[exp.frequency]}</Badge>
                      {isOverdue && <Badge variant="warning">Due now</Badge>}
                    </div>
                    <p className="text-2xl font-bold text-white mt-1">{formatCents(exp.amountCents)}</p>
                    <div className="flex items-center gap-4 mt-2 text-xs text-slate-500">
                      <span>Next due: {format(dueDate, "MMM d, yyyy")}</span>
                      <span>Split: {exp.splitType === "EQUAL" ? "Equally" : exp.splitType === "PERCENTAGE" ? "By %" : "Fixed"}</span>
                      <span>{exp._count.charges} charges total</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      variant="brand-outline"
                      size="sm"
                      onClick={() => generateCharge.mutate({ recurringExpenseId: exp.id })}
                      disabled={generateCharge.isLoading}
                    >
                      <Zap className="w-3.5 h-3.5" />
                      Charge now
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => {
                        if (confirm("Delete this recurring expense?")) {
                          deleteExp.mutate({ id: exp.id });
                        }
                      }}
                      className="text-slate-500 hover:text-red-400"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>

                {/* Split rules preview */}
                {exp.splitRules.length > 0 && exp.splitType !== "EQUAL" && (
                  <div className="mt-3 pt-3 border-t border-white/10 flex flex-wrap gap-2">
                    {exp.splitRules.map((r) => {
                      const member = group?.members.find((m) => m.user.id === r.userId);
                      return (
                        <div key={r.userId} className="flex items-center gap-1.5 bg-white/5 rounded-lg px-2 py-1">
                          <div className={cn("w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold text-white", generateAvatarColor(member?.user.name ?? r.userId))}>
                            {getInitials(member?.user.name ?? r.userId)}
                          </div>
                          <span className="text-xs text-slate-300">
                            {member?.user.name?.split(" ")[0] ?? r.userId.slice(0, 6)}
                            {": "}
                            {exp.splitType === "PERCENTAGE"
                              ? `${((r.fraction ?? 0) * 100).toFixed(0)}%`
                              : formatCents(r.fixedAmountCents ?? 0)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Create dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add recurring expense</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <label className="block text-sm text-slate-400 mb-1.5">Name</label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Rent, Electricity, Netflix…" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-slate-400 mb-1.5">Amount</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">$</span>
                  <Input value={amount} onChange={(e) => setAmount(e.target.value)} className="pl-7" placeholder="0.00" type="number" min="0.01" step="0.01" />
                </div>
              </div>
              <div>
                <label className="block text-sm text-slate-400 mb-1.5">Frequency</label>
                <Select value={frequency} onValueChange={(v) => setFrequency(v as typeof frequency)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="WEEKLY">Weekly</SelectItem>
                    <SelectItem value="MONTHLY">Monthly</SelectItem>
                    <SelectItem value="YEARLY">Yearly</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-slate-400 mb-1.5">Category</label>
                <Select value={categorySlug} onValueChange={setCategorySlug}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.filter((c) => !c.parentSlug).map((c) => (
                      <SelectItem key={c.slug} value={c.slug}>{c.icon} {c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="block text-sm text-slate-400 mb-1.5">Split type</label>
                <Select value={splitType} onValueChange={(v) => setSplitType(v as typeof splitType)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="EQUAL">Equal split</SelectItem>
                    <SelectItem value="PERCENTAGE">By percentage</SelectItem>
                    <SelectItem value="FIXED">Fixed amounts</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <label className="block text-sm text-slate-400 mb-1.5">Start date</label>
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button variant="brand" onClick={handleCreate} disabled={create.isLoading}>
              {create.isLoading ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
