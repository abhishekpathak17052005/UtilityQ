import { TRPCError } from "@trpc/server";
import {
  assertUserSeatAvailable,
  buildPendingSubscription,
} from "./subscriptionDb";
import { ObjectId, type Filter } from "mongodb";
import {
  collection,
  objectId,
  requireMongoDb,
  type CurrencyCode,
  type AttendanceDocument,
  type ClientDocument,
  type ConsultantDocument,
  type ExpenseDocument,
  type InvoiceDocument,
  type MongoJoinRequest,
  type MongoOrganization,
  type MongoUser,
  type ProjectDocument,
  type RetainerDocument,
  type TimeEntryDocument,
  type UserPresenceDocument,
} from "./mongo";
import {
  createPasswordUser,
  getAuthUserByEmail,
  getOrganizationById,
  getUserById,
  validateConsultantAssignment,
} from "./db";
import type {
  MembershipStatus,
  Organization,
  User,
  UserRole,
  UserStatus,
} from "./types";

const ONLINE_WINDOW_MS = 2 * 60 * 1000;

export interface CurrencyRevenueTotal {
  currency: CurrencyCode;
  approvedBillableRevenue: number;
  invoicedTotal: number;
}

export interface PlatformOrganizationSummary {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  createdAt: string;
  userCount: number;
  activeUserCount: number;
  consultantCount: number;
  activeConsultantCount: number;
  clientCount: number;
  projectCount: number;
  retainerCount: number;
  invoiceCount: number;
  expenseCount: number;
  pendingJoinRequests: number;
  pendingApprovals: number;
  approvedBillableHours: number;
  workingNowCount: number;
  onlineNowCount: number;
  revenueByCurrency: CurrencyRevenueTotal[];
}

export interface PlatformOverview {
  totals: {
    totalOrganizations: number;
    totalUsers: number;
    activeUsers: number;
    pendingJoinRequests: number;
    totalConsultants: number;
    activeConsultants: number;
    totalClients: number;
    totalProjects: number;
    totalRetainers: number;
    totalInvoices: number;
    totalExpenses: number;
    approvedBillableHours: number;
    submittedEntriesCount: number;
    liveWorkingCount: number;
    liveOnlineCount: number;
    revenueByCurrency: CurrencyRevenueTotal[];
  };
  organizations: PlatformOrganizationSummary[];
}

export interface PlatformConsultantRow {
  id: string;
  organizationId: string | null;
  organizationName: string;
  organizationSlug: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
  role: string;
  department: string;
  employmentStatus: string;
  weeklyCapacityHours: number;
  billingRate: number;
  currency: CurrencyCode;
  userId: string | null;
  assignedUserId: string | null;
  userRole: UserRole | null;
  userStatus: UserStatus | null;
  isWorkingNow: boolean;
  workingSince: string | null;
  isOnline: boolean;
  totalHoursLogged: number;
  approvedBillableHours: number;
}

export interface PlatformUserRow extends User {
  organizationName: string | null;
  organizationSlug: string | null;
  consultantName: string | null;
  isWorkingNow: boolean;
  isOnline: boolean;
}

export interface PlatformLiveAttendanceRow {
  userId: string;
  name: string;
  email: string | null;
  role: UserRole;
  organizationId: string | null;
  organizationName: string;
  organizationSlug: string;
  consultantId: string | null;
  consultantName: string | null;
  isWorking: boolean;
  isOnline: boolean;
  signInAt: string | null;
  elapsedMinutes: number;
  lastSeenAt: string | null;
}

function accumulateRevenue(
  map: Map<
    CurrencyCode,
    { approvedBillableRevenue: number; invoicedTotal: number }
  >,
  currency: CurrencyCode,
  field: "approvedBillableRevenue" | "invoicedTotal",
  amount: number
) {
  const existing = map.get(currency) ?? {
    approvedBillableRevenue: 0,
    invoicedTotal: 0,
  };
  existing[field] += amount;
  map.set(currency, existing);
}

