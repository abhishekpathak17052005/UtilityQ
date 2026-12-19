import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { TRPCError } from "@trpc/server";
import { MongoServerError, ObjectId, type Db } from "mongodb";
import { ENV } from "./core/env";
import { hashPassword, normalizeEmail } from "./password";
import {
  calculatePlanQuote,
  FEATURE_LABELS,
  getPlanDefinition,
  GST_RATE_PERCENT,
  hasPlanFeature,
  TRIAL_DAYS,
  TRIAL_USER_LIMIT,
  type BillingCycle,
  type PaidPlanId,
  type PlanFeatureKey,
  type SubscriptionStatus,
} from "./billingCatalog";
import {
  collection,
  objectId,
  requireMongoDb,
  type MongoNotification,
  type MongoOrganization,
  type MongoUser,
} from "./mongo";
import {
  createRazorpayOrder,
  getRazorpayConfig,
  isRazorpayConfigured,
  verifyRazorpayPaymentSignature,
} from "./razorpay";
import type { OrganizationSubscription, User } from "./types";

export interface MongoSubscriptionPayment {
  _id: ObjectId;
  organizationId: ObjectId;
  initiatedByUserId: ObjectId;
  planId: PaidPlanId;
  billingCycle: BillingCycle;
  currency: "INR";
  subtotalPaise: number;
  gstPaise: number;
  totalPaise: number;
  razorpayOrderId: string;
  razorpayPaymentId?: string | null;
  razorpaySignature?: string | null;
  receipt: string;
  status: "created" | "paid" | "failed";
  paidAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface MongoSalesInquiry {
  _id: ObjectId;
  organizationId?: ObjectId | null;
  userId?: ObjectId | null;
  contactName: string;
  workEmail: string;
  companyName: string;
  phone?: string | null;
  expectedSeats: number;
  notes?: string | null;
  status: "new" | "contacted";
  createdAt: Date;
}

export interface MongoTrialClaim {
  _id: ObjectId;
  organizationId: ObjectId;
  userId: ObjectId;
  normalizedEmail: string;
  corporateDomain?: string | null;
  organizationSlug: string;
  createdAt: Date;
}

export interface OrganizationSubscriptionView {
  organizationId: string;
  organizationName: string;
  planId: PaidPlanId;
  planName: string;
  status: SubscriptionStatus;
  billingCycle: BillingCycle;
  userLimit: number;
  seatsUsed: number;
  seatsRemaining: number;
  isPendingActivation: boolean;
  isTrialing: boolean;
  isExpired: boolean;
  isReadOnly: boolean;
  trialUsed: boolean;
  trialEligible: boolean;
  trialIneligibleReason: string | null;
  trialStartsAt: Date | null;
  trialEndsAt: Date | null;
  trialDaysRemaining: number | null;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  features: Record<PlanFeatureKey, boolean>;
  razorpayConfigured: boolean;
  enforced: boolean;
}

export interface PaymentReceiptItem {
  id: string;
  planId: PaidPlanId;
  planName: string;
  billingCycle: BillingCycle;
  currency: "INR";
  subtotalInr: number;
  gstInr: number;
  totalInr: number;
  razorpayOrderId: string;
  razorpayPaymentId: string | null;
  receipt: string;
  status: "created" | "paid" | "failed";
  paidAt: Date | null;
  createdAt: Date;
}

const PUBLIC_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.in",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "icloud.com",
  "me.com",
  "proton.me",
  "protonmail.com",
  "aol.com",
  "zoho.com",
  "example.com",
]);

function extractCorporateDomain(
  email: string | null | undefined
): string | null {
  if (!email) return null;
  const parts = email.trim().toLowerCase().split("@");
  if (parts.length !== 2) return null;
  const domain = parts[1];
  if (!domain || PUBLIC_EMAIL_DOMAINS.has(domain)) {
    return null;
  }
  return domain;
}

export function buildPendingSubscription(
  now = new Date()
): OrganizationSubscription {
  return {
    planId: "starter",
    status: "pending_activation",
    billingCycle: "monthly",
    userLimit: getPlanDefinition("starter").userLimit ?? 10,
    trialUsed: false,
    trialActivatedByUserId: null,
    trialActivatedByEmail: null,
    trialStartsAt: null,
    trialEndsAt: null,
    trialReminderDaysSent: [],
    currentPeriodStart: null,
    currentPeriodEnd: null,
    razorpayOrderId: null,
    razorpayPaymentId: null,
    gstRatePercent: GST_RATE_PERCENT,
    updatedAt: now,
  };
}

export function buildActivatedTrialSubscription(
  actor: Pick<User, "id" | "email">,
  now = new Date()
): OrganizationSubscription {
  const trialEndsAt = new Date(
    now.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000
  );
  return {
    planId: "growth",
    status: "trialing",
    billingCycle: "monthly",
    userLimit: TRIAL_USER_LIMIT,
    trialUsed: true,
    trialActivatedByUserId: actor.id,
    trialActivatedByEmail: actor.email
      ? actor.email.trim().toLowerCase()
      : null,
    trialStartsAt: now,
    trialEndsAt,
    trialReminderDaysSent: [],
    currentPeriodStart: now,
    currentPeriodEnd: trialEndsAt,
    razorpayOrderId: null,
    razorpayPaymentId: null,
    gstRatePercent: GST_RATE_PERCENT,
    updatedAt: now,
  };
}

export async function countActiveOrganizationSeats(
  db: Db,
  organizationId: ObjectId
): Promise<number> {
  return collection<MongoUser>(db, "users").countDocuments({
    organizationId,
    membershipStatus: "active",
    status: { $ne: "disabled" },
  });
}

