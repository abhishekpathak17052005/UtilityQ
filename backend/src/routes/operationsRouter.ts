import { z } from "zod";
import {
  router,
  workspaceAdminProcedure,
  workspaceProcedure,
} from "../core/trpc";
import * as erp from "../erpDb";
import * as currencyRepairDb from "../currencyRepairDb";
import * as retainerDb from "../retainerDb";
import {
  attendanceDateRange,
  billingClassification,
  clientInput,
  consultantInput,
  projectInput,
  timeEntryInput,
  timeEntryStatus,
} from "./schemas";

export const attendanceRouter = router({
  status: workspaceProcedure("time.read").query(({ ctx }) =>
    erp.getAttendanceStatus(ctx.user)
  ),
  billableSummary: workspaceProcedure("time.read")
    .input(attendanceDateRange)
    .query(({ ctx, input }) =>
      erp.getAttendanceBillableSummary(input, ctx.user)
    ),
  organizationBillableSummary: workspaceProcedure("metrics.financial")
    .input(attendanceDateRange)
    .query(({ ctx, input }) =>
      erp.getOrganizationAttendanceBillableSummary(input, ctx.user)
    ),
  organizationStatus: workspaceAdminProcedure.query(({ ctx }) =>
    erp.listOrganizationAttendance(ctx.user)
  ),
  signIn: workspaceProcedure("time.read").mutation(({ ctx }) =>
    erp.signInAttendance(ctx.user)
  ),
  signOut: workspaceProcedure("time.read").mutation(({ ctx }) =>
    erp.signOutAttendance(ctx.user)
  ),
});

export const presenceRouter = router({
  heartbeat: workspaceProcedure("time.read").mutation(({ ctx }) =>
    erp.recordUserPresence(ctx.user)
  ),
});

export const consultantsRouter = router({
  list: workspaceProcedure("consultants.read").query(({ ctx }) =>
    erp.listConsultants(ctx.user)
  ),
  get: workspaceProcedure("consultants.read")
    .input(z.object({ id: z.string().min(1) }))
    .query(({ ctx, input }) => erp.getConsultant(input.id, ctx.user)),
  create: workspaceProcedure("consultants.manage")
    .input(consultantInput)
    .mutation(({ ctx, input }) => erp.createConsultant(input, ctx.user)),
  update: workspaceProcedure("consultants.manage")
    .input(z.object({ id: z.string().min(1), data: consultantInput }))
    .mutation(({ ctx, input }) =>
      erp.updateConsultant(input.id, input.data, ctx.user)
    ),
  deactivate: workspaceProcedure("consultants.manage")
    .input(z.object({ id: z.string().min(1) }))
    .mutation(({ ctx, input }) => erp.deactivateConsultant(input.id, ctx.user)),
});

export const clientsRouter = router({
  list: workspaceProcedure("clients.read").query(({ ctx }) =>
    erp.listClients(ctx.user)
  ),
  get: workspaceProcedure("clients.read")
    .input(z.object({ id: z.string().min(1) }))
    .query(({ ctx, input }) => erp.getClient(input.id, ctx.user)),
  create: workspaceProcedure("clients.manage")
    .input(clientInput)
    .mutation(({ ctx, input }) => erp.createClient(input, ctx.user)),
  update: workspaceProcedure("clients.manage")
    .input(z.object({ id: z.string().min(1), data: clientInput }))
    .mutation(({ ctx, input }) =>
      erp.updateClient(input.id, input.data, ctx.user)
    ),
});

export const projectsRouter = router({
  list: workspaceProcedure("projects.read").query(({ ctx }) =>
    erp.listProjects(ctx.user)
  ),
  get: workspaceProcedure("projects.read")
    .input(z.object({ id: z.string().min(1) }))
    .query(({ ctx, input }) => erp.getProject(input.id, ctx.user)),
  create: workspaceProcedure("projects.manage")
    .input(projectInput)
    .mutation(({ ctx, input }) => erp.createProject(input, ctx.user)),
  update: workspaceProcedure("projects.manage")
    .input(z.object({ id: z.string().min(1), data: projectInput }))
    .mutation(({ ctx, input }) =>
      erp.updateProject(input.id, input.data, ctx.user)
    ),
  budgetSummaries: workspaceProcedure("projects.read").query(({ ctx }) =>
    erp.listProjectBudgetSummaries(ctx.user)
  ),
});

const timeEntryMetricsInput = z.object({
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  consultantId: z.string().optional(),
  clientId: z.string().optional(),
  projectId: z.string().optional(),
});

