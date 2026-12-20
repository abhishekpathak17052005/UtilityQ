import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ObjectId } from "mongodb";
import { appRouter } from "./routers";
import {
  collection,
  requireMongoDb,
  type ClientDocument,
  type ConsultantDocument,
  type InvoiceDocument,
  type MongoNotification,
  type MongoOrganization,
  type MongoUser,
  type ProjectDocument,
  type TimeEntryDocument,
  type UserPresenceDocument,
} from "./mongo";
import type { User } from "./types";

function makeCaller(user: User | null) {
  return appRouter.createCaller({
    req: {
      headers: {},
      ip: "127.0.0.1",
      socket: { remoteAddress: "127.0.0.1" },
    } as never,
    res: {
      cookie: () => undefined,
      clearCookie: () => undefined,
    } as never,
    user,
  });
}

describe("QA Audit Regression Fixes", () => {
  let db: Awaited<ReturnType<typeof requireMongoDb>>;
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const orgAOid = new ObjectId();
  const orgBOid = new ObjectId();

  let adminA: User;
  let managerA: User;
  let financeA: User;
  let adminB: User;
  let clientA: { id: string };
  let projectUsdA: { id: string };
  let consultantUsdA: { id: string };
  let consultantInrA: { id: string };

  beforeAll(async () => {
    db = await requireMongoDb();
    const now = new Date();

    const makeUserDoc = (
      role: User["role"],
      organizationId: ObjectId,
      name: string,
      emailPrefix: string
    ): MongoUser => {
      const userId = new ObjectId();
      return {
        _id: userId,
        openId: `${emailPrefix}-${stamp}`,
        employeeId: `UQ-${userId.toHexString().slice(-12).toUpperCase()}`,
        name,
        email: `${emailPrefix}-${stamp}@audit-test.example`,
        loginMethod: "password",
        role,
        status: "active",
        organizationId,
        membershipStatus: "active",
        consultantId: null,
        createdAt: now,
        updatedAt: now,
        lastSignedIn: now,
      };
    };

    const uAdminA = makeUserDoc("admin", orgAOid, "Admin A", "admin-a");
    const uManagerA = makeUserDoc("manager", orgAOid, "Manager A", "manager-a");
    const uFinanceA = makeUserDoc("finance", orgAOid, "Finance A", "finance-a");
    const uAdminB = makeUserDoc("admin", orgBOid, "Admin B", "admin-b");

    await collection<MongoOrganization>(db, "organizations").insertMany([
      {
        _id: orgAOid,
        name: `Audit Org A ${stamp}`,
        slug: `audit-org-a-${stamp}`,
        createdBy: uAdminA._id,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: orgBOid,
        name: `Audit Org B ${stamp}`,
        slug: `audit-org-b-${stamp}`,
        createdBy: uAdminB._id,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    await collection<MongoUser>(db, "users").insertMany([
      uAdminA,
      uManagerA,
      uFinanceA,
      uAdminB,
    ]);

    const toActor = (doc: MongoUser): User => ({
      id: doc._id.toHexString(),
      openId: doc.openId,
      name: doc.name,
      email: doc.email,
      loginMethod: doc.loginMethod,
      role: doc.role,
      status: "active",
      organizationId: doc.organizationId?.toHexString() ?? null,
      membershipStatus: "active",
      consultantId: null,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
      lastSignedIn: doc.lastSignedIn,
    });

    adminA = toActor(uAdminA);
    managerA = toActor(uManagerA);
    financeA = toActor(uFinanceA);
    adminB = toActor(uAdminB);

    const managerACaller = makeCaller(managerA);
    const adminACaller = makeCaller(adminA);
    clientA = await managerACaller.clients.create({
      clientCode: `CL-A-${stamp}`,
      name: "Audit Cloud Corp",
      status: "Active",
      defaultCurrency: "USD",
    });
    projectUsdA = await managerACaller.projects.create({
      clientId: clientA.id,
      name: "Audit USD Modernization",
      status: "Active",
      billingCurrency: "USD",
      startDate: "2026-12-01",
      endDate: "2026-12-31",
    });
    consultantUsdA = await adminACaller.consultants.create({
      employeeCode: `AUD-USD-${stamp}`,
      firstName: "Noah",
      lastName: "Brooks",
      email: `noah-${stamp}@audit-test.example`,
      role: "Architect",
      department: "Cloud",
      employmentStatus: "Active",
      weeklyCapacityHours: 40,
      billingRate: 200,
      currency: "USD",
      startDate: "2026-01-01",
    });
    consultantInrA = await adminACaller.consultants.create({
      employeeCode: `AUD-INR-${stamp}`,
      firstName: "Lucas",
      lastName: "Wright",
      email: `lucas-${stamp}@audit-test.example`,
      role: "Engineer",
      department: "Cloud",
      employmentStatus: "Active",
      weeklyCapacityHours: 40,
      billingRate: 5000,
      currency: "INR",
      startDate: "2026-01-01",
    });
  });

  afterAll(async () => {
    if (!db) return;
    const orgIds = [orgAOid, orgBOid];
    await Promise.all([
      collection<MongoOrganization>(db, "organizations").deleteMany({
        _id: { $in: orgIds },
      }),
      collection<MongoUser>(db, "users").deleteMany({
        organizationId: { $in: orgIds },
      }),
      collection<ClientDocument>(db, "clients").deleteMany({
        organizationId: { $in: orgIds },
      }),
      collection<ProjectDocument>(db, "projects").deleteMany({
        organizationId: { $in: orgIds },
      }),
      collection<ConsultantDocument>(db, "consultants").deleteMany({
        organizationId: { $in: orgIds },
      }),
      collection<TimeEntryDocument>(db, "timeEntries").deleteMany({
        organizationId: { $in: orgIds },
      }),
      collection<InvoiceDocument>(db, "invoices").deleteMany({
        organizationId: { $in: orgIds },
      }),
      collection<MongoNotification>(db, "notifications").deleteMany({
        organizationId: { $in: orgIds },
      }),
      collection<UserPresenceDocument>(db, "userPresence").deleteMany({
        organizationId: { $in: orgIds },
      }),
      db
        .collection("attendance")
        .deleteMany({ organizationId: { $in: orgIds } }),
      db.collection("expenses").deleteMany({ organizationId: { $in: orgIds } }),
      db
        .collection("newsletterSubscriptions")
        .deleteMany({ email: `sub-${stamp}@audit-test.example` }),
    ]);
  });

  it("BUG-007: rejects cross-currency billable time entries (INR consultant on USD project)", async () => {
    const managerACaller = makeCaller(managerA);
    await expect(
      managerACaller.timeEntries.create({
        consultantId: consultantInrA.id,
        clientId: clientA.id,
        projectId: projectUsdA.id,
        workDate: "2026-12-10",
        description: "Cross-currency test",
        hours: 8,
        billingClassification: "Billable",
        billingRate: 5000,
        currency: "USD",
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("BUG-016: blocks cross-organization client, project, consultant, and expense references", async () => {
    const adminBCaller = makeCaller({ ...adminB, role: "manager" });
    await expect(
      adminBCaller.projects.create({
        clientId: clientA.id,
        name: "Cross-tenant Project",
        status: "Active",
        billingCurrency: "USD",
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    await expect(
      adminBCaller.timeEntries.create({
        consultantId: consultantUsdA.id,
        clientId: clientA.id,
        projectId: projectUsdA.id,
        workDate: "2026-12-10",
        description: "Cross-tenant time entry",
        hours: 4,
        billingClassification: "Billable",
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    await expect(
      adminBCaller.expenses.create({
        consultantId: consultantUsdA.id,
        clientId: clientA.id,
        projectId: projectUsdA.id,
        expenseDate: "2026-12-10",
        category: "Travel",
        description: "Cross-tenant expense",
        amount: 50,
        currency: "USD",
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const consultantBCaller = makeCaller({
      ...adminB,
      role: "consultant",
      consultantId: consultantUsdA.id,
    });
    await expect(
      consultantBCaller.expenses.create({
        consultantId: consultantUsdA.id,
        clientId: clientA.id,
        projectId: projectUsdA.id,
        expenseDate: "2026-12-10",
        category: "Travel",
        description: "Cross-tenant consultant expense",
        amount: 50,
        currency: "USD",
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("BUG-011 & BUG-012: prevents duplicate invoicing of approved entries and segregates invoice counts by currency", async () => {
    const managerACaller = makeCaller(managerA);
    const financeACaller = makeCaller(financeA);
    const adminACaller = makeCaller(adminA);

    const entry = await managerACaller.timeEntries.create({
      consultantId: consultantUsdA.id,
      clientId: clientA.id,
      projectId: projectUsdA.id,
      workDate: "2026-12-12",
      description: "Cloud architecture workshop",
      hours: 6,
      billingClassification: "Billable",
    });
    await managerACaller.timeEntries.submit({ id: entry.id });
    await financeACaller.timeEntries.approve({ id: entry.id });

    // BUG-013: verify Finance received notification while Manager did not
    const financeNotes = await financeACaller.notifications.list({ limit: 20 });
    const managerNotes = await managerACaller.notifications.list({ limit: 20 });
    expect(
      financeNotes.some(
        n => n.type === "TIMESHEET_SUBMITTED" && n.relatedRequestId === entry.id
      )
    ).toBe(true);
    expect(
      managerNotes.some(
        n => n.type === "TIMESHEET_SUBMITTED" && n.relatedRequestId === entry.id
      )
    ).toBe(false);

    // Generate invoice once -> succeeds
    const inv1 = await financeACaller.invoices.generateFromTime({
      clientId: clientA.id,
      projectId: projectUsdA.id,
      from: "2026-12-01",
      to: "2026-12-31",
      issueDate: "2026-12-18",
      dueDate: "2027-01-17",
    });
    expect(inv1.total).toBe(1200);

    // Second attempt for identical range -> blocked (prevents double billing)
    await expect(
      financeACaller.invoices.generateFromTime({
        clientId: clientA.id,
        projectId: projectUsdA.id,
        from: "2026-12-01",
        to: "2026-12-31",
        issueDate: "2026-12-18",
        dueDate: "2027-01-17",
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    await expect(
      financeACaller.invoices.updateStatus({
        id: inv1.id,
        status: "Paid",
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    await financeACaller.invoices.recordPayment({
      invoiceId: inv1.id,
      amount: inv1.total,
      currency: inv1.currency,
      paymentDate: "2026-12-19",
      method: "bank_transfer",
      reference: `REF-${inv1.invoiceNumber}`,
    });

    await expect(adminACaller.invoices.metrics()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    const metrics = await financeACaller.invoices.metrics();
    expect(metrics.currencies.USD.counts.paid).toBe(1);
    expect(metrics.currencies.EUR.counts.paid).toBe(0);
  });

  it("BUG-001 & BUG-002: rejects inverted project dates and non-http(s) expense receipt URLs", async () => {
    const adminACaller = makeCaller(adminA);

    await expect(
      adminACaller.projects.create({
        clientId: clientA.id,
        name: "Inverted Date Project",
        status: "Active",
        billingCurrency: "USD",
        startDate: "2026-12-18",
        endDate: "2026-12-01",
      })
    ).rejects.toThrow();

    await expect(
      adminACaller.expenses.create({
        consultantId: consultantUsdA.id,
        clientId: clientA.id,
        projectId: projectUsdA.id,
        expenseDate: "2026-12-12",
        category: "Software",
        description: "XSS receipt check",
        amount: 25,
        currency: "USD",
        receiptUrl: "javascript:alert(1)",
      })
    ).rejects.toThrow();
  });

  it("BUG-004, BUG-015 & BUG-017: clears presence on logout, makes attendance signIn/signOut idempotent, and persists newsletter subscriptions", async () => {
    const managerACaller = makeCaller(managerA);

    await managerACaller.presence.heartbeat();
    const beforeLogout = await collection<UserPresenceDocument>(
      db,
      "userPresence"
    ).findOne({ userId: new ObjectId(managerA.id) });
    expect(beforeLogout).not.toBeNull();

    await managerACaller.auth.logout();
    const afterLogout = await collection<UserPresenceDocument>(
      db,
      "userPresence"
    ).findOne({ userId: new ObjectId(managerA.id) });
    expect(afterLogout).toBeNull();

    const s1 = await managerACaller.attendance.signIn();
    const s2 = await managerACaller.attendance.signIn();
    expect(s1.isSignedIn).toBe(true);
    expect(s2.isSignedIn).toBe(true);

    const o1 = await managerACaller.attendance.signOut();
    const o2 = await managerACaller.attendance.signOut();
    expect(o1.isSignedIn).toBe(false);
    expect(o2.isSignedIn).toBe(false);

    const subCaller = makeCaller(null);
    const subRes = await subCaller.system.subscribeUpdates({
      email: `SUB-${stamp}@audit-test.example`,
    });
    expect(subRes.subscribed).toBe(true);
    expect(subRes.email).toBe(`sub-${stamp}@audit-test.example`);
  });
});
