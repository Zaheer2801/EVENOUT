import { router } from "../trpc";
import { groupsRouter } from "./groups";
import { receiptsRouter } from "./receipts";
import { ledgerRouter } from "./ledger";
import { recurringRouter } from "./recurring";
import { insightsRouter } from "./insights";
import { rulesRouter } from "./rules";
import { notificationsRouter } from "./notifications";

export const appRouter = router({
  groups: groupsRouter,
  receipts: receiptsRouter,
  ledger: ledgerRouter,
  recurring: recurringRouter,
  insights: insightsRouter,
  rules: rulesRouter,
  notifications: notificationsRouter,
});

export type AppRouter = typeof appRouter;
