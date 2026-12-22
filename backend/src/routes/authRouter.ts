import { COOKIE_NAME } from "@shared/const";
import { TRPCError } from "@trpc/server";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { z } from "zod";
import { getSessionCookieOptions } from "../core/cookies";
import { session } from "../core/session";
import {
  assertUserSeatAvailable,
  syncTrialExpirationNotifications,
  validateOrganizationSetupDraft,
} from "../subscriptionDb";
import {
  adminProcedure,
  protectedProcedure,
  publicProcedure,
  router,
  workspaceAdminProcedure,
} from "../core/trpc";
import {
  approveJoinRequest,
  clearUserPresence,
  consumePasswordReset,
  consumePasswordResetForUser,
  countAdmins,
  countUnreadNotifications,
  createJoinRequest,
  createOrganization,
  createPasswordUser,
  getActiveJoinRequestForUser,
  getAuthUserByEmail,
  getOrganizationById,
  getOrganizationBySlug,
  getUserById,
  listJoinRequests,
  listNotifications,
  listUsers,
  markAllNotificationsAsRead,
  markNotificationAsRead,
  rejectJoinRequest,
  savePasswordReset,
  searchOrganizations,
  setEmailVerificationCode,
  setUserRole,
  setUserStatus,
  updateOrganization,
  upsertUser,
  verifyEmailWithCode,
  withdrawJoinRequest,
} from "../db";
import {
  sendEmailVerificationCodeEmail,
  sendPasswordChangeCodeEmail,
  sendPasswordResetEmail,
} from "../email";
import { normalizeEmail, verifyPassword } from "../password";
import { getOrganizationAdminOverview } from "../organizationAdminDb";
import { clearDistributedRateLimit, consumeRateLimit } from "../rateLimiter";
import { userRole, userStatus } from "./schemas";

function isMobileClientRequest(
  req: { headers?: Record<string, unknown> } | undefined
): boolean {
  const header = req?.headers?.["x-nexcore-client"];
  return typeof header === "string" && header.trim().toLowerCase() === "mobile";
}

