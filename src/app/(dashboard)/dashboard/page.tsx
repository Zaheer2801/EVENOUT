"use client";

import { useSession } from "next-auth/react";
import { api } from "@/lib/trpc/client";
import { formatCents } from "@/lib/money";
import { cn, generateAvatarColor, getInitials } from "@/lib/utils";
import { format } from "date-fns";
import Link from "next/link";
import { ArrowUpRight, ArrowDownRight, Plus, Receipt, Users, RefreshCcw } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function DashboardPage() {
  const { data: session } = useSession();
  const { data: summary, isLoading } = api.insights.dashboardSummary.useQuery();
  const { data: groups } = api.groups.list.useQuery();

  if (isLoading) {
    return (
      <div className="p-8 space-y-6">
        <div className="h-8 w-40 bg-white/5 rounded-xl animate-pulse" />
        <div className="grid grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-32 bg-white/5 rounded-2xl animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const name = session?.user?.name?.split(" ")[0] ?? "there";
  const net = summary?.netCents ?? 0;

  return (
    <div className="p-8 space-y-8 max-w-6xl">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-3xl font-bold text-white">Hey, {name} 👋</h1>
          <p className="text-slate-400 mt-1">Here's your expense summary.</p>
        </div>
        <Link
          href="/groups"
          className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-sm font-medium rounded-xl transition-colors"
        >
          <Plus className="w-4 h-4" />
          New group
        </Link>
      </div>

      {/* Balance cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className={cn("border-0", net >= 0 ? "bg-emerald-900/20 border border-emerald-500/20" : "bg-red-900/20 border border-red-500/20")}>
          <CardContent className="p-6">
            <p className="text-sm text-slate-400 mb-2">Net balance</p>
            <p className={cn("text-3xl font-bold", net >= 0 ? "text-emerald-400" : "text-red-400")}>
              {net >= 0 ? "+" : ""}{formatCents(Math.abs(net))}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {net >= 0 ? "You are owed overall" : "You owe overall"}
            </p>
          </CardContent>
        </Card>

        <Card className="bg-emerald-900/10 border border-emerald-500/10">
          <CardContent className="p-6">
            <div className="flex items-center gap-2 mb-2">
              <ArrowDownRight className="w-4 h-4 text-emerald-400" />
              <p className="text-sm text-slate-400">You are owed</p>
            </div>
            <p className="text-3xl font-bold text-emerald-400">
              {formatCents(summary?.totalOwedCents ?? 0)}
            </p>
          </CardContent>
        </Card>

        <Card className="bg-red-900/10 border border-red-500/10">
          <CardContent className="p-6">
            <div className="flex items-center gap-2 mb-2">
              <ArrowUpRight className="w-4 h-4 text-red-400" />
              <p className="text-sm text-slate-400">You owe</p>
            </div>
            <p className="text-3xl font-bold text-red-400">
              {formatCents(summary?.totalOweCents ?? 0)}
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Groups */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-white">Your groups</h2>
            <Link href="/groups" className="text-sm text-purple-400 hover:text-purple-300">
              View all
            </Link>
          </div>

          {!groups?.length ? (
            <Card className="border-dashed">
              <CardContent className="p-8 text-center">
                <Users className="w-10 h-10 text-slate-600 mx-auto mb-3" />
                <p className="text-slate-400 mb-4">No groups yet</p>
                <Link
                  href="/groups/new"
                  className="inline-flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-sm font-medium rounded-xl transition-colors"
                >
                  <Plus className="w-4 h-4" /> Create a group
                </Link>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {groups.slice(0, 5).map((group) => (
                <Link key={group.id} href={`/groups/${group.id}`}>
                  <Card className="hover:bg-white/8 transition-colors cursor-pointer">
                    <CardContent className="p-4 flex items-center gap-4">
                      <div className="w-10 h-10 rounded-xl bg-purple-900/40 border border-purple-500/20 flex items-center justify-center text-xl shrink-0">
                        {group.emoji ?? "👥"}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-white">{group.name}</p>
                        <p className="text-xs text-slate-500">
                          {group.members.length} member{group.members.length !== 1 ? "s" : ""}
                        </p>
                      </div>
                      <div className="flex -space-x-1.5">
                        {group.members.slice(0, 4).map((m) => (
                          <div
                            key={m.user.id}
                            className={cn(
                              "w-7 h-7 rounded-full border-2 border-slate-900 flex items-center justify-center text-xs font-bold text-white",
                              generateAvatarColor(m.user.name ?? m.user.email)
                            )}
                            title={m.user.name ?? m.user.email}
                          >
                            {getInitials(m.user.name ?? m.user.email)}
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* Recent activity */}
        <div>
          <h2 className="text-lg font-semibold text-white mb-4">Recent activity</h2>
          {!summary?.recentEntries.length ? (
            <Card className="border-dashed">
              <CardContent className="p-8 text-center">
                <Receipt className="w-10 h-10 text-slate-600 mx-auto mb-3" />
                <p className="text-slate-400">No expenses yet</p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-2">
              {summary.recentEntries.map((entry) => (
                <Link key={entry.id} href={`/groups/${entry.groupId}`}>
                  <Card className="hover:bg-white/8 transition-colors cursor-pointer">
                    <CardContent className="p-4 flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-base shrink-0">
                        {entry.category ? "🏷️" : "🧾"}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-white truncate">
                          {entry.description}
                        </p>
                        <p className="text-xs text-slate-500">
                          {entry.group.emoji} {entry.group.name} ·{" "}
                          {format(new Date(entry.entryDate), "MMM d")}
                        </p>
                      </div>
                      <p className="text-sm font-semibold text-white shrink-0">
                        {formatCents(entry.amountCents)}
                      </p>
                    </CardContent>
                  </Card>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