export const timeEntriesRouter = router({
  list: workspaceProcedure("time.read")
    .input(
      z
        .object({
          consultantId: z.string().optional(),
          clientId: z.string().optional(),
          projectId: z.string().optional(),
          billingClassification: billingClassification.optional(),
          status: timeEntryStatus.optional(),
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
    .query(({ ctx, input }) => erp.listTimeEntries(input, ctx.user)),
  get: workspaceProcedure("time.read")
    .input(z.object({ id: z.string().min(1) }))
    .query(({ ctx, input }) => erp.getTimeEntry(input.id, ctx.user)),
  create: workspaceProcedure("time.write")
    .input(timeEntryInput)
    .mutation(({ ctx, input }) => erp.createTimeEntry(input, ctx.user)),
  update: workspaceProcedure("time.write")
    .input(z.object({ id: z.string().min(1), data: timeEntryInput }))
    .mutation(({ ctx, input }) =>
      erp.updateTimeEntry(input.id, input.data, ctx.user)
    ),
  submit: workspaceProcedure("time.submit")
    .input(z.object({ id: z.string().min(1) }))
    .mutation(({ ctx, input }) =>
      erp.transitionTimeEntry(input.id, "Submitted", ctx.user)
    ),
  approve: workspaceProcedure("billing.approve")
    .input(z.object({ id: z.string().min(1) }))
    .mutation(({ ctx, input }) =>
      erp.transitionTimeEntry(input.id, "Approved", ctx.user)
    ),
  reject: workspaceProcedure("billing.approve")
    .input(
      z.object({
        id: z.string().min(1),
        reason: z.string().trim().min(1).max(2000),
      })
    )
    .mutation(({ ctx, input }) =>
      erp.transitionTimeEntry(input.id, "Rejected", ctx.user, input.reason)
    ),
  returnToDraft: workspaceProcedure("billing.approve")
    .input(z.object({ id: z.string().min(1) }))
    .mutation(({ ctx, input }) =>
      erp.transitionTimeEntry(input.id, "Draft", ctx.user)
    ),
  approvalHistory: workspaceProcedure("time.read")
    .input(z.object({ id: z.string().min(1) }))
    .query(({ ctx, input }) => erp.listApprovalHistory(input.id, ctx.user)),
  saveWeekly: workspaceProcedure("time.write")
    .input(
      z.object({
        consultantId: z.string().min(1),
        weekStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        weekEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        entries: z.array(
          z.object({
            id: z.string().optional(),
            clientId: z.string().min(1),
            projectId: z.string().min(1),
            workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            hours: z.number().min(0).max(24),
            description: z.string().optional(),
            billingClassification: billingClassification.optional(),
          })
        ),
        submitAll: z.boolean().default(false),
      })
    )
    .mutation(({ ctx, input }) => erp.saveWeeklyTimeEntries(input, ctx.user)),
  workOptions: workspaceProcedure("time.read").query(({ ctx }) =>
    erp.listWorkOptions(ctx.user)
  ),
  metrics: workspaceProcedure("metrics.utilization")
    .input(timeEntryMetricsInput.default({}))
    .query(({ ctx, input }) => erp.timeEntryMetrics(input, ctx.user)),
  groupedMetrics: workspaceProcedure("metrics.utilization")
    .input(
      timeEntryMetricsInput.extend({
        groupBy: z.enum(["consultantId", "projectId"]),
      })
    )
    .query(({ ctx, input }) => erp.groupedTimeEntryMetrics(input, ctx.user)),
  quarantinedCurrency: workspaceProcedure("billing.approve").query(({ ctx }) =>
    currencyRepairDb.listQuarantinedCurrencyEntries(ctx.user)
  ),
  repairCurrency: workspaceProcedure("billing.approve")
    .input(
      z.object({
        timeEntryId: z.string().min(1),
        resolution: z.enum([
          "confirm_original",
          "explicit_conversion",
          "keep_quarantined",
          "return_to_draft",
        ]),
        authoritativeCurrency: z.enum(["USD", "EUR", "GBP", "INR"]).optional(),
        sourceCurrency: z.enum(["USD", "EUR", "GBP", "INR"]).optional(),
        targetCurrency: z.enum(["USD", "EUR", "GBP", "INR"]).optional(),
        exchangeRate: z.coerce.number().positive().optional(),
        exchangeRateSource: z.string().trim().max(160).optional(),
        effectiveDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        reason: z.string().trim().min(5).max(500),
        confirmed: z.boolean(),
      })
    )
    .mutation(({ ctx, input }) =>
      currencyRepairDb.repairTimeEntryCurrency(input, ctx.user)
    ),
});

export const alertsRouter = router({
  operational: workspaceProcedure("clients.read").query(async ({ ctx }) => {
    const [erpAlerts, retainerAlerts] = await Promise.all([
      erp.getOperationalAlerts(ctx.user),
      retainerDb.getRetainerAlerts(ctx.user),
    ]);
    const mappedRetainerAlerts = retainerAlerts.map(ra => ({
      id: `retainer-${ra.retainerId}-${ra.type}`,
      category: "RETAINER" as const,
      title: `Retainer: ${ra.retainerName}`,
      message: ra.message,
      severity:
        ra.severity === "critical"
          ? ("critical" as const)
          : ("warning" as const),
      targetRoute: `/retainers?retainerId=${encodeURIComponent(ra.retainerId)}`,
      metadata: { retainerId: ra.retainerId, type: ra.type },
      createdAt: new Date().toISOString(),
    }));
    return [...erpAlerts, ...mappedRetainerAlerts];
  }),
});
