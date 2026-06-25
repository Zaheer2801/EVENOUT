import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { router, protectedProcedure, groupProcedure } from "../trpc";
import { computeRecurringSplit } from "@/lib/money";
import { computeNextDueDate } from "@/lib/recurring";
import { notifyGroupMembers } from "@/lib/notifications";

const SplitRuleSchema = z.object({
  userId: z.string(),
  fraction: z.number().min(0).max(1).optional(),
  fixedAmountCents: z.number().int().nonnegative().optional(),
});

export const recurringRouter = router({
  list: groupProcedure
    .input(z.object({ groupId: z.string() }))
    .query(async ({ ctx, input }) => {
      return ctx.prisma.recurringExpense.findMany({
        where: { groupId: input.groupId, isActive: true },
        include: {
          category: true,
          splitRules: {
            include: { recurringExpense: false },
          },
          _count: { select: { charges: true } },
        },
        orderBy: { nextDueDate: "asc" },
      });
    }),

  create: groupProcedure
    .input(z.object({
      groupId: z.string(),
      name: z.string().min(1).max(100),
      amountCents: z.number().int().positive(),
      categorySlug: z.string().optional(),
      frequency: z.enum(["WEEKLY", "MONTHLY", "YEARLY"]),
      startDate: z.string(), // ISO date
      splitType: z.enum(["EQUAL", "PERCENTAGE", "FIXED"]).default("EQUAL"),
      splitRules: z.array(SplitRuleSchema).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const category = input.categorySlug
        ? await ctx.prisma.category.findUnique({ where: { slug: input.categorySlug } })
        : null;

      const startDate = new Date(input.startDate);

      const expense = await ctx.prisma.recurringExpense.create({
        data: {
          groupId: input.groupId,
          name: input.name,
          amountCents: input.amountCents,
          categoryId: category?.id,
          frequency: input.frequency,
          startDate,
          nextDueDate: startDate,
          splitType: input.splitType,
          splitRules: input.splitRules
            ? {
                create: input.splitRules.map((r) => ({
                  userId: r.userId,
                  fraction: r.fraction,
                  fixedAmountCents: r.fixedAmountCents,
                })),
              }
            : undefined,
        },
      });

      return expense;
    }),

  update: protectedProcedure
    .input(z.object({
      id: z.string(),
      name: z.string().min(1).max(100).optional(),
      amountCents: z.number().int().positive().optional(),
      categorySlug: z.string().optional(),
      frequency: z.enum(["WEEKLY", "MONTHLY", "YEARLY"]).optional(),
      splitType: z.enum(["EQUAL", "PERCENTAGE", "FIXED"]).optional(),
      splitRules: z.array(SplitRuleSchema).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const expense = await ctx.prisma.recurringExpense.findUnique({ where: { id: input.id } });
      if (!expense) throw new TRPCError({ code: "NOT_FOUND" });

      const member = await ctx.prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId: expense.groupId, userId: ctx.session.user.id } },
      });
      if (!member) throw new TRPCError({ code: "FORBIDDEN" });

      const category = input.categorySlug
        ? await ctx.prisma.category.findUnique({ where: { slug: input.categorySlug } })
        : undefined;

      const { id, splitRules, categorySlug, ...rest } = input;

      await ctx.prisma.$transaction(async (tx) => {
        await tx.recurringExpense.update({
          where: { id },
          data: {
            ...rest,
            categoryId: category?.id,
          },
        });

        if (splitRules) {
          await tx.recurringSplitRule.deleteMany({ where: { recurringExpenseId: id } });
          await tx.recurringSplitRule.createMany({
            data: splitRules.map((r) => ({
              recurringExpenseId: id,
              userId: r.userId,
              fraction: r.fraction,
              fixedAmountCents: r.fixedAmountCents,
            })),
          });
        }
      });

      return { success: true };
    }),

  delete: protectedProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const expense = await ctx.prisma.recurringExpense.findUnique({ where: { id: input.id } });
      if (!expense) throw new TRPCError({ code: "NOT_FOUND" });

      const member = await ctx.prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId: expense.groupId, userId: ctx.session.user.id } },
      });
      if (!member) throw new TRPCError({ code: "FORBIDDEN" });

      await ctx.prisma.recurringExpense.update({
        where: { id: input.id },
        data: { isActive: false },
      });

      return { success: true };
    }),

  // Manually generate charge for an expense (also called by cron)
  generateCharge: protectedProcedure
    .input(z.object({ recurringExpenseId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const expense = await ctx.prisma.recurringExpense.findUnique({
        where: { id: input.recurringExpenseId },
        include: { splitRules: true },
      });
      if (!expense) throw new TRPCError({ code: "NOT_FOUND" });

      const member = await ctx.prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId: expense.groupId, userId: ctx.session.user.id } },
      });
      if (!member) throw new TRPCError({ code: "FORBIDDEN" });

      const members = await ctx.prisma.groupMember.findMany({
        where: { groupId: expense.groupId },
        select: { userId: true },
      });
      const memberIds = members.map((m) => m.userId);

      const splits = computeRecurringSplit(
        expense.amountCents,
        expense.splitType as "EQUAL" | "PERCENTAGE" | "FIXED",
        memberIds,
        expense.splitRules.map((r) => ({
          userId: r.userId,
          fraction: r.fraction ?? undefined,
          fixedAmountCents: r.fixedAmountCents ?? undefined,
        }))
      );

      const nextDue = computeNextDueDate(
        expense.nextDueDate,
        expense.frequency as "WEEKLY" | "MONTHLY" | "YEARLY"
      );

      await ctx.prisma.$transaction(async (tx) => {
        const charge = await tx.recurringCharge.create({
          data: {
            recurringExpenseId: expense.id,
            amountCents: expense.amountCents,
            periodStart: expense.nextDueDate,
            periodEnd: nextDue,
            status: "GENERATED",
          },
        });

        const ledgerEntry = await tx.ledgerEntry.create({
          data: {
            groupId: expense.groupId,
            payerId: ctx.session.user.id,
            amountCents: expense.amountCents,
            description: expense.name,
            categoryId: expense.categoryId,
            recurringChargeId: charge.id,
            shares: {
              create: splits.map((s) => ({
                userId: s.userId,
                amountCents: s.amountCents,
              })),
            },
          },
        });

        await tx.recurringCharge.update({
          where: { id: charge.id },
          data: { status: "CONFIRMED", ledgerEntryId: ledgerEntry.id },
        });

        await tx.recurringExpense.update({
          where: { id: expense.id },
          data: { nextDueDate: nextDue },
        });
      });

      await notifyGroupMembers(expense.groupId, ctx.session.user.id, {
        type: "RECURRING_CHARGE",
        title: `Recurring: ${expense.name}`,
        body: `$${(expense.amountCents / 100).toFixed(2)} charged`,
        data: { groupId: expense.groupId },
      });

      return { success: true };
    }),

  recentCharges: groupProcedure
    .input(z.object({ groupId: z.string(), limit: z.number().default(10) }))
    .query(async ({ ctx, input }) => {
      return ctx.prisma.recurringCharge.findMany({
        where: { recurringExpense: { groupId: input.groupId } },
        orderBy: { chargedAt: "desc" },
        take: input.limit,
        include: {
          recurringExpense: { select: { name: true, frequency: true } },
          ledgerEntry: { select: { id: true } },
        },
      });
    }),
});
