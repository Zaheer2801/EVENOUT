import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { router, publicProcedure, protectedProcedure, groupProcedure } from "../trpc";
import { addDays } from "date-fns";
import bcrypt from "bcryptjs";
import { notify } from "@/lib/notifications";

export const groupsRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    const memberships = await ctx.prisma.groupMember.findMany({
      where: { userId: ctx.session.user.id },
      include: {
        group: {
          include: {
            members: { include: { user: { select: { id: true, name: true, email: true, image: true } } } },
            _count: { select: { receipts: true, recurringExpenses: true } },
          },
        },
      },
      orderBy: { joinedAt: "desc" },
    });
    return memberships.map((m) => ({ ...m.group, myRole: m.role }));
  }),

  get: protectedProcedure
    .input(z.object({ groupId: z.string() }))
    .query(async ({ ctx, input }) => {
      const member = await ctx.prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId: input.groupId, userId: ctx.session.user.id } },
      });
      if (!member) throw new TRPCError({ code: "FORBIDDEN" });

      const group = await ctx.prisma.group.findUnique({
        where: { id: input.groupId },
        include: {
          members: {
            include: {
              user: { select: { id: true, name: true, email: true, image: true } },
            },
            orderBy: { joinedAt: "asc" },
          },
        },
      });
      if (!group) throw new TRPCError({ code: "NOT_FOUND" });
      return { ...group, myRole: member.role };
    }),

  create: protectedProcedure
    .input(z.object({
      name: z.string().min(1).max(80),
      description: z.string().max(300).optional(),
      emoji: z.string().max(4).optional(),
      currency: z.string().length(3).default("USD"),
    }))
    .mutation(async ({ ctx, input }) => {
      const group = await ctx.prisma.group.create({
        data: {
          ...input,
          members: {
            create: { userId: ctx.session.user.id, role: "ADMIN" },
          },
        },
        include: { members: true },
      });
      return group;
    }),

  update: groupProcedure
    .input(z.object({
      groupId: z.string(),
      name: z.string().min(1).max(80).optional(),
      description: z.string().max(300).optional(),
      emoji: z.string().max(4).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      if (ctx.groupMember.role !== "ADMIN") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Only admins can edit the group" });
      }
      const { groupId, ...data } = input;
      return ctx.prisma.group.update({ where: { id: groupId }, data });
    }),

  invite: groupProcedure
    .input(z.object({ groupId: z.string(), email: z.string().email() }))
    .mutation(async ({ ctx, input }) => {
      if (ctx.groupMember.role !== "ADMIN") {
        throw new TRPCError({ code: "FORBIDDEN" });
      }

      // If the user already exists, add them directly
      const existingUser = await ctx.prisma.user.findUnique({
        where: { email: input.email.toLowerCase() },
      });

      if (existingUser) {
        const existingMember = await ctx.prisma.groupMember.findUnique({
          where: { groupId_userId: { groupId: input.groupId, userId: existingUser.id } },
        });
        if (existingMember) {
          throw new TRPCError({ code: "CONFLICT", message: "User is already a member" });
        }

        const group = await ctx.prisma.group.findUnique({ where: { id: input.groupId }, select: { name: true } });

        await ctx.prisma.groupMember.create({
          data: { groupId: input.groupId, userId: existingUser.id },
        });

        // Notify the added user
        await notify({
          userId: existingUser.id,
          payload: {
            type: "MEMBER_JOINED",
            title: `You've been added to ${group?.name ?? "a group"}`,
            body: `${ctx.session.user.name ?? ctx.session.user.email} added you to "${group?.name ?? "a group"}" on EvenOut.`,
            data: { groupId: input.groupId },
          },
          channels: ["push", "email"],
        });

        return { type: "added" as const, email: input.email };
      }

      // Otherwise create a pending invitation
      const invitation = await ctx.prisma.groupInvitation.create({
        data: {
          groupId: input.groupId,
          email: input.email.toLowerCase(),
          invitedBy: ctx.session.user.id,
          expiresAt: addDays(new Date(), 7),
        },
        include: { group: { select: { name: true } } },
      });

      // TODO: send invitation email via notifications/email.ts
      console.log(`[Invite] Token ${invitation.token} for ${input.email} to group ${invitation.group.name}`);

      return { type: "invited" as const, email: input.email, token: invitation.token };
    }),

  joinByToken: protectedProcedure
    .input(z.object({ token: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const invitation = await ctx.prisma.groupInvitation.findUnique({
        where: { token: input.token },
      });

      if (!invitation) throw new TRPCError({ code: "NOT_FOUND", message: "Invitation not found" });
      if (invitation.accepted) throw new TRPCError({ code: "CONFLICT", message: "Already accepted" });
      if (new Date() > invitation.expiresAt) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Invitation has expired" });
      }

      const existing = await ctx.prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId: invitation.groupId, userId: ctx.session.user.id } },
      });
      if (existing) throw new TRPCError({ code: "CONFLICT", message: "Already a member" });

      await ctx.prisma.$transaction([
        ctx.prisma.groupMember.create({
          data: { groupId: invitation.groupId, userId: ctx.session.user.id },
        }),
        ctx.prisma.groupInvitation.update({
          where: { token: input.token },
          data: { accepted: true },
        }),
      ]);

      return { groupId: invitation.groupId };
    }),

  removeMember: groupProcedure
    .input(z.object({ groupId: z.string(), userId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      if (
        ctx.groupMember.role !== "ADMIN" &&
        input.userId !== ctx.session.user.id
      ) {
        throw new TRPCError({ code: "FORBIDDEN" });
      }

      await ctx.prisma.groupMember.delete({
        where: { groupId_userId: { groupId: input.groupId, userId: input.userId } },
      });

      return { success: true };
    }),

  registerUser: publicProcedure
    .input(z.object({
      email: z.string().email(),
      password: z.string().min(8),
      name: z.string().min(1).max(80),
    }))
    .mutation(async ({ ctx, input }) => {
      const existing = await ctx.prisma.user.findUnique({
        where: { email: input.email.toLowerCase() },
      });
      if (existing) throw new TRPCError({ code: "CONFLICT", message: "Email already registered" });

      const passwordHash = await bcrypt.hash(input.password, 12);
      const user = await ctx.prisma.user.create({
        data: {
          email: input.email.toLowerCase(),
          name: input.name,
          passwordHash,
        },
      });
      return { id: user.id, email: user.email, name: user.name };
    }),
});
