import { z } from "zod";
import { publicProcedure, router } from "../core/trpc";
import {
  getPlatformAnalyticsConfig,
  recordErrorLog,
  recordPageView,
  submitCustomerFeedback,
} from "../telemetryDb";

export const telemetryRouter = router({
  publicConfig: publicProcedure.query(async () => {
    const cfg = await getPlatformAnalyticsConfig();
    return {
      ga4MeasurementId: cfg.ga4MeasurementId,
      gtmContainerId: cfg.gtmContainerId,
      gscVerificationToken: cfg.gscVerificationToken,
      gscSiteUrl: cfg.gscSiteUrl,
    };
  }),

  trackPageView: publicProcedure
    .input(
      z.object({
        path: z.string().trim().min(1).max(200),
        referrer: z.string().trim().max(300).optional().nullable(),
        visitorId: z.string().trim().min(6).max(80),
      })
    )
    .mutation(({ input }) => recordPageView(input)),

  reportClientError: publicProcedure
    .input(
      z.object({
        message: z.string().trim().min(1).max(500),
        stack: z.string().max(2000).optional().nullable(),
        path: z.string().max(200).optional().nullable(),
      })
    )
    .mutation(async ({ input }) => {
      await recordErrorLog({
        source: "frontend",
        message: input.message,
        stack: input.stack,
        path: input.path,
      });
      return { ok: true as const };
    }),

  submitFeedback: publicProcedure
    .input(
      z.object({
        name: z.string().trim().min(1, "Name is required").max(100),
        email: z.string().trim().email("Enter a valid email"),
        category: z.enum(["bug", "feature", "billing", "general"]),
        rating: z.number().int().min(1).max(5),
        message: z.string().trim().min(5, "Please share a few words").max(2000),
        pagePath: z.string().max(200).optional().nullable(),
      })
    )
    .mutation(({ ctx, input }) =>
      submitCustomerFeedback({
        userId: ctx.user?.id ?? null,
        organizationId: ctx.user?.organizationId ?? null,
        name: input.name,
        email: input.email,
        category: input.category,
        rating: input.rating,
        message: input.message,
        pagePath: input.pagePath,
      })
    ),
});
