import { ObjectId } from "mongodb";
import {
  checkMongoHealth,
  collection,
  objectId,
  requireMongoDb,
  type MongoOrganization,
  type MongoUser,
} from "./mongo";
import type { MongoSubscriptionPayment } from "./subscriptionDb";
import { sendErrorIncidentEmail } from "./email";

export type IntegrationState =
  | "not_configured"
  | "configured"
  | "verification_pending"
  | "connected"
  | "error";

export interface Ga4CheckResult {
  state: IntegrationState;
  message: string;
  checkedAt: Date;
  dataApiConfigured: boolean;
}

export interface GscCheckResult {
  state: IntegrationState;
  message: string;
  checkedAt: Date;
  homepageStatus: number | null;
  metaTagFound: boolean;
  sitemapOk: boolean;
  robotsOk: boolean;
}

export interface PlatformAnalyticsConfigDoc {
  _id: string;
  ga4MeasurementId: string;
  ga4PropertyId: string;
  gtmContainerId?: string;
  gscVerificationToken: string;
  gscSiteUrl: string;
  ga4LastCheck?: Ga4CheckResult | null;
  gscLastCheck?: GscCheckResult | null;
  lastVerifiedAt?: Date | null;
  updatedAt: Date;
}

export interface AnalyticsEventDoc {
  _id: ObjectId;
  type: "page_view";
  path: string;
  referrer: string | null;
  visitorId: string;
  date: string; // YYYY-MM-DD (UTC)
  createdAt: Date;
}

export interface ErrorLogDoc {
  _id: ObjectId;
  source: "backend" | "frontend";
  message: string;
  stack?: string | null;
  path?: string | null;
  statusCode?: number | null;
  resolved: boolean;
  resolvedAt?: Date | null;
  createdAt: Date;
}

export type FeedbackCategory = "bug" | "feature" | "billing" | "general";
export type FeedbackStatus = "open" | "reviewed" | "resolved";

export interface CustomerFeedbackDoc {
  _id: ObjectId;
  userId?: ObjectId | null;
  organizationId?: ObjectId | null;
  name: string;
  email: string;
  category: FeedbackCategory;
  rating: number;
  message: string;
  pagePath?: string | null;
  status: FeedbackStatus;
  createdAt: Date;
  updatedAt: Date;
}

const CONFIG_DOC_ID = "analytics_config";
const SERVER_STARTED_AT = new Date();

export const DEFAULT_PRODUCTION_SITE_URL = "https://utilityq.cv";
export const DEFAULT_GA4_MEASUREMENT_ID = "G-VZ4875PS6N";
export const DEFAULT_GA4_PROPERTY_ID = "571070046";
export const DEFAULT_GTM_CONTAINER_ID = "GTM-5JMQDPS6";

const GA4_ID_REGEX = /^G-[A-Z0-9]+$/i;
const GA4_PROPERTY_REGEX = /^\d{6,15}$/;
const GTM_ID_REGEX = /^GTM-[A-Z0-9]+$/i;

function utcDateKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function buildDateKeys(days: number, now = new Date()): string[] {
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86_400_000);
    keys.push(utcDateKey(d));
  }
  return keys;
}

function normalizeSiteUrl(raw: string | undefined | null): string {
  const trimmed = (raw || "").trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return "";
    }
    return parsed.origin;
  } catch {
    return "";
  }
}

function isLocalUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/i.test(host);
  } catch {
    return false;
  }
}

function resolveCanonicalSiteUrl(dbValue?: string | null): string {
  const envUrl = normalizeSiteUrl(
    process.env.SITE_URL ||
      process.env.NEXT_PUBLIC_SITE_URL ||
      process.env.CANONICAL_APP_URL ||
      ""
  );
  const storedUrl = normalizeSiteUrl(dbValue);
  if (storedUrl && !isLocalUrl(storedUrl)) return storedUrl;
  if (envUrl && !isLocalUrl(envUrl)) return envUrl;
  return DEFAULT_PRODUCTION_SITE_URL;
}

function hasGa4DataApiCredentials(): boolean {
  return Boolean(
    process.env.GA4_SERVICE_ACCOUNT_JSON?.trim() ||
      process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()
  );
}