function serializeRevenueMap(
  map: Map<
    CurrencyCode,
    { approvedBillableRevenue: number; invoicedTotal: number }
  >
): CurrencyRevenueTotal[] {
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, values]) => ({
      currency,
      approvedBillableRevenue:
        Math.round(values.approvedBillableRevenue * 100) / 100,
      invoicedTotal: Math.round(values.invoicedTotal * 100) / 100,
    }));
}

function normalizePlatformSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function getPlatformOverview(): Promise<PlatformOverview> {
  const db = await requireMongoDb();
  const onlineCutoff = new Date(Date.now() - ONLINE_WINDOW_MS);

  const [
    orgs,
    users,
    pendingJoinRequests,
    consultants,
    clients,
    projects,
    retainers,
    invoices,
    expenses,
    timeEntries,
    openAttendance,
    recentPresence,
  ] = await Promise.all([
    collection<MongoOrganization>(db, "organizations")
      .find({})
      .sort({ name: 1 })
      .toArray(),
    collection<MongoUser>(db, "users").find({}).toArray(),
    collection<MongoJoinRequest>(db, "organizationJoinRequests")
      .find({ status: "PENDING" })
      .toArray(),
    collection<ConsultantDocument>(db, "consultants").find({}).toArray(),
    collection<ClientDocument>(db, "clients").find({}).toArray(),
    collection<ProjectDocument>(db, "projects").find({}).toArray(),
    collection<RetainerDocument>(db, "retainers").find({}).toArray(),
    collection<InvoiceDocument>(db, "invoices").find({}).toArray(),
    collection<ExpenseDocument>(db, "expenses").find({}).toArray(),
    collection<TimeEntryDocument>(db, "timeEntries").find({}).toArray(),
    collection<AttendanceDocument>(db, "attendance")
      .find({ signOutAt: null })
      .toArray(),
    collection<UserPresenceDocument>(db, "userPresence")
      .find({ lastSeenAt: { $gte: onlineCutoff } })
      .toArray(),
  ]);

  const consultantMap = new Map(consultants.map(c => [c._id.toHexString(), c]));
  const orgBuckets = new Map<
    string,
    {
      org: MongoOrganization;
      userCount: number;
      activeUserCount: number;
      consultantCount: number;
      activeConsultantCount: number;
      clientCount: number;
      projectCount: number;
      retainerCount: number;
      invoiceCount: number;
      expenseCount: number;
      pendingJoinRequests: number;
      pendingApprovals: number;
      approvedBillableHours: number;
      workingUserIds: Set<string>;
      onlineUserIds: Set<string>;
      revenueMap: Map<
        CurrencyCode,
        { approvedBillableRevenue: number; invoicedTotal: number }
      >;
    }
  >();

  for (const org of orgs) {
    orgBuckets.set(org._id.toHexString(), {
      org,
      userCount: 0,
      activeUserCount: 0,
      consultantCount: 0,
      activeConsultantCount: 0,
      clientCount: 0,
      projectCount: 0,
      retainerCount: 0,
      invoiceCount: 0,
      expenseCount: 0,
      pendingJoinRequests: 0,
      pendingApprovals: 0,
      approvedBillableHours: 0,
      workingUserIds: new Set<string>(),
      onlineUserIds: new Set<string>(),
      revenueMap: new Map(),
    });
  }

  let activeUsers = 0;
  for (const user of users) {
    if (user.status !== "disabled") activeUsers += 1;
    const orgId = user.organizationId?.toHexString();
    if (!orgId) continue;
    const bucket = orgBuckets.get(orgId);
    if (!bucket) continue;
    bucket.userCount += 1;
    if (user.status !== "disabled" && user.membershipStatus === "active") {
      bucket.activeUserCount += 1;
    }
  }

  for (const req of pendingJoinRequests) {
    const bucket = orgBuckets.get(req.organizationId.toHexString());
    if (bucket) bucket.pendingJoinRequests += 1;
  }

  let activeConsultants = 0;
  for (const c of consultants) {
    if (c.employmentStatus === "Active") activeConsultants += 1;
    const orgId = c.organizationId?.toHexString();
    if (!orgId) continue;
    const bucket = orgBuckets.get(orgId);
    if (!bucket) continue;
    bucket.consultantCount += 1;
    if (c.employmentStatus === "Active") bucket.activeConsultantCount += 1;
  }

  for (const client of clients) {
    const bucket = client.organizationId
      ? orgBuckets.get(client.organizationId.toHexString())
      : undefined;
    if (bucket) bucket.clientCount += 1;
  }
  for (const proj of projects) {
    const bucket = proj.organizationId
      ? orgBuckets.get(proj.organizationId.toHexString())
      : undefined;
    if (bucket) bucket.projectCount += 1;
  }
  for (const retainer of retainers) {
    const bucket = retainer.organizationId
      ? orgBuckets.get(retainer.organizationId.toHexString())
      : undefined;
    if (bucket) bucket.retainerCount += 1;
  }

  const globalRevenueMap = new Map<
    CurrencyCode,
    { approvedBillableRevenue: number; invoicedTotal: number }
  >();

  for (const inv of invoices) {
    if (inv.status !== "Cancelled") {
      accumulateRevenue(
        globalRevenueMap,
        inv.currency,
        "invoicedTotal",
        inv.total
      );
    }
    const bucket = inv.organizationId
      ? orgBuckets.get(inv.organizationId.toHexString())
      : undefined;
    if (bucket) {
      bucket.invoiceCount += 1;
      if (inv.status !== "Cancelled") {
        accumulateRevenue(
          bucket.revenueMap,
          inv.currency,
          "invoicedTotal",
          inv.total
        );
      }
    }
  }

  for (const exp of expenses) {
    const bucket = exp.organizationId
      ? orgBuckets.get(exp.organizationId.toHexString())
      : undefined;
    if (!bucket) continue;
    bucket.expenseCount += 1;
    if (exp.status === "Submitted") {
      bucket.pendingApprovals += 1;
    }
  }

  let approvedBillableHours = 0;
  let submittedEntriesCount = 0;
  for (const entry of timeEntries) {
    const bucket = entry.organizationId
      ? orgBuckets.get(entry.organizationId.toHexString())
      : undefined;
    if (entry.status === "Submitted") {
      submittedEntriesCount += 1;
      if (bucket) bucket.pendingApprovals += 1;
    }
    if (
      entry.status === "Approved" &&
      entry.billingClassification === "Billable"
    ) {
      approvedBillableHours += entry.hours;
      const consultant = consultantMap.get(entry.consultantId.toHexString());
      const rate = entry.billingRateSnapshot ?? consultant?.billingRate ?? 0;
      const currency = (entry.currency ??
        consultant?.currency ??
        "USD") as CurrencyCode;
      const amount = entry.hours * rate;
      accumulateRevenue(
        globalRevenueMap,
        currency,
        "approvedBillableRevenue",
        amount
      );
      if (bucket) {
        bucket.approvedBillableHours += entry.hours;
        accumulateRevenue(
          bucket.revenueMap,
          currency,
          "approvedBillableRevenue",
          amount
        );
      }
    }
  }

  const globalWorkingUsers = new Set<string>();
  for (const att of openAttendance) {
    const uid = att.userId.toHexString();
    globalWorkingUsers.add(uid);
    const orgId = att.organizationId?.toHexString();
    if (orgId) {
      orgBuckets.get(orgId)?.workingUserIds.add(uid);
    }
  }

  const globalOnlineUsers = new Set<string>(globalWorkingUsers);
  for (const p of recentPresence) {
    const uid = p.userId.toHexString();
    globalOnlineUsers.add(uid);
    const orgId = p.organizationId?.toHexString();
    if (orgId) {
      orgBuckets.get(orgId)?.onlineUserIds.add(uid);
    }
  }

  const organizationSummaries: PlatformOrganizationSummary[] = Array.from(
    orgBuckets.values()
  ).map(b => {
    const onlineCombined = new Set([...b.onlineUserIds, ...b.workingUserIds]);
    return {
      id: b.org._id.toHexString(),
      name: b.org.name,
      slug: b.org.slug,
      description: b.org.description ?? null,
      createdAt: b.org.createdAt.toISOString(),
      userCount: b.userCount,
      activeUserCount: b.activeUserCount,
      consultantCount: b.consultantCount,
      activeConsultantCount: b.activeConsultantCount,
      clientCount: b.clientCount,
      projectCount: b.projectCount,
      retainerCount: b.retainerCount,
      invoiceCount: b.invoiceCount,
      expenseCount: b.expenseCount,
      pendingJoinRequests: b.pendingJoinRequests,
      pendingApprovals: b.pendingApprovals,
      approvedBillableHours: Math.round(b.approvedBillableHours * 100) / 100,
      workingNowCount: b.workingUserIds.size,
      onlineNowCount: onlineCombined.size,
      revenueByCurrency: serializeRevenueMap(b.revenueMap),
    };
  });

  return {
    totals: {
      totalOrganizations: orgs.length,
      totalUsers: users.length,
      activeUsers,
      pendingJoinRequests: pendingJoinRequests.length,
      totalConsultants: consultants.length,
      activeConsultants,
      totalClients: clients.length,
      totalProjects: projects.length,
      totalRetainers: retainers.length,
      totalInvoices: invoices.length,
      totalExpenses: expenses.length,
      approvedBillableHours: Math.round(approvedBillableHours * 100) / 100,
      submittedEntriesCount,
      liveWorkingCount: globalWorkingUsers.size,
      liveOnlineCount: globalOnlineUsers.size,
      revenueByCurrency: serializeRevenueMap(globalRevenueMap),
    },
    organizations: organizationSummaries,
  };
}