function resolveEffectiveSubscription(
  org: MongoOrganization,
  now = new Date()
): {
  enforced: boolean;
  planId: PaidPlanId;
  status: SubscriptionStatus;
  billingCycle: BillingCycle;
  userLimit: number;
  trialUsed: boolean;
  trialStartsAt: Date | null;
  trialEndsAt: Date | null;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
} {
  const stored = org.subscription;
  if (!stored) {
    // Preserve pre-existing and QA organizations without a billing state record.
    return {
      enforced: false,
      planId: "enterprise",
      status: "active",
      billingCycle: "monthly",
      userLimit: 100,
      trialUsed: false,
      trialStartsAt: null,
      trialEndsAt: null,
      currentPeriodStart: null,
      currentPeriodEnd: null,
    };
  }

  let effectiveStatus: SubscriptionStatus = stored.status;
  if (
    stored.status === "trialing" &&
    stored.trialEndsAt &&
    new Date(stored.trialEndsAt).getTime() <= now.getTime()
  ) {
    effectiveStatus = "expired";
  }

  const plan = getPlanDefinition(stored.planId);
  const defaultLimit =
    effectiveStatus === "trialing"
      ? TRIAL_USER_LIMIT
      : (plan.userLimit ?? TRIAL_USER_LIMIT);
  const userLimit = stored.userLimit ?? defaultLimit;

  return {
    enforced: true,
    planId: stored.planId,
    status: effectiveStatus,
    billingCycle: stored.billingCycle ?? "monthly",
    userLimit,
    trialUsed: Boolean(stored.trialUsed),
    trialStartsAt: stored.trialStartsAt ? new Date(stored.trialStartsAt) : null,
    trialEndsAt: stored.trialEndsAt ? new Date(stored.trialEndsAt) : null,
    currentPeriodStart: stored.currentPeriodStart
      ? new Date(stored.currentPeriodStart)
      : null,
    currentPeriodEnd: stored.currentPeriodEnd
      ? new Date(stored.currentPeriodEnd)
      : null,
  };
}

async function checkTrialEligibility(
  db: Db,
  org: MongoOrganization,
  actor?: Pick<User, "id" | "email"> | null
): Promise<{ eligible: boolean; reason: string | null }> {
  if (!org.subscription) {
    return {
      eligible: false,
      reason: "This organization already operates under an active legacy plan.",
    };
  }

  if (
    org.subscription.trialUsed ||
    org.subscription.status !== "pending_activation"
  ) {
    return {
      eligible: false,
      reason:
        "Each organization is eligible for only one 14-day free trial. Choose a paid plan below to continue.",
    };
  }

  const claims = collection<MongoTrialClaim>(db, "trialClaims");
  const orgClaim = await claims.findOne({ organizationId: org._id });
  if (orgClaim) {
    return {
      eligible: false,
      reason:
        "A 14-day free trial has already been claimed for this organization.",
    };
  }

  if (actor) {
    const normalizedEmail = actor.email?.trim().toLowerCase() ?? "";
    const corporateDomain = extractCorporateDomain(normalizedEmail);
    const orFilters: Array<Record<string, unknown>> = [
      { userId: objectId(actor.id) },
    ];
    if (normalizedEmail) {
      orFilters.push({ normalizedEmail });
    }
    if (corporateDomain) {
      orFilters.push({ corporateDomain });
    }

    const priorClaim = await claims.findOne({ $or: orFilters });
    if (priorClaim) {
      if (corporateDomain && priorClaim.corporateDomain === corporateDomain) {
        return {
          eligible: false,
          reason: `A free trial has already been activated for @${corporateDomain}. Purchase Starter, Growth, or Enterprise to launch additional workspaces.`,
        };
      }
      return {
        eligible: false,
        reason:
          "You have already claimed a 14-day free trial. Choose a paid plan below to activate this organization.",
      };
    }
  }

  return { eligible: true, reason: null };
}

function computeTrialDaysRemaining(
  status: SubscriptionStatus,
  trialEndsAt: Date | null,
  now = new Date()
): number | null {
  if (status === "trialing" && trialEndsAt) {
    const msLeft = trialEndsAt.getTime() - now.getTime();
    return Math.max(0, Math.ceil(msLeft / (24 * 60 * 60 * 1000)));
  }
  if (status === "expired") {
    return 0;
  }
  return null;
}

