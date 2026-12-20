import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CurrencyRepairPanel } from "./CurrencyRepairPanel";

const mockMutate = vi.fn();
let mockCanApprove = true;

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    can: (perm: string) => (perm === "billing.approve" ? mockCanApprove : false),
  }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      timeEntries: {
        quarantinedCurrency: { invalidate: vi.fn() },
        list: { invalidate: vi.fn() },
      },
    }),
    timeEntries: {
      quarantinedCurrency: {
        useQuery: () => ({
          data: [
            {
              id: "entry-1",
              consultantId: "cons-1",
              consultantName: "Priya Iyer",
              projectId: "proj-1",
              projectName: "AI Safety Retainer",
              workDate: "2026-12-14",
              hours: 8,
              status: "Submitted",
              billingRateSnapshot: 100,
              entryCurrency: "INR",
              consultantCurrency: "USD",
              projectCurrency: "INR",
              classification: "consultant_project_mismatch",
              reason:
                "Consultant currency (USD) does not match project currency (INR).",
              currencyQuarantined: true,
            },
          ],
          isLoading: false,
        }),
      },
      repairCurrency: {
        useMutation: () => ({
          mutate: mockMutate,
          isPending: false,
        }),
      },
    },
  },
}));

describe("CurrencyRepairPanel (jsdom + RTL)", () => {
  beforeEach(() => {
    mockMutate.mockReset();
    mockCanApprove = true;
  });

  it("hides quarantined queue when user lacks billing.approve permission", () => {
    mockCanApprove = false;
    const { container } = render(<CurrencyRepairPanel />);
    expect(container.firstChild).toBeNull();
  });

  it("renders quarantined entry details and enforces explicit conversion evidence", async () => {
    const user = userEvent.setup();
    render(<CurrencyRepairPanel />);

    expect(
      screen.getByText(/Quarantined Currency Integrity Queue \(1\)/i)
    ).toBeInTheDocument();
    expect(screen.getByText("Priya Iyer")).toBeInTheDocument();
    expect(screen.getByText(/INR \/ USD \/ INR/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Repair/i }));
    expect(
      screen.getByRole("dialog", { name: /Audited Currency Repair/i })
    ).toBeInTheDocument();

    // Switch to explicit conversion
    await user.selectOptions(
      screen.getByLabelText(/Resolution Option/i),
      "explicit_conversion"
    );

    // Fill reason and valid fields
    await user.type(screen.getByLabelText(/Exchange Rate \*/i), "1");
    await user.type(
      screen.getByLabelText(/Exchange Rate Source \*/i),
      "RBI Reference Rate"
    );
    await user.type(
      screen.getByLabelText(/Audit Reason \*/i),
      "Verify 1:1 guard blocks parity"
    );
    await user.click(screen.getByRole("button", { name: /Save Resolution/i }));

    // 1:1 exchange rate between USD and INR must be rejected client-side
    expect(
      await screen.findByText(/Refusing 1:1 exchange rate/i)
    ).toBeInTheDocument();
    expect(mockMutate).not.toHaveBeenCalled();

    // Replace rate with valid market rate and confirm checkbox
    const rateInput = screen.getByLabelText(/Exchange Rate \*/i);
    await user.clear(rateInput);
    await user.type(rateInput, "84.5");
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: /Save Resolution/i }));

    await waitFor(() => {
      expect(mockMutate).toHaveBeenCalledWith(
        expect.objectContaining({
          timeEntryId: "entry-1",
          resolution: "explicit_conversion",
          sourceCurrency: "USD",
          targetCurrency: "INR",
          exchangeRate: 84.5,
          exchangeRateSource: "RBI Reference Rate",
          confirmed: true,
        })
      );
    });
  });
});
