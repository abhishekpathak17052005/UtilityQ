import "dotenv/config";
import { afterAll, describe, expect, it } from "vitest";
import { ObjectId } from "mongodb";
import { hasPermission } from "./authorization";
import {
  assertValidInvoiceDates,
  createInvoice,
  generateInvoiceFromTimeEntries,
  invoiceMetrics,
  listInvoices,
  recordInvoicePayment,
  updateInvoiceStatus,
} from "./invoiceDb";
import { createExpense, getExpenseMetrics, listExpenses } from "./expenseDb";
import {
  collection,
  getMongoDb,
  type ClientDocument,
} from "./mongo";
import { createInvoiceInput, generateInvoiceInput } from "./routes/schemas";
import type { User } from "./types";

describe("QA Audit Regression Suite (UQ-001, UQ-002, UQ-008, UQ-012)", () => {
  describe("UQ-001: Invoice date invariant (dueDate >= issueDate)", () => {
    it("accepts dueDate equal to issueDate and after issueDate", () => {
      expect(() =>
        assertValidInvoiceDates("2026-12-20", "2026-12-20")
      ).not.toThrow();
      expect(() =>
        assertValidInvoiceDates("2026-12-20", "2027-01-19")
      ).not.toThrow();
    });

    it("rejects dueDate before issueDate at service layer", () => {
      expect(() =>
        assertValidInvoiceDates("2026-12-20", "2026-12-19")
      ).toThrow(/on or after issue date/i);
    });

    it("rejects invalid date ordering in both create and generate schemas", () => {
      const badCreate = createInvoiceInput.safeParse({
        clientId: "507f1f77bcf86cd799439011",
        issueDate: "2026-12-20",
        dueDate: "2026-12-10",
        currency: "INR",
        items: [{ description: "Consulting", amount: 1000 }],
      });
      expect(badCreate.success).toBe(false);

      const badGenerate = generateInvoiceInput.safeParse({
        clientId: "507f1f77bcf86cd799439011",
        from: "2026-12-01",
        to: "2026-12-15",
        issueDate: "2026-12-20",
        dueDate: "2026-12-19",
      });
      expect(badGenerate.success).toBe(false);
    });
  });

  describe("UQ-002: Invoice RBAC matrix", () => {
    it("restricts invoices.read and invoices.manage away from manager and consultant", () => {
      expect(hasPermission("superadmin", "invoices.read")).toBe(true);
      expect(hasPermission("superadmin", "invoices.manage")).toBe(true);
      expect(hasPermission("finance", "invoices.read")).toBe(true);
      expect(hasPermission("finance", "invoices.manage")).toBe(true);

      expect(hasPermission("admin", "invoices.read")).toBe(false);
      expect(hasPermission("admin", "invoices.manage")).toBe(false);
      expect(hasPermission("manager", "invoices.read")).toBe(false);
      expect(hasPermission("manager", "invoices.manage")).toBe(false);
      expect(hasPermission("consultant", "invoices.read")).toBe(false);
      expect(hasPermission("consultant", "invoices.manage")).toBe(false);
      expect(hasPermission("user", "invoices.read")).toBe(false);
    });
  });

  describe("UQ-008: Explicit expense permissions", () => {
    it("enforces strict role separation across consultant, manager, finance and admin", () => {
      // Consultant: own Draft expenses only
      expect(hasPermission("consultant", "expenses.read")).toBe(true);
      expect(hasPermission("consultant", "expenses.self")).toBe(true);
      expect(hasPermission("consultant", "expenses.write")).toBe(false);
      expect(hasPermission("consultant", "expenses.approve")).toBe(false);

      // Manager: read-only visibility (no approval/write/self until project assignment model exists)
      expect(hasPermission("manager", "expenses.read")).toBe(true);
      expect(hasPermission("manager", "expenses.approve")).toBe(false);
      expect(hasPermission("manager", "expenses.write")).toBe(false);
      expect(hasPermission("manager", "expenses.self")).toBe(false);

      // Finance: org-wide approval & read (no unused write/self)
      expect(hasPermission("finance", "expenses.read")).toBe(true);
      expect(hasPermission("finance", "expenses.write")).toBe(false);
      expect(hasPermission("finance", "expenses.approve")).toBe(true);
      expect(hasPermission("finance", "expenses.self")).toBe(false);

      // Admin: no operational expense access by default
      expect(hasPermission("admin", "expenses.read")).toBe(false);
      expect(hasPermission("admin", "expenses.write")).toBe(false);
      expect(hasPermission("admin", "expenses.self")).toBe(false);
      expect(hasPermission("admin", "expenses.approve")).toBe(false);
    });
  });

  describe("UQ-012: Partial payment invoice metrics & idempotency", () => {
    const orgId = new ObjectId();
    const clientId = new ObjectId();
    const financeUser: User = {
      id: new ObjectId().toHexString(),
      openId: `uq012-${Date.now()}`,
      name: "Finance Tester",
      email: "finance@uq012.test",
      loginMethod: "password",
      role: "finance",
      consultantId: null,
      status: "active",
      membershipStatus: "active",
      organizationId: orgId.toHexString(),
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    };

    afterAll(async () => {
      const db = await getMongoDb();
      if (!db) return;
      await Promise.all([
        db.collection("invoices").deleteMany({ organizationId: orgId }),
        db.collection("invoicePayments").deleteMany({ organizationId: orgId }),
        db.collection("clients").deleteMany({ organizationId: orgId }),
        db.collection("auditLogs").deleteMany({ organizationId: orgId }),
      ]);
    });

    it("accurately tracks partial payment, remaining balance, duplicate reference and final settlement", async () => {
      const db = await getMongoDb();
      if (!db) {
        throw new Error(
          "MongoDB test instance is required for UQ-012 partial payment integration test."
        );
      }

      const now = new Date();
      await collection<ClientDocument>(db, "clients").insertOne({
        _id: clientId,
        organizationId: orgId,
        name: "UQ-012 Test Client",
        clientCode: "UQ012",
        defaultCurrency: "INR",
        status: "Active",
        createdAt: now,
        updatedAt: now,
      } as unknown as ClientDocument);

      const inv = await createInvoice(
        {
          clientId: clientId.toHexString(),
          issueDate: "2026-12-20",
          dueDate: "2027-01-19",
          currency: "INR",
          items: [{ description: "Advisory retainer", amount: 10000 }],
          taxPercent: 0,
        },
        financeUser
      );
      await updateInvoiceStatus(inv.id, "Sent", financeUser);

      // Partial payment: ₹4,000 of ₹10,000
      const p1 = await recordInvoicePayment(
        {
          invoiceId: inv.id,
          amount: 4000,
          currency: "INR",
          paymentDate: "2026-12-21",
          method: "bank_transfer",
          reference: "UTR-PART-001",
        },
        financeUser
      );
      expect(p1.invoiceStatus).toBe("Sent");
      expect(p1.totalPaid).toBe(4000);
      expect(p1.remainingBalance).toBe(6000);

      const midMetrics = await invoiceMetrics(financeUser);
      expect(midMetrics.currencies.INR.totalInvoiced).toBe(10000);
      expect(midMetrics.currencies.INR.totalPaid).toBe(4000);
      expect(midMetrics.currencies.INR.totalOutstanding).toBe(6000);

      // Duplicate reference rejected (case-insensitive normalized)
      await expect(
        recordInvoicePayment(
          {
            invoiceId: inv.id,
            amount: 1000,
            currency: "INR",
            paymentDate: "2026-12-21",
            method: "bank_transfer",
            reference: "utr-part-001",
          },
          financeUser
        )
      ).rejects.toMatchObject({ code: "CONFLICT" });

      // Overpayment beyond remaining ₹6,000 rejected
      await expect(
        recordInvoicePayment(
          {
            invoiceId: inv.id,
            amount: 6001,
            currency: "INR",
            paymentDate: "2026-12-22",
            method: "upi",
            reference: "UTR-OVER-001",
          },
          financeUser
        )
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });

      // Final payment settles invoice to Paid
      const p2 = await recordInvoicePayment(
        {
          invoiceId: inv.id,
          amount: 6000,
          currency: "INR",
          paymentDate: "2026-12-22",
          method: "upi",
          reference: "UTR-FINAL-002",
        },
        financeUser
      );
      expect(p2.invoiceStatus).toBe("Paid");
      expect(p2.remainingBalance).toBe(0);

      const finalMetrics = await invoiceMetrics(financeUser);
      expect(finalMetrics.currencies.INR.totalInvoiced).toBe(10000);
      expect(finalMetrics.currencies.INR.totalPaid).toBe(10000);
      expect(finalMetrics.currencies.INR.totalOutstanding).toBe(0);
    });
  });

  describe("UQ-020: Unscoped Superadmin financial isolation", () => {
    const unscopedSuperadmin: User = {
      id: new ObjectId().toHexString(),
      openId: `uq020-super-${Date.now()}`,
      name: "Unscoped Superadmin",
      email: "super@uq020.test",
      loginMethod: "password",
      role: "superadmin",
      consultantId: null,
      status: "active",
      membershipStatus: "active",
      organizationId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    };

    it("rejects unscoped superadmin with FORBIDDEN on all invoice and expense endpoints", async () => {
      await expect(listInvoices({}, unscopedSuperadmin)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(invoiceMetrics(unscopedSuperadmin)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(
        createInvoice(
          {
            clientId: new ObjectId().toHexString(),
            issueDate: "2026-12-20",
            dueDate: "2027-01-19",
            currency: "INR",
            items: [{ description: "Orphan check", amount: 100 }],
          },
          unscopedSuperadmin
        )
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        generateInvoiceFromTimeEntries(
          {
            clientId: new ObjectId().toHexString(),
            from: "2026-12-01",
            to: "2026-12-31",
            issueDate: "2026-12-20",
            dueDate: "2027-01-19",
          },
          unscopedSuperadmin
        )
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        listExpenses({ page: 1, pageSize: 10 }, unscopedSuperadmin)
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(getExpenseMetrics(unscopedSuperadmin)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(
        createExpense(
          {
            clientId: new ObjectId().toHexString(),
            projectId: new ObjectId().toHexString(),
            expenseDate: "2026-12-20",
            category: "Travel",
            description: "Orphan expense check",
            amount: 100,
            currency: "INR",
            isBillable: false,
            isReimbursable: true,
          },
          unscopedSuperadmin
        )
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
  });

  describe("UQ-021: Multi-currency expense metrics segregation", () => {
    const orgId = new ObjectId();
    const financeUser: User = {
      id: new ObjectId().toHexString(),
      openId: `uq021-${Date.now()}`,
      name: "Finance UQ-021",
      email: "finance@uq021.test",
      loginMethod: "password",
      role: "finance",
      consultantId: null,
      status: "active",
      membershipStatus: "active",
      organizationId: orgId.toHexString(),
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    };

    afterAll(async () => {
      const db = await getMongoDb();
      if (!db) return;
      await db.collection("expenses").deleteMany({ organizationId: orgId });
    });

    it("keeps approved INR 18,500 and USD 200 strictly separated", async () => {
      const db = await getMongoDb();
      if (!db) throw new Error("MongoDB test instance required for UQ-021 test.");

      const now = new Date();
      await db.collection("expenses").insertMany([
        {
          _id: new ObjectId(),
          organizationId: orgId,
          consultantId: new ObjectId(),
          clientId: new ObjectId(),
          projectId: new ObjectId(),
          expenseDate: "2026-12-20",
          category: "Travel",
          description: "INR flight claim",
          amount: 18500,
          currency: "INR",
          isBillable: true,
          isReimbursable: true,
          status: "Approved",
          createdBy: new ObjectId(),
          createdAt: now,
          updatedAt: now,
        },
        {
          _id: new ObjectId(),
          organizationId: orgId,
          consultantId: new ObjectId(),
          clientId: new ObjectId(),
          projectId: new ObjectId(),
          expenseDate: "2026-12-21",
          category: "Software",
          description: "USD SaaS license",
          amount: 200,
          currency: "USD",
          isBillable: false,
          isReimbursable: true,
          status: "Approved",
          createdBy: new ObjectId(),
          createdAt: now,
          updatedAt: now,
        },
      ]);

      const metrics = await getExpenseMetrics(financeUser);
      expect(metrics.totalCount).toBe(2);
      expect(metrics.currencies.INR.approvedTotal).toBe(18500);
      expect(metrics.currencies.INR.reimbursableTotal).toBe(18500);
      expect(metrics.currencies.INR.billableTotal).toBe(18500);
      expect(metrics.currencies.USD.approvedTotal).toBe(200);
      expect(metrics.currencies.USD.reimbursableTotal).toBe(200);
      expect(metrics.currencies.USD.billableTotal).toBe(0);
    });
  });
});
