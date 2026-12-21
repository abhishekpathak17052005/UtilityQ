import { z } from "zod";
import { router, superadminProcedure } from "../core/trpc";
import { sendFeatureAnnouncementEmail } from "../email";
import { requireMongoDb } from "../mongo";
import {
  getPlatformOverview,
  listPlatformAttendance,
  listPlatformConsultants,
  listPlatformUsers,
  platformCreateOrganization,
  platformCreateUser,
  platformDeleteOrganization,
  platformUpdateUser,
} from "../platformDb";
import {
  getPlatformAnalyticsConfig,
  getPlatformTelemetryDashboard,
  listCustomerFeedback,
  resolveErrorLog,
  testPlatformIntegrations,
  updateCustomerFeedbackStatus,
  updatePlatformAnalyticsConfig,
} from "../telemetryDb";

const platformRoleSchema = z.enum([
  "superadmin",
  "admin",
  "manager",
  "finance",
  "consultant",
  "user",
]);

const userStatusSchema = z.enum(["active", "disabled"]);

export const platformRouter = router({
  overview: superadminProcedure.query(() => getPlatformOverview()),
  consultants: superadminProcedure
    .input(
      z
        .object({
          organizationId: z.string().min(1).optional(),
          query: z.string().trim().max(120).optional(),
        })
        .optional()
    )
    .query(({ input }) => listPlatformConsultants(input)),
  users: superadminProcedure
    .input(
      z
        .object({
          organizationId: z.string().min(1).optional(),
          role: platformRoleSchema.optional(),
          query: z.string().trim().max(120).optional(),
        })
        .optional()
    )
    .query(({ input }) => listPlatformUsers(input)),
  attendance: superadminProcedure
    .input(
      z
        .object({
          organizationId: z.string().min(1).optional(),
        })
        .optional()
    )
    .query(({ input }) => listPlatformAttendance(input)),
  createOrganization: superadminProcedure
    .input(
      z.object({
        name: z
          .string()
          .trim()
          .min(2, "Name must be at least 2 characters")
          .max(100),
        slug: z
          .string()
          .trim()
          .min(2, "Identifier must be at least 2 characters")
          .max(50),
        description: z.string().trim().max(500).optional().nullable(),
      })
    )
    .mutation(({ ctx, input }) =>
      platformCreateOrganization({
        name: input.name,
        slug: input.slug,
        description: input.description,
        createdByUserId: ctx.user.id,
      })
    ),
  deleteOrganization: superadminProcedure
    .input(z.object({ organizationId: z.string().min(1) }))
    .mutation(({ input }) => platformDeleteOrganization(input.organizationId)),
  createUser: superadminProcedure
    .input(
      z.object({
        name: z.string().trim().min(1, "Name is required").max(100),
        email: z.string().trim().email("Invalid email address"),
        password: z
          .string()
          .min(8, "Password must be at least 8 characters")
          .max(128),
        role: platformRoleSchema,
        organizationId: z.string().min(1).nullable().optional(),
        consultantId: z.string().min(1).nullable().optional(),
      })
    )
    .mutation(({ input }) => platformCreateUser(input)),
  updateUser: superadminProcedure
    .input(
      z.object({
        userId: z.string().min(1),
        role: platformRoleSchema.optional(),
        status: userStatusSchema.optional(),
        organizationId: z.string().min(1).nullable().optional(),
        consultantId: z.string().min(1).nullable().optional(),
      })
    )
    .mutation(({ ctx, input }) => platformUpdateUser(ctx.user.id, input)),
  analyticsConfig: superadminProcedure.query(() =>
    getPlatformAnalyticsConfig()
  ),
  updateAnalyticsConfig: superadminProcedure
    .input(
      z.object({
        ga4MeasurementId: z
          .string()
          .trim()
          .max(64)
          .refine(
            val => val === "" || /^G-[A-Z0-9]+$/i.test(val),
            "GA4 Measurement ID must match format G-XXXXXXXXXX"
          ),
        ga4PropertyId: z
          .string()
          .trim()
          .max(64)
          .refine(
            val => val === "" || /^\d{6,15}$/.test(val),
            "GA4 Property ID must be numeric digits"
          ),
        gtmContainerId: z
          .string()
          .trim()
          .max(64)
          .refine(
            val => val === "" || /^GTM-[A-Z0-9]+$/i.test(val),
            "GTM Container ID must match format GTM-XXXXXXX"
          )
          .optional(),
        gscVerificationToken: z.string().trim().max(180),
        gscSiteUrl: z
          .string()
          .trim()
          .max(240)
          .refine(val => {
            if (!val) return true;
            try {
              const u = new URL(val);
              return u.protocol === "https:" || u.protocol === "http:";
            } catch {
              return false;
            }
          }, "Site URL must be a valid http(s) URL"),
      })
    )
    .mutation(({ input }) => updatePlatformAnalyticsConfig(input)),
  testIntegrations: superadminProcedure.mutation(() =>
    testPlatformIntegrations()
  ),
  telemetryDashboard: superadminProcedure
    .input(
      z
        .object({ days: z.number().int().min(7).max(90).default(14) })
        .default({ days: 14 })
    )
    .query(({ input }) => getPlatformTelemetryDashboard(input.days)),
  resolveError: superadminProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(({ input }) => resolveErrorLog(input.id)),
  feedbackList: superadminProcedure
    .input(
      z
        .object({
          status: z.enum(["open", "reviewed", "resolved"]).optional(),
        })
        .optional()
    )
    .query(({ input }) => listCustomerFeedback(input?.status)),
  updateFeedbackStatus: superadminProcedure
    .input(
      z.object({
        id: z.string().min(1),
        status: z.enum(["open", "reviewed", "resolved"]),
      })
    )
    .mutation(({ input }) =>
      updateCustomerFeedbackStatus(input.id, input.status)
    ),
  sendFeatureAnnouncement: superadminProcedure
    .input(
      z.object({
        title: z.string().trim().min(3).max(120),
        summary: z.string().trim().min(10).max(1000),
        highlights: z.array(z.string().trim().min(2).max(160)).max(8).optional(),
        ctaUrl: z.string().trim().max(240).optional(),
      })
    )
    .mutation(async ({ input }) => {
      const db = await requireMongoDb();
      const [activeUsers, subscribers] = await Promise.all([
        db
          .collection<{ email?: string }>("users")
          .find({ status: "active" }, { projection: { email: 1 } })
          .toArray(),
        db
          .collection<{ email?: string }>("newsletterSubscriptions")
          .find({}, { projection: { email: 1 } })
          .toArray(),
      ]);

      const recipients = [
        ...new Set(
          [...activeUsers, ...subscribers]
            .map(row => row.email?.trim().toLowerCase() || "")
            .filter(
              email =>
                Boolean(email) &&
                email.includes("@") &&
                !/\.(example|test)$/i.test(email)
            )
        ),
      ];

      let sentCount = 0;
      let failedCount = 0;
      for (const email of recipients) {
        const ok = await sendFeatureAnnouncementEmail({
          to: email,
          title: input.title,
          summary: input.summary,
          highlights: input.highlights,
          ctaUrl: input.ctaUrl,
        });
        if (ok) sentCount += 1;
        else failedCount += 1;
      }

      return {
        totalRecipients: recipients.length,
        sentCount,
        failedCount,
      };
    }),
});