export const authRouter = router({
  me: publicProcedure.query(opts => opts.ctx.user),
  canSetupAdmin: publicProcedure.query(async () => {
    const adminCount = await countAdmins();
    return { canSetup: adminCount === 0 };
  }),
  setupAdmin: publicProcedure
    .input(
      z.object({
        name: z.string().trim().min(1, "Name is required").max(100),
        email: z.string().trim().email("Invalid email address"),
        password: z
          .string()
          .min(8, "Password must be at least 8 characters")
          .max(128),
      })
    )
    .mutation(async ({ ctx, input }) => {
      if ((await countAdmins()) > 0) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Initial administrator setup has already been completed.",
        });
      }

      const normalized = normalizeEmail(input.email);
      if (await getAuthUserByEmail(normalized)) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "A user with this email address already exists.",
        });
      }

      const user = await createPasswordUser({
        name: input.name,
        email: normalized,
        password: input.password,
        role: "admin",
        membershipStatus: "active",
      });

      const token = await session.createSessionToken(user.openId, {
        name: user.name || user.email || "",
      });
      ctx.res.cookie(COOKIE_NAME, token, getSessionCookieOptions(ctx.req));
      return isMobileClientRequest(ctx.req)
        ? { ...user, sessionToken: token }
        : user;
    }),
  validateOrganizationDraft: publicProcedure
    .input(
      z.object({
        organizationName: z
          .string()
          .trim()
          .min(2, "Organization name must be at least 2 characters")
          .max(100),
        organizationSlug: z
          .string()
          .trim()
          .min(2, "Identifier must be at least 2 characters")
          .max(50),
        description: z.string().trim().max(500).optional(),
        adminName: z.string().trim().min(1, "Name is required").max(100),
        adminEmail: z.string().trim().email("Invalid email address"),
        password: z
          .string()
          .min(8, "Password must be at least 8 characters")
          .max(128),
      })
    )
    .mutation(async ({ input }) => {
      const checked = await validateOrganizationSetupDraft({
        mode: "newUser",
        organizationName: input.organizationName,
        organizationSlug: input.organizationSlug,
        adminEmail: input.adminEmail,
      });
      return { valid: true as const, slug: checked.slug };
    }),
  registerOrganization: publicProcedure
    .input(
      z.object({
        organizationName: z
          .string()
          .trim()
          .min(2, "Organization name must be at least 2 characters")
          .max(100),
        organizationSlug: z
          .string()
          .trim()
          .min(2, "Identifier must be at least 2 characters")
          .max(50),
        description: z.string().trim().max(500).optional(),
        adminName: z.string().trim().min(1, "Name is required").max(100),
        adminEmail: z.string().trim().email("Invalid email address"),
        password: z
          .string()
          .min(8, "Password must be at least 8 characters")
          .max(128),
      })
    )
    .mutation(() => {
      throw new TRPCError({
        code: "FORBIDDEN",
        message:
          "Organizations cannot be created before Razorpay payment is verified. Complete checkout on /pricing first.",
      });
    }),
  signup: publicProcedure
    .input(
      z.object({
        name: z.string().trim().min(1, "Name is required").max(100),
        email: z.string().trim().email("Invalid email address"),
        password: z
          .string()
          .min(8, "Password must be at least 8 characters")
          .max(128),
        organizationId: z.string().optional(),
        requestedRole: userRole.optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const normalized = normalizeEmail(input.email);
      const ip = ctx.req.ip || ctx.req.socket?.remoteAddress || "127.0.0.1";
      await consumeRateLimit(`signup:${ip}:${normalized}`);

      if (await getAuthUserByEmail(normalized)) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "An account with this email address already exists.",
        });
      }

      const verificationCode = String(randomInt(100000, 1000000));
      const codeHash = createHash("sha256")
        .update(verificationCode)
        .digest("hex");
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

      const user = await createPasswordUser({
        name: input.name,
        email: normalized,
        password: input.password,
        role: "user",
        membershipStatus: input.organizationId ? "pending" : "unassigned",
        organizationId: input.organizationId ?? null,
        emailVerified: false,
        emailVerificationCodeHash: codeHash,
        emailVerificationExpiresAt: expiresAt,
      });

      if (input.organizationId) {
        try {
          await createJoinRequest({
            organizationId: input.organizationId,
            userId: user.id,
            userName: input.name,
            userEmail: normalized,
            requestedRole: input.requestedRole ?? "consultant",
          });
        } catch (err) {
          console.warn("[Signup] Error creating join request:", err);
        }
      }

      const sent = await sendEmailVerificationCodeEmail({
        to: normalized,
        name: input.name,
        code: verificationCode,
      }).catch(err => {
        console.warn(
          "[Signup] Email verification delivery failed:",
          err instanceof Error ? err.message : "unknown error"
        );
        return false;
      });

      return {
        requiresEmailVerification: true as const,
        email: normalized,
        emailSent: sent,
        user,
      };
    }),
  verifyEmailCode: publicProcedure
    .input(
      z.object({
        email: z.string().trim().email("Invalid email address"),
        code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code"),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const normalized = normalizeEmail(input.email);
      const ip = ctx.req.ip || ctx.req.socket?.remoteAddress || "127.0.0.1";
      const rateLimitKey = `email-verify:${ip}:${normalized}`;
      await consumeRateLimit(rateLimitKey);

      const codeHash = createHash("sha256").update(input.code).digest("hex");
      const user = await verifyEmailWithCode(normalized, codeHash);
      if (!user) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "Invalid or expired verification code. Please check your inbox or request a new code.",
        });
      }

      await clearDistributedRateLimit(rateLimitKey);
      await clearDistributedRateLimit(`email-verify-resend:${ip}:${normalized}`);

      const token = await session.createSessionToken(user.openId, {
        name: user.name || user.email || "",
      });
      ctx.res.cookie(COOKIE_NAME, token, getSessionCookieOptions(ctx.req));
      return isMobileClientRequest(ctx.req)
        ? { ...user, sessionToken: token }
        : user;
    }),
  resendVerificationCode: publicProcedure
    .input(
      z.object({
        email: z.string().trim().email("Invalid email address"),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const normalized = normalizeEmail(input.email);
      const ip = ctx.req.ip || ctx.req.socket?.remoteAddress || "127.0.0.1";
      await consumeRateLimit(`email-verify-resend:${ip}:${normalized}`);

      const user = await getAuthUserByEmail(normalized);
      if (user && user.emailVerified === false && user.email) {
        const verificationCode = String(randomInt(100000, 1000000));
        const codeHash = createHash("sha256")
          .update(verificationCode)
          .digest("hex");
        const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
        await setEmailVerificationCode(
          user._id.toHexString(),
          codeHash,
          expiresAt
        );
        await sendEmailVerificationCodeEmail({
          to: user.email,
          name: user.name,
          code: verificationCode,
        }).catch(() => false);
      }

      return { success: true as const };
    }),
  login: publicProcedure
    .input(
      z.object({
        email: z.string().trim().email("Invalid email address"),
        password: z.string().min(1, "Password is required"),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const ip = ctx.req.ip || ctx.req.socket?.remoteAddress || "127.0.0.1";
      const normalized = normalizeEmail(input.email);
      const rateLimitKey = `${ip}:${normalized}`;

      await consumeRateLimit(rateLimitKey);

      const user = await getAuthUserByEmail(normalized);
      if (
        !user ||
        !user.passwordHash ||
        !user.passwordSalt ||
        !verifyPassword(input.password, user.passwordHash, user.passwordSalt)
      ) {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Invalid email or password.",
        });
      }
      if (user.status === "disabled") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Account is disabled. Please contact your administrator.",
        });
      }
      if (user.emailVerified === false) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            "EMAIL_VERIFICATION_REQUIRED: Please complete 2-step email verification using the 6-digit code sent to your inbox.",
        });
      }

      await clearDistributedRateLimit(rateLimitKey);

      const token = await session.createSessionToken(user.openId, {
        name: user.name || user.email || "",
      });
      ctx.res.cookie(COOKIE_NAME, token, getSessionCookieOptions(ctx.req));
      await upsertUser({ openId: user.openId, lastSignedIn: new Date() });

      const payload = {
        id: user._id.toHexString(),
        openId: user.openId,
        employeeId:
          user.employeeId ??
          `NX-${user._id.toHexString().slice(-12).toUpperCase()}`,
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status ?? "active",
        membershipStatus: user.membershipStatus,
        organizationId: user.organizationId?.toHexString() ?? null,
        consultantId: user.consultantId?.toHexString() ?? null,
      };
      return isMobileClientRequest(ctx.req)
        ? { ...payload, sessionToken: token }
        : payload;
    }),
  requestPasswordReset: publicProcedure
    .input(
      z.object({ email: z.string().trim().email("Invalid email address") })
    )
    .mutation(async ({ ctx, input }) => {
      const normalizedEmail = normalizeEmail(input.email);
      const ip = ctx.req.ip || ctx.req.socket?.remoteAddress || "127.0.0.1";
      await consumeRateLimit(`password-reset:${ip}:${normalizedEmail}`);

      const consoleOtp =
        process.env.PASSWORD_RESET_CONSOLE_OTP === "true" &&
        process.env.NODE_ENV !== "production";
      const user = await getAuthUserByEmail(normalizedEmail);
      if (!user?.passwordHash || !user.email) {
        console.info(
          "[Password Reset] Skipped email delivery: no active password account matched the requested email."
        );
        return {
          success: true,
          delivery: consoleOtp ? "console" : "email",
        } as const;
      }

      const token = consoleOtp
        ? String(randomInt(100000, 1000000))
        : randomBytes(32).toString("hex");
      const tokenHash = createHash("sha256").update(token).digest("hex");
      await savePasswordReset(
        user._id.toHexString(),
        tokenHash,
        new Date(Date.now() + (consoleOtp ? 15 : 60) * 60 * 1000)
      );
      if (consoleOtp) {
        const maskedEmail = normalizedEmail.replace(/^(.).+(@.*)$/, "$1***$2");
        console.info(
          `[Password Reset] OTP for ${maskedEmail}: ${token} (expires in 15 minutes)`
        );
        return { success: true, delivery: "console" } as const;
      }

      const originHeader =
        typeof ctx.req.headers.origin === "string"
          ? ctx.req.headers.origin
          : "";
      const configuredUrl = (
        process.env.SITE_URL ||
        process.env.APP_URL ||
        process.env.FRONTEND_URL ||
        originHeader ||
        "https://utilityq.cv"
      )
        .trim()
        .replace(/\/+$/, "");
      const isLocalOrigin = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])/i.test(
        configuredUrl
      );
      const appUrl =
        process.env.NODE_ENV === "production" && isLocalOrigin
          ? "https://utilityq.cv"
          : configuredUrl || "https://utilityq.cv";
      try {
        await sendPasswordResetEmail({ to: user.email, appUrl, token });
      } catch (err) {
        console.error(
          "[Password Reset] Delivery failed (returning uniform response to prevent account enumeration):",
          err instanceof Error ? err.message : "unknown error"
        );
      }
      return { success: true, delivery: "email" } as const;
    }),
  resetPassword: publicProcedure
    .input(
      z
        .object({
          token: z.string().min(1).optional(),
          code: z
            .string()
            .regex(/^\d{6}$/)
            .optional(),
          password: z.string().min(8).max(128),
        })
        .refine(
          input => Boolean(input.token) !== Boolean(input.code),
          "Provide either a reset token or a six-digit code."
        )
    )
    .mutation(async ({ ctx, input }) => {
      const ip = ctx.req.ip || ctx.req.socket?.remoteAddress || "127.0.0.1";
      await consumeRateLimit(`reset-password:${ip}`);
      const tokenHash = createHash("sha256")
        .update(input.code ?? input.token!)
        .digest("hex");
      if (!(await consumePasswordReset(tokenHash, input.password))) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "This reset code or link is invalid or expired. Please request a new one.",
        });
      }
      return { success: true } as const;
    }),
  requestPasswordChangeCode: protectedProcedure.mutation(async ({ ctx }) => {
    const email = ctx.user.email;
    if (!email)
      throw new TRPCError({
        code: "BAD_REQUEST",
        message:
          "Add an email address to your account before changing your password.",
      });
    await consumeRateLimit(`password-change-code:${ctx.user.id}`);

    const consoleOtp =
      process.env.PASSWORD_RESET_CONSOLE_OTP === "true" &&
      process.env.NODE_ENV !== "production";
    const code = String(randomInt(100000, 1000000));
    const tokenHash = createHash("sha256").update(code).digest("hex");
    await savePasswordReset(
      ctx.user.id,
      tokenHash,
      new Date(Date.now() + 10 * 60 * 1000)
    );
    if (consoleOtp) {
      const maskedEmail = email.replace(/^(.).+(@.*)$/, "$1***$2");
      console.info(
        `[Password Change] OTP for ${maskedEmail}: ${code} (expires in 10 minutes)`
      );
      return { success: true, delivery: "console" } as const;
    }

    await sendPasswordChangeCodeEmail({ to: email, code });
    return { success: true, delivery: "email" } as const;
  }),
  changePasswordWithCode: protectedProcedure
    .input(
      z.object({
        code: z.string().regex(/^\d{6}$/),
        password: z.string().min(8).max(128),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const rateLimitKey = `password-change-verify:${ctx.user.id}`;
      await consumeRateLimit(rateLimitKey);
      const tokenHash = createHash("sha256").update(input.code).digest("hex");
      if (
        !(await consumePasswordResetForUser(
          ctx.user.id,
          tokenHash,
          input.password
        ))
      ) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "The code is invalid or expired. Request a new code and try again.",
        });
      }
      await clearDistributedRateLimit(`password-change-code:${ctx.user.id}`);
      await clearDistributedRateLimit(rateLimitKey);
      return { success: true } as const;
    }),
  logout: publicProcedure.mutation(async ({ ctx }) => {
    if (ctx.user?.id) {
      await clearUserPresence(ctx.user.id).catch(() => undefined);
    }
    const cookieOptions = getSessionCookieOptions(ctx.req);
    ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
    return { success: true } as const;
  }),
});

