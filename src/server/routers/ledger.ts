import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { router, protectedProcedure, groupProcedure } from "../trpc";
import {
  computeSimplifiedDebts,
  computeNetBalances,
  type LedgerShareInput,
} from "@/lib/debt-simplification";
import { notify } from "@/lib/notifications";

export const ledgerRouter = router({
  // All ledger entries for a group
  list: groupProcedure
    .input(z.object({
      groupId: z.string(),
      limit: z.number().default(30),
      cursor: z.string().optional(),
    }))
    .query(async ({ ctx, input }) => {
      const entries = await ctx.prisma.ledgerEntry.findMany({
        where: { groupId: input.groupId },
        orderBy: { entryDate: "desc" },
        take: input.limit + 1,
        cursor: input.cursor ? { id: input.cursor } : undefined,
        include: {
          payer: { select: { id: true, name: true, image: true } },
          shares: {
            include: { user: { select: { id: true, name: true, image: true } } },
          },
          category: true,
          receipt: { select: { id: true, storeName: true, imageUrl: true } },
        },
      });

      let nextCursor: string | undefined;
      if (entries.length > input.limit) {
        nextCursor = entries.pop()!.id;
      }

      return { entries, nextCursor };
    }),

  // Net balance for every person in the group
  balances: groupProcedure
    .input(z.object({ groupId: z.string() }))
    .query(async ({ ctx, input }) => {
      const shares = await ctx.prisma.ledgerShare.findMany({
        where: {
          ledgerEntry: { groupId: input.groupId },
          settled: false,
        },
        include: {
          ledgerEntry: { select: { payerId: true } },
          user: { select: { id: true, name: true, image: true, email: true } },
        },
      });

      const rawDebts: LedgerShareInput[] = shares.map((s) => ({
        payerId: s.ledgerEntry.payerId,
        userId: s.userId,
        amountCents: s.amountCents,
        settled: s.settled,
      }));

      const netBalances = computeNetBalances(
        rawDebts
          .filter((d) => d.userId !== d.payerId)
          .map((d) => ({ from: d.userId, to: d.payerId, amount: d.amountCents }))
      );

      // Fetch all group members for display
      const members = await ctx.prisma.groupMember.findMany({
        where: { groupId: input.groupId },
        include: { user: { select: { id: true, name: true, image: true, email: true } } },
      });

      return members.map((m) => ({
        user: m.user,
        balanceCents: netBalances.get(m.user.id) ?? 0,
      }));
    }),

  // Simplified debt transfers for this group
  simplifiedDebts: groupProcedure
    .input(z.object({ groupId: z.string() }))
    .query(async ({ ctx, input }) => {
      const shares = await ctx.prisma.ledgerShare.findMany({
        where: {
          ledgerEntry: { groupId: input.groupId },
          settled: false,
        },
        include: {
          ledgerEntry: { select: { payerId: true } },
        },
      });

      const rawDebts: LedgerShareInput[] = shares.map((s) => ({
        payerId: s.ledgerEntry.payerId,
        userId: s.userId,
        amountCents: s.amountCents,
        settled: s.settled,
      }));

      const transfers = computeSimplifiedDebts(rawDebts);

      // Resolve user info for transfer parties
      const userIds = new Set([
        ...transfers.map((t) => t.from),
        ...transfers.map((t) => t.to),
      ]);

      const users = await ctx.prisma.user.findMany({
        where: { id: { in: Array.from(userIds) } },
        select: { id: true, name: true, image: true, email: true },
      });
      const userMap = new Map(users.map((u) => [u.id, u]));

      return transfers.map((t) => ({
        from: userMap.get(t.from)!,
        to: userMap.get(t.to)!,
        amountCents: t.amount,
      }));
    }),

  // Record a settlement (cash / transfer — not a real payment processor)
  settle: groupProcedure
    .input(z.object({
      groupId: z.string(),
      toUserId: z.string(),
      amountCents: z.number().int().positive(),
      method: z.string().optional(),
      notes: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      await ctx.prisma.$transaction(async (tx) => {
        // Record the settlement
        await tx.settlement.create({
          data: {
            groupId: input.groupId,
            fromUserId: ctx.session.user.id,
            toUserId: input.toUserId,
            amountCents: input.amountCents,
            method: input.method,
            notes: input.notes,
          },
        });

        // Mark matching ledger shares as settled (greedy, oldest first)
        const unsettledShares = await tx.ledgerShare.findMany({
          where: {
            userId: ctx.session.user.id,
            settled: false,
            ledgerEntry: {
              groupId: input.groupId,
              payerId: input.toUserId,
            },
          },
          orderBy: { ledgerEntry: { entryDate: "asc" } },
        });

        let remaining = input.amountCents;
        for (const share of unsettledShares) {
          if (remaining <= 0) break;
          if (share.amountCents <= remaining) {
            await tx.ledgerShare.update({
              where: { id: share.id },
              data: { settled: true, settledAt: new Date() },
            });
            remaining -= share.amountCents;
          }
          // Partial settlement: left for future
        }
      });

      // Notify recipient
      await notify({
        userId: input.toUserId,
        payload: {
          type: "SETTLE_UP_CONFIRMED",
          title: "Payment received",
          body: `${ctx.session.user.name ?? ctx.session.user.email} paid you $${(input.amountCents / 100).toFixed(2)}`,
          data: { groupId: input.groupId },
        },
        channels: ["push", "email"],
      });

      return { success: true };
    }),

  settlements: groupProcedure
    .input(z.object({ groupId: z.string() }))
    .query(async ({ ctx, input }) => {
      return ctx.prisma.settlement.findMany({
        where: { groupId: input.groupId },
        orderBy: { createdAt: "desc" },
        include: {
          from: { select: { id: true, name: true, image: true } },
          to: { select: { id: true, name: true, image: true } },
        },
      });
    }),
});
