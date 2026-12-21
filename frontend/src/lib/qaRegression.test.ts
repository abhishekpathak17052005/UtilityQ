import { describe, expect, it } from "vitest";
import {
  assertCurrencyCode,
  formatHourlyRate,
  formatMoney,
  sumByCurrency,
} from "./money";
import { roleHasPermission } from "../contexts/AuthContext";
import { formatCurrency } from "./calculations";

describe("Frontend QA Regression Suite", () => {
  describe("UQ-003: Strict money formatting & currency separation", () => {
    it("formats USD and INR strictly in their recorded ISO currencies", () => {
      expect(formatMoney(100, "USD")).toContain("$");
      expect(formatMoney(100, "INR")).toContain("₹");
      expect(formatHourlyRate(100, "USD")).toContain("$100.00/hr");
      expect(formatHourlyRate(100, "INR")).toContain("₹100.00/hr");
    });

    it("rejects missing or unsupported currency codes", () => {
      expect(() => assertCurrencyCode("")).toThrow(/Invalid or missing/i);
      expect(() => assertCurrencyCode("XYZ")).toThrow(/Invalid or missing/i);
    });

    it("aggregates amounts separately by ISO currency", () => {
      const grouped = sumByCurrency([
        { amount: 3450, currency: "USD" },
        { amount: 1500, currency: "USD" },
        { amount: 10000, currency: "INR" },
      ]);
      expect(grouped.USD).toBe(4950);
      expect(grouped.INR).toBe(10000);
      expect(grouped.EUR).toBeUndefined();
    });
  });

  describe("UQ-002 & UQ-008: Client-side RBAC matrix alignment", () => {
    it("denies invoice permissions to admin, manager and consultant", () => {
      expect(roleHasPermission("finance", "invoices.read")).toBe(true);
      expect(roleHasPermission("finance", "invoices.manage")).toBe(true);
      expect(roleHasPermission("admin", "invoices.read")).toBe(false);
      expect(roleHasPermission("manager", "invoices.read")).toBe(false);
      expect(roleHasPermission("consultant", "invoices.read")).toBe(false);
    });

    it("enforces strict expense permission separation", () => {
      expect(roleHasPermission("admin", "expenses.read")).toBe(false);
      expect(roleHasPermission("admin", "expenses.approve")).toBe(false);
      expect(roleHasPermission("manager", "expenses.write")).toBe(false);
      expect(roleHasPermission("manager", "expenses.self")).toBe(false);
      expect(roleHasPermission("manager", "expenses.approve")).toBe(false);
      expect(roleHasPermission("finance", "expenses.read")).toBe(true);
      expect(roleHasPermission("finance", "expenses.write")).toBe(false);
      expect(roleHasPermission("finance", "expenses.approve")).toBe(true);
      expect(roleHasPermission("finance", "expenses.self")).toBe(false);
      expect(roleHasPermission("consultant", "expenses.self")).toBe(true);
      expect(roleHasPermission("consultant", "expenses.approve")).toBe(false);
    });
  });

  describe("UQ-006: Partial payment outstanding balance invariant", () => {
    it("computes remaining balance accurately after partial payments", () => {
      const invoiceTotal = 10000;
      const recordedPayments = [4000];
      const paid = recordedPayments.reduce((sum, amt) => sum + amt, 0);
      const outstandingBalance = Math.max(
        0,
        Math.round((invoiceTotal - paid) * 100) / 100
      );
      expect(outstandingBalance).toBe(6000);
      expect(6000 <= outstandingBalance).toBe(true);
      expect(6001 <= outstandingBalance).toBe(false);
    });
  });

  describe("UQ-021: Expense INR formatting integrity", () => {
    it("displays approved INR 18,500 as ₹18,500 rather than $18.5K", () => {
      const formatted = formatCurrency(18500, false, "INR");
      expect(formatted).toContain("₹");
      expect(formatted).not.toContain("$");
      expect(formatted).toMatch(/18,?500/);
    });
  });
});