export async function listPlatformConsultants(params?: {
  organizationId?: string;
  query?: string;
}): Promise<PlatformConsultantRow[]> {
  const db = await requireMongoDb();
  const filter: Filter<ConsultantDocument> = {};
  if (params?.organizationId) {
    filter.organizationId = objectId(params.organizationId);
  }
  const onlineCutoff = new Date(Date.now() - ONLINE_WINDOW_MS);

  const [consultants, orgs, users, openAttendance, recentPresence, entries] =
    await Promise.all([
      collection<ConsultantDocument>(db, "consultants")
        .find(filter)
        .sort({ firstName: 1, lastName: 1 })
        .toArray(),
      collection<MongoOrganization>(db, "organizations").find({}).toArray(),
      collection<MongoUser>(db, "users").find({}).toArray(),
      collection<AttendanceDocument>(db, "attendance")
        .find({ signOutAt: null })
        .toArray(),
      collection<UserPresenceDocument>(db, "userPresence")
        .find({ lastSeenAt: { $gte: onlineCutoff } })
        .toArray(),
      collection<TimeEntryDocument>(db, "timeEntries")
        .find(
          params?.organizationId
            ? { organizationId: objectId(params.organizationId) }
            : {}
        )
        .toArray(),
    ]);

  const orgMap = new Map(orgs.map(o => [o._id.toHexString(), o]));
  const userByConsultantId = new Map<string, MongoUser>();
  const userByOrgAndEmail = new Map<string, MongoUser>();
  for (const u of users) {
    if (u.consultantId) userByConsultantId.set(u.consultantId.toHexString(), u);
    if (u.email && !u.consultantId) {
      userByOrgAndEmail.set(
        `${u.organizationId?.toHexString() ?? ""}:${u.email.trim().toLowerCase()}`,
        u
      );
    }
  }

  const attendanceByUserId = new Map<string, AttendanceDocument>();
  for (const att of openAttendance) {
    const uid = att.userId.toHexString();
    const prev = attendanceByUserId.get(uid);
    if (!prev || att.signInAt > prev.signInAt) {
      attendanceByUserId.set(uid, att);
    }
  }
  const onlineUserIds = new Set(
    recentPresence.map(p => p.userId.toHexString())
  );

  const hoursMap = new Map<
    string,
    { total: number; approvedBillable: number }
  >();
  for (const entry of entries) {
    const cid = entry.consultantId.toHexString();
    const curr = hoursMap.get(cid) ?? { total: 0, approvedBillable: 0 };
    curr.total += entry.hours;
    if (
      entry.status === "Approved" &&
      entry.billingClassification === "Billable"
    ) {
      curr.approvedBillable += entry.hours;
    }
    hoursMap.set(cid, curr);
  }

  const needle = params?.query?.trim().toLowerCase() ?? "";
  const rows: PlatformConsultantRow[] = [];

  for (const c of consultants) {
    const cid = c._id.toHexString();
    const orgId = c.organizationId?.toHexString() ?? null;
    const org = orgId ? orgMap.get(orgId) : undefined;
    const assignedUser = userByConsultantId.get(cid);
    const linkedUser =
      assignedUser &&
      (assignedUser.organizationId?.toHexString() ?? null) === orgId
        ? assignedUser
        : (userByOrgAndEmail.get(
            `${orgId ?? ""}:${c.email.trim().toLowerCase()}`
          ) ?? null);
    const uid = linkedUser?._id.toHexString() ?? null;
    const activeAtt = uid ? attendanceByUserId.get(uid) : undefined;
    const isOnline = uid ? Boolean(activeAtt) || onlineUserIds.has(uid) : false;
    const hours = hoursMap.get(cid) ?? { total: 0, approvedBillable: 0 };
    const fullName = `${c.firstName} ${c.lastName}`.trim();

    const row: PlatformConsultantRow = {
      id: cid,
      organizationId: orgId,
      organizationName: org?.name ?? "Unassigned",
      organizationSlug: org?.slug ?? "",
      employeeCode: c.employeeCode,
      firstName: c.firstName,
      lastName: c.lastName,
      fullName,
      email: c.email,
      role: c.role,
      department: c.department,
      employmentStatus: c.employmentStatus,
      weeklyCapacityHours: c.weeklyCapacityHours,
      billingRate: c.billingRate,
      currency: c.currency,
      userId: uid,
      assignedUserId: assignedUser?._id.toHexString() ?? null,
      userRole: linkedUser?.role ?? null,
      userStatus: linkedUser?.status ?? null,
      isWorkingNow: Boolean(activeAtt),
      workingSince: activeAtt ? activeAtt.signInAt.toISOString() : null,
      isOnline,
      totalHoursLogged: Math.round(hours.total * 100) / 100,
      approvedBillableHours: Math.round(hours.approvedBillable * 100) / 100,
    };

    if (needle) {
      const haystack = [
        row.fullName,
        row.email,
        row.employeeCode,
        row.role,
        row.department,
        row.organizationName,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(needle)) continue;
    }

    rows.push(row);
  }

  return rows;
}

