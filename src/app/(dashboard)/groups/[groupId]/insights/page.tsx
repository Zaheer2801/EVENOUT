"use client";

import { useState } from "react";
import { api } from "@/lib/trpc/client";
import { useSession } from "next-auth/react";
import { formatCents } from "@/lib/money";
import { getCategoryBySlug, CATEGORIES } from "@/lib/categories";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, Legend,
} from "recharts";

const CHART_COLORS = [
  "#8b5cf6", "#06b6d4", "#10b981", "#f59e0b", "#ef4444",
  "#ec4899", "#3b82f6", "#a855f7", "#14b8a6", "#f97316",
];

function formatK(value: number): string {
  const dollars = value / 100;
  return dollars >= 1000 ? `$${(dollars / 1000).toFixed(1)}k` : `$${dollars.toFixed(0)}`;
}

export default function InsightsPage({ params }: { params: { groupId: string } }) {
  const { groupId } = params;
  const { data: session } = useSession();
  const [months, setMonths] = useState(6);

  const { data: groupSpend, isLoading } = api.insights.groupSpend.useQuery({ groupId, months });
  const { data: personSpend } = api.insights.personSpend.useQuery(
    { groupId, userId: session?.user?.id ?? "", months },
    { enabled: !!session?.user?.id }
  );
  const { data: group } = api.groups.get.useQuery({ groupId });

  const categoryData = (groupSpend?.categoryBreakdown ?? []).map((c) => {
    const def = getCategoryBySlug(c.slug);
    return {
      name: def ? `${def.icon} ${def.name}` : c.slug,
      value: c.cents,
      color: def?.color ?? "#94a3b8",
    };
  });

  return (
    <div className="p-8 max-w-5xl space-y-8">
      <Link href={`/groups/${groupId}`} className="flex items-center gap-2 text-slate-400 hover:text-white text-sm transition-colors">
        <ArrowLeft className="w-4 h-4" /> Back to group
      </Link>

      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-white">Spend insights</h1>
        <select
          value={months}
          onChange={(e) => setMonths(Number(e.target.value))}
          className="bg-white/10 border border-white/20 rounded-xl px-3 py-1.5 text-white text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
        >
          {[1, 3, 6, 12].map((m) => (
            <option key={m} value={m} className="bg-slate-900">Last {m} month{m > 1 ? "s" : ""}</option>
          ))}
        </select>
      </div>

      {isLoading ? (
        <div className="h-64 bg-white/5 rounded-2xl animate-pulse" />
      ) : (
        <>
          {/* Summary cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
              <p className="text-sm text-slate-400 mb-1">Group total</p>
              <p className="text-3xl font-bold text-white">{formatCents(groupSpend?.totalCents ?? 0)}</p>
              <p className="text-xs text-slate-500 mt-1">Last {months} months</p>
            </div>
            <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
              <p className="text-sm text-slate-400 mb-1">Your spend</p>
              <p className="text-3xl font-bold text-purple-400">{formatCents(personSpend?.totalCents ?? 0)}</p>
              <p className="text-xs text-slate-500 mt-1">Settled: {formatCents(personSpend?.settledCents ?? 0)}</p>
            </div>
            <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
              <p className="text-sm text-slate-400 mb-1">You still owe</p>
              <p className="text-3xl font-bold text-red-400">{formatCents(personSpend?.outstandingCents ?? 0)}</p>
              <p className="text-xs text-slate-500 mt-1">Across all expenses</p>
            </div>
          </div>

          {/* Monthly trend */}
          {groupSpend?.monthlyTrend && groupSpend.monthlyTrend.length > 1 && (
            <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
              <h2 className="text-base font-semibold text-white mb-4">Monthly spend</h2>
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={groupSpend.monthlyTrend.map((d) => ({ ...d, dollars: d.totalCents / 100 }))}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#ffffff10" />
                  <XAxis dataKey="month" tick={{ fill: "#94a3b8", fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis tickFormatter={formatK} tick={{ fill: "#94a3b8", fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(v: number) => [`$${v.toFixed(2)}`, "Total"]}
                    contentStyle={{ background: "#1e293b", border: "1px solid #ffffff20", borderRadius: "12px" }}
                    labelStyle={{ color: "#fff" }}
                  />
                  <Bar dataKey="dollars" fill="#8b5cf6" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Category pie */}
            {categoryData.length > 0 && (
              <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
                <h2 className="text-base font-semibold text-white mb-4">By category</h2>
                <ResponsiveContainer width="100%" height={240}>
                  <PieChart>
                    <Pie
                      data={categoryData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      outerRadius={80}
                      label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                      labelLine={false}
                    >
                      {categoryData.map((_, i) => (
                        <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(v: number) => [formatCents(v), "Spend"]}
                      contentStyle={{ background: "#1e293b", border: "1px solid #ffffff20", borderRadius: "12px" }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}

            {/* Category list */}
            <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
              <h2 className="text-base font-semibold text-white mb-4">Category breakdown</h2>
              <div className="space-y-3">
                {groupSpend?.categoryBreakdown.map((c, i) => {
                  const def = getCategoryBySlug(c.slug);
                  const pct = groupSpend.totalCents > 0 ? (c.cents / groupSpend.totalCents) * 100 : 0;
                  return (
                    <div key={c.slug}>
                      <div className="flex items-center justify-between mb-1">
                        <div className="flex items-center gap-2">
                          <span>{def?.icon ?? "📦"}</span>
                          <span className="text-sm text-white">{def?.name ?? c.slug}</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-xs text-slate-500">{pct.toFixed(1)}%</span>
                          <span className="text-sm font-medium text-white">{formatCents(c.cents)}</span>
                        </div>
                      </div>
                      <div className="h-1.5 rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: CHART_COLORS[i % CHART_COLORS.length],
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
