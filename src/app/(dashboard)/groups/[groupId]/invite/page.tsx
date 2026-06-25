"use client";

import { useState } from "react";
import { api } from "@/lib/trpc/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import { ArrowLeft, UserPlus, CheckCircle } from "lucide-react";
import Link from "next/link";

export default function InvitePage({ params }: { params: { groupId: string } }) {
  const { groupId } = params;
  const [email, setEmail] = useState("");
  const [result, setResult] = useState<{ type: "added" | "invited"; email: string } | null>(null);

  const invite = api.groups.invite.useMutation({
    onSuccess: (data) => {
      setResult(data);
      setEmail("");
    },
    onError: (err) => toast({ title: "Failed", description: err.message, variant: "destructive" }),
  });

  return (
    <div className="p-8 max-w-lg">
      <Link href={`/groups/${groupId}`} className="flex items-center gap-2 text-slate-400 hover:text-white text-sm mb-8 transition-colors">
        <ArrowLeft className="w-4 h-4" /> Back to group
      </Link>

      <h1 className="text-2xl font-bold text-white mb-2">Invite a member</h1>
      <p className="text-slate-400 text-sm mb-8">
        Enter their email address. If they already have an account they'll be added immediately; otherwise they'll receive an invitation link.
      </p>

      {result && (
        <div className="mb-6 p-4 rounded-xl bg-emerald-900/20 border border-emerald-500/30 flex items-center gap-3">
          <CheckCircle className="w-5 h-5 text-emerald-400 shrink-0" />
          <p className="text-emerald-300 text-sm">
            {result.type === "added"
              ? `${result.email} was added to the group!`
              : `Invitation sent to ${result.email}`}
          </p>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (email) invite.mutate({ groupId, email });
        }}
        className="space-y-4"
      >
        <div>
          <label className="block text-sm text-slate-400 mb-1.5">Email address</label>
          <Input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="friend@example.com"
          />
        </div>

        <Button type="submit" variant="brand" className="w-full" disabled={invite.isLoading}>
          <UserPlus className="w-4 h-4" />
          {invite.isLoading ? "Sending…" : "Send invite"}
        </Button>
      </form>
    </div>
  );
}