export const organizationsRouter = router({
  validateDraft: protectedProcedure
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
        description: z.string().trim().max(500).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const checked = await validateOrganizationSetupDraft({
        mode: "existingUser",
        organizationName: input.name,
        organizationSlug: input.slug,
        existingUser: ctx.user,
      });
      return { valid: true as const, slug: checked.slug };
    }),
  create: protectedProcedure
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
        description: z.string().trim().max(500).optional(),
      })
    )
    .mutation(() => {
      throw new TRPCError({
        code: "FORBIDDEN",
        message:
          "Organizations cannot be created before Razorpay payment is verified. Complete checkout on /pricing first.",
      });
    }),
  search: publicProcedure
    .input(
      z.object({
        query: z.string().default(""),
        limit: z.number().int().min(1).max(50).default(20),
      })
    )
    .query(({ input }) => searchOrganizations(input.query, input.limit)),
  get: publicProcedure
    .input(z.object({ slug: z.string().optional(), id: z.string().optional() }))
    .query(async ({ input }) => {
      if (input.slug) {
        const org = await getOrganizationBySlug(input.slug);
        if (!org)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Organization not found",
          });
        return {
          id: org.id,
          name: org.name,
          slug: org.slug,
          description: org.description,
        };
      }
      if (input.id) {
        const org = await getOrganizationById(input.id);
        if (!org)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Organization not found",
          });
        return {
          id: org.id,
          name: org.name,
          slug: org.slug,
          description: org.description,
        };
      }
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Either id or slug must be provided",
      });
    }),
  current: protectedProcedure.query(({ ctx }) => {
    if (!ctx.user.organizationId) return null;
    return getOrganizationById(ctx.user.organizationId);
  }),
  adminOverview: workspaceAdminProcedure.query(({ ctx }) =>
    getOrganizationAdminOverview(ctx.user)
  ),
  update: workspaceAdminProcedure
    .input(
      z.object({
        organizationId: z.string().optional(),
        name: z
          .string()
          .trim()
          .min(2, "Name must be at least 2 characters")
          .max(100),
        description: z.string().trim().max(500).optional().nullable(),
      })
    )
    .mutation(({ ctx, input }) => {
      const targetOrgId =
        ctx.user.role === "superadmin"
          ? (input.organizationId ?? ctx.user.organizationId)
          : ctx.user.organizationId;
      if (!targetOrgId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            ctx.user.role === "superadmin"
              ? "Select or specify an organization before updating its details."
              : "You are not assigned to an organization.",
        });
      }
      return updateOrganization({
        organizationId: targetOrgId,
        name: input.name,
        description: input.description,
      });
    }),
});