export async function syncTrialExpirationNotifications(
  organizationId: string | ObjectId,
  now = new Date()
): Promise<void> {
  const db = await requireMongoDb();
  const orgKey =
    typeof organizationId === "string"
      ? objectId(organizationId)
      : organizationId;

  const org = await collection<MongoOrganization>(db, "organizations").findOne({
    _id: orgKey,
  });
  if (!org?.subscription) return;

  const resolved = resolveEffectiveSubscription(org, now);
  if (!resolved.enforced) return;
  if (resolved.status !== "trialing" && resolved.status !== "expired") return;
  if (!resolved.trialEndsAt) return;

  const daysLeft = computeTrialDaysRemaining(
    resolved.status,
    resolved.trialEndsAt,
    now
  );
  if (daysLeft === null) return;

  let milestone: number | null = null;
  let title = "";
  let message = "";

  if (resolved.status === "expired" || daysLeft <= 0) {
    milestone = 0;
    title = "14-Day Free Trial Expired — Read-Only Mode";
    message = `The 14-day free trial for ${org.name} has expired. All organization data is preserved in read-only mode. Upgrade on /pricing to restore editing.`;
  } else if (daysLeft <= 1) {
    milestone = 1;
    title = "Trial Expires in 1 Day";
    message = `Your 14-day free trial for ${org.name} expires within 24 hours. Subscribe on /pricing to avoid entering read-only mode.`;
  } else if (daysLeft <= 3) {
    milestone = 3;
    title = "Trial Expires in 3 Days";
    message = `Your 14-day free trial for ${org.name} has ${daysLeft} days left. Choose Starter, Growth, or Enterprise on /pricing to continue without interruption.`;
  } else if (daysLeft <= 7) {
    milestone = 7;
    title = "Trial Expires in 7 Days";
    message = `Your 14-day free trial for ${org.name} has ${daysLeft} days remaining. Review INR subscription plans on /pricing.`;
  }

  if (milestone === null) return;

  const claimReminder = await collection<MongoOrganization>(
    db,
    "organizations"
  ).findOneAndUpdate(
    {
      _id: orgKey,
      "subscription.trialReminderDaysSent": { $ne: milestone },
    },
    {
      $addToSet: { "subscription.trialReminderDaysSent": milestone },
      $set: { "subscription.updatedAt": now },
    },
    { returnDocument: "after" }
  );

  if (!claimReminder) return;

  const admins = await collection<MongoUser>(db, "users")
    .find({
      organizationId: orgKey,
      role: "admin",
      membershipStatus: "active",
      status: { $ne: "disabled" },
    })
    .toArray();

  if (admins.length === 0) return;

  await collection<MongoNotification>(db, "notifications").insertMany(
    admins.map(admin => ({
      _id: new ObjectId(),
      recipientUserId: admin._id,
      organizationId: orgKey,
      type: "SYSTEM",
      title,
      message,
      relatedRequestId: null,
      read: false,
      createdAt: now,
      readAt: null,
    }))
  );
}

export async function sweepAllTrialExpirationNotifications(): Promise<void> {
  const db = await requireMongoDb();
  const orgs = await collection<MongoOrganization>(db, "organizations")
    .find(
      { "subscription.status": { $in: ["trialing", "expired"] } },
      { projection: { _id: 1 } }
    )
    .toArray();

  for (const org of orgs) {
    await syncTrialExpirationNotifications(org._id).catch(() => undefined);
  }
}

const ORG_SUB_CACHE_TTL_MS = 30_000;
const orgSubCache = new Map<
  string,
  { doc: MongoOrganization | null; expiresAt: number }
>();

export function invalidateOrgSubscriptionCache(
  organizationId: string | ObjectId
): void {
  const key =
    typeof organizationId === "string"
      ? organizationId
      : organizationId.toHexString();
  orgSubCache.delete(key);
}

async function fetchOrganizationForSubscription(
  db: Db,
  orgKey: ObjectId
): Promise<MongoOrganization | null> {
  const useCache =
    process.env.NODE_ENV !== "test" && !process.env.VITEST;
  const cacheKey = orgKey.toHexString();
  const now = Date.now();

  if (useCache) {
    const cached = orgSubCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.doc;
    }
  }

  const doc = await collection<MongoOrganization>(db, "organizations").findOne(
    { _id: orgKey },
    { projection: { _id: 1, name: 1, slug: 1, subscription: 1 } }
  );

  if (useCache) {
    if (orgSubCache.size > 5_000) {
      orgSubCache.clear();
    }
    orgSubCache.set(cacheKey, {
      doc,
      expiresAt: now + ORG_SUB_CACHE_TTL_MS,
    });
  }

  return doc;
}

export async function getOrganizationSubscriptionStatus(
  organizationId: string,
  actor?: Pick<User, "id" | "email"> | null
): Promise<OrganizationSubscriptionView> {
  const db = await requireMongoDb();
  const orgKey = objectId(organizationId);
  const org = await fetchOrganizationForSubscription(db, orgKey);
  if (!org) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Organization not found.",
    });
  }

  const now = new Date();
  const resolved = resolveEffectiveSubscription(org, now);
  if (
    resolved.enforced &&
    (resolved.status === "trialing" || resolved.status === "expired") &&
    resolved.trialEndsAt
  ) {
    await syncTrialExpirationNotifications(orgKey, now);
  }

  const [seatsUsed, eligibility] = await Promise.all([
    countActiveOrganizationSeats(db, orgKey),
    checkTrialEligibility(db, org, actor),
  ]);
  const plan = getPlanDefinition(resolved.planId);
  const trialDaysRemaining = computeTrialDaysRemaining(
    resolved.status,
    resolved.trialEndsAt,
    now
  );

  return {
    organizationId: org._id.toHexString(),
    organizationName: org.name,
    planId: resolved.planId,
    planName: plan.name,
    status: resolved.status,
    billingCycle: resolved.billingCycle,
    userLimit: resolved.userLimit,
    seatsUsed,
    seatsRemaining: Math.max(0, resolved.userLimit - seatsUsed),
    isPendingActivation: resolved.status === "pending_activation",
    isTrialing: resolved.status === "trialing",
    isExpired: resolved.status === "expired" || resolved.status === "canceled",
    isReadOnly: resolved.status === "expired" || resolved.status === "canceled",
    trialUsed: resolved.trialUsed,
    trialEligible: eligibility.eligible,
    trialIneligibleReason: eligibility.reason,
    trialStartsAt: resolved.trialStartsAt,
    trialEndsAt: resolved.trialEndsAt,
    trialDaysRemaining,
    currentPeriodStart: resolved.currentPeriodStart,
    currentPeriodEnd: resolved.currentPeriodEnd,
    features: plan.features,
    razorpayConfigured: isRazorpayConfigured(),
    enforced: resolved.enforced,
  };
}