function deriveGa4Status(config: {
  ga4MeasurementId: string;
  ga4PropertyId: string;
  gtmContainerId: string;
  ga4LastCheck?: Ga4CheckResult | null;
}): { state: IntegrationState; message: string; dataApiConfigured: boolean } {
  const dataApiConfigured = hasGa4DataApiCredentials();
  const hasMeasurement = Boolean(config.ga4MeasurementId);
  const hasProperty = Boolean(config.ga4PropertyId);

  if (!hasMeasurement && !hasProperty) {
    return {
      state: "not_configured",
      message: "Enter your GA4 Measurement ID and Property ID.",
      dataApiConfigured,
    };
  }
  if (!GA4_ID_REGEX.test(config.ga4MeasurementId)) {
    return {
      state: "error",
      message: "Invalid GA4 Measurement ID format (expected G-XXXXXXXXXX).",
      dataApiConfigured,
    };
  }
  if (hasProperty && !GA4_PROPERTY_REGEX.test(config.ga4PropertyId)) {
    return {
      state: "error",
      message: "Invalid GA4 Property ID format (expected numeric digits).",
      dataApiConfigured,
    };
  }
  if (config.ga4LastCheck) {
    return {
      state: config.ga4LastCheck.state,
      message: config.ga4LastCheck.message,
      dataApiConfigured,
    };
  }
  return {
    state: "configured",
    message: dataApiConfigured
      ? "IDs saved. Run Test Connection to verify GA4 Data API access."
      : `Configured for GTM (${config.gtmContainerId}). Private GA4 Data API reporting requires GA4_SERVICE_ACCOUNT_JSON on the backend.`,
    dataApiConfigured,
  };
}

function deriveGscStatus(config: {
  gscVerificationToken: string;
  gscSiteUrl: string;
  gscLastCheck?: GscCheckResult | null;
}): { state: IntegrationState; message: string } {
  if (!config.gscVerificationToken) {
    return {
      state: "not_configured",
      message:
        "Add the HTML verification meta token from Google Search Console.",
    };
  }
  if (config.gscLastCheck) {
    return {
      state: config.gscLastCheck.state,
      message: config.gscLastCheck.message,
    };
  }
  return {
    state: "verification_pending",
    message:
      "Token saved. Deploy if needed and click Test Connection to verify it appears in the live homepage HTML.",
  };
}

export async function getPlatformAnalyticsConfig() {
  const db = await requireMongoDb();
  const doc = await collection<PlatformAnalyticsConfigDoc>(
    db,
    "platformSettings"
  ).findOne({ _id: CONFIG_DOC_ID });

  const ga4MeasurementId =
    doc?.ga4MeasurementId ||
    process.env.GA4_MEASUREMENT_ID ||
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID ||
    DEFAULT_GA4_MEASUREMENT_ID;
  const ga4PropertyId =
    doc?.ga4PropertyId ||
    process.env.GA4_PROPERTY_ID ||
    DEFAULT_GA4_PROPERTY_ID;
  const gtmContainerId =
    doc?.gtmContainerId ||
    process.env.GTM_CONTAINER_ID ||
    process.env.NEXT_PUBLIC_GTM_ID ||
    DEFAULT_GTM_CONTAINER_ID;
  const gscVerificationToken =
    doc?.gscVerificationToken ||
    process.env.GSC_VERIFICATION_TOKEN ||
    process.env.NEXT_PUBLIC_GSC_VERIFICATION ||
    "";
  const gscSiteUrl = resolveCanonicalSiteUrl(doc?.gscSiteUrl);

  const ga4Status = deriveGa4Status({
    ga4MeasurementId,
    ga4PropertyId,
    gtmContainerId,
    ga4LastCheck: doc?.ga4LastCheck ?? null,
  });
  const gscStatus = deriveGscStatus({
    gscVerificationToken,
    gscSiteUrl,
    gscLastCheck: doc?.gscLastCheck ?? null,
  });

  return {
    ga4MeasurementId,
    ga4PropertyId,
    gtmContainerId,
    gscVerificationToken,
    gscSiteUrl,
    sitemapUrl: `${gscSiteUrl}/sitemap.xml`,
    robotsUrl: `${gscSiteUrl}/robots.txt`,
    ga4Status,
    gscStatus,
    ga4LastCheck: doc?.ga4LastCheck ?? null,
    gscLastCheck: doc?.gscLastCheck ?? null,
    lastVerifiedAt: doc?.lastVerifiedAt ?? null,
    updatedAt: doc?.updatedAt ?? null,
  };
}