export const joinRequestsRouter = router({
  submit: protectedProcedure
    .input(
      z.object({
        organizationId: z.string().min(1),
        requestedRole: userRole.optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      if (ctx.user.membershipStatus === "active") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "You are already an active member of an organization.",
        });
      }
      try {
        return await createJoinRequest({
          organizationId: input.organizationId,
          userId: ctx.user.id,
          userName: ctx.user.name || "Employee",
          userEmail: ctx.user.email || "",
          requestedRole: input.requestedRole,
        });
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Failed to submit join request",
        });
      }
    }),
  myRequest: protectedProcedure.query(({ ctx }) =>
    getActiveJoinRequestForUser(ctx.user.id)
  ),
  withdraw: protectedProcedure
    .input(z.object({ requestId: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      try {
        return await withdrawJoinRequest({
          requestId: input.requestId,
          userId: ctx.user.id,
        });
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Failed to withdraw request",
        });
      }
    }),
  list: workspaceAdminProcedure
    .input(
      z
        .object({
          status: z
            .enum(["PENDING", "APPROVED", "REJECTED", "WITHDRAWN"])
            .optional(),
        })
        .optional()
    )
    .query(({ ctx, input }) => {
      if (!ctx.user.organizationId && ctx.user.role !== "superadmin") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only organization administrators can view join requests.",
        });
      }
      return listJoinRequests(ctx.user.organizationId ?? null, input?.status);
    }),
  approve: workspaceAdminProcedure
    .input(
      z.object({
        requestId: z.string().min(1),
        assignedRole: userRole,
        consultantId: z.string().nullable().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      if (!ctx.user.organizationId && ctx.user.role !== "superadmin") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            "Only organization administrators can approve join requests.",
        });
      }
      try {
        return await approveJoinRequest({
          requestId: input.requestId,
          reviewerAdminId: ctx.user.id,
          assignedRole: input.assignedRole,
          consultantId: input.consultantId,
          organizationId: ctx.user.organizationId,
        });
      } catch (error) {
        if (error instanceof TRPCError) throw error;
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Failed to approve request",
        });
      }
    }),
  reject: workspaceAdminProcedure
    .input(
      z.object({
        requestId: z.string().min(1),
        reason: z.string().trim().max(1000).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      if (!ctx.user.organizationId && ctx.user.role !== "superadmin") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only organization administrators can reject join requests.",
        });
      }
      try {
        return await rejectJoinRequest({
          requestId: input.requestId,
          reviewerAdminId: ctx.user.id,
          reason: input.reason,
          organizationId: ctx.user.organizationId,
        });
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error ? error.message : "Failed to reject request",
        });
      }
    }),
});

