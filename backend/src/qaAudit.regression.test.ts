import { describe, expect, it } from "vitest";
import { hasPermission } from "./authorization";
import { assertValidInvoiceDates } from "./invoiceDb";
import { createInvoiceInput, generateInvoiceInput } from "./routes/schemas";

describe("QA Audit Regression Suite (UQ-001, UQ-002, UQ-008)", () => {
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
});
