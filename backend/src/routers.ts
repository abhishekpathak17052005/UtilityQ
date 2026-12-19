import { systemRouter } from "./core/systemRouter";
import { router } from "./core/trpc";
import {
  authRouter,
  joinRequestsRouter,
  notificationsRouter,
  organizationsRouter,
  usersRouter,
} from "./routes/authRouter";
import {
  expensesRouter,
  invoicesRouter,
  retainersRouter,
} from "./routes/financeRouter";
import {
  alertsRouter,
  attendanceRouter,
  clientsRouter,
  consultantsRouter,
  presenceRouter,
  projectsRouter,
  timeEntriesRouter,
} from "./routes/operationsRouter";
import { platformRouter } from "./routes/platformRouter";
import { billingRouter } from "./routes/billingRouter";
import { revenueRouter } from "./routes/revenueRouter";

export const appRouter = router({
  system: systemRouter,
  auth: authRouter,
  organizations: organizationsRouter,
  joinRequests: joinRequestsRouter,
  notifications: notificationsRouter,
  users: usersRouter,
  platform: platformRouter,
  billing: billingRouter,
  attendance: attendanceRouter,
  presence: presenceRouter,
  consultants: consultantsRouter,
  clients: clientsRouter,
  projects: projectsRouter,
  timeEntries: timeEntriesRouter,
  retainers: retainersRouter,
  alerts: alertsRouter,
  invoices: invoicesRouter,
  expenses: expensesRouter,
  revenue: revenueRouter,
});

export type AppRouter = typeof appRouter;
