import { z } from "zod";
import type { PlanFeatureKey } from "../billingCatalog";
import { router, workspaceProcedure } from "../core/trpc";
import * as expenseDb from "../expenseDb";
import * as invoiceDb from "../invoiceDb";
import * as retainerDb from "../retainerDb";
import {
  createInvoiceInput,
  currency,
  expenseCategory,
  expenseInput,
  expenseStatus,
  generateInvoiceInput,
  invoiceStatus,
  retainerInput,
} from "./schemas";

function entitledProcedure(
  permission:
    | "clients.read"
    | "clients.manage"
    | "time.read"
    | "expenses.approve"
    | "invoices.read"
    | "invoices.manage",
  feature: PlanFeatureKey
) {
  return workspaceProcedure(permission, feature);
}

export const retainersRouter = router({
  list: entitledProcedure("clients.read", "retainers").query(({ ctx }) =>
    retainerDb.listRetainers(ctx.user)
  ),
  get: entitledProcedure("clients.read", "retainers")
    .input(z.object({ id: z.string().min(1) }))
    .query(({ ctx, input }) => retainerDb.getRetainer(input.id, ctx.user)),
  create: entitledProcedure("clients.manage", "retainers")
    .input(retainerInput)
    .mutation(({ ctx, input }) => retainerDb.createRetainer(input, ctx.user)),
  update: entitledProcedure("clients.manage", "retainers")
    .input(z.object({ id: z.string().min(1), data: retainerInput }))
    .mutation(({ ctx, input }) =>
      retainerDb.updateRetainer(input.id, input.data, ctx.user)
    ),
  activate: entitledProcedure("clients.manage", "retainers")
    .input(z.object({ id: z.string().min(1) }))
    .mutation(({ ctx, input }) =>
      retainerDb.activateRetainer(input.id, ctx.user)
    ),
  terminate: entitledProcedure("clients.manage", "retainers")
    .input(z.object({ id: z.string().min(1) }))
    .mutation(({ ctx, input }) =>
      retainerDb.terminateRetainer(input.id, ctx.user)
    ),
  usage: entitledProcedure("clients.read", "retainers")
    .input(z.object({ id: z.string().min(1) }))
    .query(({ ctx, input }) => retainerDb.getRetainerUsage(input.id, ctx.user)),
  alerts: entitledProcedure("clients.read", "retainers").query(({ ctx }) =>
    retainerDb.getRetainerAlerts(ctx.user)
  ),
  insights: entitledProcedure("clients.read", "retainers").query(({ ctx }) =>
    retainerDb.getRetainerInsights(ctx.user)
  ),
});

export const invoicesRouter = router({
  list: entitledProcedure("invoices.read", "invoices")
    .input(
      z
        .object({
          clientId: z.string().optional(),
          projectId: z.string().optional(),
          status: invoiceStatus.optional(),
          currency: currency.optional(),
          from: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/)
            .optional(),
          to: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/)
            .optional(),
          query: z.string().max(200).optional(),
          page: z.number().int().positive().default(1),
          pageSize: z.number().int().positive().max(100).default(50),
        })
        .default({ page: 1, pageSize: 50 })
    )
    .query(({ ctx, input }) => invoiceDb.listInvoices(input, ctx.user)),
  get: entitledProcedure("invoices.read", "invoices")
    .input(z.object({ id: z.string().min(1) }))
    .query(({ ctx, input }) => invoiceDb.getInvoice(input.id, ctx.user)),
  create: entitledProcedure("invoices.manage", "invoices")
    .input(createInvoiceInput)
    .mutation(({ ctx, input }) => invoiceDb.createInvoice(input, ctx.user)),
  generateFromTime: entitledProcedure("invoices.manage", "invoices")
    .input(generateInvoiceInput)
    .mutation(({ ctx, input }) =>
      invoiceDb.generateInvoiceFromTimeEntries(input, ctx.user)
    ),
  updateStatus: entitledProcedure("invoices.manage", "invoices")
    .input(z.object({ id: z.string().min(1), status: invoiceStatus }))
    .mutation(({ ctx, input }) =>
      invoiceDb.updateInvoiceStatus(input.id, input.status, ctx.user)
    ),
  delete: entitledProcedure("invoices.manage", "invoices")
    .input(z.object({ id: z.string().min(1) }))
    .mutation(({ ctx, input }) => invoiceDb.deleteInvoice(input.id, ctx.user)),
  metrics: entitledProcedure("invoices.read", "invoices").query(({ ctx }) =>
    invoiceDb.invoiceMetrics(ctx.user)
  ),
});

export const expensesRouter = router({
  list: entitledProcedure("time.read", "expenses")
    .input(
      z
        .object({
          consultantId: z.string().optional(),
          clientId: z.string().optional(),
          projectId: z.string().optional(),
          category: expenseCategory.optional(),
          status: expenseStatus.optional(),
          from: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/)
            .optional(),
          to: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/)
            .optional(),
          query: z.string().max(200).optional(),
          page: z.number().int().positive().default(1),
          pageSize: z.number().int().positive().max(100).default(50),
        })
        .default({ page: 1, pageSize: 50 })
    )
    .query(({ ctx, input }) => expenseDb.listExpenses(input, ctx.user)),
  get: entitledProcedure("time.read", "expenses")
    .input(z.object({ id: z.string().min(1) }))
    .query(({ ctx, input }) => expenseDb.getExpense(input.id, ctx.user)),
  create: entitledProcedure("time.read", "expenses")
    .input(expenseInput)
    .mutation(({ ctx, input }) => expenseDb.createExpense(input, ctx.user)),
  update: entitledProcedure("time.read", "expenses")
    .input(z.object({ id: z.string().min(1), data: expenseInput }))
    .mutation(({ ctx, input }) =>
      expenseDb.updateExpense(input.id, input.data, ctx.user)
    ),
  submit: entitledProcedure("time.read", "expenses")
    .input(z.object({ id: z.string().min(1) }))
    .mutation(({ ctx, input }) => expenseDb.submitExpense(input.id, ctx.user)),
  approve: entitledProcedure("expenses.approve", "expenses")
    .input(z.object({ id: z.string().min(1) }))
    .mutation(({ ctx, input }) => expenseDb.approveExpense(input.id, ctx.user)),
  reject: entitledProcedure("expenses.approve", "expenses")
    .input(z.object({ id: z.string().min(1), reason: z.string().min(1) }))
    .mutation(({ ctx, input }) =>
      expenseDb.rejectExpense(input.id, input.reason, ctx.user)
    ),
  delete: entitledProcedure("time.read", "expenses")
    .input(z.object({ id: z.string().min(1) }))
    .mutation(({ ctx, input }) => expenseDb.deleteExpense(input.id, ctx.user)),
  metrics: entitledProcedure("time.read", "expenses").query(({ ctx }) =>
    expenseDb.getExpenseMetrics(ctx.user)
  ),
});
