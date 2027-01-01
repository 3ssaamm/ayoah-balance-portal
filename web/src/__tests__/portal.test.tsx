import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import type { FleetOverviewResponse, LoansAndPromosResponse, WeeklyPayrollResponse } from "@shared/types/api";
import { handleMockRequest } from "../api/mockProvider";
import { invalidatePortalCache } from "../api/client";
import { resolveTheme } from "../context/ThemeContext";
import { ayoahMantineTheme } from "../theme/mantineTheme";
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
      <MantineProvider theme={ayoahMantineTheme}>
        <DataTable
          rows={sample}
          rowKey={(r) => r.name}
          searchFilter={(r, q) => r.name.toLowerCase().includes(q)}
          columns={[
            { key: "name", header: "Name", sortValue: (r) => r.name, render: (r) => r.name },
            { key: "val", header: "Value", sortValue: (r) => r.val, render: (r) => r.val }
          ]}
        />
      </MantineProvider>
    );

    const input = screen.getByPlaceholderText("Search...");
    fireEvent.change(input, { target: { value: "alp" } });
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.queryByText("Zara")).not.toBeInTheDocument();
  });
});

describe("App — Demo Login & Ops Role Navigation", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    invalidatePortalCache();
    window.location.hash = "#/";
  });

  it("signs in via Live Demo button, offers Keep me signed in + Forgot password, and hides System Health for ops", async () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: /Sign in to Operations/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/Keep me signed in/i)).toBeChecked();
    expect(screen.getByRole("button", { name: /Forgot password\?/i })).toBeInTheDocument();
    expect(screen.queryByText(/Read-Only v1/i)).not.toBeInTheDocument();

    // Sign in as ops via email/pass
    fireEvent.change(screen.getByLabelText(/Work Email/i), { target: { value: "ops@ayoah-sandbox.local" } });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: "pass123" } });
    fireEvent.click(screen.getByRole("button", { name: /^Sign In$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Fleet Executive Overview/i)).toBeInTheDocument();
    });

    // Ops should see Daily Balances, Weekly Payroll, and single Dispatch tab, but NOT Loans & Promos sidebar tab or System Health
    expect(screen.getAllByText(/Weekly Payroll/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/^Dispatch$/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Loans & Promos/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Dispatch Efficiency/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/System Health/i)).not.toBeInTheDocument();

    // Clicking Dispatch as ops goes directly to Dispatch Efficiency without showing Payroll & Bonus tab
    fireEvent.click(screen.getAllByText(/^Dispatch$/i)[0]);
    await waitFor(() => {
      expect(screen.getByText(/Driver Leverage Ratio/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Payroll & Bonus/i)).not.toBeInTheDocument();
  });

  it("scopes driver logins to My Weekly Payslips with clean week formatting and Loan/Promo cards", async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText(/Work Email/i), { target: { value: "driver@ayoah-sandbox.local" } });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: "pass123" } });
    fireEvent.click(screen.getByRole("button", { name: /^Sign In$/i }));

    await waitFor(() => {
      expect(screen.getByText(/My Weekly Payslips/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/My Active Loan/i)).toBeInTheDocument();
    expect(screen.getByText(/My Payout Rate & 95% Promo Status/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Nov 30 – Dec 6, 2026/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Fleet Overview/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Dispatch$/i)).not.toBeInTheDocument();
  });

  it("verifies period Overview, 360 Driver Drawer, sticky 8/14-col Payroll + Live Estimate, single Dispatch tab, and Invite tracker", async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText(/Work Email/i), { target: { value: "owner@ayoah-sandbox.local" } });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: "pass123" } });
    fireEvent.click(screen.getByRole("button", { name: /^Sign In$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Fleet Executive Overview/i)).toBeInTheDocument();
    });

    // Overview has period selector + Top Drivers leaderboard
    expect(screen.getByRole("button", { name: /^This Month$/i })).toBeInTheDocument();
    expect(screen.getByText(/Top Drivers —/i)).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /Gross \$\/Hr/i })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /Bal \$\/Hr/i })).toBeInTheDocument();

    // Clicking a driver name in Top Drivers opens the 360° Driver Profile Drawer
    fireEvent.click(screen.getByRole("button", { name: /Sofia Morales/i }));
    await waitFor(() => {
      expect(screen.getByText(/Driver 360° Profile/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Close driver profile/i }));

    // Clicking Latest Weekly Payroll snapshot navigates directly to Weekly Payroll
    fireEvent.click(screen.getByText(/View Weekly Payroll/i));
    await waitFor(() => {
      expect(screen.getByText(/Weekly Payroll & Payslips/i)).toBeInTheDocument();
    });

    // 8-col compact mode by default + toggle to 14 columns + Live Current Week estimate jump
    expect(screen.getByRole("button", { name: /Full Audit \(14 cols\)/i })).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: /^Tolls$/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Full Audit \(14 cols\)/i }));
    expect(screen.getByRole("columnheader", { name: /^Tolls$/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Live Current Week/i }));
    await waitFor(() => {
      expect(screen.getByText(/LIVE ESTIMATE · FROM DAILY BALANCE/i)).toBeInTheDocument();
    });

    // Embedded Loans & Promos tab inside Weekly Payroll
    fireEvent.click(screen.getByRole("button", { name: /Loans & Promos/i }));
    await waitFor(() => {
      expect(screen.getByText(/Master DB: Loans & Promos/i)).toBeInTheDocument();
    });

    // Daily Balances groups by weekday + date, no Flags & no Anomalies Only
    fireEvent.click(screen.getAllByText(/Daily Balances/i)[0]);
    await waitFor(() => {
      expect(screen.getByText(/Monthly Daily Balances/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Tuesday, Dec 1, 2026/i)).toBeInTheDocument();
    expect(screen.queryByText(/Anomalies Only/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: /Flags/i })).not.toBeInTheDocument();

    // Single Dispatch nav opens Payroll & Bonus by default with no Commit button
    fireEvent.click(screen.getAllByText(/^Dispatch$/i)[0]);
    await waitFor(() => {
      expect(screen.getByText(/Dispatcher Payroll & EGP Bonus Calculator/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Commit Payroll & Sync Sheet/i)).not.toBeInTheDocument();
    const usdInput = screen.getByLabelText(/Bonus Pool \(USD\)/i);
    fireEvent.change(usdInput, { target: { value: "400" } });
    expect(screen.getAllByText(/E£20,000\.00/i).length).toBeGreaterThan(0);

    // Switch to Efficiency inside Dispatch tab -> no Overtime Simulator & renders (i) info tooltip
    fireEvent.click(screen.getByRole("button", { name: /^Efficiency$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Driver Leverage Ratio/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Interactive Overtime \/ Adjustment Simulator/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Explain Driver Leverage Ratio/i }));
    expect(screen.getByText(/Total Driver Road Hours ÷ Total Dispatch Hours/i)).toBeInTheDocument();

    // System Health shows Send Invite form (no temp password) & Sent Invitations table
    fireEvent.click(screen.getAllByText(/System Health/i)[0]);
    await waitFor(() => {
      expect(screen.getByText(/Sent Invitations/i)).toBeInTheDocument();
    });
    expect(screen.queryByPlaceholderText(/Temporary password/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Send Invite/i })).toBeInTheDocument();
  });

  it("supports picking a custom date range on Fleet Overview", async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText(/Work Email/i), { target: { value: "owner@ayoah-sandbox.local" } });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: "pass123" } });
    fireEvent.click(screen.getByRole("button", { name: /^Sign In$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Fleet Executive Overview/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Custom date range/i }));
    const startInput = await screen.findByLabelText("Start date");
    const endInput = screen.getByLabelText("End date");
    fireEvent.change(startInput, { target: { value: "2026-12-01" } });
    fireEvent.change(endInput, { target: { value: "2026-12-05" } });
    fireEvent.click(screen.getByRole("button", { name: /^Apply$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Top Drivers — Dec 1 – Dec 5, 2026/i)).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /Custom date range/i })).toHaveTextContent(/Dec 1 – Dec 5/i);
  });

  it("renders the AYOAH A mark inside the collapsed sidebar expand button", async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText(/Work Email/i), { target: { value: "owner@ayoah-sandbox.local" } });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: "pass123" } });
    fireEvent.click(screen.getByRole("button", { name: /^Sign In$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Fleet Executive Overview/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Minimize sidebar/i }));
    const expandBtn = await screen.findByRole("button", { name: /Expand sidebar/i });
    const logoImg = expandBtn.querySelector("img");
    expect(logoImg).not.toBeNull();
    expect(logoImg?.getAttribute("alt")).toBe("AYOAH");
    expect(logoImg?.getAttribute("src")).toBeTruthy();
  });
});
