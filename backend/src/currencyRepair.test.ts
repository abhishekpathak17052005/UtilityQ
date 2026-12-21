import "dotenv/config";
import { afterAll, describe, expect, it } from "vitest";
import { ObjectId } from "mongodb";
import { appRouter } from "./routers";
import {
  collection,
  getMongoDb,
  type ClientDocument,
  type ConsultantDocument,
  type ProjectDocument,
  type TimeEntryDocument,
} from "./mongo";
import type { User } from "./types";

function makeCaller(user: User) {
  return appRouter.createCaller({ req: {} as never, res: {} as never, user });
}

describe("UQ-003/UQ-004: Finance Currency Repair Workflow", () => {
  const orgId = new ObjectId();
  const consultantId = new ObjectId();
  const clientId = new ObjectId();
  const projectId = new ObjectId();
  const entryId = new ObjectId();

  const makeUser = (role: User["role"]): User => ({
    id: new ObjectId().toHexString(),
    openId: `cr-${role}-${Date.now()}`,
    name: `Test ${role}`,
    email: `${role}@currency-repair.test`,
    loginMethod: "password",
    role,
    consultantId: role === "consultant" ? consultantId.toHexString() : null,
    status: "active",
    membershipStatus: "active",
    organizationId: orgId.toHexString(),
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  });

  afterAll(async () => {
    const db = await getMongoDb();
    if (!db) return;
    await Promise.all([
      db.collection("timeEntries").deleteMany({ organizationId: orgId }),
      db.collection("consultants").deleteMany({ organizationId: orgId }),
      db.collection("clients").deleteMany({ organizationId: orgId }),
      db.collection("projects").deleteMany({ organizationId: orgId }),
      db.collection("auditLogs").deleteMany({ organizationId: orgId }),
    ]);
  });

  it("blocks manager, admin and consultant from listing or repairing quarantined entries", async () => {
    const manager = makeCaller(makeUser("manager"));
    const admin = makeCaller(makeUser("admin"));
    const consultant = makeCaller(makeUser("consultant"));

    await expect(manager.timeEntries.quarantinedCurrency()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(admin.timeEntries.quarantinedCurrency()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      consultant.timeEntries.quarantinedCurrency()
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("enforces explicit conversion evidence, blocks 1:1 guessing, audits changes, and prevents duplicates", async () => {
    const db = await getMongoDb();
    if (!db) {
      throw new Error(
        "MongoDB test instance is required for currency repair integration test."
      );
    }

    const now = new Date();
    await collection<ConsultantDocument>(db, "consultants").insertOne({
      _id: consultantId,
      organizationId: orgId,
      firstName: "Isolated",
      lastName: "Tester",
      email: "isolated@currency-repair.test",
      role: "Senior Consultant",
      department: "Advisory",
      location: "Remote",
      weeklyCapacity: 40,
      billingRate: 100,
      currency: "USD",
      status: "Active",
      skills: [],
      createdAt: now,
      updatedAt: now,
    } as unknown as ConsultantDocument);

    await collection<ClientDocument>(db, "clients").insertOne({
      _id: clientId,
      organizationId: orgId,
      name: "Isolated Client",
      clientCode: "ISO-CR",
      defaultCurrency: "INR",
      status: "Active",
      createdAt: now,
      updatedAt: now,
    } as ClientDocument);

    await collection<ProjectDocument>(db, "projects").insertOne({
      _id: projectId,
      organizationId: orgId,
      clientId,
      name: "Isolated INR Project",
      billingCurrency: "INR",
      status: "Active",
      createdAt: now,
      updatedAt: now,
    } as ProjectDocument);

    await collection<TimeEntryDocument>(db, "timeEntries").insertOne({
      _id: entryId,
      organizationId: orgId,
      consultantId,
      clientId,
      projectId,
      workDate: "2026-12-20",
      hours: 8,
      description: "Isolated mismatched currency entry",
      billingClassification: "Billable",
      billingRateSnapshot: 100,
      currency: "USD",
      status: "Submitted",
      createdBy: new ObjectId(),
      createdAt: now,
      updatedAt: now,
    } as TimeEntryDocument);

    const finance = makeCaller(makeUser("finance"));
    const quarantined = await finance.timeEntries.quarantinedCurrency();
    expect(quarantined.some(e => e.id === entryId.toHexString())).toBe(true);

    // Reject unconfirmed repair
    await expect(
      finance.timeEntries.repairCurrency({
        timeEntryId: entryId.toHexString(),
        resolution: "explicit_conversion",
        sourceCurrency: "USD",
        targetCurrency: "INR",
        exchangeRate: 84.5,
        exchangeRateSource: "RBI Reference Rate",
        effectiveDate: "2026-12-20",
        reason: "Testing unconfirmed guard",
        confirmed: false,
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    // Reject 1:1 silent conversion between USD and INR
    await expect(
      finance.timeEntries.repairCurrency({
        timeEntryId: entryId.toHexString(),
        resolution: "explicit_conversion",
        sourceCurrency: "USD",
        targetCurrency: "INR",
        exchangeRate: 1,
        exchangeRateSource: "Invalid parity",
        effectiveDate: "2026-12-20",
        reason: "Should fail 1:1 guard",
        confirmed: true,
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    // Perform verified explicit conversion
    const repaired = await finance.timeEntries.repairCurrency({
      timeEntryId: entryId.toHexString(),
      resolution: "explicit_conversion",
      sourceCurrency: "USD",
      targetCurrency: "INR",
      exchangeRate: 84.5,
      exchangeRateSource: "RBI Reference Rate",
      effectiveDate: "2026-12-20",
      reason: "Approved isolated conversion test",
      confirmed: true,
    });
    expect(repaired.current.billingRateSnapshot).toBe(8450);
    expect(repaired.current.currency).toBe("INR");

    // Duplicate identical repair rejected
    await expect(
      finance.timeEntries.repairCurrency({
        timeEntryId: entryId.toHexString(),
        resolution: "explicit_conversion",
        sourceCurrency: "USD",
        targetCurrency: "INR",
        exchangeRate: 84.5,
        exchangeRateSource: "RBI Reference Rate",
        effectiveDate: "2026-12-20",
        reason: "Duplicate conversion attempt",
        confirmed: true,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });

    // Audit log recorded with old/new values
    const audit = await db.collection("auditLogs").findOne({
      organizationId: orgId,
      targetId: entryId,
      action: "time_entry.currency_repaired",
    });
    expect(audit).not.toBeNull();
    expect(audit?.previousState?.billingRateSnapshot).toBe(100);
    expect(audit?.newState?.billingRateSnapshot).toBe(8450);

    // CR-01: Approval MUST now succeed after verified explicit conversion!
    const approved = await finance.timeEntries.approve({
      id: entryId.toHexString(),
    });
    expect(approved.status).toBe("Approved");

    // CR-07: Repairing an already Approved entry MUST be rejected!
    await expect(
      finance.timeEntries.repairCurrency({
        timeEntryId: entryId.toHexString(),
        resolution: "confirm_original",
        authoritativeCurrency: "INR",
        reason: "Attempt to tamper with approved entry",
        confirmed: true,
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    // CR-04: Unscoped superadmin MUST be denied tenant financial queries
    const unscopedSuper = makeCaller({
      ...makeUser("superadmin"),
      organizationId: null,
    });
    await expect(
      unscopedSuper.timeEntries.quarantinedCurrency()
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(unscopedSuper.invoices.list()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});