export async function updatePlatformAnalyticsConfig(input: {
  ga4MeasurementId: string;
  ga4PropertyId: string;
  gtmContainerId?: string;
  gscVerificationToken: string;
  gscSiteUrl: string;
}) {
  const db = await requireMongoDb();
  const now = new Date();
  const cleanMeasurementId = input.ga4MeasurementId.trim();
  const cleanPropertyId = input.ga4PropertyId.trim();
  const cleanGtmId =
    (input.gtmContainerId || "").trim() || DEFAULT_GTM_CONTAINER_ID;
  const cleanToken = input.gscVerificationToken.trim();
  const cleanSiteUrl = resolveCanonicalSiteUrl(input.gscSiteUrl);

  await collection<PlatformAnalyticsConfigDoc>(
    db,
    "platformSettings"
  ).updateOne(
    { _id: CONFIG_DOC_ID },
    {
      $set: {
        ga4MeasurementId: cleanMeasurementId,
        ga4PropertyId: cleanPropertyId,
        gtmContainerId: cleanGtmId,
        gscVerificationToken: cleanToken,
        gscSiteUrl: cleanSiteUrl,
        // Reset cached verification state whenever config changes
        ga4LastCheck: null,
        gscLastCheck: null,
        updatedAt: now,
      },
    },
    { upsert: true }
  );
  return getPlatformAnalyticsConfig();
}