export const notificationsRouter = router({
  list: protectedProcedure
    .input(
      z
        .object({ limit: z.number().int().min(1).max(100).default(50) })
        .default({ limit: 50 })
    )
    .query(async ({ ctx, input }) => {
      if (ctx.user.organizationId) {
        await syncTrialExpirationNotifications(ctx.user.organizationId).catch(
          () => undefined
        );
      }
      return listNotifications(ctx.user.id, input.limit);
    }),
  unreadCount: protectedProcedure.query(async ({ ctx }) => {
    if (ctx.user.organizationId) {
      await syncTrialExpirationNotifications(ctx.user.organizationId).catch(
        () => undefined
      );
    }
    return { count: await countUnreadNotifications(ctx.user.id) };
  }),
  markAsRead: protectedProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => ({
      success: await markNotificationAsRead(input.id, ctx.user.id),
    })),
  markAllAsRead: protectedProcedure.mutation(async ({ ctx }) => ({
    updatedCount: await markAllNotificationsAsRead(ctx.user.id),
  })),
});

export const usersRouter = router({
  list: workspaceAdminProcedure.query(({ ctx }) =>
    listUsers(ctx.user.organizationId ?? undefined)
  ),
  create: workspaceAdminProcedure
    .input(
      z.object({
        name: z.string().trim().min(1, "Name is required").max(100),
        email: z.string().trim().email("Invalid email address"),
        password: z
          .string()
          .min(8, "Password must be at least 8 characters")
          .max(128),
        role: userRole,
        consultantId: z.string().min(1).nullable().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      if (input.role === "consultant" && !input.consultantId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "A consultant role requires a consultant record assignment.",
        });
      }
      if (ctx.user.organizationId) {
        await assertUserSeatAvailable(ctx.user.organizationId, 1);
      }
      try {
        return await createPasswordUser({
          name: input.name,
          email: input.email,
          password: input.password,
          role: input.role,
          consultantId: input.consultantId,
          organizationId: ctx.user.organizationId ?? null,
          membershipStatus: ctx.user.organizationId ? "active" : "unassigned",
        });
      } catch (error) {
        if (error instanceof TRPCError) throw error;
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error ? error.message : "Failed to create user",
        });
      }
    }),
  setRole: workspaceAdminProcedure
    .input(
      z.object({
        userId: z.string().min(1),
        role: userRole,
        consultantId: z.string().min(1).nullable().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      if (ctx.user.id === input.userId)
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You cannot change your own role.",
        });
      if (input.role === "consultant" && !input.consultantId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "A consultant role requires a consultant record assignment.",
        });
      }
      const target = await getUserById(input.userId);
      if (!target)
        throw new TRPCError({ code: "NOT_FOUND", message: "User not found." });
      if (target.role === "superadmin" && ctx.user.role !== "superadmin") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Organization administrators cannot modify a superadmin.",
        });
      }
      if (
        ctx.user.organizationId &&
        ctx.user.organizationId !== target.organizationId
      ) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Cannot manage users of another organization.",
        });
      }
      return setUserRole(
        input.userId,
        input.role,
        input.consultantId,
        target.organizationId
      );
    }),
  setStatus: workspaceAdminProcedure
    .input(z.object({ userId: z.string().min(1), status: userStatus }))
    .mutation(async ({ ctx, input }) => {
      if (ctx.user.id === input.userId) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You cannot disable your own account.",
        });
      }
      const target = await getUserById(input.userId);
      if (!target)
        throw new TRPCError({ code: "NOT_FOUND", message: "User not found." });
      if (target.role === "superadmin" && ctx.user.role !== "superadmin") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Organization administrators cannot disable a superadmin.",
        });
      }
      if (
        ctx.user.organizationId &&
        ctx.user.organizationId !== target.organizationId
      ) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Cannot manage users of another organization.",
        });
      }
      if (
        target.status === "disabled" &&
        input.status === "active" &&
        target.membershipStatus === "active" &&
        target.organizationId
      ) {
        await assertUserSeatAvailable(target.organizationId, 1);
      }
      return setUserStatus(input.userId, input.status);
    }),
});
