import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { Context } from "./context";

const t = initTRPC.context<Context>().create({
  transformer: superjson,
  errorFormatter({ shape }) {
    return shape;
  },
});

export const router = t.router;
export const publicProcedure = t.procedure;

// Require a logged-in session
export const protectedProcedure = t.procedure.use(({ ctx, next }) => {
  if (!ctx.session?.user?.id) {
    throw new TRPCError({ code: "UNAUTHORIZED" });
  }
  return next({ ctx: { ...ctx, session: ctx.session } });
});

// Require membership in the requested group
export const groupProcedure = protectedProcedure
  .input((input: unknown) => {
    if (typeof input === "object" && input !== null && "groupId" in input) {
      return input as { groupId: string; [key: string]: unknown };
    }
    throw new TRPCError({ code: "BAD_REQUEST", message: "groupId required" });
  })
  .use(async ({ ctx, input, next }) => {
    const { prisma, session } = ctx;
    const member = await prisma.groupMember.findUnique({
      where: {
        groupId_userId: {
          groupId: (input as { groupId: string }).groupId,
          userId: session.user.id,
        },
      },
    });
    if (!member) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Not a member of this group" });
    }
    return next({ ctx: { ...ctx, groupMember: member } });
  });