export async function listPlatformUsers(params?: {
  organizationId?: string;
  role?: UserRole;
  query?: string;
}): Promise<PlatformUserRow[]> {
  const db = await requireMongoDb();
  const filter: Filter<MongoUser> = {};
  if (params?.organizationId === "__unassigned__") {
    filter.organizationId = null;
  } else if (params?.organizationId) {
    filter.organizationId = objectId(params.organizationId);
  }
  if (params?.role) {
    filter.role = params.role;
  }

  const onlineCutoff = new Date(Date.now() - ONLINE_WINDOW_MS);
  const [users, orgs, consultants, openAttendance, recentPresence] =
    await Promise.all([
      collection<MongoUser>(db, "users")
        .find(filter)
        .sort({ createdAt: -1 })
        .toArray(),
      collection<MongoOrganization>(db, "organizations").find({}).toArray(),
      collection<ConsultantDocument>(db, "consultants").find({}).toArray(),
      collection<AttendanceDocument>(db, "attendance")
        .find({ signOutAt: null })
        .toArray(),
      collection<UserPresenceDocument>(db, "userPresence")
        .find({ lastSeenAt: { $gte: onlineCutoff } })
        .toArray(),
    ]);

  const orgMap = new Map(orgs.map(o => [o._id.toHexString(), o]));
  const consultantMap = new Map(
    consultants.map(c => [
      c._id.toHexString(),
      `${c.firstName} ${c.lastName}`.trim(),
    ])
  );
  const workingUsers = new Set(openAttendance.map(a => a.userId.toHexString()));
  const onlineUsers = new Set(recentPresence.map(p => p.userId.toHexString()));

  const needle = params?.query?.trim().toLowerCase() ?? "";
  const rows: PlatformUserRow[] = [];

  for (const u of users) {
    const uid = u._id.toHexString();
    const orgId = u.organizationId?.toHexString() ?? null;
    const org = orgId ? orgMap.get(orgId) : undefined;
    const consultantId = u.consultantId?.toHexString() ?? null;
    const membershipStatus: MembershipStatus =
      u.role === "superadmin"
        ? "active"
        : (u.membershipStatus ?? (orgId ? "active" : "unassigned"));

    const row: PlatformUserRow = {
      id: uid,
      openId: u.openId,
      employeeId: u.employeeId ?? undefined,
      name: u.name,
      email: u.email,
      status: u.status ?? "active",
      organizationId: orgId,
      organizationName: org?.name ?? null,
      organizationSlug: org?.slug ?? null,
      membershipStatus,
      loginMethod: u.loginMethod,
      role: u.role,
      consultantId,
      consultantName: consultantId
        ? (consultantMap.get(consultantId) ?? null)
        : null,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt,
      lastSignedIn: u.lastSignedIn,
      isWorkingNow: workingUsers.has(uid),
      isOnline: workingUsers.has(uid) || onlineUsers.has(uid),
    };

    if (needle) {
      const haystack = [
        row.name ?? "",
        row.email ?? "",
        row.employeeId ?? "",
        row.role,
        row.organizationName ?? "",
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(needle)) continue;
    }

    rows.push(row);
  }

  return rows;
}

