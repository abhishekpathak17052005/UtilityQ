import "dotenv/config";
import { createHmac } from "node:crypto";
import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { ObjectId } from "mongodb";
import { appRouter } from "./routers";
import {
  requireMongoDb,
  collection,
  type MongoOrganization,
  type MongoUser,
  type MongoJoinRequest,
  type MongoNotification,
  type TimeEntryDocument,
} from "./mongo";
import * as erp from "./erpDb";
import type { User } from "./types";

function makeCaller(user: User | null) {
  return appRouter.createCaller({
    req: {} as never,
    res: { cookie: () => { }, clearCookie: () => { } } as never,
    user,
  });
}

describe("NEXCORE Multi-Tenant Organization Onboarding & RBAC Suite", () => {
  const runId = Date.now();
  let orgA: { id: string; name: string; slug: string };
  let orgB: { id: string; name: string; slug: string };
  let adminA: User;
  let adminB: User;
  let employeeUser: User;

  const originalKeyId = process.env.RAZORPAY_KEY_ID;
  const originalKeySecret = process.env.RAZORPAY_KEY_SECRET;
  const originalFetch = globalThis.fetch;

  async function registerPaidOrg(params: {
    organizationName: string;
    organizationSlug: string;
    description?: string;
    adminName: string;
    adminEmail: string;
    password: string;
  }) {
    const testKeyId = "rzp_test_multitenant";
    const testSecret = "rzp_test_multitenant_secret_123";
    process.env.RAZORPAY_KEY_ID = testKeyId;
    process.env.RAZORPAY_KEY_SECRET = testSecret;
    const mockOrderId = `order_mt_${params.organizationSlug}`.slice(0, 32);
    const mockPaymentId = `pay_mt_${params.organizationSlug}`.slice(0, 32);

    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          id: mockOrderId,
          entity: "order",
          amount: 4529784,
          amount_paid: 0,
          amount_due: 4529784,
          currency: "INR",
          receipt: "rcpt_mt",
          status: "created",
          created_at: Math.floor(Date.now() / 1000),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )) as unknown as typeof fetch;

    const order = await makeCaller(null).billing.prepareRegistrationOrder({
      mode: "newUser",
      planId: "growth",
      billingCycle: "annual",
      organizationName: params.organizationName,
      organizationSlug: params.organizationSlug,
      description: params.description,
      adminName: params.adminName,
      adminEmail: params.adminEmail,
      password: params.password,
    });
    const sig = createHmac("sha256", testSecret)
      .update(`${order.orderId}|${mockPaymentId}`)
      .digest("hex");
    return makeCaller(null).billing.completeRegistrationPayment({
      checkoutToken: order.checkoutToken,
      razorpayOrderId: order.orderId,
      razorpayPaymentId: mockPaymentId,
      razorpaySignature: sig,
    });
  }

  beforeAll(async () => {
    await requireMongoDb();
  });

  afterAll(async () => {
    process.env.RAZORPAY_KEY_ID = originalKeyId;
    process.env.RAZORPAY_KEY_SECRET = originalKeySecret;
    globalThis.fetch = originalFetch;
    const db = await requireMongoDb();
    const orgIds = [orgA?.id, orgB?.id]
      .filter((id): id is string => Boolean(id))
      .map(id => new ObjectId(id));
    if (orgIds.length > 0) {
      await db
        .collection("subscriptionPayments")
        .deleteMany({ organizationId: { $in: orgIds } });
    }
  });

  describe("Organization Registration & Creator Role Assignment", () => {
    it("creates an organization upon verified Razorpay payment and assigns creator as active Admin", async () => {
      const slugA = `acme-consulting-${runId}`;
      const res = await registerPaidOrg({
        organizationName: "Acme Consulting Services",
        organizationSlug: slugA,
        description: "Premier enterprise technology advisory",
        adminName: "Alice Admin",
        adminEmail: `alice.${runId}@acme-${runId}.test`,
        password: "Password123!",
      });

      expect(res.organization).toBeDefined();
      expect(res.organization.name).toBe("Acme Consulting Services");
      expect(res.organization.slug).toBe(slugA);
      expect(res.user.role).toBe("admin");
      expect(res.user.membershipStatus).toBe("active");
      expect(res.user.organizationId).toBe(res.organization.id);

      orgA = res.organization;
      adminA = res.user;
    });

    it("prevents conflicting or duplicate organization slugs", async () => {
      await expect(
        makeCaller(null).auth.validateOrganizationDraft({
          organizationName: "Another Acme",
          organizationSlug: orgA.slug,
          adminName: "Imposter",
          adminEmail: `imposter.${runId}@test.com`,
          password: "Password123!",
        })
      ).rejects.toThrow(/already taken/i);
    });

    it("creates a second distinct paid organization for cross-tenant isolation testing", async () => {
      const slugB = `apex-solutions-${runId}`;
      const res = await registerPaidOrg({
        organizationName: "Apex Solutions Global",
        organizationSlug: slugB,
        description: "Global operations and strategy",
        adminName: "Bob Admin",
        adminEmail: `bob.${runId}@apex-${runId}.test`,
        password: "Password123!",
      });

      orgB = res.organization;
      adminB = res.user;
    });
  });

  describe("Organization Discovery & Employee Signup", () => {
    it("safe discovery search returns ONLY public identifier metadata without exposing private records or financials", async () => {
      const searchResults = await makeCaller(null).organizations.search({
        query: `acme-consulting-${runId}`,
      });
      expect(searchResults.length).toBeGreaterThanOrEqual(1);
      const match = searchResults.find(o => o.slug === orgA.slug);
      expect(match).toBeDefined();
      expect(match?.name).toBe("Acme Consulting Services");
      expect(match?.slug).toBe(orgA.slug);
      // Safe discovery guarantees: no member counts, no revenues, no admin emails leaked
      expect((match as any).financialMetrics).toBeUndefined();
      expect((match as any).adminEmail).toBeUndefined();
    });

    it("allows employee signup with pending join request to Organization A", async () => {
      const { user } = await makeCaller(null).auth.signup({
        name: "Edward Employee",
        email: `edward.${runId}@example.com`,
        password: "Password123!",
        organizationId: orgA.id,
        requestedRole: "consultant",
      });

      expect(user.role).toBe("user"); // Stays unprivileged until approved
      expect(user.membershipStatus).toBe("pending");
      expect(user.organizationId).toBe(orgA.id);

      employeeUser = {
        id: user.id,
        openId: user.openId,
        name: user.name,
        email: user.email,
        loginMethod: "password",
        role: "user",
        status: "active",
        membershipStatus: "pending",
        organizationId: orgA.id,
        consultantId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        lastSignedIn: new Date(),
      };
    });

    it("strictly blocks pending employee from accessing organization business data", async () => {
      const pendingCaller = makeCaller(employeeUser);
      // Protected data calls must fail
      await expect(pendingCaller.consultants.list()).rejects.toThrow(
        /pending administrator approval/i
      );
      await expect(pendingCaller.clients.list()).rejects.toThrow(
        /pending administrator approval/i
      );
      await expect(pendingCaller.projects.list()).rejects.toThrow(
        /pending administrator approval/i
      );
      await expect(
        pendingCaller.timeEntries.list({ page: 1, pageSize: 10 })
      ).rejects.toThrow(/pending administrator approval/i);
      await expect(pendingCaller.timeEntries.metrics({})).rejects.toThrow(
        /pending administrator approval/i
      );
    });

    it("prevents submitting duplicate active pending join request for same organization", async () => {
      await expect(
        makeCaller(employeeUser).joinRequests.submit({
          organizationId: orgA.id,
        })
      ).rejects.toThrow(/already have an active pending join request/i);
    });
  });

  describe("Join Request Lifecycle & Persistent In-App Notifications", () => {
    let pendingRequestId: string;

    it("persists in-app notification to Organization A admin upon request submission", async () => {
      const adminCaller = makeCaller(adminA);
      const notifications = await adminCaller.notifications.list({ limit: 10 });
      expect(notifications.length).toBeGreaterThan(0);
      const joinNotification = notifications.find(
        n => n.type === "JOIN_REQUEST_SUBMITTED"
      );
      expect(joinNotification).toBeDefined();
      expect(joinNotification?.title).toBe("New Organization Join Request");
      expect(joinNotification?.message).toContain("Edward Employee");

      const unread = await adminCaller.notifications.unreadCount();
      expect(unread.count).toBeGreaterThanOrEqual(1);

      // Verify admin can mark notification as read
      const markRes = await adminCaller.notifications.markAsRead({
        id: joinNotification!.id,
      });
      expect(markRes.success).toBe(true);
    });

    it("organization admin can view pending join requests for their organization", async () => {
      const requests = await makeCaller(adminA).joinRequests.list({
        status: "PENDING",
      });
      expect(requests.length).toBeGreaterThanOrEqual(1);
      const req = requests.find(r => r.userId === employeeUser.id);
      expect(req).toBeDefined();
      expect(req?.userName).toBe("Edward Employee");
      expect(req?.status).toBe("PENDING");
      pendingRequestId = req!.id;
    });

    it("cross-tenant denial: Admin of Organization B CANNOT view or approve Organization A requests", async () => {
      const adminBCaller = makeCaller(adminB);
      // Admin B trying to approve Org A's join request
      await expect(
        adminBCaller.joinRequests.approve({
          requestId: pendingRequestId,
          assignedRole: "consultant",
        })
      ).rejects.toThrow(/does not belong to your organization/i);
    });

    it("authorized Admin A approves request and assigns consultant role", async () => {
      const approved = await makeCaller(adminA).joinRequests.approve({
        requestId: pendingRequestId,
        assignedRole: "consultant",
      });

      expect(approved.status).toBe("APPROVED");
      expect(approved.reviewedBy).toBe(adminA.id);
      expect(approved.reviewedAt).toBeDefined();

      // Verify employee received persistent approval notification
      const employeeCaller = makeCaller({
        ...employeeUser,
        membershipStatus: "active",
        role: "consultant",
      });
      const empNotifications = await employeeCaller.notifications.list({
        limit: 5,
      });
      const approvalNotice = empNotifications.find(
        n => n.type === "JOIN_REQUEST_APPROVED"
      );
      expect(approvalNotice).toBeDefined();
      expect(approvalNotice?.message).toContain(
        "approved with role: consultant"
      );
    });

    it("concurrent or duplicate approval attempt on already-resolved request fails gracefully", async () => {
      await expect(
        makeCaller(adminA).joinRequests.approve({
          requestId: pendingRequestId,
          assignedRole: "consultant",
        })
      ).rejects.toThrow(/current status is APPROVED/i);
    });
  });

  describe("Join Request Rejection Workflow", () => {
    let rejectedEmployee: User;
    let rejectionRequestId: string;

    it("handles employee signup and admin rejection with explicit reason", async () => {
      const { user } = await makeCaller(null).auth.signup({
        name: "Rachel Reject",
        email: `rachel.${runId}@example.com`,
        password: "Password123!",
        organizationId: orgA.id,
        requestedRole: "finance",
      });

      rejectedEmployee = {
        id: user.id,
        openId: user.openId,
        name: user.name,
        email: user.email,
        loginMethod: "password",
        role: "user",
        status: "active",
        membershipStatus: "pending",
        organizationId: orgA.id,
        consultantId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        lastSignedIn: new Date(),
      };

      const req = await makeCaller(rejectedEmployee).joinRequests.myRequest();
      expect(req).toBeDefined();
      rejectionRequestId = req!.id;

      // Admin A rejects request with a reason
      const rejected = await makeCaller(adminA).joinRequests.reject({
        requestId: rejectionRequestId,
        reason: "Role requirements not met for senior finance position.",
      });

      expect(rejected.status).toBe("REJECTED");
      expect(rejected.rejectionReason).toBe(
        "Role requirements not met for senior finance position."
      );

      // Check rejection notification delivered to employee
      const empNotifs = await makeCaller(rejectedEmployee).notifications.list({
        limit: 5,
      });
      const rejNotice = empNotifs.find(n => n.type === "JOIN_REQUEST_REJECTED");
      expect(rejNotice).toBeDefined();
      expect(rejNotice?.message).toContain("Role requirements not met");

      // Verify rejected employee remains blocked
      await expect(
        makeCaller({
          ...rejectedEmployee,
          membershipStatus: "rejected",
        }).consultants.list()
      ).rejects.toThrow(/rejected/i);
    });
  });

  describe("Organization Data Isolation & Scoping", () => {
    let clientA: any;
    let clientB: any;

    it("creates isolated clients and consultants for Organization A and Organization B", async () => {
      clientA = await makeCaller({ ...adminA, role: "manager" }).clients.create({
        clientCode: `CL-A-${runId}`,
        name: "Acme Client Alpha",
        status: "Active",
        defaultCurrency: "USD",
      });

      clientB = await makeCaller({ ...adminB, role: "manager" }).clients.create({
        clientCode: `CL-B-${runId}`,
        name: "Apex Client Beta",
        status: "Active",
        defaultCurrency: "EUR",
      });

      expect(clientA.id).toBeDefined();
      expect(clientB.id).toBeDefined();
    });

    it("Organization A admin CANNOT view Organization B clients", async () => {
      const listA = await makeCaller(adminA).clients.list();
      const hasClientB = listA.some(c => c.id === clientB.id);
      expect(hasClientB).toBe(false);

      const hasClientA = listA.some(c => c.id === clientA.id);
      expect(hasClientA).toBe(true);
    });

    it("Organization A admin direct record access to Organization B client is denied", async () => {
      await expect(
        makeCaller(adminA).clients.get({ id: clientB.id })
      ).rejects.toThrow(
        /Cross-organization data access is strictly prohibited/i
      );
    });

    it("allows multiple consultants and keeps directory uniqueness within each organization", async () => {
      const directoryA = makeCaller(adminA).consultants;
      const directoryB = makeCaller(adminB).consultants;
      const input = {
        employeeCode: "CONS-001",
        firstName: "First",
        lastName: "Consultant",
        email: `consultant-${runId}@example.test`,
        role: "Consultant",
        department: "Delivery",
        employmentStatus: "Active" as const,
        weeklyCapacityHours: 40,
        billingRate: 100,
        currency: "USD" as const,
        startDate: "2026-01-01",
      };

      const otherOrg = await directoryB.create(input);
      const first = await directoryA.create(input);
      const second = await directoryA.create({
        ...input,
        employeeCode: "CONS-002",
        email: `second-${runId}@example.test`,
      });
      await expect(
        directoryA.create({ ...input, email: `new-${runId}@example.test` })
      ).rejects.toThrow(/employee code/i);
      await expect(
        directoryA.update({
          id: second.id,
          data: { ...input, employeeCode: second.employeeCode },
        })
      ).rejects.toThrow(/work email/i);
      expect((await directoryA.list()).map(row => row.id)).toEqual(
        expect.arrayContaining([first.id, second.id])
      );
      expect((await directoryA.list()).map(row => row.id)).not.toContain(
        otherOrg.id
      );
      await expect(
        makeCaller(adminA).users.create({
          name: "Another User",
          email: `other-${runId}@example.test`,
          password: "Password123!",
          role: "consultant",
          consultantId: otherOrg.id,
        })
      ).rejects.toThrow(/this organization/i);
    });

    it("returns an admin-only overview with projects and counts scoped to the organization", async () => {
      const callerA = makeCaller({ ...adminA, role: "manager" });
      const project = await callerA.projects.create({
        clientId: clientA.id,
        name: "Delivery",
        status: "Active",
        billingCurrency: "USD",
      });
      await makeCaller({ ...adminB, role: "manager" }).projects.create({
        clientId: clientB.id,
        name: "Other Organization",
        status: "On hold",
        billingCurrency: "EUR",
      });

      const overview = await makeCaller(adminA).organizations.adminOverview();
      expect(overview).toMatchObject({
        organization: { id: orgA.id },
        activeProjects: 1,
        projectsOnHold: 0,
        activeConsultants: 2,
        projects: [{ id: project.id, clientName: clientA.name }],
      });
      await expect(
        makeCaller({ ...adminA, role: "manager" }).organizations.adminOverview()
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        makeCaller({
          ...adminA,
          role: "superadmin",
          organizationId: null,
        }).organizations.adminOverview()
      ).rejects.toThrow(/select an organization/i);
    });

    it("groups time metrics without including other tenants or exposing unauthorized revenue", async () => {
      const db = await requireMongoDb();
      const entries = collection<TimeEntryDocument>(db, "timeEntries");
      const consultantA = new ObjectId();
      const consultantB = new ObjectId();
      const consultantC = new ObjectId();
      const projectA = new ObjectId();
      const makeEntry = (
        fields: Partial<TimeEntryDocument>
      ): TimeEntryDocument => ({
        _id: new ObjectId(),
        organizationId: new ObjectId(orgA.id),
        consultantId: consultantA,
        clientId: new ObjectId(clientA.id),
        projectId: projectA,
        workDate: "2026-06-15",
        description: "Grouped analytics test",
        hours: 2,
        status: "Approved",
        billingClassification: "Billable",
        currency: "USD",
        billingRateSnapshot: 100,
        createdBy: new ObjectId(adminA.id),
        createdAt: new Date(),
        updatedAt: new Date(),
        submittedAt: null,
        reviewedAt: null,
        reviewedBy: null,
        rejectionReason: null,
        ...fields,
      });
      const fixtures = [
        makeEntry({}),
        makeEntry({ hours: 3, status: "Submitted", currency: "EUR" }),
        makeEntry({ hours: 4, status: "Draft" }),
        makeEntry({
          hours: 5,
          billingClassification: "Non-billable",
          currency: null,
        }),
        makeEntry({
          consultantId: consultantB,
          projectId: new ObjectId(),
          hours: 7,
        }),
        makeEntry({
          organizationId: new ObjectId(orgB.id),
          consultantId: consultantC,
          hours: 10,
        }),
      ];
      await entries.insertMany(fixtures);
      try {
        const range = { from: "2026-06-01", to: "2026-06-30" };
        const grouped = await makeCaller({ ...adminA, role: "finance" }).timeEntries.groupedMetrics({
          ...range,
          groupBy: "projectId",
        });
        expect(grouped.byId[projectA.toHexString()]).toMatchObject({
          loggedHours: 14,
          submittedHours: 3,
          approvedBillableHours: 2,
          approvedNonBillableHours: 5,
          estimatedRevenueByCurrency: { USD: 200, EUR: 300 },
          approvedEstimatedRevenueByCurrency: { USD: 200 },
        });
        expect(grouped.total.loggedHours).toBe(21);
        const own = await makeCaller({
          ...adminA,
          role: "consultant",
          consultantId: consultantA.toHexString(),
        }).timeEntries.groupedMetrics({ ...range, groupBy: "consultantId" });
        expect(Object.keys(own.byId)).toEqual([consultantA.toHexString()]);
        expect(own.total.loggedHours).toBe(14);
        expect(own.total.estimatedRevenueByCurrency).toEqual({});
        expect(
          own.byId[consultantA.toHexString()].approvedEstimatedRevenueByCurrency
        ).toEqual({});
      } finally {
        await entries.deleteMany({
          _id: { $in: fixtures.map(entry => entry._id) },
        });
      }
    });
  });
});