export async function startOrganizationFreeTrial(
  actor: User
): Promise<OrganizationSubscriptionView> {
  if (!actor.organizationId) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Create an organization before activating a free trial.",
    });
  }

  const db = await requireMongoDb();
  const orgKey = objectId(actor.organizationId);
  const org = await collection<MongoOrganization>(db, "organizations").findOne({
    _id: orgKey,
  });
  if (!org) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Organization not found.",
    });
  }

  const eligibility = await checkTrialEligibility(db, org, actor);
  if (!eligibility.eligible) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message:
        eligibility.reason ||
        "This organization is not eligible for a 14-day free trial.",
    });
  }

  const now = new Date();
  const trialSub = buildActivatedTrialSubscription(actor, now);

  // Atomically claim the single org trial slot before inserting trialClaims.
  const updatedOrg = await collection<MongoOrganization>(
    db,
    "organizations"
  ).findOneAndUpdate(
    {
      _id: orgKey,
      "subscription.status": "pending_activation",
      "subscription.trialUsed": { $ne: true },
    },
    {
      $set: {
        subscription: trialSub,
        updatedAt: now,
      },
    },
    { returnDocument: "after" }
  );

  if (!updatedOrg) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "This organization has already been activated.",
    });
  }

  try {
    await collection<MongoTrialClaim>(db, "trialClaims").insertOne({
      _id: new ObjectId(),
      organizationId: orgKey,
      userId: objectId(actor.id),
      normalizedEmail: actor.email ? actor.email.trim().toLowerCase() : "",
      corporateDomain: extractCorporateDomain(actor.email),
      organizationSlug: org.slug,
      createdAt: now,
    });
  } catch {
    // Unique index on organizationId prevents concurrent duplicate trial claims.
  }

  return getOrganizationSubscriptionStatus(actor.organizationId, actor);
}

export async function assertOrganizationSubscriptionAccess(
  actor: Pick<User, "role" | "organizationId">,
  options: {
    access: "read" | "write";
    feature?: PlanFeatureKey;
  }
): Promise<void> {
  if (actor.role === "superadmin" && !actor.organizationId) {
    return;
  }
  if (!actor.organizationId) return;

  const db = await requireMongoDb();
  const orgKey = objectId(actor.organizationId);
  const org = await fetchOrganizationForSubscription(db, orgKey);
  if (!org) return;

  const now = new Date();
  const resolved = resolveEffectiveSubscription(org, now);
  if (!resolved.enforced) return;

  if (resolved.status === "pending_activation") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message:
        "Activate your 14-day free trial or subscribe to a plan on the Pricing page before accessing the workspace.",
    });
  }

  if (resolved.status === "expired" || resolved.status === "canceled") {
    await syncTrialExpirationNotifications(orgKey, now).catch(() => undefined);

    if (options.access === "write") {
      throw new TRPCError({
        code: "FORBIDDEN",
        message:
          "Your trial or subscription has expired. Your organization is in read-only mode — subscribe on the Pricing page to restore editing.",
      });
    }
    // Preserve full read-only visibility across existing organization data after expiration.
    return;
  }

  if (options.feature && !hasPlanFeature(resolved.planId, options.feature)) {
    const plan = getPlanDefinition(resolved.planId);
    const label = FEATURE_LABELS[options.feature];
    throw new TRPCError({
      code: "FORBIDDEN",
      message: `Your ${plan.name} plan does not include ${label}. Upgrade to Growth or Enterprise on the Pricing page to unlock this feature.`,
    });
  }
}

export async function assertUserSeatAvailable(
  organizationId: string | ObjectId | null | undefined,
  additionalSeats = 1
): Promise<void> {
  if (!organizationId) return;
  const db = await requireMongoDb();
  const orgKey =
    typeof organizationId === "string"
      ? objectId(organizationId)
      : organizationId;

  const org = await collection<MongoOrganization>(db, "organizations").findOne({
    _id: orgKey,
  });
  if (!org) return;

  const resolved = resolveEffectiveSubscription(org);
  if (!resolved.enforced) return;

  if (resolved.status === "pending_activation") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message:
        "Activate a 14-day free trial or purchase a subscription on the Pricing page before adding team members.",
    });
  }

  if (resolved.status === "expired" || resolved.status === "canceled") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message:
        "Your trial or subscription has expired. Workspace is in read-only mode — subscribe on the Pricing page to add or reactivate users.",
    });
  }

  const seatsUsed = await countActiveOrganizationSeats(db, orgKey);
  if (seatsUsed + additionalSeats > resolved.userLimit) {
    const plan = getPlanDefinition(resolved.planId);
    throw new TRPCError({
      code: "FORBIDDEN",
      message: `Your ${plan.name} plan allows up to ${resolved.userLimit} active users (${seatsUsed} currently used). Upgrade your subscription on the Pricing page to add more users.`,
    });
  }
}

export async function assertFeatureEntitled(
  actor: Pick<User, "role" | "organizationId">,
  feature: PlanFeatureKey,
  access: "read" | "write" = "read"
): Promise<void> {
  await assertOrganizationSubscriptionAccess(actor, { access, feature });
}