async function fetchWithTimeout(url: string, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": "UtilityQ-Platform-Verifier/1.0",
        Accept: "text/html,application/xml,text/plain,*/*",
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function testPlatformIntegrations() {
  const db = await requireMongoDb();
  const cfg = await getPlatformAnalyticsConfig();
  const now = new Date();

  // 1. Evaluate GA4 / GTM configuration honestly (do NOT fake private API connectivity)
  const dataApiConfigured = hasGa4DataApiCredentials();
  let ga4LastCheck: Ga4CheckResult;
  if (!cfg.ga4MeasurementId && !cfg.ga4PropertyId) {
    ga4LastCheck = {
      state: "not_configured",
      message: "GA4 Measurement ID and Property ID are not configured.",
      checkedAt: now,
      dataApiConfigured,
    };
  } else if (!GA4_ID_REGEX.test(cfg.ga4MeasurementId)) {
    ga4LastCheck = {
      state: "error",
      message: `Invalid GA4 Measurement ID "${cfg.ga4MeasurementId}". Expected format G-XXXXXXXXXX.`,
      checkedAt: now,
      dataApiConfigured,
    };
  } else if (
    cfg.ga4PropertyId &&
    !GA4_PROPERTY_REGEX.test(cfg.ga4PropertyId)
  ) {
    ga4LastCheck = {
      state: "error",
      message: `Invalid GA4 Property ID "${cfg.ga4PropertyId}". Expected numeric digits.`,
      checkedAt: now,
      dataApiConfigured,
    };
  } else if (!GTM_ID_REGEX.test(cfg.gtmContainerId)) {
    ga4LastCheck = {
      state: "error",
      message: `Invalid GTM Container ID "${cfg.gtmContainerId}". Expected format GTM-XXXXXXX.`,
      checkedAt: now,
      dataApiConfigured,
    };
  } else if (!dataApiConfigured) {
    ga4LastCheck = {
      state: "configured",
      message: `GA4 (${cfg.ga4MeasurementId} / Property ${cfg.ga4PropertyId}) is validly configured for GTM (${cfg.gtmContainerId}). Private GA4 Data API reporting is not connected because GA4_SERVICE_ACCOUNT_JSON is not set on the backend.`,
      checkedAt: now,
      dataApiConfigured: false,
    };
  } else {
    ga4LastCheck = {
      state: "verification_pending",
      message:
        "GA4 Data API credentials are present, but live OAuth2 report verification is not yet executed by this environment.",
      checkedAt: now,
      dataApiConfigured: true,
    };
  }

  // 2. Test live Google Search Console endpoints (homepage meta tag, sitemap.xml, robots.txt)
  let homepageStatus: number | null = null;
  let metaTagFound = false;
  let sitemapOk = false;
  let robotsOk = false;
  const gscIssues: string[] = [];

  try {
    const homeRes = await fetchWithTimeout(`${cfg.gscSiteUrl}/`);
    homepageStatus = homeRes.status;
    if (homeRes.ok) {
      const html = await homeRes.text();
      if (cfg.gscVerificationToken) {
        const escaped = cfg.gscVerificationToken.replace(
          /[.*+?^${}()|[\]\\]/g,
          "\\$&"
        );
        const metaRegex = new RegExp(
          `<meta[^>]*name=["']google-site-verification["'][^>]*content=["']${escaped}["']|<meta[^>]*content=["']${escaped}["'][^>]*name=["']google-site-verification["']`,
          "i"
        );
        metaTagFound = metaRegex.test(html);
        if (!metaTagFound) {
          gscIssues.push(
            "Verification meta tag not found in live homepage HTML yet."
          );
        }
      }
      if (
        ga4LastCheck.state === "configured" &&
        html.includes(`googletagmanager.com/gtm.js?id=${cfg.gtmContainerId}`)
      ) {
        ga4LastCheck = {
          ...ga4LastCheck,
          message: `Verified GTM container (${cfg.gtmContainerId}) in live ${cfg.gscSiteUrl} HTML. Private GA4 Data API reports still require GA4_SERVICE_ACCOUNT_JSON.`,
        };
      }
    } else {
      gscIssues.push(`Homepage returned HTTP ${homeRes.status}.`);
    }
  } catch (err) {
    gscIssues.push(
      `Could not reach ${cfg.gscSiteUrl}/: ${err instanceof Error ? err.message : "network error"}.`
    );
  }

  try {
    const sitemapRes = await fetchWithTimeout(cfg.sitemapUrl);
    if (sitemapRes.ok) {
      const xml = await sitemapRes.text();
      sitemapOk = /<urlset/i.test(xml);
      if (!sitemapOk) {
        gscIssues.push("sitemap.xml returned non-XML or invalid content.");
      }
    } else {
      gscIssues.push(`sitemap.xml returned HTTP ${sitemapRes.status}.`);
    }
  } catch {
    gscIssues.push(`Could not reach ${cfg.sitemapUrl}.`);
  }

  try {
    const robotsRes = await fetchWithTimeout(cfg.robotsUrl);
    if (robotsRes.ok) {
      const txt = await robotsRes.text();
      robotsOk = /user-agent/i.test(txt);
      if (!robotsOk) {
        gscIssues.push("robots.txt returned unexpected content.");
      }
    } else {
      gscIssues.push(`robots.txt returned HTTP ${robotsRes.status}.`);
    }
  } catch {
    gscIssues.push(`Could not reach ${cfg.robotsUrl}.`);
  }

  let gscState: IntegrationState;
  let gscMessage: string;
  if (!cfg.gscVerificationToken) {
    gscState = "not_configured";
    gscMessage =
      gscIssues.length > 0
        ? `No verification token set. Checks: ${gscIssues.join(" ")}`
        : "No verification token set. sitemap.xml and robots.txt are reachable.";
  } else if (homepageStatus === null || homepageStatus >= 400) {
    gscState = "error";
    gscMessage = gscIssues.join(" ") || "Failed to reach production site.";
  } else if (metaTagFound && sitemapOk && robotsOk) {
    gscState = "connected";
    gscMessage = `Verification meta tag found on ${cfg.gscSiteUrl}. sitemap.xml and robots.txt are live.`;
  } else {
    gscState = "verification_pending";
    gscMessage =
      gscIssues.join(" ") ||
      "Token configured; waiting for live verification.";
  }

  const gscLastCheck: GscCheckResult = {
    state: gscState,
    message: gscMessage,
    checkedAt: now,
    homepageStatus,
    metaTagFound,
    sitemapOk,
    robotsOk,
  };

  await collection<PlatformAnalyticsConfigDoc>(
    db,
    "platformSettings"
  ).updateOne(
    { _id: CONFIG_DOC_ID },
    {
      $set: {
        ga4MeasurementId: cfg.ga4MeasurementId,
        ga4PropertyId: cfg.ga4PropertyId,
        gtmContainerId: cfg.gtmContainerId,
        gscVerificationToken: cfg.gscVerificationToken,
        gscSiteUrl: cfg.gscSiteUrl,
        ga4LastCheck,
        gscLastCheck,
        lastVerifiedAt: now,
        updatedAt: cfg.updatedAt ?? now,
      },
    },
    { upsert: true }
  );

  return getPlatformAnalyticsConfig();
}

export async function recordPageView(input: {
  path: string;
  referrer?: string | null;
  visitorId: string;
}) {
  const db = await requireMongoDb();
  const now = new Date();
  const cleanPath = input.path.split("?")[0].slice(0, 200) || "/";
  await collection<AnalyticsEventDoc>(db, "analyticsEvents").insertOne({
    _id: new ObjectId(),
    type: "page_view",
    path: cleanPath,
    referrer: input.referrer ? input.referrer.slice(0, 300) : null,
    visitorId: input.visitorId.slice(0, 80),
    date: utcDateKey(now),
    createdAt: now,
  });
  return { ok: true as const };
}

const ERROR_ALERT_COOLDOWN_MS = 5 * 60 * 1000;
const lastErrorAlertBySig = new Map<string, number>();

async function notifyAdminOfError(params: {
  source: "backend" | "frontend";
  message: string;
  path?: string | null;
  statusCode?: number | null;
  occurredAt: Date;
}) {
  if (process.env.NODE_ENV === "test") return;
  // Avoid recursive email alerts when the failure itself is email delivery.
  if (
    params.path?.includes("auth.requestPasswordReset") &&
    /email|resend|smtp/i.test(params.message)
  ) {
    return;
  }

  const sig = `${params.source}:${params.path ?? ""}:${params.message.slice(0, 120)}`;
  const nowMs = Date.now();
  const prevMs = lastErrorAlertBySig.get(sig) ?? 0;
  if (nowMs - prevMs < ERROR_ALERT_COOLDOWN_MS) return;
  lastErrorAlertBySig.set(sig, nowMs);
  if (lastErrorAlertBySig.size > 500) {
    const oldest = lastErrorAlertBySig.keys().next().value;
    if (oldest) lastErrorAlertBySig.delete(oldest);
  }

  let recipient = (
    process.env.ALERT_ADMIN_EMAIL ||
    process.env.ERROR_ALERT_EMAIL ||
    process.env.SUPERADMIN_EMAIL ||
    ""
  ).trim();

  if (!recipient) {
    try {
      const db = await requireMongoDb();
      const superadmin = await collection<MongoUser>(db, "users").findOne(
        { role: "superadmin", status: "active" },
        { projection: { email: 1 } }
      );
      recipient = superadmin?.email?.trim() || "";
    } catch {
      return;
    }
  }

  if (!recipient) return;
  await sendErrorIncidentEmail({ to: recipient, ...params }).catch(
    () => undefined
  );
}

export async function recordErrorLog(input: {
  source: "backend" | "frontend";
  message: string;
  stack?: string | null;
  path?: string | null;
  statusCode?: number | null;
}) {
  try {
    const db = await requireMongoDb();
    const occurredAt = new Date();
    await collection<ErrorLogDoc>(db, "errorLogs").insertOne({
      _id: new ObjectId(),
      source: input.source,
      message: input.message.slice(0, 500),
      stack: input.stack ? input.stack.slice(0, 2000) : null,
      path: input.path ? input.path.slice(0, 200) : null,
      statusCode: input.statusCode ?? null,
      resolved: false,
      resolvedAt: null,
      createdAt: occurredAt,
    });
    void notifyAdminOfError({
      source: input.source,
      message: input.message,
      path: input.path,
      statusCode: input.statusCode,
      occurredAt,
    });
  } catch {
    // Telemetry logging must never crash application requests.
  }
}

export async function resolveErrorLog(id: string) {
  const db = await requireMongoDb();
  const now = new Date();
  await collection<ErrorLogDoc>(db, "errorLogs").updateOne(
    { _id: objectId(id) },
    { $set: { resolved: true, resolvedAt: now } }
  );
  return { id, resolved: true as const };
}

export async function submitCustomerFeedback(input: {
  userId?: string | null;
  organizationId?: string | null;
  name: string;
  email: string;
  category: FeedbackCategory;
  rating: number;
  message: string;
  pagePath?: string | null;
}) {
  const db = await requireMongoDb();
  const now = new Date();
  const doc: CustomerFeedbackDoc = {
    _id: new ObjectId(),
    userId: input.userId ? objectId(input.userId) : null,
    organizationId: input.organizationId
      ? objectId(input.organizationId)
      : null,
    name: input.name.trim(),
    email: input.email.trim().toLowerCase(),
    category: input.category,
    rating: input.rating,
    message: input.message.trim(),
    pagePath: input.pagePath?.trim().slice(0, 200) || null,
    status: "open",
    createdAt: now,
    updatedAt: now,
  };
  await collection<CustomerFeedbackDoc>(db, "customerFeedback").insertOne(doc);
  return {
    id: doc._id.toHexString(),
    createdAt: doc.createdAt,
  };
}

export async function listCustomerFeedback(status?: FeedbackStatus) {
  const db = await requireMongoDb();
  const filter = status ? { status } : {};
  const rows = await collection<CustomerFeedbackDoc>(db, "customerFeedback")
    .find(filter)
    .sort({ createdAt: -1 })
    .limit(100)
    .toArray();

  return rows.map(row => ({
    id: row._id.toHexString(),
    name: row.name,
    email: row.email,
    category: row.category,
    rating: row.rating,
    message: row.message,
    pagePath: row.pagePath ?? null,
    status: row.status,
    createdAt: row.createdAt,
  }));
}

export async function updateCustomerFeedbackStatus(
  id: string,
  status: FeedbackStatus
) {
  const db = await requireMongoDb();
  const now = new Date();
  await collection<CustomerFeedbackDoc>(db, "customerFeedback").updateOne(
    { _id: objectId(id) },
    { $set: { status, updatedAt: now } }
  );
  return { id, status };
}

export async function getPlatformTelemetryDashboard(days = 14) {
  const db = await requireMongoDb();
  const windowDays = Math.min(Math.max(Math.trunc(days), 7), 90);
  const now = new Date();
  const windowStart = new Date(now.getTime() - (windowDays - 1) * 86_400_000);
  windowStart.setUTCHours(0, 0, 0, 0);
  const todayKey = utcDateKey(now);
  const sevenDaysAgo = new Date(now.getTime() - 7 * 86_400_000);
  const oneDayAgo = new Date(now.getTime() - 86_400_000);
  const dateKeys = buildDateKeys(windowDays, now);

  const [
    config,
    mongoHealth,
    totalUsers,
    newUsers7d,
    newUsersToday,
    usersByRoleAgg,
    recentUsers,
    totalOrgs,
    activeSubscriptionOrgs,
    paymentTotalsAgg,
    planBreakdownAgg,
    verifiedPaidOrgIds,
    paidPaymentsRecent,
    trafficAgg,
    topPagesAgg,
    totalPageViewsAllTime,
    uniqueVisitorsWindow,
    registrationsByDayAgg,
    errors24h,
    errors7d,
    unresolvedErrors,
    recentErrors,
    feedbackAll,
  ] = await Promise.all([
    getPlatformAnalyticsConfig(),
    checkMongoHealth(),
    collection<MongoUser>(db, "users").countDocuments({}),
    collection<MongoUser>(db, "users").countDocuments({
      createdAt: { $gte: sevenDaysAgo },
    }),
    collection<MongoUser>(db, "users").countDocuments({
      createdAt: { $gte: new Date(`${todayKey}T00:00:00.000Z`) },
    }),
    collection<MongoUser>(db, "users")
      .aggregate<{ _id: string; count: number }>([
        { $group: { _id: "$role", count: { $sum: 1 } } },
      ])
      .toArray(),
    collection<MongoUser>(db, "users")
      .find(
        {},
        {
          projection: {
            name: 1,
            email: 1,
            role: 1,
            membershipStatus: 1,
            createdAt: 1,
          },
        }
      )
      .sort({ createdAt: -1 })
      .limit(20)
      .toArray(),
    collection<MongoOrganization>(db, "organizations").countDocuments({}),
    collection<MongoOrganization>(db, "organizations").countDocuments({
      "subscription.status": "active",
    }),
    // Aggregate ALL verified paid transactions (never truncated by .limit)
    collection<MongoSubscriptionPayment>(db, "subscriptionPayments")
      .aggregate<{
        _id: null;
        count: number;
        totalPaise: number;
        gstPaise: number;
      }>([
        { $match: { status: "paid" } },
        {
          $group: {
            _id: null,
            count: { $sum: 1 },
            totalPaise: { $sum: "$totalPaise" },
            gstPaise: { $sum: "$gstPaise" },
          },
        },
      ])
      .toArray(),
    collection<MongoSubscriptionPayment>(db, "subscriptionPayments")
      .aggregate<{ _id: string; count: number; totalPaise: number }>([
        { $match: { status: "paid" } },
        {
          $group: {
            _id: "$planId",
            count: { $sum: 1 },
            totalPaise: { $sum: "$totalPaise" },
          },
        },
      ])
      .toArray(),
    collection<MongoSubscriptionPayment>(db, "subscriptionPayments").distinct(
      "organizationId",
      { status: "paid" }
    ),
    collection<MongoSubscriptionPayment>(db, "subscriptionPayments")
      .find({ status: "paid" })
      .sort({ paidAt: -1, createdAt: -1 })
      .limit(50)
      .toArray(),
    collection<AnalyticsEventDoc>(db, "analyticsEvents")
      .aggregate<{
        _id: string;
        pageViews: number;
        visitors: string[];
      }>([
        { $match: { type: "page_view", createdAt: { $gte: windowStart } } },
        {
          $group: {
            _id: "$date",
            pageViews: { $sum: 1 },
            visitors: { $addToSet: "$visitorId" },
          },
        },
      ])
      .toArray(),
    collection<AnalyticsEventDoc>(db, "analyticsEvents")
      .aggregate<{ _id: string; views: number; visitors: string[] }>([
        { $match: { type: "page_view", createdAt: { $gte: windowStart } } },
        {
          $group: {
            _id: "$path",
            views: { $sum: 1 },
            visitors: { $addToSet: "$visitorId" },
          },
        },
        { $sort: { views: -1 } },
        { $limit: 10 },
      ])
      .toArray(),
    collection<AnalyticsEventDoc>(db, "analyticsEvents").countDocuments({
      type: "page_view",
    }),
    collection<AnalyticsEventDoc>(db, "analyticsEvents").distinct("visitorId", {
      type: "page_view",
      createdAt: { $gte: windowStart },
    }),
    collection<MongoUser>(db, "users")
      .aggregate<{ _id: string; count: number }>([
        { $match: { createdAt: { $gte: windowStart } } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
            count: { $sum: 1 },
          },
        },
      ])
      .toArray(),
    collection<ErrorLogDoc>(db, "errorLogs").countDocuments({
      createdAt: { $gte: oneDayAgo },
    }),
    collection<ErrorLogDoc>(db, "errorLogs").countDocuments({
      createdAt: { $gte: sevenDaysAgo },
    }),
    collection<ErrorLogDoc>(db, "errorLogs").countDocuments({
      resolved: false,
    }),
    collection<ErrorLogDoc>(db, "errorLogs")
      .find({})
      .sort({ createdAt: -1 })
      .limit(30)
      .toArray(),
    collection<CustomerFeedbackDoc>(db, "customerFeedback")
      .find({})
      .sort({ createdAt: -1 })
      .limit(100)
      .toArray(),
  ]);

  const trafficByDay = new Map(
    trafficAgg.map(row => [
      row._id,
      { pageViews: row.pageViews, visitors: row.visitors.length },
    ])
  );
  const regByDay = new Map(
    registrationsByDayAgg.map(row => [row._id, row.count])
  );
  const convByDay = new Map<string, { count: number; revenueInr: number }>();

  for (const p of paidPaymentsRecent) {
    const totalInr = Number((p.totalPaise / 100).toFixed(2));
    const dayKey = utcDateKey(p.paidAt ?? p.createdAt);
    const prev = convByDay.get(dayKey) ?? { count: 0, revenueInr: 0 };
    convByDay.set(dayKey, {
      count: prev.count + 1,
      revenueInr: Number((prev.revenueInr + totalInr).toFixed(2)),
    });
  }

  const paymentTotals = paymentTotalsAgg[0] ?? {
    count: 0,
    totalPaise: 0,
    gstPaise: 0,
  };
  const totalRevenueInr = Number((paymentTotals.totalPaise / 100).toFixed(2));
  const totalGstInr = Number((paymentTotals.gstPaise / 100).toFixed(2));
  const paidTransactions = paymentTotals.count;
  const paidOrganizations = verifiedPaidOrgIds.length;
  const legacyActiveOrgsWithoutPayment = Math.max(
    0,
    activeSubscriptionOrgs - paidOrganizations
  );

  const planMap: Record<string, { count: number; revenueInr: number }> = {
    starter: { count: 0, revenueInr: 0 },
    growth: { count: 0, revenueInr: 0 },
    enterprise: { count: 0, revenueInr: 0 },
  };
  for (const row of planBreakdownAgg) {
    if (planMap[row._id]) {
      planMap[row._id] = {
        count: row.count,
        revenueInr: Number((row.totalPaise / 100).toFixed(2)),
      };
    }
  }

  const dailyAcquisition = dateKeys.map(date => {
    const t = trafficByDay.get(date) ?? { pageViews: 0, visitors: 0 };
    const c = convByDay.get(date) ?? { count: 0, revenueInr: 0 };
    return {
      date,
      visitors: t.visitors,
      pageViews: t.pageViews,
      registrations: regByDay.get(date) ?? 0,
      conversions: c.count,
      revenueInr: c.revenueInr,
    };
  });

  const windowVisitorsCount = uniqueVisitorsWindow.length;
  const windowPageViews = trafficAgg.reduce((sum, r) => sum + r.pageViews, 0);
  const todayTraffic = trafficByDay.get(todayKey) ?? {
    pageViews: 0,
    visitors: 0,
  };
  const visitorToSignupRate =
    windowVisitorsCount > 0
      ? Number(((newUsers7d / windowVisitorsCount) * 100).toFixed(1))
      : 0;
  // Strictly measure conversion against VERIFIED paid organizations, not legacy active orgs
  const signupToPaidRate =
    totalUsers > 0
      ? Number(((paidOrganizations / totalUsers) * 100).toFixed(1))
      : 0;

  const feedbackCount = feedbackAll.length;
  const avgFeedbackRating =
    feedbackCount > 0
      ? Number(
          (
            feedbackAll.reduce((sum, f) => sum + (f.rating || 0), 0) /
            feedbackCount
          ).toFixed(1)
        )
      : 0;
  const openFeedbackCount = feedbackAll.filter(f => f.status === "open").length;

  const mem = process.memoryUsage();
  const uptimeSeconds = Math.floor(process.uptime());

  return {
    config,
    traffic: {
      source: "mongodb:analyticsEvents",
      totalPageViewsAllTime,
      windowPageViews,
      uniqueVisitorsWindow: windowVisitorsCount,
      todayPageViews: todayTraffic.pageViews,
      todayVisitors: todayTraffic.visitors,
      topPages: topPagesAgg.map(row => ({
        path: row._id,
        views: row.views,
        uniqueVisitors: row.visitors.length,
      })),
    },
    registrations: {
      source: "mongodb:users",
      totalUsers,
      newUsersToday,
      newUsers7d,
      byRole: usersByRoleAgg.map(r => ({ role: r._id, count: r.count })),
      recent: recentUsers.map(u => ({
        id: u._id.toHexString(),
        name: u.name ?? "Unnamed User",
        email: u.email ?? "—",
        role: u.role,
        membershipStatus: u.membershipStatus ?? "unassigned",
        createdAt: u.createdAt,
      })),
    },
    conversions: {
      source: "mongodb:subscriptionPayments (status=paid)",
      totalOrganizations: totalOrgs,
      activeSubscriptionOrgs,
      legacyActiveOrgsWithoutPayment,
      paidOrganizations,
      paidTransactions,
      totalRevenueInr,
      totalGstInr,
      visitorToSignupRate,
      signupToPaidRate,
      planBreakdown: Object.entries(planMap).map(([planId, stats]) => ({
        planId,
        count: stats.count,
        revenueInr: stats.revenueInr,
      })),
      recentPayments: paidPaymentsRecent.slice(0, 20).map(p => ({
        id: p._id.toHexString(),
        planId: p.planId,
        billingCycle: p.billingCycle,
        subtotalInr: Number((p.subtotalPaise / 100).toFixed(2)),
        gstInr: Number((p.gstPaise / 100).toFixed(2)),
        totalInr: Number((p.totalPaise / 100).toFixed(2)),
        receipt: p.receipt,
        razorpayPaymentId: p.razorpayPaymentId ?? null,
        paidAt: p.paidAt ?? p.createdAt,
      })),
    },
    reliability: {
      source: "node:process + mongodb:errorLogs",
      serverStartedAt: SERVER_STARTED_AT,
      uptimeSeconds,
      memoryRssMb: Math.round(mem.rss / (1024 * 1024)),
      heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
      database: mongoHealth,
      errors24h,
      errors7d,
      unresolvedErrors,
      recentErrors: recentErrors.map(e => ({
        id: e._id.toHexString(),
        source: e.source,
        message: e.message,
        path: e.path ?? null,
        statusCode: e.statusCode ?? null,
        resolved: e.resolved,
        createdAt: e.createdAt,
      })),
    },
    dailyAcquisition,
    feedback: {
      source: "mongodb:customerFeedback",
      total: feedbackCount,
      openCount: openFeedbackCount,
      averageRating: avgFeedbackRating,
      items: feedbackAll.map(f => ({
        id: f._id.toHexString(),
        name: f.name,
        email: f.email,
        category: f.category,
        rating: f.rating,
        message: f.message,
        pagePath: f.pagePath ?? null,
        status: f.status,
        createdAt: f.createdAt,
      })),
    },
  };
}
