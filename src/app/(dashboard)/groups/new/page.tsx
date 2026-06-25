"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/trpc/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";

const EMOJIS = ["👥", "🏠", "✈️", "🎉", "🍕", "🏋️", "🎮", "🚗", "🌊", "🏕️", "💼", "🎓"];

export default function NewGroupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [emoji, setEmoji] = useState("👥");
  const [currency, setCurrency] = useState("USD");

  const create = api.groups.create.useMutation({
    onSuccess: (group) => {
      router.push(`/groups/${group.id}`);
    },
    onError: (err) => {
      toast({ title: "Failed to create group", description: err.message, variant: "destructive" });
    },
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    create.mutate({ name: name.trim(), description: description.trim() || undefined, emoji, currency });
  }

  return (
    <div className="p-8 max-w-xl">
      <Link href="/groups" className="flex items-center gap-2 text-slate-400 hover:text-white text-sm mb-8 transition-colors">
        <ArrowLeft className="w-4 h-4" /> Back to groups
      </Link>

      <h1 className="text-2xl font-bold text-white mb-6">Create a new group</h1>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Emoji picker */}
        <div>
          <label className="block text-sm text-slate-400 mb-2">Group icon</label>
          <div className="flex flex-wrap gap-2">
            {EMOJIS.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => setEmoji(e)}
                className={`w-10 h-10 rounded-xl text-xl transition-all ${
                  emoji === e
                    ? "bg-purple-600 ring-2 ring-purple-400"
                    : "bg-white/5 hover:bg-white/10 border border-white/10"
                }`}
              >
                {e}
              </button>
            ))}
          </div>
        </div>

        {/* Name */}
        <div>
          <label className="block text-sm text-slate-400 mb-1.5" htmlFor="name">
            Group name <span className="text-red-400">*</span>
          </label>
          <Input
            id="name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Apartment, Goa Trip, Office Lunch…"
            maxLength={80}
          />
        </div>

        {/* Description */}
        <div>
          <label className="block text-sm text-slate-400 mb-1.5" htmlFor="description">
            Description <span className="text-slate-600">(optional)</span>
          </label>
          <textarea
            id="description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What's this group for?"
            maxLength={300}
            rows={3}
            className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-2.5 text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-purple-500 resize-none"
          />
        </div>

        {/* Currency */}
        <div>
          <label className="block text-sm text-slate-400 mb-1.5">Currency</label>
          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-2.5 text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
          >
            {["USD", "EUR", "GBP", "INR", "CAD", "AUD", "JPY", "SGD"].map((c) => (
              <option key={c} value={c} className="bg-slate-900">
                {c}
              </option>
            ))}
          </select>
        </div>

        <Button type="submit" variant="brand" size="lg" disabled={create.isLoading} className="w-full">
          {create.isLoading ? "Creating…" : "Create group"}
        </Button>
      </form>
    </div>
  );
}
