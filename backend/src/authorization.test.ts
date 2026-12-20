import { describe, expect, it } from "vitest";
import { TRPCError } from "@trpc/server";
import { appRouter } from "./routers";
import {
  assertNotSelfApproval,
  assertOrganizationScope,
  assertRecordScope,
  assertTimeEntryApprovalScope,
  hasPermission,
  permissionsFor,
} from "./authorization";
import type { User } from "./types";

const baseUser = (role: User["role"], overrides: Partial<User> = {}): User => ({
  id: "507f1f77bcf86cd799439011",
  openId: "auth-user",
  name: "Test User",
  email: "test@example.com",
  loginMethod: "oauth",
  role,
  consultantId: null,
  createdAt: new Date("2026-01-01"),
  updatedAt: new Date("2026-01-01"),
  lastSignedIn: new Date("2026-01-01"),
  ...overrides,
});

function caller(user: User | null) {
  return appRouter.createCaller({ req: {} as never, res: {} as never, user });
}

async function expectForbidden(action: Promise<unknown>) {
  await expect(action).rejects.toMatchObject({ code: "FORBIDDEN" });
}

describe("authorization policy", () => {
  it("keeps unassigned users without business permissions", () => {
    expect(permissionsFor("user")).toEqual([]);
    expect(hasPermission("user", "time.read")).toBe(false);
    expect(hasPermission("admin", "users.manage")).toBe(true);
    expect(hasPermission("manager", "metrics.financial")).toBe(false);
    expect(hasPermission("admin", "expenses.approve")).toBe(false);
    expect(hasPermission("admin", "billing.approve")).toBe(false);
    expect(hasPermission("admin", "time.read")).toBe(false);
    expect(hasPermission("admin", "time.write")).toBe(false);
    expect(hasPermission("admin", "clients.manage")).toBe(false);
    expect(hasPermission("admin", "projects.manage")).toBe(false);
    expect(hasPermission("finance", "expenses.approve")).toBe(true);
    expect(hasPermission("finance", "billing.approve")).toBe(true);
    expect(hasPermission("manager", "expenses.approve")).toBe(false);
    expect(hasPermission("manager", "billing.approve")).toBe(false);
    expect(hasPermission("admin", "metrics.financial")).toBe(false);
    expect(hasPermission("admin", "metrics.utilization")).toBe(false);
    expect(hasPermission("finance", "metrics.financial")).toBe(true);
    expect(hasPermission("manager", "metrics.financial")).toBe(false);
    expect(hasPermission("consultant", "metrics.financial")).toBe(false);
    expect(hasPermission("consultant", "clients.read")).toBe(false);
    expect(hasPermission("consultant", "time.write")).toBe(false);
    expect(hasPermission("consultant", "time.submit")).toBe(false);
    expect(hasPermission("manager", "clients.read")).toBe(true);
  });

  it("enforces organization scope and retainer alert permissions", async () => {
    const manager = baseUser("manager", { organizationId: "org-a" });
    expect(() => assertOrganizationScope(manager, "org-a")).not.toThrow();
    expect(() => assertOrganizationScope(manager, "org-b")).toThrow(TRPCError);
    await expectForbidden(caller(baseUser("consultant")).retainers.alerts());
  });

  it("rejects unauthenticated and unassigned business procedure calls", async () => {
    await expect(caller(null).consultants.list()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    const unassigned = caller(baseUser("user"));
    await expectForbidden(unassigned.consultants.list());
    await expectForbidden(caller(baseUser("user")).clients.list());
    await expectForbidden(caller(baseUser("user")).projects.list());
    await expectForbidden(
      caller(baseUser("user")).timeEntries.list({ page: 1, pageSize: 50 })
    );
    await expectForbidden(caller(baseUser("user")).timeEntries.metrics({}));
    await expectForbidden(unassigned.attendance.status());
    await expectForbidden(unassigned.attendance.signIn());
    await expectForbidden(unassigned.presence.heartbeat());
  });

  it("blocks disabled and pending administrators from admin-only procedures", async () => {
    await expectForbidden(
      caller(baseUser("admin", { status: "disabled" })).users.list()
    );
    await expectForbidden(
      caller(baseUser("admin", { membershipStatus: "pending" })).users.list()
    );
    await expectForbidden(caller(baseUser("admin")).users.list());
  });

  it("keeps Consultant directory lookup denied while allowing own time-entry scope", async () => {
    const consultant = caller(
      baseUser("consultant", { consultantId: "507f1f77bcf86cd799439013" })
    );
    await expectForbidden(consultant.clients.list());
    await expectForbidden(consultant.projects.list());
    await expectForbidden(
      consultant.timeEntries.create({
        consultantId: "507f1f77bcf86cd799439013",
        clientId: "507f1f77bcf86cd799439014",
        projectId: "507f1f77bcf86cd799439015",
        workDate: "2026-12-02",
        description: "Manual hours",
        hours: 1,
        billingClassification: "Billable",
      })
    );
    await expectForbidden(
      consultant.timeEntries.submit({ id: "507f1f77bcf86cd799439016" })
    );
  });

  it("restricts managers from billable-time approvals while retaining expense approval access", async () => {
    const manager = caller(baseUser("manager"));
    await expectForbidden(
      manager.timeEntries.approve({ id: "507f1f77bcf86cd799439012" })
    );
    expect(hasPermission("manager", "expenses.approve")).toBe(false);
    expect(hasPermission("manager", "billing.approve")).toBe(false);
  });

  it("allows finance to approve billable time and expenses while restricting admins from expense approvals", async () => {
    const finance = caller(baseUser("finance"));
    const admin = caller(baseUser("admin"));
    await expectForbidden(
      finance.consultants.create({
        employeeCode: "F-1",
        firstName: "Finance",
        lastName: "User",
        email: "finance@example.com",
        role: "Analyst",
        department: "Finance",
        employmentStatus: "Active",
        weeklyCapacityHours: 40,
        billingRate: 100,
        currency: "USD",
        startDate: "2026-01-01",
      })
    );
    await expectForbidden(
      admin.expenses.approve({ id: "507f1f77bcf86cd799439012" })
    );
    await expectForbidden(
      admin.expenses.reject({
        id: "507f1f77bcf86cd799439012",
        reason: "Not allowed",
      })
    );
    expect(hasPermission("finance", "billing.approve")).toBe(true);
    expect(hasPermission("finance", "expenses.approve")).toBe(true);
    expect(hasPermission("admin", "expenses.approve")).toBe(false);
  });

  it("does not allow managers or consultants to manage user roles", async () => {
    await expectForbidden(
      caller(baseUser("manager")).users.setRole({
        userId: "507f1f77bcf86cd799439012",
        role: "finance",
      })
    );
    await expectForbidden(
      caller(
        baseUser("consultant", { consultantId: "507f1f77bcf86cd799439013" })
      ).users.setRole({ userId: "507f1f77bcf86cd799439012", role: "finance" })
    );
  });

  it("prevents an administrator from changing their own role", async () => {
    await expect(
      caller(baseUser("admin")).users.setRole({
        userId: "507f1f77bcf86cd799439011",
        role: "user",
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("requires consultant scope and prevents self approval", () => {
    const consultant = baseUser("consultant", {
      consultantId: "507f1f77bcf86cd799439013",
    });
    expect(() =>
      assertRecordScope(consultant, "507f1f77bcf86cd799439014")
    ).toThrow(TRPCError);
    expect(() =>
      assertRecordScope(consultant, consultant.consultantId ?? undefined)
    ).not.toThrow();
    expect(() => assertNotSelfApproval(consultant, consultant.id)).toThrow(
      TRPCError
    );
    expect(() =>
      assertNotSelfApproval(consultant, "507f1f77bcf86cd799439014")
    ).not.toThrow();
  });

  it("restricts finance approval scope to billable entries and blocks admins from operational approvals", () => {
    const finance = baseUser("finance");
    const admin = baseUser("admin");
    const manager = baseUser("manager");

    expect(() =>
      assertTimeEntryApprovalScope(finance, "Billable")
    ).not.toThrow();
    expect(() => assertTimeEntryApprovalScope(finance, "Non-billable")).toThrow(
      TRPCError
    );
    expect(() => assertTimeEntryApprovalScope(admin, "Non-billable")).toThrow(
      TRPCError
    );
    expect(() => assertTimeEntryApprovalScope(manager, "Billable")).toThrow(
      TRPCError
    );
  });
});