export async function platformCreateUser(input: {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  organizationId?: string | null;
  consultantId?: string | null;
}): Promise<User> {
  const existing = await getAuthUserByEmail(input.email);
  if (existing) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "An account with this email address already exists.",
    });
  }

  const targetOrgId =
    input.role === "superadmin" ? null : (input.organizationId ?? null);
  if (targetOrgId) {
    const org = await getOrganizationById(targetOrgId);
    if (!org) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Selected organization not found.",
      });
    }
  }
  if (input.role === "consultant" && !input.consultantId) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "A consultant role requires a consultant record assignment.",
    });
  }
  if (targetOrgId) {
    await assertUserSeatAvailable(targetOrgId, 1);
  }

  return createPasswordUser({
    name: input.name,
    email: input.email,
    password: input.password,
    role: input.role,
    organizationId: targetOrgId,
    consultantId:
      input.role === "superadmin" ? null : (input.consultantId ?? null),
    membershipStatus:
      input.role === "superadmin" || targetOrgId ? "active" : "unassigned",
  });
}

export async function platformUpdateUser(
  actorUserId: string,
  input: {
    userId: string;
    role?: UserRole;
    status?: UserStatus;
    organizationId?: string | null;
    consultantId?: string | null;
  }
): Promise<User> {
  const db = await requireMongoDb();
  const target = await getUserById(input.userId);
  if (!target) {
    throw new TRPCError({ code: "NOT_FOUND", message: "User not found." });
  }

  const nextRole = input.role ?? target.role;
  const nextStatus = input.status ?? target.status;

  if (actorUserId === input.userId) {
    if (nextRole !== "superadmin") {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "You cannot demote your own superadmin account.",
      });
    }
    if (nextStatus === "disabled") {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "You cannot disable your own account.",
      });
    }
  }

  const nextOrgId =
    nextRole === "superadmin"
      ? null
      : input.organizationId !== undefined
        ? input.organizationId
        : target.organizationId;

  if (nextOrgId) {
    const org = await getOrganizationById(nextOrgId);
    if (!org) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Target organization not found.",
      });
    }
  }

  const nextConsultantId =
    nextRole === "superadmin"
      ? null
      : input.consultantId !== undefined
        ? input.consultantId
        : target.consultantId;

  if (nextRole === "consultant" && !nextConsultantId) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "A consultant role requires a consultant record assignment.",
    });
  }

  const membershipChanged =
    nextRole !== target.role || nextOrgId !== target.organizationId;
  const nextMembership: MembershipStatus =
    !membershipChanged && target.membershipStatus
      ? target.membershipStatus
      : nextRole === "superadmin" || nextOrgId
        ? "active"
        : "unassigned";

  const wasOccupyingSeat =
    Boolean(target.organizationId) &&
    target.membershipStatus === "active" &&
    target.status !== "disabled";
  const willOccupySeat =
    Boolean(nextOrgId) &&
    nextMembership === "active" &&
    nextStatus !== "disabled";
  if (
    willOccupySeat &&
    (!wasOccupyingSeat || nextOrgId !== target.organizationId)
  ) {
    await assertUserSeatAvailable(nextOrgId, 1);
  }

  const assignedConsultantId =
    nextConsultantId && !membershipChanged && input.consultantId === undefined
      ? objectId(nextConsultantId)
      : await validateConsultantAssignment(
          db,
          nextConsultantId,
          nextOrgId ? objectId(nextOrgId) : null,
          objectId(input.userId)
        );

  await collection<MongoUser>(db, "users").updateOne(
    { _id: objectId(input.userId) },
    {
      $set: {
        role: nextRole,
        status: nextStatus,
        organizationId: nextOrgId ? objectId(nextOrgId) : null,
        consultantId: assignedConsultantId,
        membershipStatus: nextMembership,
        updatedAt: new Date(),
      },
    }
  );

  const updated = await getUserById(input.userId);
  if (!updated) {
    throw new TRPCError({ code: "NOT_FOUND", message: "User not found." });
  }
  return updated;
}

