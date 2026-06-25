"use client";

import { api } from "@/lib/trpc/client";
import Link from "next/link";
import { Plus, Users, ChevronRight } from "lucide-react";
import { cn, generateAvatarColor, getInitials } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";

export default function GroupsPage() {
  const { data: groups, isLoading } = api.groups.list.useQuery();

  return (
    <div className="p-8 max-w-4xl space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-white">Groups</h1>
          <p className="text-slate-400 mt-1">Manage your expense groups</p>
        </div>
        <Link
          href="/groups/new"
          className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-sm font-medium rounded-xl transition-colors"
        >
          <Plus className="w-4 h-4" />
          New group
        </Link>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-24 bg-white/5 rounded-2xl animate-pulse" />
          ))}
        </div>
      ) : !groups?.length ? (
        <Card className="border-dashed border-white/20">
          <CardContent className="p-12 text-center">
            <Users className="w-12 h-12 text-slate-600 mx-auto mb-4" />
            <h3 className="text-white font-semibold mb-2">No groups yet</h3>
            <p className="text-slate-400 text-sm mb-6">
              Create a group for your roommates, trip friends, or any shared expenses.
            </p>
            <Link
              href="/groups/new"
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-purple-600 hover:bg-purple-500 text-white font-medium rounded-xl transition-colors"
            >
              <Plus className="w-4 h-4" />
              Create your first group
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {groups.map((group) => (
            <Link key={group.id} href={`/groups/${group.id}`}>
              <Card className="hover:bg-white/8 transition-all cursor-pointer group">
                <CardContent className="p-5 flex items-center gap-4">
                  <div className="w-12 h-12 rounded-xl bg-purple-900/40 border border-purple-500/20 flex items-center justify-center text-2xl shrink-0">
                    {group.emoji ?? "👥"}
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-white group-hover:text-purple-300 transition-colors">
                      {group.name}
                    </p>
                    {group.description && (
                      <p className="text-sm text-slate-500 truncate">{group.description}</p>
                    )}
                    <div className="flex items-center gap-3 mt-1.5">
                      <span className="text-xs text-slate-500">
                        {group.members.length} member{group.members.length !== 1 ? "s" : ""}
                      </span>
                      <span className="text-slate-700">·</span>
                      <span className="text-xs text-slate-500">
                        {group._count.receipts} receipt{group._count.receipts !== 1 ? "s" : ""}
                      </span>
                      {group.myRole === "ADMIN" && (
                        <>
                          <span className="text-slate-700">·</span>
                          <span className="text-xs text-purple-400">Admin</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Member avatars */}
                  <div className="flex -space-x-2 shrink-0">
                    {group.members.slice(0, 5).map((m) => (
                      <div
                        key={m.user.id}
                        className={cn(
                          "w-8 h-8 rounded-full border-2 border-slate-900 flex items-center justify-center text-xs font-bold text-white",
                          generateAvatarColor(m.user.name ?? m.user.email)
                        )}
                        title={m.user.name ?? m.user.email}
                      >
                        {getInitials(m.user.name ?? m.user.email)}
                      </div>
                    ))}
                    {group.members.length > 5 && (
                      <div className="w-8 h-8 rounded-full border-2 border-slate-900 bg-slate-700 flex items-center justify-center text-xs text-slate-300">
                        +{group.members.length - 5}
                      </div>
                    )}
                  </div>

                  <ChevronRight className="w-4 h-4 text-slate-600 group-hover:text-slate-400 transition-colors shrink-0" />
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
