import { COOKIE_NAME } from "@shared/const";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  ANNUAL_DISCOUNT_PERCENT,
  FEATURE_LABELS,
  getSubscriptionTerms,
  GST_RATE_PERCENT,
  SAAS_PLANS,
  TRIAL_DAYS,
  TRIAL_USER_LIMIT,
} from "../billingCatalog";
import { getSessionCookieOptions } from "../core/cookies";
import { session } from "../core/session";
import {
  adminProcedure,
  protectedProcedure,
  publicProcedure,
  router,
} from "../core/trpc";
import { clearUserPresence } from "../db";
import {
  sendSalesInquiryAdminEmail,
  sendSalesInquiryConfirmationEmail,
} from "../email";
import { collection, getMongoDb, type MongoUser } from "../mongo";
import { isRazorpayConfigured } from "../razorpay";
import {
  bumpUserSessionVersion,
  completeRegistrationPayment,
  createSalesInquiry,
  createSubscriptionCheckoutOrder,
  getOrganizationSubscriptionStatus,
  listOrganizationPayments,
  prepareRegistrationCheckoutOrder,
  verifyAndActivateSubscriptionPayment,
} from "../subscriptionDb";

const paidPlanSchema = z.enum(["starter", "growth", "enterprise"]);
const billingCycleSchema = z.enum(["monthly", "annual"]);

async function revokeCallerSession(ctx: {
  user: { id: string } | null;
  req: Parameters<typeof getSessionCookieOptions>[0];
  res: {
    clearCookie: (name: string, options?: Record<string, unknown>) => void;
  };
}) {
  if (ctx.user?.id) {
    await clearUserPresence(ctx.user.id).catch(() => undefined);
    await bumpUserSessionVersion(ctx.user.id).catch(() => undefined);
  }
  const cookieOptions = getSessionCookieOptions(ctx.req);
  ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
}