export async function platformCreateOrganization(params: {
  name: string;
  slug: string;
  description?: string | null;
  createdByUserId: string;
}): Promise<Organization> {
  const db = await requireMongoDb();
  const normalized = normalizePlatformSlug(params.slug);
  if (normalized.length < 2) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Organization identifier must contain at least 2 alphanumeric characters.",
    });
  }

  const existing = await collection<MongoOrganization>(
    db,
    "organizations"
  ).findOne({ slug: normalized });
  if (existing) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "An organization with this identifier already exists.",
    });
  }

  const now = new Date();
  const doc: MongoOrganization = {
    _id: new ObjectId(),
    name: params.name.trim(),
    slug: normalized,
    description: params.description?.trim() || null,
    createdBy: objectId(params.createdByUserId),
    subscription: buildPendingSubscription(now),
    createdAt: now,
    updatedAt: now,
  };

  await collection<MongoOrganization>(db, "organizations").insertOne(doc);
  return {
    id: doc._id.toHexString(),
    name: doc.name,
    slug: doc.slug,
    description: doc.description ?? undefined,
    createdBy: doc.createdBy.toHexString(),
    subscription: doc.subscription ?? null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export async function platformDeleteOrganization(
  organizationId: string
): Promise<{
  organizationId: string;
  deletedCounts: Record<string, number>;
}> {
  const db = await requireMongoDb();
  const orgKey = objectId(organizationId);
  const existing = await collection<MongoOrganization>(
    db,
    "organizations"
  ).findOne({ _id: orgKey });
  if (!existing) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Organization not found.",
    });
  }

  const orgScopedCollections = [
    "consultants",
    "clients",
    "projects",
    "timeEntries",
    "timeEntryApprovalHistory",
    "attendance",
    "userPresence",
    "retainers",
    "invoices",
    "expenses",
    "subscriptionPayments",
    "salesInquiries",
    "trialClaims",
    "organizationJoinRequests",
    "notifications",
  ] as const;

  const deletedCounts: Record<string, number> = {};
  await Promise.all(
    orgScopedCollections.map(async name => {
      const res = await db
        .collection(name)
        .deleteMany({ organizationId: orgKey });
      deletedCounts[name] = res.deletedCount;
    })
  );

  // Detach tenant members back to unassigned (never touch superadmin accounts)
  const detached = await collection<MongoUser>(db, "users").updateMany(
    { organizationId: orgKey, role: { $ne: "superadmin" } },
    {
      $set: {
        organizationId: null,
        consultantId: null,
        membershipStatus: "unassigned",
        role: "user",
        updatedAt: new Date(),
      },
    }
  );
  deletedCounts.usersDetached = detached.modifiedCount;

  const orgDel = await collection<MongoOrganization>(
    db,
    "organizations"
  ).deleteOne({ _id: orgKey });
  deletedCounts.organizations = orgDel.deletedCount;

  return { organizationId, deletedCounts };
}