export async function createSubscriptionCheckoutOrder(
  actor: User,
  input: {
    planId: PaidPlanId;
    billingCycle: BillingCycle;
  }
) {
  if (!actor.organizationId) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Join or create an organization before purchasing a subscription.",
    });
  }

  const db = await requireMongoDb();
  const orgKey = objectId(actor.organizationId);
  const org = await collection<MongoOrganization>(db, "organizations").findOne({
    _id: orgKey,
  });
  if (!org) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Organization not found.",
    });
  }

  const quote = calculatePlanQuote(input.planId, input.billingCycle);
  const seatsUsed = await countActiveOrganizationSeats(db, orgKey);
  if (seatsUsed > quote.userLimit) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Your organization currently has ${seatsUsed} active users, which exceeds the ${quote.planName} limit of ${quote.userLimit} users. Choose a higher plan or disable unused accounts first.`,
    });
  }

  const config = getRazorpayConfig();
  if (!config) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message:
        "Razorpay API credentials are not configured on this server (missing RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET).",
    });
  }

  const now = new Date();
  const receipt =
    `uq_${org._id.toHexString().slice(-8)}_${now.getTime().toString(36)}`.slice(
      0,
      40
    );

  const razorpayOrder = await createRazorpayOrder({
    amountPaise: quote.totalPaise,
    currency: "INR",
    receipt,
    notes: {
      organizationId: org._id.toHexString(),
      organizationName: org.name.slice(0, 80),
      planId: quote.planId,
      billingCycle: quote.billingCycle,
      subtotalInr: String(quote.subtotalInr),
      gstInr: String(quote.gstInr),
    },
  });

  const paymentDoc: MongoSubscriptionPayment = {
    _id: new ObjectId(),
    organizationId: orgKey,
    initiatedByUserId: objectId(actor.id),
    planId: quote.planId,
    billingCycle: quote.billingCycle,
    currency: "INR",
    subtotalPaise: quote.subtotalPaise,
    gstPaise: quote.gstPaise,
    totalPaise: quote.totalPaise,
    razorpayOrderId: razorpayOrder.id,
    razorpayPaymentId: null,
    razorpaySignature: null,
    receipt,
    status: "created",
    paidAt: null,
    createdAt: now,
    updatedAt: now,
  };

  await collection<MongoSubscriptionPayment>(
    db,
    "subscriptionPayments"
  ).insertOne(paymentDoc);

  return {
    keyId: config.keyId,
    orderId: razorpayOrder.id,
    amountPaise: quote.totalPaise,
    currency: "INR" as const,
    receipt,
    quote,
    organization: {
      id: org._id.toHexString(),
      name: org.name,
    },
    prefill: {
      name: actor.name ?? "",
      email: actor.email ?? "",
    },
  };
}

function addBillingPeriod(start: Date, billingCycle: BillingCycle): Date {
  const end = new Date(start);
  if (billingCycle === "annual") {
    end.setUTCFullYear(end.getUTCFullYear() + 1);
  } else {
    end.setUTCMonth(end.getUTCMonth() + 1);
  }
  return end;
}

export async function verifyAndActivateSubscriptionPayment(
  actor: User,
  input: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }
) {
  if (!actor.organizationId) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "An active organization is required to verify a payment.",
    });
  }

  const db = await requireMongoDb();
  const orgKey = objectId(actor.organizationId);
  const payments = collection<MongoSubscriptionPayment>(
    db,
    "subscriptionPayments"
  );

  const [orderDoc, orgDoc] = await Promise.all([
    payments.findOne({
      razorpayOrderId: input.razorpayOrderId,
      organizationId: orgKey,
    }),
    collection<MongoOrganization>(db, "organizations").findOne({ _id: orgKey }),
  ]);
  if (!orderDoc || !orgDoc) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message:
        "Subscription payment order was not found for your organization.",
    });
  }

  const signatureValid = verifyRazorpayPaymentSignature({
    orderId: input.razorpayOrderId,
    paymentId: input.razorpayPaymentId,
    signature: input.razorpaySignature,
  });
  if (!signatureValid) {
    await payments.updateOne(
      { _id: orderDoc._id, status: "created" },
      {
        $set: {
          status: "failed",
          updatedAt: new Date(),
        },
      }
    );
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Razorpay payment signature verification failed. Please contact support if money was debited.",
    });
  }

  if (
    orderDoc.status === "paid" &&
    orderDoc.razorpayPaymentId === input.razorpayPaymentId
  ) {
    return {
      verified: true,
      subscription: await getOrganizationSubscriptionStatus(
        actor.organizationId,
        actor
      ),
      paymentId: input.razorpayPaymentId,
      orderId: input.razorpayOrderId,
    };
  }

  const now = new Date();
  const periodEnd = addBillingPeriod(now, orderDoc.billingCycle);
  const plan = getPlanDefinition(orderDoc.planId);
  const prevSub = orgDoc.subscription;

  const nextSubscription: OrganizationSubscription = {
    planId: orderDoc.planId,
    status: "active",
    billingCycle: orderDoc.billingCycle,
    userLimit: plan.userLimit ?? 30,
    trialUsed: prevSub?.trialUsed ?? false,
    trialActivatedByUserId: prevSub?.trialActivatedByUserId ?? null,
    trialActivatedByEmail: prevSub?.trialActivatedByEmail ?? null,
    trialStartsAt: prevSub?.trialStartsAt ?? null,
    trialEndsAt: prevSub?.trialEndsAt ?? null,
    trialReminderDaysSent: prevSub?.trialReminderDaysSent ?? [],
    currentPeriodStart: now,
    currentPeriodEnd: periodEnd,
    razorpayOrderId: input.razorpayOrderId,
    razorpayPaymentId: input.razorpayPaymentId,
    gstRatePercent: GST_RATE_PERCENT,
    updatedAt: now,
  };

  await payments.updateOne(
    { _id: orderDoc._id },
    {
      $set: {
        status: "paid",
        razorpayPaymentId: input.razorpayPaymentId,
        razorpaySignature: input.razorpaySignature,
        paidAt: now,
        updatedAt: now,
      },
    }
  );

  await collection<MongoOrganization>(db, "organizations").updateOne(
    { _id: orgKey },
    {
      $set: {
        subscription: nextSubscription,
        updatedAt: now,
      },
    }
  );
  invalidateOrgSubscriptionCache(orgKey);

  return {
    verified: true,
    subscription: await getOrganizationSubscriptionStatus(
      actor.organizationId,
      actor
    ),
    paymentId: input.razorpayPaymentId,
    orderId: input.razorpayOrderId,
  };
}

export async function listOrganizationPayments(
  organizationId: string
): Promise<PaymentReceiptItem[]> {
  const db = await requireMongoDb();
  const rows = await collection<MongoSubscriptionPayment>(
    db,
    "subscriptionPayments"
  )
    .find({ organizationId: objectId(organizationId), status: "paid" })
    .sort({ paidAt: -1, createdAt: -1 })
    .limit(20)
    .toArray();

  return rows.map(row => ({
    id: row._id.toHexString(),
    planId: row.planId,
    planName: getPlanDefinition(row.planId).name,
    billingCycle: row.billingCycle,
    currency: row.currency,
    subtotalInr: Number((row.subtotalPaise / 100).toFixed(2)),
    gstInr: Number((row.gstPaise / 100).toFixed(2)),
    totalInr: Number((row.totalPaise / 100).toFixed(2)),
    razorpayOrderId: row.razorpayOrderId,
    razorpayPaymentId: row.razorpayPaymentId ?? null,
    receipt: row.receipt,
    status: row.status,
    paidAt: row.paidAt ?? null,
    createdAt: row.createdAt,
  }));
}

export async function bumpUserSessionVersion(userId: string): Promise<void> {
  const db = await requireMongoDb();
  await collection<MongoUser>(db, "users").updateOne(
    { _id: objectId(userId) },
    {
      $inc: { sessionVersion: 1 },
      $set: { updatedAt: new Date() },
    }
  );
}

interface PendingOrgCheckoutPayload {
  mode: "newUser" | "existingUser";
  organizationName: string;
  organizationSlug: string;
  description: string | null;
  planId: PaidPlanId;
  billingCycle: BillingCycle;
  razorpayOrderId: string;
  receipt: string;
  subtotalPaise: number;
  gstPaise: number;
  totalPaise: number;
  // newUser fields
  adminName?: string;
  adminEmail?: string;
  passwordHash?: string;
  passwordSalt?: string;
  // existingUser fields
  existingUserId?: string;
  exp: number;
}

function getCheckoutCipherKey(): Buffer {
  const secret = ENV.cookieSecret;
  if (!secret) {
    throw new Error(
      "SESSION_SECRET is required to protect pre-payment checkout tokens."
    );
  }
  return createHash("sha256").update(secret).digest();
}

function encryptCheckoutPayload(payload: PendingOrgCheckoutPayload): string {
  const key = getCheckoutCipherKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(payload), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]).toString("base64url");
}

function decryptCheckoutPayload(token: string): PendingOrgCheckoutPayload {
  try {
    const raw = Buffer.from(token, "base64url");
    if (raw.length < 29) {
      throw new Error("Invalid checkout token");
    }
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    const decipher = createDecipheriv(
      "aes-256-gcm",
      getCheckoutCipherKey(),
      iv
    );
    decipher.setAuthTag(tag);
    const json = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString("utf8");
    const parsed = JSON.parse(json) as PendingOrgCheckoutPayload;
    if (!parsed || typeof parsed.exp !== "number" || Date.now() > parsed.exp) {
      throw new Error("Checkout session has expired");
    }
    return parsed;
  } catch {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Invalid or expired registration checkout token. Please restart payment.",
    });
  }
}

function normalizeCheckoutSlug(slug: string): string {
  return slug
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function validateOrganizationSetupDraft(input: {
  mode: "newUser" | "existingUser";
  organizationName: string;
  organizationSlug: string;
  adminEmail?: string;
  existingUser?: User | null;
}) {
  const db = await requireMongoDb();
  const slug = normalizeCheckoutSlug(input.organizationSlug);
  if (slug.length < 2) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Organization identifier must contain at least 2 alphanumeric characters.",
    });
  }

  const existingOrg = await collection<MongoOrganization>(
    db,
    "organizations"
  ).findOne({ slug });
  if (existingOrg) {
    throw new TRPCError({
      code: "CONFLICT",
      message: `Organization identifier "${slug}" is already taken. Please choose another.`,
    });
  }

  if (input.mode === "newUser") {
    const email = normalizeEmail(input.adminEmail ?? "");
    if (!email) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Administrator email is required.",
      });
    }
    const existingUser = await collection<MongoUser>(db, "users").findOne({
      email,
    });
    if (existingUser) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "An account with this email address already exists.",
      });
    }
    return { slug, adminEmail: email };
  }

  if (!input.existingUser) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Sign in before creating an organization for your account.",
    });
  }
  if (
    input.existingUser.organizationId &&
    input.existingUser.membershipStatus === "active"
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "You already belong to an active organization.",
    });
  }

  return { slug, adminEmail: input.existingUser.email ?? "" };
}

/**
 * Prepares a Razorpay order and returns a stateless AES-256-GCM encrypted checkoutToken
 * WITHOUT writing any user, organization, or payment document to MongoDB.
 */
export async function prepareRegistrationCheckoutOrder(
  input: {
    mode: "newUser" | "existingUser";
    organizationName: string;
    organizationSlug: string;
    description?: string | null;
    planId: PaidPlanId;
    billingCycle: BillingCycle;
    adminName?: string;
    adminEmail?: string;
    password?: string;
  },
  existingUser?: User | null
) {
  const checked = await validateOrganizationSetupDraft({
    mode: input.mode,
    organizationName: input.organizationName,
    organizationSlug: input.organizationSlug,
    adminEmail: input.adminEmail,
    existingUser,
  });

  const config = getRazorpayConfig();
  if (!config) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message:
        "Razorpay API credentials are not configured on this server (missing RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET).",
    });
  }

  const quote = calculatePlanQuote(input.planId, input.billingCycle);
  const receipt =
    `uq_reg_${Date.now().toString(36)}_${randomBytes(3).toString("hex")}`.slice(
      0,
      40
    );

  let passwordHash: string | undefined;
  let passwordSalt: string | undefined;
  if (input.mode === "newUser") {
    if (!input.adminName?.trim() || !input.password) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Administrator name and password are required.",
      });
    }
    const hashed = hashPassword(input.password);
    passwordHash = hashed.hash;
    passwordSalt = hashed.salt;
  }

  const razorpayOrder = await createRazorpayOrder({
    amountPaise: quote.totalPaise,
    currency: "INR",
    receipt,
    notes: {
      registration: "true",
      organizationSlug: checked.slug.slice(0, 60),
      planId: quote.planId,
      billingCycle: quote.billingCycle,
      subtotalInr: String(quote.subtotalInr),
      gstInr: String(quote.gstInr),
    },
  });

  const payload: PendingOrgCheckoutPayload = {
    mode: input.mode,
    organizationName: input.organizationName.trim(),
    organizationSlug: checked.slug,
    description: input.description?.trim() || null,
    planId: quote.planId,
    billingCycle: quote.billingCycle,
    razorpayOrderId: razorpayOrder.id,
    receipt,
    subtotalPaise: quote.subtotalPaise,
    gstPaise: quote.gstPaise,
    totalPaise: quote.totalPaise,
    ...(input.mode === "newUser"
      ? {
          adminName: input.adminName!.trim(),
          adminEmail: checked.adminEmail,
          passwordHash,
          passwordSalt,
        }
      : {
          existingUserId: existingUser!.id,
        }),
    exp: Date.now() + 30 * 60 * 1000,
  };

  const checkoutToken = encryptCheckoutPayload(payload);

  return {
    checkoutToken,
    keyId: config.keyId,
    orderId: razorpayOrder.id,
    amountPaise: quote.totalPaise,
    currency: "INR" as const,
    receipt,
    quote,
    organization: {
      name: payload.organizationName,
      slug: payload.organizationSlug,
    },
    prefill: {
      name:
        input.mode === "newUser"
          ? (payload.adminName ?? "")
          : (existingUser?.name ?? ""),
      email: checked.adminEmail,
    },
  };
}

/**
 * Verifies Razorpay HMAC-SHA256 payment FIRST, and ONLY THEN inserts the user,
 * active paid organization, and paid receipt into MongoDB.
 */
export async function completeRegistrationPayment(input: {
  checkoutToken: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}): Promise<{
  verified: true;
  user: User;
  organization: {
    id: string;
    name: string;
    slug: string;
    description: string | null;
    createdBy: string;
    subscription: OrganizationSubscription;
    createdAt: Date;
    updatedAt: Date;
  };
  subscription: OrganizationSubscriptionView;
}> {
  const payload = decryptCheckoutPayload(input.checkoutToken);
  if (payload.razorpayOrderId !== input.razorpayOrderId) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Razorpay order mismatch against registration token.",
    });
  }

  const signatureValid = verifyRazorpayPaymentSignature({
    orderId: input.razorpayOrderId,
    paymentId: input.razorpayPaymentId,
    signature: input.razorpaySignature,
  });
  if (!signatureValid) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Razorpay payment signature verification failed. No organization or user data was saved.",
    });
  }

  const db = await requireMongoDb();
  const existingOrg = await collection<MongoOrganization>(
    db,
    "organizations"
  ).findOne({ slug: payload.organizationSlug });
  if (existingOrg) {
    throw new TRPCError({
      code: "CONFLICT",
      message: `Organization identifier "${payload.organizationSlug}" is already taken.`,
    });
  }

  const now = new Date();
  const periodEnd = addBillingPeriod(now, payload.billingCycle);
  const plan = getPlanDefinition(payload.planId);
  const subscription: OrganizationSubscription = {
    planId: payload.planId,
    status: "active",
    billingCycle: payload.billingCycle,
    userLimit: plan.userLimit ?? 30,
    trialUsed: false,
    trialStartsAt: null,
    trialEndsAt: null,
    trialReminderDaysSent: [],
    currentPeriodStart: now,
    currentPeriodEnd: periodEnd,
    razorpayOrderId: input.razorpayOrderId,
    razorpayPaymentId: input.razorpayPaymentId,
    gstRatePercent: GST_RATE_PERCENT,
    updatedAt: now,
  };

  const orgId = new ObjectId();
  let adminUserDoc: MongoUser;
  let insertedNewUser = false;

  if (payload.mode === "newUser") {
    if (
      !payload.adminEmail ||
      !payload.adminName ||
      !payload.passwordHash ||
      !payload.passwordSalt
    ) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Incomplete administrator credentials in registration token.",
      });
    }
    const existingEmail = await collection<MongoUser>(db, "users").findOne({
      email: payload.adminEmail,
    });
    if (existingEmail) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "An account with this email address already exists.",
      });
    }

    const userId = new ObjectId();
    adminUserDoc = {
      _id: userId,
      openId: `local_${userId.toHexString()}`,
      employeeId: `UQ-${userId.toHexString().slice(-12).toUpperCase()}`,
      name: payload.adminName,
      email: payload.adminEmail,
      passwordHash: payload.passwordHash,
      passwordSalt: payload.passwordSalt,
      status: "active",
      organizationId: orgId,
      membershipStatus: "active",
      sessionVersion: 0,
      loginMethod: "password",
      role: "admin",
      consultantId: null,
      createdAt: now,
      updatedAt: now,
      lastSignedIn: now,
    };

    try {
      await collection<MongoUser>(db, "users").insertOne(adminUserDoc);
      insertedNewUser = true;
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "An account with this email address already exists.",
        });
      }
      throw error;
    }
  } else {
    if (!payload.existingUserId) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Missing user reference in registration token.",
      });
    }
    const existingId = objectId(payload.existingUserId);
    const updatedUser = await collection<MongoUser>(
      db,
      "users"
    ).findOneAndUpdate(
      {
        _id: existingId,
        $or: [
          { organizationId: null },
          { membershipStatus: { $ne: "active" } },
        ],
      },
      {
        $set: {
          organizationId: orgId,
          membershipStatus: "active",
          role: "admin",
          updatedAt: now,
        },
      },
      { returnDocument: "after" }
    );
    if (!updatedUser) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "Account no longer eligible to establish a new organization.",
      });
    }
    adminUserDoc = updatedUser;
  }

  const orgDoc: MongoOrganization = {
    _id: orgId,
    name: payload.organizationName,
    slug: payload.organizationSlug,
    description: payload.description,
    createdBy: adminUserDoc._id,
    subscription,
    createdAt: now,
    updatedAt: now,
  };

  try {
    await collection<MongoOrganization>(db, "organizations").insertOne(orgDoc);
    invalidateOrgSubscriptionCache(orgId);
  } catch (error) {
    if (insertedNewUser) {
      await collection<MongoUser>(db, "users")
        .deleteOne({ _id: adminUserDoc._id })
        .catch(() => undefined);
    } else {
      await collection<MongoUser>(db, "users")
        .updateOne(
          { _id: adminUserDoc._id },
          {
            $set: {
              organizationId: null,
              membershipStatus: "unassigned",
              role: "user",
              updatedAt: new Date(),
            },
          }
        )
        .catch(() => undefined);
    }
    if (error instanceof MongoServerError && error.code === 11000) {
      throw new TRPCError({
        code: "CONFLICT",
        message: `Organization identifier "${payload.organizationSlug}" is already taken.`,
      });
    }
    throw error;
  }

  const paymentDoc: MongoSubscriptionPayment = {
    _id: new ObjectId(),
    organizationId: orgId,
    initiatedByUserId: adminUserDoc._id,
    planId: payload.planId,
    billingCycle: payload.billingCycle,
    currency: "INR",
    subtotalPaise: payload.subtotalPaise,
    gstPaise: payload.gstPaise,
    totalPaise: payload.totalPaise,
    razorpayOrderId: input.razorpayOrderId,
    razorpayPaymentId: input.razorpayPaymentId,
    razorpaySignature: input.razorpaySignature,
    receipt: payload.receipt,
    status: "paid",
    paidAt: now,
    createdAt: now,
    updatedAt: now,
  };
  await collection<MongoSubscriptionPayment>(
    db,
    "subscriptionPayments"
  ).insertOne(paymentDoc);

  const user: User = {
    id: adminUserDoc._id.toHexString(),
    openId: adminUserDoc.openId,
    employeeId: adminUserDoc.employeeId,
    name: adminUserDoc.name,
    email: adminUserDoc.email,
    loginMethod: adminUserDoc.loginMethod,
    role: adminUserDoc.role,
    status: adminUserDoc.status,
    organizationId: orgId.toHexString(),
    membershipStatus: adminUserDoc.membershipStatus,
    sessionVersion: adminUserDoc.sessionVersion ?? 0,
    consultantId: adminUserDoc.consultantId
      ? adminUserDoc.consultantId.toHexString()
      : null,
    createdAt: adminUserDoc.createdAt,
    updatedAt: adminUserDoc.updatedAt,
    lastSignedIn: adminUserDoc.lastSignedIn,
  };

  const subscriptionView = await getOrganizationSubscriptionStatus(
    orgId.toHexString(),
    user
  );

  return {
    verified: true,
    user,
    organization: {
      id: orgId.toHexString(),
      name: orgDoc.name,
      slug: orgDoc.slug,
      description: orgDoc.description ?? null,
      createdBy: adminUserDoc._id.toHexString(),
      subscription,
      createdAt: orgDoc.createdAt,
      updatedAt: orgDoc.updatedAt,
    },
    subscription: subscriptionView,
  };
}

export async function createSalesInquiry(input: {
  organizationId?: string | null;
  userId?: string | null;
  contactName: string;
  workEmail: string;
  companyName: string;
  phone?: string | null;
  expectedSeats: number;
  notes?: string | null;
}) {
  const db = await requireMongoDb();
  const doc: MongoSalesInquiry = {
    _id: new ObjectId(),
    organizationId: input.organizationId
      ? objectId(input.organizationId)
      : null,
    userId: input.userId ? objectId(input.userId) : null,
    contactName: input.contactName.trim(),
    workEmail: input.workEmail.trim().toLowerCase(),
    companyName: input.companyName.trim(),
    phone: input.phone?.trim() || null,
    expectedSeats: input.expectedSeats,
    notes: input.notes?.trim() || null,
    status: "new",
    createdAt: new Date(),
  };
  await collection<MongoSalesInquiry>(db, "salesInquiries").insertOne(doc);
  return {
    id: doc._id.toHexString(),
    createdAt: doc.createdAt,
  };
}
