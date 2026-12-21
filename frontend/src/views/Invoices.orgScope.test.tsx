import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import Invoices from "./Invoices";

let mockUser: { role: string; organizationId: string | null } = {
  role: "superadmin",
  organizationId: null,
};
const mockListUseQuery = vi.fn((..._args: unknown[]) => ({
  data: { items: [] },
  isLoading: false,
}));
const mockMetricsUseQuery = vi.fn((..._args: unknown[]) => ({
  data: undefined,
  isLoading: false,
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: mockUser,
    can: (perm: string) =>
      mockUser.role === "superadmin" ||
      (mockUser.role === "finance" &&
        (perm === "invoices.read" || perm === "invoices.manage")),
  }),
}));

vi.mock("@/components/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="app-shell">{children}</div>
  ),
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      invoices: {
        list: { invalidate: vi.fn() },
        metrics: { invalidate: vi.fn() },
      },
    }),
    invoices: {
      list: { useQuery: (...args: unknown[]) => mockListUseQuery(...args) },
      metrics: { useQuery: (...args: unknown[]) => mockMetricsUseQuery(...args) },
      listPayments: { useQuery: () => ({ data: [], isLoading: false }) },
      create: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      generateFromTime: {
        useMutation: () => ({ mutate: vi.fn(), isPending: false }),
      },
      updateStatus: {
        useMutation: () => ({ mutate: vi.fn(), isPending: false }),
      },
      correctDates: {
        useMutation: () => ({ mutate: vi.fn(), isPending: false }),
      },
      recordPayment: {
        useMutation: () => ({ mutate: vi.fn(), isPending: false }),
      },
      delete: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
    },
    organizations: {
      current: { useQuery: () => ({ data: null }) },
    },
  },
}));

describe("UQ-020: Invoices org-scope UI guard (jsdom + RTL)", () => {
  beforeEach(() => {
    mockListUseQuery.mockClear();
    mockMetricsUseQuery.mockClear();
  });

  it("hides financial action buttons and disables queries for unscoped superadmin", () => {
    mockUser = { role: "superadmin", organizationId: null };
    render(
      <Invoices
        period="this-month"
        onPeriodChange={vi.fn()}
        clients={[]}
        projects={[]}
      />
    );

    expect(
      screen.queryByRole("button", { name: /Create Invoice/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Generate from Time/i })
    ).not.toBeInTheDocument();
    expect(mockListUseQuery).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ enabled: false })
    );
    expect(mockMetricsUseQuery).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ enabled: false })
    );
  });

  it("shows financial action buttons and enables queries for org-scoped finance user", () => {
    mockUser = { role: "finance", organizationId: "org-123" };
    render(
      <Invoices
        period="this-month"
        onPeriodChange={vi.fn()}
        clients={[]}
        projects={[]}
      />
    );

    expect(
      screen.getByRole("button", { name: /Create Invoice/i })
    ).toBeInTheDocument();
    expect(mockListUseQuery).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ enabled: true })
    );
    expect(mockMetricsUseQuery).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ enabled: true })
    );
  });
});
