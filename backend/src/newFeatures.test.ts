import "dotenv/config";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { ObjectId } from "mongodb";
import { appRouter } from "./routers";
import { requireMongoDb, collection, type MongoOrganization, type MongoUser, type AttendanceDocument, type ClientDocument, type ProjectDocument, type ConsultantDocument } from "./mongo";
import type { User } from "./types";

const TEST_ORG_ID = new ObjectId().toHexString();

const createTestUser = (role: "admin" | "manager" | "finance" | "consultant", overrides?: Partial<User>): User => ({
  id: new ObjectId().toHexString(),
  openId: `test-${role}-${Date.now()}-${Math.random()}`,
  name: `Test ${role}`,
  email: `${role}-${Date.now()}@nexcore.test`,
  loginMethod: null,
  role,
  status: "active",
  organizationId: TEST_ORG_ID,
  membershipStatus: "active",
  consultantId: role === "consultant" ? new ObjectId().toHexString() : null,
  createdAt: new Date(),
  updatedAt: new Date(),
  lastSignedIn: new Date(),
  ...overrides,
});

describe("ERP Workflows: Weekly Grid, Budget Caps, Alerts, Invoicing, Expenses & Attendance", () => {
  let adminCaller: ReturnType<typeof appRouter.createCaller>;
  let consultantCaller: ReturnType<typeof appRouter.createCaller>;
  let supervisorCaller: ReturnType<typeof appRouter.createCaller>;
  let financeCaller: ReturnType<typeof appRouter.createCaller>;

  let testClient: any;
  let testProject: any;
  let testConsultantId: string;
  let adminUser: User;
  let consultantUser: User;
  let supervisorUser: User;
  let financeUser: User;

  beforeAll(async () => {
    const db = await requireMongoDb();
    const orgOid = new ObjectId(TEST_ORG_ID);

    testConsultantId = new ObjectId().toHexString();
    adminUser = createTestUser("admin");
    consultantUser = createTestUser("consultant", { consultantId: testConsultantId });
    supervisorUser = createTestUser("manager");
    financeUser = createTestUser("finance");

    await collection<MongoOrganization>(db, "organizations").insertOne({
      _id: orgOid,
      name: "Feature Test Practice Inc",
      slug: `feature-test-${Date.now()}`,
      createdBy: new ObjectId(adminUser.id),
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const dummyReqRes = { req: { headers: {}, socket: { remoteAddress: "127.0.0.1" } } as any, res: { cookie: () => { }, clearCookie: () => { } } as any };
    adminCaller = appRouter.createCaller({ ...dummyReqRes, user: adminUser });
    consultantCaller = appRouter.createCaller({ ...dummyReqRes, user: consultantUser });
    supervisorCaller = appRouter.createCaller({ ...dummyReqRes, user: supervisorUser });
    financeCaller = appRouter.createCaller({ ...dummyReqRes, user: financeUser });

    // Seed consultant document
    await collection<ConsultantDocument>(db, "consultants").insertOne({
      _id: new ObjectId(testConsultantId),
      organizationId: orgOid,
      employeeCode: `C-${Date.now().toString().slice(-4)}`,
      firstName: "Alex",
      lastName: "Morales",
      email: `alex-${Date.now()}@test.com`,
      role: "Solutions Architect",
      department: "Cloud Practice",
      employmentStatus: "Active",
      weeklyCapacityHours: 40,
      billingRate: 200,
      currency: "USD",
      startDate: "2026-01-01",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Create client & project with budget caps
    testClient = await financeCaller.clients.create({
      clientCode: `CL-${Date.now().toString().slice(-4)}`,
      name: "Apex Global Finance",
      defaultCurrency: "USD",
      status: "Active",
    });

    testProject = await financeCaller.projects.create({
      clientId: testClient.id,
      name: "Core Ledger Modernization",
      status: "Active",
      billingCurrency: "USD",
      budgetCapHours: 50,
      budgetCapAmount: 10000,
      startDate: "2026-01-01",
      endDate: "2026-12-31",
    });
  });

  it("Weekly Grid: blocks consultant-entered hours while managers can save and submit", async () => {
    const weeklyInput = {
      consultantId: testConsultantId,
      weekStartDate: "2026-11-23",
      weekEndDate: "2026-11-29",
      entries: [
        {
          clientId: testClient.id,
          projectId: testProject.id,
          workDate: "2026-11-23",
          hours: 8,
          description: "Architecture discovery session",
          billingClassification: "Billable" as const,
        },
        {
          clientId: testClient.id,
          projectId: testProject.id,
          workDate: "2026-11-24",
          hours: 6,
          description: "Database partitioning design",
          billingClassification: "Billable" as const,
        },
      ],
      submitAll: true,
    };

    await expect(consultantCaller.timeEntries.saveWeekly(weeklyInput)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const result = await supervisorCaller.timeEntries.saveWeekly(weeklyInput);
    expect(result.savedCount).toBe(2);
    expect(result.submittedCount).toBe(2);

    // Verify entries exist and are in Submitted state
    const list = await consultantCaller.timeEntries.list({ projectId: testProject.id, page: 1, pageSize: 10 });
    expect(list.total).toBe(2);
    expect(list.items[0]?.status).toBe("Submitted");
  });

  it("Project Budget Caps: computes live burn percentages and status alerts", async () => {
    // Approve the 14 hours of work using an administrator distinct from the creator.
    const list = await supervisorCaller.timeEntries.list({ projectId: testProject.id, status: "Submitted", page: 1, pageSize: 10 });
    for (const item of list.items) {
      await financeCaller.timeEntries.approve({ id: item.id });
    }

    const summaries = await adminCaller.projects.budgetSummaries();
    const projectSummary = summaries.find((s) => s.projectId === testProject.id);

    expect(projectSummary).toBeDefined();
    expect(projectSummary?.approvedBillableHours).toBe(14);
    expect(projectSummary?.budgetCapHours).toBe(50);
    // 14 / 50 = 28% burn rate
    expect(projectSummary?.hoursBurnPercent).toBe(28);
    expect(projectSummary?.status).toBe("NORMAL");
  });

  it("Alert Center: consolidates operational governance alerts", async () => {
    const alerts = await adminCaller.alerts.operational();
    expect(Array.isArray(alerts)).toBe(true);
    // Alerts schema check
    for (const alert of alerts) {
      expect(alert).toHaveProperty("id");
      expect(alert).toHaveProperty("category");
      expect(alert).toHaveProperty("title");
      expect(alert).toHaveProperty("message");
      expect(alert).toHaveProperty("severity");
    }
  });

  it("Invoicing: generates client invoice from approved timesheets and computes ledger metrics", async () => {
    const generated = await financeCaller.invoices.generateFromTime({
      clientId: testClient.id,
      projectId: testProject.id,
      from: "2026-11-01",
      to: "2026-11-30",
      issueDate: "2026-11-25",
      dueDate: "2026-12-25",
    });

    expect(generated.invoiceNumber).toMatch(/^INV-/);
    expect(generated.clientId).toBe(testClient.id);
    expect(generated.items.length).toBeGreaterThanOrEqual(1);
    expect(generated.total).toBeGreaterThan(0);

    await expect(adminCaller.invoices.metrics()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const metrics = await financeCaller.invoices.metrics();
    expect(metrics).toHaveProperty("currencies");
    expect(metrics).toHaveProperty("counts");
  });

  it("Expenses: records project disbursement, blocks self and admin approval, and supports finance review", async () => {
    const expense = await consultantCaller.expenses.create({
      clientId: testClient.id,
      projectId: testProject.id,
      expenseDate: "2026-11-24",
      category: "Travel",
      description: "Flight to client site for design kickoff",
      amount: 450.75,
      currency: "USD",
      isBillable: true,
      isReimbursable: true,
    });

    expect(expense.status).toBe("Draft");
    expect(expense.amount).toBe(450.75);

    // Submit expense
    const submitted = await consultantCaller.expenses.submit({ id: expense.id });
    expect(submitted.status).toBe("Submitted");

    // Consultant and Admin cannot approve consultant expenses -> MUST FAIL!
    await expect(consultantCaller.expenses.approve({ id: expense.id })).rejects.toThrow();
    await expect(adminCaller.expenses.approve({ id: expense.id })).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Finance approves expense -> SUCCEEDS!
    const approved = await financeCaller.expenses.approve({ id: expense.id });
    expect(approved.status).toBe("Approved");
    expect(approved.reviewedBy).toBe(financeUser.id);

    // Metrics check
    const expMetrics = await financeCaller.expenses.metrics();
    expect(expMetrics.currencies.USD.approvedTotal).toBeGreaterThanOrEqual(450.75);
    expect(expMetrics.currencies.USD.reimbursableTotal).toBeGreaterThanOrEqual(450.75);
  });

  // Consultant Work Options & Financial Redaction
  it("Consultant Portal Scoping: provides active project options without budget caps", async () => {
    const options = await consultantCaller.timeEntries.workOptions();
    const matchedClient = options.clients.find((c) => c.id === testClient.id);
    const matchedProject = options.projects.find((p) => p.id === testProject.id);

    expect(matchedClient).toBeDefined();
    expect(matchedProject).toBeDefined();
    expect(matchedProject?.budgetCapHours).toBeNull();
    expect(matchedProject?.budgetCapAmount).toBeNull();

    // Financial client/project lists remain forbidden
    await expect(consultantCaller.clients.list()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(consultantCaller.projects.list()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("Attendance: surfaces open sessions across UTC day rollover and live online presence for admins", async () => {
    const db = await requireMongoDb();
    const orgOid = new ObjectId(TEST_ORG_ID);
    const now = new Date();
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const adminOid = new ObjectId(adminUser.id);
    const consultantOid = new ObjectId(consultantUser.id);

    try {
      await collection<MongoUser>(db, "users").insertMany([
        {
          _id: adminOid,
          openId: adminUser.openId,
          employeeId: `TEST-ADM-${now.getTime()}`,
          name: adminUser.name,
          email: adminUser.email,
          role: "admin",
          status: "active",
          organizationId: orgOid,
          membershipStatus: "active",
          loginMethod: "password",
          consultantId: null,
          createdAt: now,
          updatedAt: now,
          lastSignedIn: now,
        },
        {
          _id: consultantOid,
          openId: consultantUser.openId,
          employeeId: `TEST-CON-${now.getTime()}`,
          name: consultantUser.name,
          email: consultantUser.email,
          role: "consultant",
          status: "active",
          organizationId: orgOid,
          membershipStatus: "active",
          loginMethod: "password",
          consultantId: new ObjectId(testConsultantId),
          createdAt: now,
          updatedAt: now,
          lastSignedIn: now,
        },
      ]);

      const sessionStart = new Date(now.getTime() - 2 * 60 * 60 * 1000);
      await collection<AttendanceDocument>(db, "attendance").insertOne({
        _id: new ObjectId(),
        organizationId: null,
        userId: consultantOid,
        consultantId: new ObjectId(testConsultantId),
        workDate: yesterday,
        signInAt: sessionStart,
        signOutAt: null,
        durationMinutes: 0,
        createdAt: sessionStart,
        updatedAt: sessionStart,
      });

      // Touch consultant presence via authenticated heartbeat endpoint
      await consultantCaller.presence.heartbeat();

      const statuses = await adminCaller.attendance.organizationStatus();
      const consultantRow = statuses.find((row) => row.userId === consultantUser.id);
      expect(consultantRow).toBeDefined();
      expect(consultantRow?.isSignedIn).toBe(true);
      expect(consultantRow?.isOnline).toBe(true);
      expect(consultantRow?.consultantId).toBe(testConsultantId);
      expect(consultantRow?.todayMinutes).toBeGreaterThanOrEqual(119);

      const financeSummary = await financeCaller.attendance.organizationBillableSummary({ from: yesterday, to: yesterday });
      expect(financeSummary).toContainEqual(expect.objectContaining({
        consultantId: testConsultantId,
        totalBillableMinutes: expect.any(Number),
      }));
      await expect(supervisorCaller.attendance.organizationBillableSummary({ from: yesterday, to: yesterday })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(consultantCaller.attendance.organizationStatus()).rejects.toMatchObject({ code: "FORBIDDEN" });
    } finally {
      await Promise.all([
        collection<MongoUser>(db, "users").deleteMany({ _id: { $in: [adminOid, consultantOid] } }),
        collection<AttendanceDocument>(db, "attendance").deleteMany({ userId: { $in: [adminOid, consultantOid] } }),
        db.collection("userPresence").deleteMany({ userId: { $in: [adminOid, consultantOid] } }),
      ]);
    }
  });
});
