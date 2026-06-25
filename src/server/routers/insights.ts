import { z } from "zod";
import { router, groupProcedure, protectedProcedure } from "../trpc";
import { startOfMonth, endOfMonth, subMonths, format } from "date-fns";

export const insightsRouter = router({
  // Monthly spend breakdown for a group
  groupSpend: groupProcedure
    .input(z.object({
      groupId: z.string(),
      months: z.number().int().min(1).max(12).default(6),
    }))
    .query(async ({ ctx, input }) => {
      const now = new Date();
      const from = startOfMonth(subMonths(now, input.months - 1));
      const to = endOfMonth(now);

      const entries = await ctx.prisma.ledgerEntry.findMany({
        where: {
          groupId: input.groupId,
          entryDate: { gte: from, lte: to },
        },
        include: {
          category: true,
          shares: true,
        },
      });

      // Build monthly buckets
      const monthLabels: string[] = [];
      for (let i = input.months - 1; i >= 0; i--) {
        monthLabels.push(format(subMonths(now, i), "MMM yyyy"));
      }

      const monthlyTotals: Record<string, number> = {};
      for (const label of monthLabels) monthlyTotals[label] = 0;

      const categoryTotals: Record<string, number> = {};

      for (const entry of entries) {
        const label = format(entry.entryDate, "MMM yyyy");
        if (label in monthlyTotals) {
          monthlyTotals[label] += entry.amountCents;
        }

        const cat = entry.category?.slug ?? "other";
        categoryTotals[cat] = (categoryTotals[cat] ?? 0) + entry.amountCents;
      }

      const totalCents = entries.reduce((sum, e) => sum + e.amountCents, 0);

      return {
        totalCents,
        monthlyTrend: monthLabels.map((label) => ({
          month: label,
          totalCents: monthlyTotals[label] ?? 0,
        })),
        categoryBreakdown: Object.entries(categoryTotals)
          .map(([slug, cents]) => ({ slug, cents }))
          .sort((a, b) => b.cents - a.cents),
      };
    }),

  // Per-person spend breakdown within a group
  personSpend: groupProcedure
    .input(z.object({
      groupId: z.string(),
      userId: z.string(),
      months: z.number().int().min(1).max(12).default(3),
    }))
    .query(async ({ ctx, input }) => {
      const from = startOfMonth(subMonths(new Date(), input.months - 1));

      const shares = await ctx.prisma.ledgerShare.findMany({
        where: {
          userId: input.userId,
          ledgerEntry: {
            groupId: input.groupId,
            entryDate: { gte: from },
          },
        },
        include: {
          ledgerEntry: {
            include: { category: true },
          },
        },
      });

      const totalCents = shares.reduce((sum, s) => sum + s.amountCents, 0);
      const settled = shares.filter((s) => s.settled).reduce((sum, s) => sum + s.amountCents, 0);
      const outstanding = totalCents - settled;

      const categoryTotals: Record<string, number> = {};
      for (const share of shares) {
        const cat = share.ledgerEntry.category?.slug ?? "other";
        categoryTotals[cat] = (categoryTotals[cat] ?? 0) + share.amountCents;
      }

      return {
        totalCents,
        settledCents: settled,
        outstandingCents: outstanding,
        categoryBreakdown: Object.entries(categoryTotals)
          .map(([slug, cents]) => ({ slug, cents }))
          .sort((a, b) => b.cents - a.cents),
      };
    }),

  // Dashboard summary across all groups for the current user
  dashboardSummary: protectedProcedure.query(async ({ ctx }) => {
    const memberships = await ctx.prisma.groupMember.findMany({
      where: { userId: ctx.session.user.id },
      select: { groupId: true },
    });
    const groupIds = memberships.map((m) => m.groupId);

    const from = startOfMonth(subMonths(new Date(), 2));

    const [totalOwed, totalOwe, recentEntries] = await Promise.all([
      // Total owed to me across all groups
      ctx.prisma.ledgerShare.aggregate({
        where: {
          settled: false,
          ledgerEntry: {
            groupId: { in: groupIds },
            payerId: ctx.session.user.id,
          },
          NOT: { userId: ctx.session.user.id },
        },
        _sum: { amountCents: true },
      }),

      // Total I owe across all groups
      ctx.prisma.ledgerShare.aggregate({
        where: {
          userId: ctx.session.user.id,
          settled: false,
          ledgerEntry: {
            groupId: { in: groupIds },
            NOT: { payerId: ctx.session.user.id },
          },
        },
        _sum: { amountCents: true },
      }),

      // Recent entries
      ctx.prisma.ledgerEntry.findMany({
        where: { groupId: { in: groupIds } },
        orderBy: { createdAt: "desc" },
        take: 5,
        include: {
          payer: { select: { id: true, name: true, image: true } },
          group: { select: { id: true, name: true, emoji: true } },
          category: true,
        },
      }),
    ]);

    return {
      totalOwedCents: totalOwed._sum.amountCents ?? 0,
      totalOweCents: totalOwe._sum.amountCents ?? 0,
      netCents:
        (totalOwed._sum.amountCents ?? 0) - (totalOwe._sum.amountCents ?? 0),
      recentEntries,
    };
  }),
});