export const billingRouter = router({
  catalog: publicProcedure.query(() => ({
    plans: SAAS_PLANS,
    featureLabels: FEATURE_LABELS,
    terms: getSubscriptionTerms(),
    trialDays: TRIAL_DAYS,
    trialUserLimit: TRIAL_USER_LIMIT,
    gstRatePercent: GST_RATE_PERCENT,
    annualDiscountPercent: ANNUAL_DISCOUNT_PERCENT,
    razorpayConfigured: isRazorpayConfigured(),
  })),

  currentSubscription: protectedProcedure.query(async ({ ctx }) => {
    if (!ctx.user.organizationId) {
      return null;
    }
    return getOrganizationSubscriptionStatus(ctx.user.organizationId, ctx.user);
  }),

  startTrial: adminProcedure.mutation(() => {
    throw new TRPCError({
      code: "FORBIDDEN",
      message:
        "Organizations require verified Razorpay payment before creation. Complete checkout on /pricing.",
    });
  }),

  prepareRegistrationOrder: publicProcedure
    .input(
      z.discriminatedUnion("mode", [
        z.object({
          mode: z.literal("newUser"),
          planId: paidPlanSchema,
          billingCycle: billingCycleSchema,
          organizationName: z.string().trim().min(2).max(100),
          organizationSlug: z.string().trim().min(2).max(50),
          description: z.string().trim().max(500).optional().nullable(),
          adminName: z.string().trim().min(1).max(100),
          adminEmail: z.string().trim().email(),
          password: z.string().min(8).max(128),
        }),
        z.object({
          mode: z.literal("existingUser"),
          planId: paidPlanSchema,
          billingCycle: billingCycleSchema,
          organizationName: z.string().trim().min(2).max(100),
          organizationSlug: z.string().trim().min(2).max(50),
          description: z.string().trim().max(500).optional().nullable(),
        }),
      ])
    )
    .mutation(async ({ ctx, input }) => {
      if (input.mode === "existingUser" && !ctx.user) {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Sign in before creating an organization for your account.",
        });
      }
      return prepareRegistrationCheckoutOrder(input, ctx.user);
    }),

  completeRegistrationPayment: publicProcedure
    .input(
      z.object({
        checkoutToken: z.string().trim().min(1),
        razorpayOrderId: z.string().trim().min(1),
        razorpayPaymentId: z.string().trim().min(1),
        razorpaySignature: z.string().trim().min(1),
      })
    )
    .mutation(async ({ ctx, input }) => {
      try {
        const result = await completeRegistrationPayment(input);
        const token = await session.createSessionToken(result.user.openId, {
          name: result.user.name || result.user.email || "",
          sessionVersion: result.user.sessionVersion ?? 0,
        });
        ctx.res.cookie(COOKIE_NAME, token, getSessionCookieOptions(ctx.req));
        return result;
      } catch (error) {
        await revokeCallerSession(ctx);
        throw error;
      }
    }),

  abortCheckout: publicProcedure.mutation(async ({ ctx }) => {
    await revokeCallerSession(ctx);
    return { aborted: true } as const;
  }),

  payments: adminProcedure.query(async ({ ctx }) => {
    if (!ctx.user.organizationId) {
      return [];
    }
    return listOrganizationPayments(ctx.user.organizationId);
  }),

  createOrder: adminProcedure
    .input(
      z.object({
        planId: paidPlanSchema,
        billingCycle: billingCycleSchema,
      })
    )
    .mutation(async ({ ctx, input }) => {
      if (!ctx.user.organizationId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "Create or join an organization before purchasing a subscription.",
        });
      }
      return createSubscriptionCheckoutOrder(ctx.user, input);
    }),

  verifyPayment: adminProcedure
    .input(
      z.object({
        razorpayOrderId: z.string().trim().min(1),
        razorpayPaymentId: z.string().trim().min(1),
        razorpaySignature: z.string().trim().min(1),
      })
    )
    .mutation(async ({ ctx, input }) => {
      try {
        return await verifyAndActivateSubscriptionPayment(ctx.user, input);
      } catch (error) {
        await revokeCallerSession(ctx);
        throw error;
      }
    }),

  contactSales: publicProcedure
    .input(
      z.object({
        contactName: z.string().trim().min(2, "Full name is required").max(120),
        workEmail: z.string().trim().email("Enter a valid work email"),
        companyName: z
          .string()
          .trim()
          .min(2, "Organization name is required")
          .max(150),
        phone: z.string().trim().max(40).optional().nullable(),
        expectedSeats: z
          .number()
          .int()
          .min(
            101,
            "Custom Enterprise plans are for organizations with more than 100 users."
          )
          .max(100000),
        notes: z.string().trim().max(2000).optional().nullable(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const inquiry = await createSalesInquiry({
        organizationId: ctx.user?.organizationId ?? null,
        userId: ctx.user?.id ?? null,
        contactName: input.contactName,
        workEmail: input.workEmail,
        companyName: input.companyName,
        phone: input.phone,
        expectedSeats: input.expectedSeats,
        notes: input.notes,
      });

      // Notify requester with confirmation (best-effort)
      void sendSalesInquiryConfirmationEmail({
        to: input.workEmail,
        contactName: input.contactName,
        companyName: input.companyName,
        expectedSeats: input.expectedSeats,
      }).catch(() => false);

      // Notify platform admin/sales desk (best-effort)
      let adminRecipient = (
        process.env.SALES_INQUIRY_EMAIL ||
        process.env.ALERT_ADMIN_EMAIL ||
        process.env.ERROR_ALERT_EMAIL ||
        process.env.SUPERADMIN_EMAIL ||
        ""
      ).trim();

      if (!adminRecipient) {
        try {
          const db = await getMongoDb();
          if (db) {
            const superadmin = await collection<MongoUser>(db, "users").findOne(
              { role: "superadmin", status: "active" },
              { projection: { email: 1 } }
            );
            adminRecipient = superadmin?.email?.trim() || "";
          }
        } catch {
          // Ignore lookup error
        }
      }

      if (adminRecipient) {
        void sendSalesInquiryAdminEmail({
          to: adminRecipient,
          contactName: input.contactName,
          workEmail: input.workEmail,
          companyName: input.companyName,
          phone: input.phone,
          expectedSeats: input.expectedSeats,
          notes: input.notes,
        }).catch(() => false);
      }

      return inquiry;
    }),
});
