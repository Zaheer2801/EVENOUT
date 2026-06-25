import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { router, protectedProcedure, groupProcedure } from "../trpc";
import { computeReceiptSplit } from "@/lib/money";
import { applyRulesToReceipt } from "@/lib/assignment-rules";
import { notifyGroupMembers } from "@/lib/notifications";
import { autoCategorize } from "@/lib/categories";

const LineItemShareSchema = z.object({
  userId: z.string(),
  fraction: z.number().min(0).max(1),
});

const LineItemAssignmentSchema = z.object({
  lineItemId: z.string(),
  shares: z.array(LineItemShareSchema),
});

export const receiptsRouter = router({
  list: groupProcedure
    .input(z.object({ groupId: z.string(), limit: z.number().default(20), cursor: z.string().optional() }))
    .query(async ({ ctx, input }) => {
      const receipts = await ctx.prisma.receipt.findMany({
        where: { groupId: input.groupId },
        orderBy: { createdAt: "desc" },
        take: input.limit + 1,
        cursor: input.cursor ? { id: input.cursor } : undefined,
        include: {
          uploadedBy: { select: { id: true, name: true, image: true } },
          _count: { select: { lineItems: true } },
        },
      });

      let nextCursor: string | undefined;
      if (receipts.length > input.limit) {
        nextCursor = receipts.pop()!.id;
      }

      return { receipts, nextCursor };
    }),

  get: protectedProcedure
    .input(z.object({ receiptId: z.string() }))
    .query(async ({ ctx, input }) => {
      const receipt = await ctx.prisma.receipt.findUnique({
        where: { id: input.receiptId },
        include: {
          uploadedBy: { select: { id: true, name: true, image: true } },
          lineItems: {
            include: {
              shares: true,
              category: true,
            },
            orderBy: { sortOrder: "asc" },
          },
          ledgerEntry: {
            include: { shares: true },
          },
        },
      });
      if (!receipt) throw new TRPCError({ code: "NOT_FOUND" });

      // Check membership
      const member = await ctx.prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId: receipt.groupId, userId: ctx.session.user.id } },
      });
      if (!member) throw new TRPCError({ code: "FORBIDDEN" });

      return receipt;
    }),

  // Called after uploading a file — stores OCR result and parsed data
  saveOcrResult: protectedProcedure
    .input(z.object({
      groupId: z.string(),
      imageUrl: z.string(),
      ocrRawText: z.string(),
      storeName: z.string().optional(),
      receiptDate: z.string().optional(),
      subtotalCents: z.number().int().optional(),
      taxCents: z.number().int().optional(),
      tipCents: z.number().int().optional(),
      discountCents: z.number().int().optional(),
      grandTotalCents: z.number().int().optional(),
      ocrStatus: z.enum(["SUCCESS", "OCR_UNAVAILABLE", "OCR_FAILED", "LOW_CONFIDENCE"]),
      lineItems: z.array(z.object({
        name: z.string(),
        quantity: z.number().positive().default(1),
        unitPriceCents: z.number().int(),
        lineTotalCents: z.number().int(),
        categorySlug: z.string().optional(),
        confidence: z.number().min(0).max(1).optional(),
        isManual: z.boolean().default(false),
      })),
    }))
    .mutation(async ({ ctx, input }) => {
      // Verify group membership
      const member = await ctx.prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId: input.groupId, userId: ctx.session.user.id } },
      });
      if (!member) throw new TRPCError({ code: "FORBIDDEN" });

      // Resolve categories
      const categoryMap = await ctx.prisma.category.findMany();
      const catBySlug = new Map(categoryMap.map((c) => [c.slug, c.id]));

      const receipt = await ctx.prisma.receipt.create({
        data: {
          groupId: input.groupId,
          uploadedById: ctx.session.user.id,
          imageUrl: input.imageUrl,
          ocrRawText: input.ocrRawText,
          storeName: input.storeName,
          receiptDate: input.receiptDate ? new Date(input.receiptDate) : null,
          subtotalCents: input.subtotalCents,
          taxCents: input.taxCents,
          tipCents: input.tipCents,
          discountCents: input.discountCents,
          grandTotalCents: input.grandTotalCents,
          status: input.ocrStatus === "SUCCESS" ? "OCR_DONE" : "OCR_FAILED",
          lineItems: {
            create: input.lineItems.map((li, idx) => ({
              name: li.name,
              quantity: li.quantity,
              unitPriceCents: li.unitPriceCents,
              lineTotalCents: li.lineTotalCents,
              categoryId: li.categorySlug ? catBySlug.get(li.categorySlug) : null,
              confidence: li.confidence,
              isManual: li.isManual ?? false,
              sortOrder: idx,
            })),
          },
        },
      });

      return { receiptId: receipt.id };
    }),

  // Update parsed fields (user corrections during OCR review)
  updateParsed: protectedProcedure
    .input(z.object({
      receiptId: z.string(),
      storeName: z.string().optional(),
      receiptDate: z.string().optional(),
      subtotalCents: z.number().int().optional(),
      taxCents: z.number().int().optional(),
      tipCents: z.number().int().optional(),
      discountCents: z.number().int().optional(),
      grandTotalCents: z.number().int().optional(),
      lineItems: z.array(z.object({
        id: z.string().optional(),
        name: z.string(),
        quantity: z.number().positive().default(1),
        unitPriceCents: z.number().int(),
        lineTotalCents: z.number().int(),
        categorySlug: z.string().optional(),
        isManual: z.boolean().default(false),
      })).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const receipt = await ctx.prisma.receipt.findUnique({ where: { id: input.receiptId } });
      if (!receipt) throw new TRPCError({ code: "NOT_FOUND" });

      const member = await ctx.prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId: receipt.groupId, userId: ctx.session.user.id } },
      });
      if (!member) throw new TRPCError({ code: "FORBIDDEN" });

      const categoryMap = await ctx.prisma.category.findMany();
      const catBySlug = new Map(categoryMap.map((c) => [c.slug, c.id]));

      await ctx.prisma.$transaction(async (tx) => {
        await tx.receipt.update({
          where: { id: input.receiptId },
          data: {
            storeName: input.storeName,
            receiptDate: input.receiptDate ? new Date(input.receiptDate) : undefined,
            subtotalCents: input.subtotalCents,
            taxCents: input.taxCents,
            tipCents: input.tipCents,
            discountCents: input.discountCents,
            grandTotalCents: input.grandTotalCents,
            status: "REVIEWING",
          },
        });

        if (input.lineItems) {
          // Delete existing line items and recreate
          await tx.lineItem.deleteMany({ where: { receiptId: input.receiptId } });
          await tx.lineItem.createMany({
            data: input.lineItems.map((li, idx) => ({
              receiptId: input.receiptId,
              name: li.name,
              quantity: li.quantity,
              unitPriceCents: li.unitPriceCents,
              lineTotalCents: li.lineTotalCents,
              categoryId: li.categorySlug ? (catBySlug.get(li.categorySlug) ?? null) : null,
              isManual: li.isManual,
              sortOrder: idx,
            })),
          });
        }
      });

      return { success: true };
    }),

  // Get suggested assignments from persistent rules
  getSuggestedAssignments: protectedProcedure
    .input(z.object({ receiptId: z.string() }))
    .query(async ({ ctx, input }) => {
      const receipt = await ctx.prisma.receipt.findUnique({
        where: { id: input.receiptId },
        include: {
          lineItems: { include: { category: true } },
        },
      });
      if (!receipt) throw new TRPCError({ code: "NOT_FOUND" });

      const members = await ctx.prisma.groupMember.findMany({
        where: { groupId: receipt.groupId },
        select: { userId: true },
      });
      const memberIds = members.map((m) => m.userId);

      const rules = await ctx.prisma.assignmentRule.findMany({
        where: {
          userId: ctx.session.user.id,
          isActive: true,
          OR: [{ groupId: receipt.groupId }, { groupId: null }],
        },
        include: { ruleShares: true },
      });

      const typedRules = rules.map((r) => ({
        ...r,
        matchType: r.matchType as "ITEM_NAME" | "STORE_NAME" | "CATEGORY",
        splitType: r.splitType as "EQUAL" | "PERCENTAGE" | "FIXED",
      }));

      const matches = applyRulesToReceipt(
        typedRules,
        receipt.lineItems.map((li) => ({
          id: li.id,
          name: li.name,
          categorySlug: li.category?.slug,
        })),
        { storeName: receipt.storeName },
        memberIds
      );

      return Object.fromEntries(matches);
    }),

  // Save final assignments and confirm the receipt
  confirm: protectedProcedure
    .input(z.object({
      receiptId: z.string(),
      splitMode: z.enum(["QUICK", "GRID", "WIZARD"]),
      assignments: z.array(LineItemAssignmentSchema),
      notes: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const receipt = await ctx.prisma.receipt.findUnique({
        where: { id: input.receiptId },
        include: { lineItems: true },
      });
      if (!receipt) throw new TRPCError({ code: "NOT_FOUND" });
      if (receipt.status === "CONFIRMED") {
        throw new TRPCError({ code: "CONFLICT", message: "Receipt already confirmed" });
      }

      const member = await ctx.prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId: receipt.groupId, userId: ctx.session.user.id } },
      });
      if (!member) throw new TRPCError({ code: "FORBIDDEN" });

      const assignmentMap = new Map(
        input.assignments.map((a) => [a.lineItemId, a.shares])
      );

      // Compute the financial split
      const splitInput = {
        lineItems: receipt.lineItems.map((li) => ({
          id: li.id,
          lineTotalCents: li.lineTotalCents,
          assignments: (assignmentMap.get(li.id) ?? []).map((s) => ({
            userId: s.userId,
            fraction: s.fraction,
          })),
        })),
        taxCents: receipt.taxCents ?? 0,
        tipCents: receipt.tipCents ?? 0,
        discountCents: receipt.discountCents ?? 0,
        grandTotalCents: receipt.grandTotalCents ?? 0,
      };

      const personShares = computeReceiptSplit(splitInput);

      await ctx.prisma.$transaction(async (tx) => {
        // Save line item shares
        for (const assignment of input.assignments) {
          const lineItem = receipt.lineItems.find((li) => li.id === assignment.lineItemId);
          if (!lineItem) continue;

          await tx.lineItemShare.deleteMany({ where: { lineItemId: assignment.lineItemId } });

          for (const share of assignment.shares) {
            const amountCents = Math.round(lineItem.lineTotalCents * share.fraction);
            await tx.lineItemShare.create({
              data: {
                lineItemId: assignment.lineItemId,
                userId: share.userId,
                fraction: share.fraction,
                amountCents,
              },
            });
          }
        }

        // Write ledger entry
        const ledgerEntry = await tx.ledgerEntry.create({
          data: {
            groupId: receipt.groupId,
            payerId: ctx.session.user.id,
            amountCents: receipt.grandTotalCents ?? 0,
            description: receipt.storeName ?? "Receipt",
            receiptId: receipt.id,
            entryDate: receipt.receiptDate ?? new Date(),
            shares: {
              create: personShares.map((ps) => ({
                userId: ps.userId,
                amountCents: ps.totalCents,
              })),
            },
          },
        });

        // Mark receipt confirmed
        await tx.receipt.update({
          where: { id: input.receiptId },
          data: { status: "CONFIRMED", splitMode: input.splitMode, notes: input.notes },
        });

        return ledgerEntry;
      });

      // Notify group members
      await notifyGroupMembers(
        receipt.groupId,
        ctx.session.user.id,
        {
          type: "NEW_EXPENSE",
          title: "New expense added",
          body: `${ctx.session.user.name ?? ctx.session.user.email} added ${
            receipt.storeName ?? "a receipt"
          } — $${((receipt.grandTotalCents ?? 0) / 100).toFixed(2)}`,
          data: { groupId: receipt.groupId, receiptId: receipt.id },
        },
        ["push"]
      );

      return { success: true };
    }),

  delete: protectedProcedure
    .input(z.object({ receiptId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const receipt = await ctx.prisma.receipt.findUnique({ where: { id: input.receiptId } });
      if (!receipt) throw new TRPCError({ code: "NOT_FOUND" });

      const member = await ctx.prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId: receipt.groupId, userId: ctx.session.user.id } },
      });
      if (!member || (receipt.uploadedById !== ctx.session.user.id && member.role !== "ADMIN")) {
        throw new TRPCError({ code: "FORBIDDEN" });
      }

      await ctx.prisma.receipt.delete({ where: { id: input.receiptId } });
      return { success: true };
    }),
});
