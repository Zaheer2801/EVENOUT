/**
 * Cron endpoint: generate recurring expense charges that are due.
 * Call this daily via a cron job (e.g. Vercel Cron, GitHub Actions, cron-job.org).
 *
 * Secured with a shared secret header: x-cron-secret: $CRON_SECRET
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { computeRecurringSplit } from "@/lib/money";
import { computeNextDueDate } from "@/lib/recurring";
import { notifyGroupMembers } from "@/lib/notifications";

export async function POST(req: NextRequest) {
  const secret = req.headers.get("x-cron-secret");
  if (!process.env.CRON_SECRET || secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const due = await prisma.recurringExpense.findMany({
    where: {
      isActive: true,
      nextDueDate: { lte: today },
    },
    include: {
      splitRules: true,
      group: {
        include: {
          members: { select: { userId: true } },
        },
      },
    },
  });

  const results: Array<{ id: string; name: string; status: string }> = [];

  for (const expense of due) {
    try {
      const memberIds = expense.group.members.map((m) => m.userId);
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

      // Use first member as nominal payer (or store a dedicated payer field)
      const payerId = memberIds[0];

      await prisma.$transaction(async (tx) => {
        const charge = await tx.recurringCharge.create({
          data: {
            recurringExpenseId: expense.id,
            amountCents: expense.amountCents,
            periodStart: expense.nextDueDate,
            periodEnd: nextDue,
            status: "GENERATED",
          },
        });

        const ledger = await tx.ledgerEntry.create({
          data: {
            groupId: expense.groupId,
            payerId,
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
          data: { status: "CONFIRMED", ledgerEntryId: ledger.id },
        });

        await tx.recurringExpense.update({
          where: { id: expense.id },
          data: { nextDueDate: nextDue },
        });
      });

      await notifyGroupMembers(expense.groupId, "", {
        type: "RECURRING_CHARGE",
        title: `Recurring: ${expense.name}`,
        body: `$${(expense.amountCents / 100).toFixed(2)} has been charged`,
        data: { groupId: expense.groupId },
      });

      results.push({ id: expense.id, name: expense.name, status: "charged" });
    } catch (err) {
      console.error(`[Cron] Failed to charge recurring expense ${expense.id}:`, err);
      results.push({ id: expense.id, name: expense.name, status: "failed" });
    }
  }

  return NextResponse.json({ processed: results.length, results });
}
