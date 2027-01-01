import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { MemoryRouter } from "react-router-dom";
import type { DailyBalanceMonthResponse } from "@shared/types/api";
import { dedupeSelectOptions } from "../utils/selectOptions";
import { ErrorBoundary } from "../components/ui/ErrorBoundary";
import { ayoahMantineTheme } from "../theme/mantineTheme";
import { DriverDrawerProvider } from "../context/DriverDrawerContext";

const mockCallPortalApi = vi.fn();
const mockGetCachedPortalData = vi.fn();

vi.mock("../api/client", () => ({
  callPortalApi: (...args: unknown[]) => mockCallPortalApi(...args),
  getCachedPortalData: (...args: unknown[]) => mockGetCachedPortalData(...args)
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: {
      userId: "u_owner",
      email: "owner@ayoahgo.com",
      displayName: "Owner",
      role: "owner"
    },
    token: "tok_test",
    isAuthenticated: true,
    hasRole: () => true
  })
}));

import { DailyBalancesPage } from "../pages/DailyBalancesPage";

describe("dedupeSelectOptions", () => {
  it("removes empty and duplicate option values while preserving order", () => {
    const result = dedupeSelectOptions([
      { value: "2027-01", label: "January 2027" },
      { value: "2026-12", label: "December 2026" },
      { value: "2026-12", label: "December 2026 (Duplicate)" },
      { value: "  ", label: "Blank" },
      { value: "2026-11", label: "November 2026" }
    ]);

    expect(result).toEqual([
      { value: "2027-01", label: "January 2027" },
      { value: "2026-12", label: "December 2026" },
      { value: "2026-11", label: "November 2026" }
    ]);
  });
});

describe("DailyBalancesPage duplicate option safety", () => {
  beforeEach(() => {
    mockCallPortalApi.mockReset();
    mockGetCachedPortalData.mockReset();
    mockGetCachedPortalData.mockReturnValue(null);
  });

  it("renders cleanly without crashing when API returns duplicate availableMonths and drivers", async () => {
    const payload: DailyBalanceMonthResponse = {
      month: {
        monthKey: "2027-01",
        label: "January 2027",
        year: 2027,
        month: 1,
        fileName: "January - Drivers Daily Balance",
        modifiedTime: "2026-12-31T19:25:21.109Z"
      },
      availableMonths: [
        {
          monthKey: "2027-01",
          label: "January 2027",
          year: 2027,
          month: 1,
          fileName: "January - Drivers Daily Balance",
          modifiedTime: "2026-12-31T19:25:21.109Z"
        },
        {
          monthKey: "2026-12",
          label: "December 2026",
          year: 2026,
          month: 12,
          fileName: "December - Drivers Daily Balance",
          modifiedTime: "2027-01-01T18:16:35.343Z"
        },
        {
          monthKey: "2026-12",
          label: "December 2026",
          year: 2026,
          month: 12,
          fileName: "AYOAH Drivers Daily Balance - December",
          modifiedTime: "2026-12-26T11:34:32.845Z"
        }
      ],
      drivers: ["Driver A", "Driver A", "Driver B"],
      rows: [],
      driverSummaries: [],
      totals: {
        grossFare: 0,
        hours: 0,
        trips: 0,
        cash: 0,
        tolls: 0,
        creditDebit: 0,
        balance: 0,
        fleetCommission: 0,
        anomalyCount: 0
      }
    };

    mockCallPortalApi.mockResolvedValue({
      ok: true,
      data: payload,
      meta: { cached: false, generatedAt: "2027-01-01T18:55:00Z", env: "production" }
    });

    render(
      <MantineProvider theme={ayoahMantineTheme}>
        <DriverDrawerProvider>
          <MemoryRouter initialEntries={["/daily-balances"]}>
            <DailyBalancesPage refreshKey={0} />
          </MemoryRouter>
        </DriverDrawerProvider>
      </MantineProvider>
    );

    await waitFor(() => {
      expect(screen.getByText("Monthly Daily Balances")).toBeInTheDocument();
    });
    expect(screen.getByRole("textbox", { name: "Select Month" })).toHaveValue("January 2027");
    expect(screen.getByText("No matching records found.")).toBeInTheDocument();
  });
});

describe("ErrorBoundary", () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  it("catches render errors and displays friendly recovery UI without leaking raw exception details", () => {
    function BrokenChild(): JSX.Element {
      throw new Error("Combobox: Duplicate options are not supported [2026-12]");
    }

    render(
      <ErrorBoundary>
        <BrokenChild />
      </ErrorBoundary>
    );

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Unable to display this page")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Reload Page/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Back to Overview/i })).toBeInTheDocument();
    expect(screen.queryByText(/Combobox/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Duplicate options/i)).not.toBeInTheDocument();
  });
});
