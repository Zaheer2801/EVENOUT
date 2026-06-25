"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { api } from "@/lib/trpc/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/toaster";
import { CATEGORIES } from "@/lib/categories";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue
} from "@/components/ui/select";
import { Plus, Trash2, Sparkles } from "lucide-react";

export default function SettingsPage() {
  const { data: session } = useSession();
  const [matchType, setMatchType] = useState<"ITEM_NAME" | "STORE_NAME" | "CATEGORY">("ITEM_NAME");
  const [matchValue, setMatchValue] = useState("");
  const [splitType, setSplitType] = useState<"EQUAL" | "PERCENTAGE" | "FIXED">("EQUAL");

  const { data: rules, refetch } = api.rules.list.useQuery({});
  const createRule = api.rules.create.useMutation({
    onSuccess: () => { toast({ title: "Rule saved" }); setMatchValue(""); refetch(); },
    onError: (err) => toast({ title: "Failed", description: err.message, variant: "destructive" }),
  });
  const deleteRule = api.rules.delete.useMutation({ onSuccess: () => refetch() });

  return (
    <div className="p-8 max-w-2xl space-y-10">
      <div>
        <h1 className="text-2xl font-bold text-white mb-1">Settings</h1>
        <p className="text-slate-400 text-sm">Manage your account and assignment rules</p>
      </div>

      {/* Profile */}
      <section>
        <h2 className="text-base font-semibold text-white mb-4">Profile</h2>
        <div className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-3">
          <div>
            <p className="text-sm text-slate-400">Email</p>
            <p className="text-white font-medium">{session?.user?.email}</p>
          </div>
          <div>
            <p className="text-sm text-slate-400">Name</p>
            <p className="text-white font-medium">{session?.user?.name ?? "—"}</p>
          </div>
        </div>
      </section>

      {/* Assignment rules */}
      <section>
        <div className="flex items-center gap-2 mb-4">
          <h2 className="text-base font-semibold text-white">Persistent assignment rules</h2>
          <Badge variant="purple"><Sparkles className="w-3 h-3 mr-1" />Smart</Badge>
        </div>
        <p className="text-slate-400 text-sm mb-4">
          When you upload a receipt, matching items are pre-assigned automatically.
          You can always override on the assignment screen.
        </p>

        {/* Create rule */}
        <div className="bg-white/5 border border-white/10 rounded-2xl p-5 mb-4 space-y-4">
          <h3 className="text-sm font-medium text-slate-300">New rule</h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1.5">Match on</label>
              <Select value={matchType} onValueChange={(v) => setMatchType(v as typeof matchType)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ITEM_NAME">Item name contains</SelectItem>
                  <SelectItem value="STORE_NAME">Store name contains</SelectItem>
                  <SelectItem value="CATEGORY">Category is</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1.5">
                {matchType === "CATEGORY" ? "Category" : "Value"}
              </label>
              {matchType === "CATEGORY" ? (
                <Select value={matchValue} onValueChange={setMatchValue}>
                  <SelectTrigger><SelectValue placeholder="Select category" /></SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((c) => (
                      <SelectItem key={c.slug} value={c.slug}>{c.icon} {c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  value={matchValue}
                  onChange={(e) => setMatchValue(e.target.value)}
                  placeholder={matchType === "ITEM_NAME" ? "e.g. milk" : "e.g. Walmart"}
                />
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-500 mb-1.5">Split with</label>
            <Select value={splitType} onValueChange={(v) => setSplitType(v as typeof splitType)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="EQUAL">All group members equally</SelectItem>
                <SelectItem value="PERCENTAGE">Custom percentages (set after)</SelectItem>
                <SelectItem value="FIXED">Fixed amounts (set after)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <Button
            variant="brand"
            size="sm"
            onClick={() => {
              if (!matchValue) return;
              createRule.mutate({
                matchType,
                matchValue,
                splitType,
                ruleShares: [{ userId: session?.user?.id ?? "" }],
              });
            }}
            disabled={createRule.isLoading || !matchValue}
          >
            <Plus className="w-4 h-4" />
            Save rule
          </Button>
        </div>

        {/* Rule list */}
        {!rules?.length ? (
          <p className="text-slate-500 text-sm text-center py-6">No rules yet</p>
        ) : (
          <div className="space-y-2">
            {rules.map((rule) => (
              <div key={rule.id} className="flex items-center gap-3 p-3 bg-white/5 border border-white/10 rounded-xl">
                <div className="flex-1">
                  <p className="text-sm text-white">
                    <span className="text-slate-400">
                      {rule.matchType === "ITEM_NAME" ? "Item contains" :
                       rule.matchType === "STORE_NAME" ? "Store contains" : "Category is"}
                    </span>{" "}
                    <span className="font-medium">&quot;{rule.matchValue}&quot;</span>
                    <span className="text-slate-400"> → </span>
                    <span className="text-purple-400">{rule.splitType === "EQUAL" ? "equal split" : rule.splitType.toLowerCase()}</span>
                  </p>
                </div>
                <button
                  onClick={() => deleteRule.mutate({ id: rule.id })}
                  className="p-1.5 text-slate-600 hover:text-red-400 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
