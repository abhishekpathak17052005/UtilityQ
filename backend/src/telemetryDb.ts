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

export interface PlatformAnalyticsConfigDoc {
  _id: string;
  ga4MeasurementId: string;
  ga4PropertyId: string;
  gscVerificationToken: string;
  gscSiteUrl: string;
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

export async function getPlatformAnalyticsConfig() {
  const db = await requireMongoDb();
  const doc = await collection<PlatformAnalyticsConfigDoc>(
    db,
    "platformSettings"
  ).findOne({ _id: CONFIG_DOC_ID });

  return {
    ga4MeasurementId:
      doc?.ga4MeasurementId ||
      process.env.GA4_MEASUREMENT_ID ||
      process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID ||
      "",
    ga4PropertyId: doc?.ga4PropertyId || process.env.GA4_PROPERTY_ID || "",
    gscVerificationToken:
      doc?.gscVerificationToken ||
      process.env.GSC_VERIFICATION_TOKEN ||
      process.env.NEXT_PUBLIC_GSC_VERIFICATION ||
      "",
    gscSiteUrl: doc?.gscSiteUrl || process.env.APP_URL || "",
    updatedAt: doc?.updatedAt ?? null,
  };
}

export async function updatePlatformAnalyticsConfig(input: {
  ga4MeasurementId: string;
  ga4PropertyId: string;
  gscVerificationToken: string;
  gscSiteUrl: string;
}) {
  const db = await requireMongoDb();
  const now = new Date();
  await collection<PlatformAnalyticsConfigDoc>(
    db,
    "platformSettings"
  ).updateOne(
    { _id: CONFIG_DOC_ID },
    {
      $set: {
        ga4MeasurementId: input.ga4MeasurementId.trim(),
        ga4PropertyId: input.ga4PropertyId.trim(),
        gscVerificationToken: input.gscVerificationToken.trim(),
        gscSiteUrl: input.gscSiteUrl.trim(),
        updatedAt: now,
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

export async function recordErrorLog(input: {
  source: "backend" | "frontend";
  message: string;
  stack?: string | null;
  path?: string | null;
  statusCode?: number | null;
}) {
  try {
    const db = await requireMongoDb();
    await collection<ErrorLogDoc>(db, "errorLogs").insertOne({
      _id: new ObjectId(),
      source: input.source,
      message: input.message.slice(0, 500),
      stack: input.stack ? input.stack.slice(0, 2000) : null,
      path: input.path ? input.path.slice(0, 200) : null,
      statusCode: input.statusCode ?? null,
      resolved: false,
      resolvedAt: null,
      createdAt: new Date(),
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
    paidOrgsCount,
    paidPayments,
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
    collection<MongoSubscriptionPayment>(db, "subscriptionPayments")
      .find({ status: "paid" })
      .sort({ paidAt: -1, createdAt: -1 })
      .limit(100)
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

  let totalRevenueInr = 0;
  let totalGstInr = 0;
  const planBreakdown: Record<string, { count: number; revenueInr: number }> = {
    starter: { count: 0, revenueInr: 0 },
    growth: { count: 0, revenueInr: 0 },
    enterprise: { count: 0, revenueInr: 0 },
  };

  for (const p of paidPayments) {
    const totalInr = Number((p.totalPaise / 100).toFixed(2));
    const gstInr = Number((p.gstPaise / 100).toFixed(2));
    totalRevenueInr += totalInr;
    totalGstInr += gstInr;
    if (planBreakdown[p.planId]) {
      planBreakdown[p.planId].count += 1;
      planBreakdown[p.planId].revenueInr = Number(
        (planBreakdown[p.planId].revenueInr + totalInr).toFixed(2)
      );
    }
    const dayKey = utcDateKey(p.paidAt ?? p.createdAt);
    const prev = convByDay.get(dayKey) ?? { count: 0, revenueInr: 0 };
    convByDay.set(dayKey, {
      count: prev.count + 1,
      revenueInr: Number((prev.revenueInr + totalInr).toFixed(2)),
    });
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
  const signupToPaidRate =
    totalUsers > 0
      ? Number(((paidOrgsCount / totalUsers) * 100).toFixed(1))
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
      totalOrganizations: totalOrgs,
      paidOrganizations: paidOrgsCount,
      paidTransactions: paidPayments.length,
      totalRevenueInr: Number(totalRevenueInr.toFixed(2)),
      totalGstInr: Number(totalGstInr.toFixed(2)),
      visitorToSignupRate,
      signupToPaidRate,
      planBreakdown: Object.entries(planBreakdown).map(([planId, stats]) => ({
        planId,
        count: stats.count,
        revenueInr: stats.revenueInr,
      })),
      recentPayments: paidPayments.slice(0, 20).map(p => ({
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
