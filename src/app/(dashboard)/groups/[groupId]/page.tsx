"use client";

import { useState } from "react";
import { api } from "@/lib/trpc/client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { formatCents } from "@/lib/money";
import { cn, generateAvatarColor, getInitials } from "@/lib/utils";
import { format } from "date-fns";
import { toast } from "@/components/ui/toaster";
import {
  Receipt, RefreshCcw, BarChart2, BookOpen, UserPlus, Settings, ArrowUpRight, Plus,
  MoreHorizontal, Pencil, Trash2
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default function GroupPage({ params }: { params: { groupId: string } }) {
  const { groupId } = params;
  const { data: session } = useSession();
  const router = useRouter();
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const { data: group, isLoading: groupLoading } = api.groups.get.useQuery({ groupId });
  const { data: receipts, refetch: refetchReceipts } = api.receipts.list.useQuery({ groupId, limit: 5 });
  const { data: balances } = api.ledger.balances.useQuery({ groupId });
  const { data: simplified } = api.ledger.simplifiedDebts.useQuery({ groupId });

  const deleteReceipt = api.receipts.delete.useMutation({
    onSuccess: () => {
      toast({ title: "Receipt deleted" });
      refetchReceipts();
    },
    onError: (err) => toast({ title: "Delete failed", description: err.message, variant: "destructive" }),
  });

  function handleDelete(receiptId: string) {
    if (!confirm("Delete this receipt? This cannot be undone.")) return;
    setDeletingId(receiptId);
    deleteReceipt.mutate({ receiptId }, { onSettled: () => setDeletingId(null) });
  }

  if (groupLoading) {
    return (
      <div className="p-8 space-y-6">
        <div className="h-8 w-48 bg-white/5 rounded-xl animate-pulse" />
        <div className="grid grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-16 bg-white/5 rounded-xl animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (!group) return <div className="p-8 text-red-400">Group not found.</div>;

  const myBalance = balances?.find((b) => b.user.id === session?.user?.id);

  const navLinks = [
    { href: `/groups/${groupId}/receipts/new`, icon: Receipt, label: "Add receipt", primary: true },
    { href: `/groups/${groupId}/recurring`, icon: RefreshCcw, label: "Recurring" },
    { href: `/groups/${groupId}/insights`, icon: BarChart2, label: "Insights" },
    { href: `/groups/${groupId}/ledger`, icon: BookOpen, label: "Ledger" },
  ];

  return (
    <div className="p-8 max-w-5xl space-y-8">
      {/* Header */}
      <div className="flex items-start gap-4">
        <div className="w-14 h-14 rounded-2xl bg-purple-900/40 border border-purple-500/20 flex items-center justify-center text-3xl shrink-0">
          {group.emoji ?? "👥"}
        </div>
        <div className="flex-1 min-w-0">
          <h1 className="text-3xl font-bold text-white">{group.name}</h1>
          {group.description && (
            <p className="text-slate-400 mt-0.5">{group.description}</p>
          )}
          <p className="text-xs text-slate-600 mt-1">
            {group.members.length} members · {group.currency}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {group.myRole === "ADMIN" && (
            <Link
              href={`/groups/${groupId}/settings`}
              className="p-2 text-slate-400 hover:text-white hover:bg-white/10 rounded-xl transition-colors"
            >
              <Settings className="w-4 h-4" />
            </Link>
          )}
          {group.myRole === "ADMIN" && (
            <Link
              href={`/groups/${groupId}/invite`}
              className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-purple-400 border border-purple-500/30 hover:bg-purple-500/10 rounded-xl transition-colors"
            >
              <UserPlus className="w-4 h-4" />
              Invite
            </Link>
          )}
        </div>
      </div>

      {/* Action buttons */}
      <div className="flex flex-wrap gap-3">
        {navLinks.map(({ href, icon: Icon, label, primary }) => (
          <Link
            key={href}
            href={href}
            className={cn(
              "flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-colors",
              primary
                ? "bg-purple-600 hover:bg-purple-500 text-white"
                : "bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white"
            )}
          >
            <Icon className="w-4 h-4" />
            {label}
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Your balance */}
        <div className="lg:col-span-1 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Your balance</CardTitle>
            </CardHeader>
            <CardContent>
              {myBalance ? (
                <div>
                  <p className={cn(
                    "text-3xl font-bold",
                    (myBalance.balanceCents ?? 0) >= 0 ? "text-emerald-400" : "text-red-400"
                  )}>
                    {(myBalance.balanceCents ?? 0) >= 0 ? "+" : ""}{formatCents(Math.abs(myBalance.balanceCents ?? 0))}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {(myBalance.balanceCents ?? 0) >= 0 ? "You are owed" : "You owe"}
                  </p>
                </div>
              ) : (
                <p className="text-slate-400 text-sm">Settled up!</p>
              )}
            </CardContent>
          </Card>

          {/* Simplified debts */}
          {simplified && simplified.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Who pays whom</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {simplified.map((debt, i) => (
                  <div key={i} className="flex items-center gap-2 text-sm">
                    <div className={cn("w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0", generateAvatarColor(debt.from.name ?? debt.from.email))}>
                      {getInitials(debt.from.name ?? debt.from.email)}
                    </div>
                    <ArrowUpRight className="w-3 h-3 text-slate-500 shrink-0" />
                    <div className={cn("w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0", generateAvatarColor(debt.to.name ?? debt.to.email))}>
                      {getInitials(debt.to.name ?? debt.to.email)}
                    </div>
                    <span className="text-slate-300 flex-1 truncate">
                      {debt.from.name ?? debt.from.email.split("@")[0]} pays{" "}
                      {debt.to.name ?? debt.to.email.split("@")[0]}
                    </span>
                    <span className="font-semibold text-white">{formatCents(debt.amountCents)}</span>
                  </div>
                ))}
                <Link
                  href={`/groups/${groupId}/ledger`}
                  className="block text-center text-xs text-purple-400 hover:text-purple-300 pt-1 transition-colors"
                >
                  Settle up →
                </Link>
              </CardContent>
            </Card>
          )}

          {/* Members */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-base">Members ({group.members.length})</CardTitle>
              {group.myRole === "ADMIN" && (
                <Link
                  href={`/groups/${groupId}/invite`}
                  className="flex items-center gap-1 text-xs text-purple-400 hover:text-purple-300 transition-colors"
                >
                  <UserPlus className="w-3.5 h-3.5" /> Add member
                </Link>
              )}
            </CardHeader>
            <CardContent className="space-y-3">
              {group.members.map((m) => {
                const bal = balances?.find((b) => b.user.id === m.user.id);
                return (
                  <div key={m.user.id} className="flex items-center gap-3">
                    <div className={cn("w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0", generateAvatarColor(m.user.name ?? m.user.email))}>
                      {getInitials(m.user.name ?? m.user.email)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-white font-medium truncate">
                        {m.user.name ?? m.user.email.split("@")[0]}
                      </p>
                      <p className="text-xs text-slate-600 truncate">{m.user.email}</p>
                      {m.role === "ADMIN" && (
                        <Badge variant="purple" className="text-xs">Admin</Badge>
                      )}
                    </div>
                    {bal && bal.balanceCents !== 0 && (
                      <span className={cn("text-xs font-medium", bal.balanceCents > 0 ? "text-emerald-400" : "text-red-400")}>
                        {bal.balanceCents > 0 ? "+" : ""}{formatCents(Math.abs(bal.balanceCents))}
                      </span>
                    )}
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>

        {/* Recent receipts */}
        <div className="lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-white">Recent receipts</h2>
            <Link href={`/groups/${groupId}/receipts/new`} className="flex items-center gap-1.5 text-sm text-purple-400 hover:text-purple-300 transition-colors">
              <Plus className="w-4 h-4" /> Add
            </Link>
          </div>

          {!receipts?.receipts.length ? (
            <Card className="border-dashed">
              <CardContent className="p-10 text-center">
                <Receipt className="w-10 h-10 text-slate-600 mx-auto mb-3" />
                <p className="text-slate-400 mb-4">No receipts yet</p>
                <Link
                  href={`/groups/${groupId}/receipts/new`}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-sm font-medium rounded-xl transition-colors"
                >
                  <Plus className="w-4 h-4" /> Upload your first receipt
                </Link>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-2">
              {receipts.receipts.map((receipt) => (
                <Card key={receipt.id} className="hover:bg-white/8 transition-colors">
                  <CardContent className="p-4 flex items-center gap-4">
                    {/* Clickable left section → review/ledger */}
                    <Link
                      href={`/groups/${groupId}/receipts/${receipt.id}/review`}
                      className="flex items-center gap-4 flex-1 min-w-0"
                    >
                      {receipt.imageUrl ? (
                        <div className="w-12 h-12 rounded-xl overflow-hidden bg-white/5 shrink-0">
                          <img src={receipt.imageUrl} alt="" className="w-full h-full object-cover" />
                        </div>
                      ) : (
                        <div className="w-12 h-12 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                          <Receipt className="w-5 h-5 text-slate-500" />
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-white truncate">
                          {receipt.storeName ?? "Receipt"}
                        </p>
                        <div className="flex items-center gap-2 mt-0.5">
                          <p className="text-xs text-slate-500">
                            {format(new Date(receipt.createdAt), "MMM d, yyyy")}
                          </p>
                          <span className="text-slate-700">·</span>
                          <p className="text-xs text-slate-500">{receipt._count.lineItems} items</p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-semibold text-white">
                          {receipt.grandTotalCents ? formatCents(receipt.grandTotalCents) : "—"}
                        </p>
                        <Badge
                          variant={
                            receipt.status === "CONFIRMED" ? "success" :
                            receipt.status === "OCR_FAILED" ? "warning" : "info"
                          }
                          className="mt-1 text-xs"
                        >
                          {receipt.status === "CONFIRMED" ? "Split" :
                           receipt.status === "REVIEWING" ? "Review" :
                           receipt.status === "OCR_DONE" ? "Assign" :
                           receipt.status === "OCR_FAILED" ? "Manual" :
                           receipt.status}
                        </Badge>
                      </div>
                    </Link>

                    {/* ⋯ action menu */}
                    <div className="relative shrink-0">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuOpenId(menuOpenId === receipt.id ? null : receipt.id);
                        }}
                        className="p-1.5 text-slate-500 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </button>

                      {menuOpenId === receipt.id && (
                        <>
                          {/* click-away overlay */}
                          <div
                            className="fixed inset-0 z-10"
                            onClick={() => setMenuOpenId(null)}
                          />
                          <div className="absolute right-0 top-8 z-20 w-36 bg-slate-800 border border-white/10 rounded-xl shadow-xl overflow-hidden">
                            <Link
                              href={`/groups/${groupId}/receipts/${receipt.id}/review`}
                              onClick={() => setMenuOpenId(null)}
                              className="flex items-center gap-2 px-3 py-2 text-sm text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" /> Edit
                            </Link>
                            <button
                              onClick={() => { setMenuOpenId(null); handleDelete(receipt.id); }}
                              disabled={deletingId === receipt.id}
                              className="flex items-center gap-2 px-3 py-2 text-sm text-red-400 hover:bg-red-500/10 transition-colors w-full disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              {deletingId === receipt.id ? "Deleting…" : "Delete"}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
