import "dotenv/config";
import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ObjectId } from "mongodb";
import { calculatePlanQuote } from "./billingCatalog";
import {
  collection,
  requireMongoDb,
  type ConsultantDocument,
  type MongoNotification,
  type MongoOrganization,
  type MongoUser,
} from "./mongo";
import { verifyRazorpayPaymentSignature } from "./razorpay";
import { appRouter } from "./routers";
import type { User } from "./types";

function makeCaller(user: User | null) {
  const clearedCookies: string[] = [];
  const setCookies: string[] = [];
  const caller = appRouter.createCaller({
    req: {
      headers: {},
      ip: "127.0.0.1",
      socket: { remoteAddress: "127.0.0.1" },
    } as never,
    res: {
      cookie: (name: string) => {
        setCookies.push(name);
      },
      clearCookie: (name: string) => {
        clearedCookies.push(name);
      },
    } as never,
    user,
  });
  return { caller, clearedCookies, setCookies };
}

describe("INR SaaS Pricing, Pay-Before-Org-Creation, Session Termination & Entitlements", () => {
  let db: Awaited<ReturnType<typeof requireMongoDb>>;
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const corporateDomain = `corp-${stamp}.in`;
  const starterOrgOid = new ObjectId();
  const expiredOrgOid = new ObjectId();
  const legacyOrgOid = new ObjectId();
  const createdOrgIds: ObjectId[] = [
    starterOrgOid,
    expiredOrgOid,
    legacyOrgOid,
  ];
  const createdUserIds: ObjectId[] = [];

  let starterAdmin: User;
  let expiredAdmin: User;
  let legacyAdmin: User;
  let unassignedUser: User;

  const originalKeyId = process.env.RAZORPAY_KEY_ID;
  const originalKeySecret = process.env.RAZORPAY_KEY_SECRET;
  const originalFetch = globalThis.fetch;

  beforeAll(async () => {
    db = await requireMongoDb();
    const now = new Date();

    const insertUser = async (
      role: User["role"],
      organizationId: ObjectId | null,
      prefix: string,
      email: string,
      membershipStatus: User["membershipStatus"] = "active"
    ): Promise<User> => {
      const uid = new ObjectId();
      createdUserIds.push(uid);
      const doc: MongoUser = {
        _id: uid,
        openId: `${prefix}-${stamp}`,
        employeeId: `UQ-${uid.toHexString().slice(-12).toUpperCase()}`,
        name: `${prefix} User`,
        email,
        loginMethod: "password",
        role,
        status: "active",
        organizationId,
        membershipStatus,
        sessionVersion: 0,
        consultantId: null,
        createdAt: now,
        updatedAt: now,
        lastSignedIn: now,
      };
      await collection<MongoUser>(db, "users").insertOne(doc);
      return {
        id: uid.toHexString(),
        openId: doc.openId,
        employeeId: doc.employeeId,
        name: doc.name,
        email: doc.email,
        loginMethod: doc.loginMethod,
        role: doc.role,
        status: doc.status,
        organizationId: organizationId ? organizationId.toHexString() : null,
        membershipStatus: doc.membershipStatus,
        sessionVersion: 0,
        consultantId: null,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
        lastSignedIn: doc.lastSignedIn,
      };
    };

    // Starter Org: active Starter subscription (10-seat cap, core + timesheets only)
    await collection<MongoOrganization>(db, "organizations").insertOne({
      _id: starterOrgOid,
      name: `Starter Billing Org ${stamp}`,
      slug: `starter-billing-${stamp}`,
      createdBy: new ObjectId(),
      subscription: {
        planId: "starter",
        status: "active",
        billingCycle: "monthly",
        userLimit: 10,
        trialUsed: false,
        trialStartsAt: null,
        trialEndsAt: null,
        trialReminderDaysSent: [],
        currentPeriodStart: now,
        currentPeriodEnd: new Date(now.getTime() + 30 * 86400 * 1000),
        gstRatePercent: 18,
        updatedAt: now,
      },
      createdAt: now,
      updatedAt: now,
    });
    starterAdmin = await insertUser(
      "admin",
      starterOrgOid,
      "starter-admin",
      `starter-admin-${stamp}@example.com`
    );

    // Expired Org with preserved consultant data (read-only mode)
    await collection<MongoOrganization>(db, "organizations").insertOne({
      _id: expiredOrgOid,
      name: `Expired Trial Org ${stamp}`,
      slug: `expired-trial-${stamp}`,
      createdBy: new ObjectId(),
      subscription: {
        planId: "growth",
        status: "expired",
        billingCycle: "monthly",
        userLimit: 30,
        trialUsed: false,
        trialStartsAt: null,
        trialEndsAt: null,
        trialReminderDaysSent: [],
        currentPeriodStart: new Date(now.getTime() - 40 * 86400 * 1000),
        currentPeriodEnd: new Date(now.getTime() - 2 * 86400 * 1000),
        gstRatePercent: 18,
        updatedAt: now,
      },
      createdAt: now,
      updatedAt: now,
    });
    expiredAdmin = await insertUser(
      "admin",
      expiredOrgOid,
      "expired-admin",
      `expired-admin-${stamp}@example.com`
    );
    await collection<ConsultantDocument>(db, "consultants").insertOne({
      _id: new ObjectId(),
      employeeCode: `EMP-${stamp}`,
      firstName: "Preserved",
      lastName: "Consultant",
      email: `preserved-${stamp}@example.com`,
      role: "Senior Advisor",
      department: "Advisory",
      employmentStatus: "Active",
      weeklyCapacityHours: 40,
      billingRate: 2500,
      currency: "INR",
      startDate: "2026-01-01",
      organizationId: expiredOrgOid,
      createdAt: now,
      updatedAt: now,
    });

    // Legacy / QA Org without a subscription field (must stay completely uninterrupted)
    await collection<MongoOrganization>(db, "organizations").insertOne({
      _id: legacyOrgOid,
      name: `Legacy QA Org ${stamp}`,
      slug: `legacy-qa-${stamp}`,
      createdBy: new ObjectId(),
      createdAt: now,
      updatedAt: now,
    });
    legacyAdmin = await insertUser(
      "admin",
      legacyOrgOid,
      "legacy-admin",
      `legacy-admin-${stamp}@example.com`
    );

    unassignedUser = await insertUser(
      "user",
      null,
      "abort-session",
      `abort-${stamp}@${corporateDomain}`,
      "unassigned"
    );
  });

  afterAll(async () => {
    process.env.RAZORPAY_KEY_ID = originalKeyId;
    process.env.RAZORPAY_KEY_SECRET = originalKeySecret;
    globalThis.fetch = originalFetch;

    if (!db) return;
    await Promise.all([
      collection<MongoUser>(db, "users").deleteMany({
        $or: [
          { organizationId: { $in: createdOrgIds } },
          { _id: { $in: createdUserIds } },
        ],
      }),
      collection<ConsultantDocument>(db, "consultants").deleteMany({
        organizationId: { $in: createdOrgIds },
      }),
      collection<MongoNotification>(db, "notifications").deleteMany({
        organizationId: { $in: createdOrgIds },
      }),
      collection<MongoOrganization>(db, "organizations").deleteMany({
        _id: { $in: createdOrgIds },
      }),
      db.collection("subscriptionPayments").deleteMany({
        organizationId: { $in: createdOrgIds },
      }),
      db.collection("salesInquiries").deleteMany({
        workEmail: `enterprise-${stamp}@example.com`,
      }),
    ]);
  });

  it("computes exact INR prices, 20% annual discount, and 18% GST in paise", () => {
    const starterMonthly = calculatePlanQuote("starter", "monthly");
    expect(starterMonthly.listMonthlyInr).toBe(1499);
    expect(starterMonthly.effectiveMonthlyInr).toBe(1499);
    expect(starterMonthly.subtotalPaise).toBe(149900);
    expect(starterMonthly.gstPaise).toBe(26982);
    expect(starterMonthly.totalPaise).toBe(176882);
    expect(starterMonthly.userLimit).toBe(10);

    const growthAnnual = calculatePlanQuote("growth", "annual");
    expect(growthAnnual.listMonthlyInr).toBe(3999);
    expect(growthAnnual.effectiveMonthlyInr).toBe(3199);
    expect(growthAnnual.subtotalInr).toBe(38388);
    expect(growthAnnual.annualSavingsInr).toBe(3999 * 12 - 38388);
    expect(growthAnnual.subtotalPaise).toBe(3838800);
    expect(growthAnnual.gstPaise).toBe(Math.round(3838800 * 0.18));
    expect(growthAnnual.totalPaise).toBe(3838800 + growthAnnual.gstPaise);
    expect(growthAnnual.userLimit).toBe(30);

    const enterpriseAnnual = calculatePlanQuote("enterprise", "annual");
    expect(enterpriseAnnual.effectiveMonthlyInr).toBe(7999);
    expect(enterpriseAnnual.subtotalInr).toBe(95988);
    expect(enterpriseAnnual.userLimit).toBe(100);
  });

  it("verifies Razorpay HMAC-SHA256 signatures and rejects tampered payloads", () => {
    const secret = "rzp_test_secret_unit_12345";
    const orderId = "order_TestOrder001";
    const paymentId = "pay_TestPayment001";
    const validSig = createHmac("sha256", secret)
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    expect(
      verifyRazorpayPaymentSignature({
        orderId,
        paymentId,
        signature: validSig,
        keySecret: secret,
      })
    ).toBe(true);

    expect(
      verifyRazorpayPaymentSignature({
        orderId,
        paymentId: "pay_Tampered999",
        signature: validSig,
        keySecret: secret,
      })
    ).toBe(false);

    expect(
      verifyRazorpayPaymentSignature({
        orderId,
        paymentId,
        signature: "short_bad_sig",
        keySecret: secret,
      })
    ).toBe(false);
  });

  it("blocks direct unpaid organization creation and saves ZERO database documents until Razorpay payment succeeds", async () => {
    const testKeyId = "rzp_test_zero_write_id";
    const testSecret = "rzp_test_zero_write_secret";
    process.env.RAZORPAY_KEY_ID = testKeyId;
    process.env.RAZORPAY_KEY_SECRET = testSecret;

    const slug = `paid-first-${stamp}`;
    const adminEmail = `founder-${stamp}@${corporateDomain}`;
    const mockOrderId = `order_PF_${stamp}`.slice(0, 32);
    const mockPaymentId = `pay_PF_${stamp}`.slice(0, 32);

    // 1. Direct unpaid creation & trial bypass endpoints must reject
    await expect(
      makeCaller(null).caller.auth.registerOrganization({
        organizationName: "Bypass Attempt",
        organizationSlug: slug,
        adminName: "Hacker",
        adminEmail,
        password: "Password123!",
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(
      makeCaller(unassignedUser).caller.organizations.create({
        name: "Bypass Attempt",
        slug,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(
      makeCaller(starterAdmin).caller.billing.startTrial()
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Confirm ZERO docs exist for that slug/email
    expect(
      await collection<MongoOrganization>(db, "organizations").findOne({ slug })
    ).toBeNull();
    expect(
      await collection<MongoUser>(db, "users").findOne({ email: adminEmail })
    ).toBeNull();

    // 2. Prepare Razorpay checkout order -> STILL ZERO DB WRITES
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          id: mockOrderId,
          entity: "order",
          amount: 4529784,
          amount_paid: 0,
          amount_due: 4529784,
          currency: "INR",
          receipt: "rcpt_pf",
          status: "created",
          created_at: Math.floor(Date.now() / 1000),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )) as unknown as typeof fetch;

    const { caller: pubCaller } = makeCaller(null);
    await expect(
      pubCaller.auth.validateOrganizationDraft({
        organizationName: "Paid First Consulting",
        organizationSlug: slug,
        description: "Created only after payment",
        adminName: "Alice Founder",
        adminEmail,
        password: "Password123!",
      })
    ).resolves.toMatchObject({ valid: true, slug });

    const prep = await pubCaller.billing.prepareRegistrationOrder({
      mode: "newUser",
      planId: "growth",
      billingCycle: "annual",
      organizationName: "Paid First Consulting",
      organizationSlug: slug,
      description: "Created only after payment",
      adminName: "Alice Founder",
      adminEmail,
      password: "Password123!",
    });
    expect(prep.orderId).toBe(mockOrderId);
    expect(prep.checkoutToken).toBeTruthy();

    // Strictly verify STILL ZERO records exist in MongoDB before payment is verified
    expect(
      await collection<MongoOrganization>(db, "organizations").findOne({ slug })
    ).toBeNull();
    expect(
      await collection<MongoUser>(db, "users").findOne({ email: adminEmail })
    ).toBeNull();
    expect(
      await db
        .collection("subscriptionPayments")
        .findOne({ razorpayOrderId: mockOrderId })
    ).toBeNull();

    // 3. Invalid signature must fail, save zero docs, and clear cookies / break session
    const { caller: badPayCaller, clearedCookies: badClears } =
      makeCaller(unassignedUser);
    await expect(
      badPayCaller.billing.completeRegistrationPayment({
        checkoutToken: prep.checkoutToken,
        razorpayOrderId: mockOrderId,
        razorpayPaymentId: mockPaymentId,
        razorpaySignature: "0".repeat(64),
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    expect(badClears.length).toBeGreaterThan(0);
    const revCheck = await collection<MongoUser>(db, "users").findOne({
      _id: new ObjectId(unassignedUser.id),
    });
    expect(revCheck?.sessionVersion).toBe(1);
    expect(
      await collection<MongoOrganization>(db, "organizations").findOne({ slug })
    ).toBeNull();

    // 4. Verified payment NOW creates user, active org, paid receipt, and session cookie
    const validSig = createHmac("sha256", testSecret)
      .update(`${mockOrderId}|${mockPaymentId}`)
      .digest("hex");
    const { caller: goodCaller, setCookies } = makeCaller(null);
    const completed = await goodCaller.billing.completeRegistrationPayment({
      checkoutToken: prep.checkoutToken,
      razorpayOrderId: mockOrderId,
      razorpayPaymentId: mockPaymentId,
      razorpaySignature: validSig,
    });

    createdOrgIds.push(new ObjectId(completed.organization.id));
    createdUserIds.push(new ObjectId(completed.user.id));

    expect(completed.verified).toBe(true);
    expect(completed.organization.slug).toBe(slug);
    expect(completed.subscription.status).toBe("active");
    expect(completed.subscription.planId).toBe("growth");
    expect(completed.subscription.userLimit).toBe(30);
    expect(setCookies.length).toBeGreaterThan(0);

    // Workspace & Growth features work immediately after paid provisioning
    const { caller: adminCaller } = makeCaller(completed.user);
    await expect(adminCaller.consultants.list()).resolves.toBeInstanceOf(Array);
    await expect(adminCaller.retainers.list()).resolves.toBeInstanceOf(Array);

    // Invited / provisioned employee accesses workspace without paying individually
    const emp = await adminCaller.users.create({
      name: "Org Employee",
      email: `emp-${stamp}@${corporateDomain}`,
      password: "Password123!",
      role: "manager",
    });
    const empUser: User = {
      ...emp,
      organizationId: completed.organization.id,
      membershipStatus: "active",
      status: "active",
    };
    await expect(
      makeCaller(empUser).caller.consultants.list()
    ).resolves.toBeInstanceOf(Array);
  });

  it("breaks the active session immediately via billing.abortCheckout when payment is not done", async () => {
    const beforeDoc = await collection<MongoUser>(db, "users").findOne({
      _id: new ObjectId(unassignedUser.id),
    });
    const beforeVer = beforeDoc?.sessionVersion ?? 0;

    const { caller, clearedCookies } = makeCaller(unassignedUser);
    const res = await caller.billing.abortCheckout();
    expect(res.aborted).toBe(true);
    expect(clearedCookies.length).toBeGreaterThan(0);

    const afterDoc = await collection<MongoUser>(db, "users").findOne({
      _id: new ObjectId(unassignedUser.id),
    });
    expect(afterDoc?.sessionVersion).toBe(beforeVer + 1);
  });

  it("enforces Starter entitlements, puts expired orgs into read-only mode with preserved data, and leaves legacy orgs uninterrupted", async () => {
    const { caller: starterCaller } = makeCaller(starterAdmin);
    const { caller: expiredCaller } = makeCaller(expiredAdmin);
    const { caller: legacyCaller } = makeCaller(legacyAdmin);

    // Legacy org without subscription stays completely open
    await expect(legacyCaller.consultants.list()).resolves.toBeInstanceOf(
      Array
    );
    await expect(legacyCaller.retainers.list()).resolves.toBeInstanceOf(Array);

    // Starter core operations work; Growth+ modules fail
    await expect(starterCaller.consultants.list()).resolves.toBeInstanceOf(
      Array
    );
    await expect(starterCaller.retainers.list()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(starterCaller.invoices.list()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(starterCaller.expenses.list()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      starterCaller.revenue.summary({ from: "2026-01-01", to: "2026-01-31" })
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    // Expired org preserves full read-only access while blocking writes
    const preservedConsultants = await expiredCaller.consultants.list();
    expect(preservedConsultants.length).toBe(1);
    expect(preservedConsultants[0]?.firstName).toBe("Preserved");
    await expect(expiredCaller.retainers.list()).resolves.toBeInstanceOf(Array);

    await expect(
      expiredCaller.clients.create({
        clientCode: `BLK-${stamp.slice(-6)}`,
        name: "Blocked Write Client",
        status: "Active",
        defaultCurrency: "INR",
      })
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("enforces the 10-user active seat limit on Starter and counts disabled accounts as free seats", async () => {
    const { caller: starterCaller } = makeCaller(starterAdmin);
    let lastUserId = "";

    for (let i = 2; i <= 10; i++) {
      const created = await starterCaller.users.create({
        name: `Starter User ${i}`,
        email: `starter-u${i}-${stamp}@example.com`,
        password: "Password123!",
        role: "manager",
      });
      lastUserId = created.id;
    }

    const statusAtCap = await starterCaller.billing.currentSubscription();
    expect(statusAtCap?.seatsUsed).toBe(10);
    expect(statusAtCap?.seatsRemaining).toBe(0);

    await expect(
      starterCaller.users.create({
        name: "Starter User 11",
        email: `starter-u11-${stamp}@example.com`,
        password: "Password123!",
        role: "manager",
      })
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    await starterCaller.users.setStatus({
      userId: lastUserId,
      status: "disabled",
    });
    await starterCaller.users.create({
      name: "Starter Replacement 10",
      email: `starter-rep-${stamp}@example.com`,
      password: "Password123!",
      role: "finance",
    });
    await expect(
      starterCaller.users.setStatus({
        userId: lastUserId,
        status: "active",
      })
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("upgrades an existing Starter org via Razorpay order + HMAC verification and records receipt", async () => {
    const testKeyId = "rzp_test_unit_key_id";
    const testSecret = "rzp_test_unit_secret_98765";
    process.env.RAZORPAY_KEY_ID = testKeyId;
    process.env.RAZORPAY_KEY_SECRET = testSecret;

    const mockOrderId = `order_Growth_${stamp}`.slice(0, 32);
    const mockPaymentId = `pay_Growth_${stamp}`.slice(0, 32);

    const fetchSpy = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        expect(String(input)).toBe("https://api.razorpay.com/v1/orders");
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          amount: number;
          currency: string;
          receipt: string;
        };
        expect(body.currency).toBe("INR");
        expect(body.receipt.length).toBeLessThanOrEqual(40);
        return new Response(
          JSON.stringify({
            id: mockOrderId,
            entity: "order",
            amount: body.amount,
            amount_paid: 0,
            amount_due: body.amount,
            currency: "INR",
            receipt: body.receipt,
            status: "created",
            created_at: Math.floor(Date.now() / 1000),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
    );
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const { caller: starterCaller } = makeCaller(starterAdmin);
    const checkout = await starterCaller.billing.createOrder({
      planId: "growth",
      billingCycle: "annual",
    });

    const expectedQuote = calculatePlanQuote("growth", "annual");
    expect(checkout.orderId).toBe(mockOrderId);
    expect(checkout.keyId).toBe(testKeyId);
    expect(checkout.amountPaise).toBe(expectedQuote.totalPaise);

    const validSignature = createHmac("sha256", testSecret)
      .update(`${mockOrderId}|${mockPaymentId}`)
      .digest("hex");

    const verification = await starterCaller.billing.verifyPayment({
      razorpayOrderId: mockOrderId,
      razorpayPaymentId: mockPaymentId,
      razorpaySignature: validSignature,
    });

    expect(verification.verified).toBe(true);
    expect(verification.subscription.planId).toBe("growth");
    expect(verification.subscription.status).toBe("active");
    expect(verification.subscription.userLimit).toBe(30);

    await expect(starterCaller.retainers.list()).resolves.toBeInstanceOf(Array);
    await expect(starterCaller.invoices.list()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    const payments = await starterCaller.billing.payments();
    expect(payments.length).toBe(1);
    expect(payments[0]?.razorpayPaymentId).toBe(mockPaymentId);
    expect(payments[0]?.totalInr).toBe(expectedQuote.totalInr);
  });

  it("persists Custom Enterprise sales inquiries for >100-user organizations", async () => {
    const { caller: publicCaller } = makeCaller(null);

    await expect(
      publicCaller.billing.contactSales({
        contactName: "Too Small",
        workEmail: `enterprise-${stamp}@example.com`,
        companyName: "Small Co",
        expectedSeats: 80,
      })
    ).rejects.toThrow();

    const inquiry = await publicCaller.billing.contactSales({
      contactName: "Asha Mehta",
      workEmail: `enterprise-${stamp}@example.com`,
      companyName: "Enterprise Consulting Group",
      phone: "+91 9811122334",
      expectedSeats: 250,
      notes: "Need custom PO billing and multi-practice rollout",
    });
    expect(inquiry.id).toBeTruthy();
  });
});