export async function listPlatformAttendance(params?: {
  organizationId?: string;
}): Promise<PlatformLiveAttendanceRow[]> {
  const db = await requireMongoDb();
  const now = new Date();
  const onlineCutoff = new Date(now.getTime() - ONLINE_WINDOW_MS);
  const orgFilter: Filter<AttendanceDocument> = { signOutAt: null };
  const presenceFilter: Filter<UserPresenceDocument> = {
    lastSeenAt: { $gte: onlineCutoff },
  };
  if (params?.organizationId) {
    const orgKey = objectId(params.organizationId);
    orgFilter.organizationId = orgKey;
    presenceFilter.organizationId = orgKey;
  }

  const [openAttendance, recentPresence, orgs, consultants] = await Promise.all(
    [
      collection<AttendanceDocument>(db, "attendance")
        .find(orgFilter)
        .sort({ signInAt: -1 })
        .toArray(),
      collection<UserPresenceDocument>(db, "userPresence")
        .find(presenceFilter)
        .toArray(),
      collection<MongoOrganization>(db, "organizations").find({}).toArray(),
      collection<ConsultantDocument>(db, "consultants").find({}).toArray(),
    ]
  );

  const userIds = Array.from(
    new Set([
      ...openAttendance.map(a => a.userId.toHexString()),
      ...recentPresence.map(p => p.userId.toHexString()),
    ])
  ).map(uid => objectId(uid));

  if (!userIds.length) return [];

  const users = await collection<MongoUser>(db, "users")
    .find({ _id: { $in: userIds }, status: { $ne: "disabled" } })
    .toArray();
  const userMap = new Map(users.map(u => [u._id.toHexString(), u]));
  const orgMap = new Map(orgs.map(o => [o._id.toHexString(), o]));
  const consultantMap = new Map(consultants.map(c => [c._id.toHexString(), c]));

  const attendanceByUser = new Map<string, AttendanceDocument>();
  for (const att of openAttendance) {
    const uid = att.userId.toHexString();
    const prev = attendanceByUser.get(uid);
    if (!prev || att.signInAt > prev.signInAt) {
      attendanceByUser.set(uid, att);
    }
  }

  const presenceByUser = new Map<string, UserPresenceDocument>();
  for (const p of recentPresence) {
    const uid = p.userId.toHexString();
    const prev = presenceByUser.get(uid);
    if (!prev || p.lastSeenAt > prev.lastSeenAt) {
      presenceByUser.set(uid, p);
    }
  }

  const rows: PlatformLiveAttendanceRow[] = [];
  for (const uid of userMap.keys()) {
    const u = userMap.get(uid)!;
    const att = attendanceByUser.get(uid);
    const presence = presenceByUser.get(uid);
    const orgId =
      att?.organizationId?.toHexString() ??
      presence?.organizationId?.toHexString() ??
      u.organizationId?.toHexString() ??
      null;
    const org = orgId ? orgMap.get(orgId) : undefined;
    const consultantId =
      att?.consultantId?.toHexString() ?? u.consultantId?.toHexString() ?? null;
    const consultant = consultantId
      ? consultantMap.get(consultantId)
      : undefined;

    const signInAt = att?.signInAt ?? null;
    const elapsedMinutes = signInAt
      ? Math.max(0, Math.round((now.getTime() - signInAt.getTime()) / 60_000))
      : 0;

    rows.push({
      userId: uid,
      name: u.name || u.email || "Member",
      email: u.email,
      role: u.role,
      organizationId: orgId,
      organizationName:
        org?.name ??
        (u.role === "superadmin" ? "UtilityQ Platform" : "Unassigned"),
      organizationSlug: org?.slug ?? "",
      consultantId,
      consultantName: consultant
        ? `${consultant.firstName} ${consultant.lastName}`.trim()
        : null,
      isWorking: Boolean(att),
      isOnline: Boolean(att) || Boolean(presence),
      signInAt: signInAt ? signInAt.toISOString() : null,
      elapsedMinutes,
      lastSeenAt: presence?.lastSeenAt.toISOString() ?? null,
    });
  }

  return rows.sort((a, b) => {
    if (a.isWorking !== b.isWorking) return a.isWorking ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}
