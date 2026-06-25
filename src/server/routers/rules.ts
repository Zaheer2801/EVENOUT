import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { router, protectedProcedure } from "../trpc";

const RuleShareSchema = z.object({
  userId: z.string(),
  fraction: z.number().min(0).max(1).optional(),
  fixedAmountCents: z.number().int().nonnegative().optional(),
});

export const rulesRouter = router({
  list: protectedProcedure
    .input(z.object({ groupId: z.string().optional() }))
    .query(async ({ ctx, input }) => {
      return ctx.prisma.assignmentRule.findMany({
        where: {
          userId: ctx.session.user.id,
          isActive: true,
          ...(input.groupId ? { OR: [{ groupId: input.groupId }, { groupId: null }] } : {}),
        },
        include: { ruleShares: true },
        orderBy: { createdAt: "desc" },
      });
    }),

  create: protectedProcedure
    .input(z.object({
      groupId: z.string().optional(),
      matchType: z.enum(["ITEM_NAME", "STORE_NAME", "CATEGORY"]),
      matchValue: z.string().min(1).max(100),
      splitType: z.enum(["EQUAL", "PERCENTAGE", "FIXED"]).default("EQUAL"),
      ruleShares: z.array(RuleShareSchema).min(1),
    }))
    .mutation(async ({ ctx, input }) => {
      if (input.groupId) {
        const member = await ctx.prisma.groupMember.findUnique({
          where: { groupId_userId: { groupId: input.groupId, userId: ctx.session.user.id } },
        });
        if (!member) throw new TRPCError({ code: "FORBIDDEN" });
      }

      const rule = await ctx.prisma.assignmentRule.create({
        data: {
          userId: ctx.session.user.id,
          groupId: input.groupId,
          matchType: input.matchType,
          matchValue: input.matchValue,
          splitType: input.splitType,
          ruleShares: {
            create: input.ruleShares.map((s) => ({
              userId: s.userId,
              fraction: s.fraction,
              fixedAmountCents: s.fixedAmountCents,
            })),
          },
        },
        include: { ruleShares: true },
      });

      return rule;
    }),

  update: protectedProcedure
    .input(z.object({
      id: z.string(),
      matchType: z.enum(["ITEM_NAME", "STORE_NAME", "CATEGORY"]).optional(),
      matchValue: z.string().min(1).max(100).optional(),
      splitType: z.enum(["EQUAL", "PERCENTAGE", "FIXED"]).optional(),
      ruleShares: z.array(RuleShareSchema).min(1).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const rule = await ctx.prisma.assignmentRule.findFirst({
        where: { id: input.id, userId: ctx.session.user.id },
      });
      if (!rule) throw new TRPCError({ code: "NOT_FOUND" });

      const { id, ruleShares, ...data } = input;

      await ctx.prisma.$transaction(async (tx) => {
        await tx.assignmentRule.update({ where: { id }, data });
        if (ruleShares) {
          await tx.ruleShare.deleteMany({ where: { assignmentRuleId: id } });
          await tx.ruleShare.createMany({
            data: ruleShares.map((s) => ({
              assignmentRuleId: id,
              userId: s.userId,
              fraction: s.fraction,
              fixedAmountCents: s.fixedAmountCents,
            })),
          });
        }
      });

      return { success: true };
    }),

  delete: protectedProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const rule = await ctx.prisma.assignmentRule.findFirst({
        where: { id: input.id, userId: ctx.session.user.id },
      });
      if (!rule) throw new TRPCError({ code: "NOT_FOUND" });

      await ctx.prisma.assignmentRule.update({
        where: { id: input.id },
        data: { isActive: false },
      });

      return { success: true };
    }),
});
