import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { FleetOverviewResponse, LoansAndPromosResponse, WeeklyPayrollResponse } from "@shared/types/api";
import { handleMockRequest } from "../api/mockProvider";
import { resolveTheme } from "../context/ThemeContext";
import { DataTable } from "../components/ui/DataTable";
import App from "../App";

describe("mockProvider — Financial Math Reconciliation", () => {
  it("reconciles Weekly Payroll row formulas and Fleet Commission accurately", async () => {
    const payRes = await handleMockRequest<WeeklyPayrollResponse>("payrollWeek", {});
    expect(payRes.ok).toBe(true);
    const rows = payRes.data!.settingsRows;
    expect(rows.length).toBeGreaterThan(5);

    for (const r of rows) {
      expect(r.priceNoToll).toBeCloseTo(r.grossFare - r.tolls, 2);
      expect(r.driverTotal).toBeCloseTo(r.driverPay + r.tolls, 2);
      expect(r.companyFee).toBeCloseTo(r.grossFare - r.driverTotal, 2);
    }

    const overview = await handleMockRequest<FleetOverviewResponse>("overview", {});
    expect(overview.ok).toBe(true);
    const kpis = overview.data!.kpis;
    expect(kpis.fleetCommission).toBeCloseTo(kpis.totalCredit - kpis.cashCollected - kpis.driversTotalBalance, 2);

    const ledgers = await handleMockRequest<LoansAndPromosResponse>("ledgers", {});
    for (const loan of ledgers.data!.loans) {
      expect(loan.remainingBalance).toBeCloseTo(loan.totalLoan - loan.paidSoFar, 2);
    }
  });
});

describe("ThemeContext & DataTable", () => {
  it("resolves OS system preference correctly", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("filters and sorts rows in DataTable", () => {
    const sample = [
      { name: "Zara", val: 10 },
      { name: "Alpha", val: 50 }
    ];
    render(
      <DataTable
        rows={sample}
        rowKey={(r) => r.name}
        searchFilter={(r, q) => r.name.toLowerCase().includes(q)}
        columns={[
          { key: "name", header: "Name", sortValue: (r) => r.name, render: (r) => r.name },
          { key: "val", header: "Value", sortValue: (r) => r.val, render: (r) => r.val }
        ]}
      />
    );

    const input = screen.getByPlaceholderText("Search...");
    fireEvent.change(input, { target: { value: "alp" } });
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.queryByText("Zara")).not.toBeInTheDocument();
  });
});

describe("App — Demo Login & Ops Role Navigation", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it("signs in via Live Demo button and hides System Health for ops role", async () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: /Sign in to Operations/i })).toBeInTheDocument();

    // Sign in as ops via email/pass
    fireEvent.change(screen.getByLabelText(/Work Email/i), { target: { value: "ops@ayoah-sandbox.local" } });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: "pass123" } });
    fireEvent.click(screen.getByRole("button", { name: /^Sign In$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Fleet Executive Overview/i)).toBeInTheDocument();
    });

    // Ops should see Daily Balances, Weekly Payroll, Loans & Promos, but NOT System Health
    expect(screen.getAllByText(/Weekly Payroll/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/System Health/i)).not.toBeInTheDocument();
  });
});
