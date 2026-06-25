import "server-only";
import { appRouter } from "@/server/routers";
import { createContext } from "@/server/context";
import type { FetchCreateContextFnOptions } from "@trpc/server/adapters/fetch";

export async function getServerCaller(req: Request) {
  const ctx = await createContext({ req } as FetchCreateContextFnOptions);
  return appRouter.createCaller(ctx);
}
