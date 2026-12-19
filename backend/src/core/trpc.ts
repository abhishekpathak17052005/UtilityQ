import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from "@shared/const";
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";
import {
  assertPermission,
  assertActiveOrganizationMember,
  type Permission,
} from "../authorization";
import type { PlanFeatureKey } from "../billingCatalog";
import { assertOrganizationSubscriptionAccess } from "../subscriptionDb";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
});

export const router = t.router;
export const publicProcedure = t.procedure;

const requireUser = t.middleware(async opts => {
  const { ctx, next } = opts;

  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  }

  return next({
    ctx: {
      ...ctx,
      user: ctx.user,
    },
  });
});

export const protectedProcedure = t.procedure.use(requireUser);
export const permissionProcedure = (permission: Permission) =>
  protectedProcedure.use(
    t.middleware(async opts => {
      if (!opts.ctx.user)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: UNAUTHED_ERR_MSG,
        });
      assertPermission(opts.ctx.user, permission);
      return opts.next({ ctx: { ...opts.ctx, user: opts.ctx.user } });
    })
  );

export const adminProcedure = t.procedure.use(
  t.middleware(async opts => {
    const { ctx, next } = opts;

    if (
      !ctx.user ||
      (ctx.user.role !== "admin" && ctx.user.role !== "superadmin")
    ) {
      throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
    }
    assertActiveOrganizationMember(ctx.user);
    if (ctx.user.role === "admin" && !ctx.user.organizationId) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "An active organization is required for administrator access.",
      });
    }

    return next({
      ctx: {
        ...ctx,
        user: ctx.user,
      },
    });
  })
);

export const superadminProcedure = t.procedure.use(
  t.middleware(async opts => {
    const { ctx, next } = opts;

    if (!ctx.user || ctx.user.role !== "superadmin") {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Platform Superadmin access is required.",
      });
    }
    assertActiveOrganizationMember(ctx.user);

    return next({
      ctx: {
        ...ctx,
        user: ctx.user,
      },
    });
  })
);

/**
 * Enforces organization subscription lifecycle for all workspace routes:
 * - Blocks reads & writes while organization activation is pending.
 * - Allows read-only queries after trial/subscription expiration while blocking writes.
 * - Checks optional feature entitlement on active/trialing plans.
 */
export const workspaceProcedure = (
  permission: Permission,
  feature?: PlanFeatureKey
) =>
  permissionProcedure(permission).use(
    t.middleware(async opts => {
      if (!opts.ctx.user) {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: UNAUTHED_ERR_MSG,
        });
      }
      await assertOrganizationSubscriptionAccess(opts.ctx.user, {
        access: opts.type === "mutation" ? "write" : "read",
        feature,
      });
      return opts.next({ ctx: { ...opts.ctx, user: opts.ctx.user } });
    })
  );

export const workspaceAdminProcedure = adminProcedure.use(
  t.middleware(async opts => {
    if (!opts.ctx.user) {
      throw new TRPCError({
        code: "UNAUTHORIZED",
        message: UNAUTHED_ERR_MSG,
      });
    }
    await assertOrganizationSubscriptionAccess(opts.ctx.user, {
      access: opts.type === "mutation" ? "write" : "read",
    });
    return opts.next({ ctx: { ...opts.ctx, user: opts.ctx.user } });
  })
);
