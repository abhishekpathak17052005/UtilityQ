import { z } from "zod";
import { permissionProcedure, router } from "../core/trpc";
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

export const retainersRouter = router({
  list: permissionProcedure("clients.read").query(({ ctx }) =>
    retainerDb.listRetainers(ctx.user)
  ),
  get: permissionProcedure("clients.read")
    .input(z.object({ id: z.string().min(1) }))
    .query(({ ctx, input }) => retainerDb.getRetainer(input.id, ctx.user)),
  create: permissionProcedure("clients.manage")
    .input(retainerInput)
    .mutation(({ ctx, input }) => retainerDb.createRetainer(input, ctx.user)),
  update: permissionProcedure("clients.manage")
    .input(z.object({ id: z.string().min(1), data: retainerInput }))
    .mutation(({ ctx, input }) =>
      retainerDb.updateRetainer(input.id, input.data, ctx.user)
    ),
  activate: permissionProcedure("clients.manage")
    .input(z.object({ id: z.string().min(1) }))
    .mutation(({ ctx, input }) =>
      retainerDb.activateRetainer(input.id, ctx.user)
    ),
  terminate: permissionProcedure("clients.manage")
    .input(z.object({ id: z.string().min(1) }))
    .mutation(({ ctx, input }) =>
      retainerDb.terminateRetainer(input.id, ctx.user)
    ),
  usage: permissionProcedure("clients.read")
    .input(z.object({ id: z.string().min(1) }))
    .query(({ ctx, input }) => retainerDb.getRetainerUsage(input.id, ctx.user)),
  alerts: permissionProcedure("clients.read").query(({ ctx }) =>
    retainerDb.getRetainerAlerts(ctx.user)
  ),
  insights: permissionProcedure("clients.read").query(({ ctx }) =>
    retainerDb.getRetainerInsights(ctx.user)
  ),
});

export const invoicesRouter = router({
  list: permissionProcedure("clients.read")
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
  get: permissionProcedure("clients.read")
    .input(z.object({ id: z.string().min(1) }))
    .query(({ ctx, input }) => invoiceDb.getInvoice(input.id, ctx.user)),
  create: permissionProcedure("clients.manage")
    .input(createInvoiceInput)
    .mutation(({ ctx, input }) => invoiceDb.createInvoice(input, ctx.user)),
  generateFromTime: permissionProcedure("clients.manage")
    .input(generateInvoiceInput)
    .mutation(({ ctx, input }) =>
      invoiceDb.generateInvoiceFromTimeEntries(input, ctx.user)
    ),
  updateStatus: permissionProcedure("clients.manage")
    .input(z.object({ id: z.string().min(1), status: invoiceStatus }))
    .mutation(({ ctx, input }) =>
      invoiceDb.updateInvoiceStatus(input.id, input.status, ctx.user)
    ),
  delete: permissionProcedure("clients.manage")
    .input(z.object({ id: z.string().min(1) }))
    .mutation(({ ctx, input }) => invoiceDb.deleteInvoice(input.id, ctx.user)),
  metrics: permissionProcedure("clients.read").query(({ ctx }) =>
    invoiceDb.invoiceMetrics(ctx.user)
  ),
});

export const expensesRouter = router({
  list: permissionProcedure("time.read")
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
  get: permissionProcedure("time.read")
    .input(z.object({ id: z.string().min(1) }))
    .query(({ ctx, input }) => expenseDb.getExpense(input.id, ctx.user)),
  create: permissionProcedure("time.read")
    .input(expenseInput)
    .mutation(({ ctx, input }) => expenseDb.createExpense(input, ctx.user)),
  update: permissionProcedure("time.read")
    .input(z.object({ id: z.string().min(1), data: expenseInput }))
    .mutation(({ ctx, input }) =>
      expenseDb.updateExpense(input.id, input.data, ctx.user)
    ),
  submit: permissionProcedure("time.read")
    .input(z.object({ id: z.string().min(1) }))
    .mutation(({ ctx, input }) => expenseDb.submitExpense(input.id, ctx.user)),
  approve: permissionProcedure("expenses.approve")
    .input(z.object({ id: z.string().min(1) }))
    .mutation(({ ctx, input }) => expenseDb.approveExpense(input.id, ctx.user)),
  reject: permissionProcedure("expenses.approve")
    .input(z.object({ id: z.string().min(1), reason: z.string().min(1) }))
    .mutation(({ ctx, input }) =>
      expenseDb.rejectExpense(input.id, input.reason, ctx.user)
    ),
  delete: permissionProcedure("time.read")
    .input(z.object({ id: z.string().min(1) }))
    .mutation(({ ctx, input }) => expenseDb.deleteExpense(input.id, ctx.user)),
  metrics: permissionProcedure("time.read").query(({ ctx }) =>
    expenseDb.getExpenseMetrics(ctx.user)
  ),
});
