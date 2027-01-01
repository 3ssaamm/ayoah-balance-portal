import { describe, it, expect } from "vitest";
import analytics from "../src/DispatchAnalyticsService.js";
import paySvc from "../src/DispatchPayrollService.js";
import privateDispatch from "../../dispatch-sync/src/Code.js";

describe("DispatchAnalyticsService.js — V2 Pillar D Dispatch Efficiency & Performance KPIs", () => {
  it("computes exact calendar dispatch hours (M/T/W/F=36, Thu=26, Sat=10, Sun=0 with Nour 6h/day)", () => {
    // December 2026: 31 days (4 Sun, 4 Mon, 5 Tue, 5 Wed, 5 Thu, 4 Fri, 4 Sat)
    // Hours = 4*36 + 5*36 + 5*36 + 5*26 + 4*36 + 4*10 = 144 + 180 + 180 + 130 + 144 + 40 = 818
    const decHrs = analytics.computeCalendarDispatchHours(2026, 12);
    expect(decHrs).toBe(818);

    // Partial in-progress month Dec 1..14, 2026 has 10 weekdays * 6h = 60h for Nour
    expect(analytics.computeFixedNourMonthHours(2026, 12, 14)).toBe(60);
  });

  it("parses Working Time sheet columns (WT, OT, DR) and computes efficiency ratios", () => {
    const grid = [
      ["Date", "Layla WT", "Layla OT", "Samir WT", "Samir OT", "DriverPool DR", "MANAGEMENT SUMMARY", "Extra"],
      ["Dec 1", 8, 1, 8, 0, 10, "ignored", ""],
      ["TOTAL", 160, 12, 170, 8, 40, 999, ""],
      ["Hour Rate", 110, "", 95, "", 150, "", ""],
      ["Compensation", 19240, "", 17290, "", 3000, "", ""]
    ];
    const parsed = analytics.parseWorkingTimeSheetTab(grid, "December 26");
    expect(parsed.employees.length).toBe(3);
    expect(parsed.employees[0].totalWT).toBe(160);
    expect(parsed.employees[0].totalOT).toBe(12);
    expect(parsed.employees[2].isDR).toBe(true);
    expect(parsed.employees[2].baseComp).toBe(3000);

    const monthEff = analytics.computeDispatchEfficiencyMonth(
      {
        month: { monthKey: "2026-12", label: "December 2026", year: 2026, month: 12 },
        totals: { hours: 1000, trips: 2000 },
        driverSummaries: [
          { driver: "Driver A", hours: 600, trips: 1200 },
          { driver: "Driver B", hours: 400, trips: 800 }
        ]
      },
      { standardHours: 480, overtimeHours: 20, source: "timesheet", label: "Timesheet" }
    );

    expect(monthEff.totalDispatchHours).toBe(500);
    expect(monthEff.fleetDispatchRatio).toBe(0.5);
    expect(monthEff.supportMinsPerRoadHour).toBe(30);
    expect(monthEff.driverLeverageRatio).toBe(2);
    expect(monthEff.drivers[0].allocatedDispatchHours).toBe(300);
    expect(monthEff.drivers[0].shareOfFleetPct).toBe(60);
  });

  it("supports case-insensitive Working Time labels, fallback row summing without TOTAL, and dispatcherBreakdown", () => {
    const grid = [
      ["Date", "Muhammad wt", "Muhammad ot", "Drivers dr", "management summary"],
      ["Dec 1", 10, 1, 20, ""],
      ["Dec 2", 8, 0, 10, ""],
      ["hour rate", 80, "", 25, ""],
      ["compensation", 1480, "", 375, ""]
    ];
    const parsed = analytics.parseWorkingTimeSheetTab(grid, "December 26");
    expect(parsed.employees).toHaveLength(2);
    expect(parsed.employees[0].totalWT).toBe(18);
    expect(parsed.employees[0].totalOT).toBe(1);
    expect(parsed.employees[1].isDR).toBe(true);
    expect(parsed.employees[1].totalWT).toBe(30);

    const eff = analytics.computeDispatchEfficiencyMonth(
      { month: { monthKey: "2026-12", label: "December 2026", year: 2026, month: 12 }, totals: { hours: 100, trips: 200 }, driverSummaries: [] },
      {
        standardHours: 200,
        overtimeHours: 1,
        source: "timesheet",
        label: "Timesheet",
        dispatcherBreakdown: [
          { name: "Muhammad", regularHours: 18, overtimeHours: 1, totalHours: 19, source: "Timesheet" },
          { name: "Nour", regularHours: 182, overtimeHours: 0, totalHours: 182, source: "Fixed Schedule (9h/weekday)" }
        ]
      }
    );
    expect(eff.dispatcherBreakdown).toHaveLength(2);
    expect(eff.dispatcherBreakdown[0].name).toBe("Muhammad");
  });

  it("computes rolling Performance-Reports KPI benchmarks cleanly", () => {
    const kpis = analytics.computeRollingPerformanceKpis([
      { monthKey: "2026-10", isoDate: "2026-10-05", totalCredit: 10000, hoursWorked: 200, trips: 400 },
      { monthKey: "2026-11", isoDate: "2026-11-02", totalCredit: 12000, hoursWorked: 240, trips: 480 }
    ]);
    expect(kpis.monthsAnalyzed).toBe(2);
    expect(kpis.latestMomGrowthPct).toBe(20);
    expect(kpis.driverAvgHourlyGross).toBe(50);
    expect(kpis.tripsPerDriverHour).toBe(2);
  });
});

describe("DispatchPayrollService.js — V2 Pillar E EGP Bonus Distribution", () => {
  it("distributes 2x shares to leaders, 1x to dispatchers, 0 to DR & excluded staff", () => {
    const res = paySvc.computeDispatchPayrollWithBonus(
      [
        { name: "Nour", isDR: false, totalWT: 160, totalOT: 0, rate: 100, baseComp: 16000 },
        { name: "Muhammad", isDR: false, totalWT: 160, totalOT: 10, rate: 100, baseComp: 17500 },
        { name: "Mariam", isDR: false, totalWT: 150, totalOT: 0, rate: 90, baseComp: 13500 },
        { name: "Mohanad", isDR: false, totalWT: 140, totalOT: 0, rate: 90, baseComp: 12600 },
        { name: "DriversAdj", isDR: true, totalWT: 40, totalOT: 0, rate: 150, baseComp: 3000 }
      ],
      { bonusUsdPool: 200, usdToEgpRate: 50, leaders: ["nour", "muhammad"], excluded: ["mohanad"] }
    );
    // Shares: Nour(2) + Muhammad(2) + Mariam(1) = 5 shares -> EGP 10,000 / 5 = EGP 2,000/share
    expect(res.totalEgpPool).toBe(10000);
    expect(res.employees[0].bonus).toBe(4000);
    expect(res.employees[1].bonus).toBe(4000);
    expect(res.employees[2].bonus).toBe(2000);
    expect(res.employees[3].bonus).toBe(0); // excluded
    expect(res.employees[4].bonus).toBe(0); // DR
    expect(res.employees[4].displayWT).toBe(20);
    expect(res.totals.bonus).toBe(10000);
  });

  it("auto-adds self-calculated Nour with 2x leader bonus when Nour is absent from Working Time", () => {
    const res = paySvc.computeDispatchPayrollWithBonus(
      [
        { name: "Muhammad", isDR: false, totalWT: 160, totalOT: 0, rate: 80, baseComp: 12800 },
        { name: "Mariam", isDR: false, totalWT: 140, totalOT: 0, rate: 50, baseComp: 7000 }
      ],
      { bonusUsdPool: 100, usdToEgpRate: 50, leaders: ["nour", "muhammad"], excluded: ["mohanad"] }
    );
    // Nour (self-calc, 2 shares) + Muhammad (2 shares) + Mariam (1 share) = 5 shares -> E£5,000 / 5 = E£1,000/share
    const nour = res.employees.find((e) => e.name === "Nour");
    expect(nour).toBeDefined();
    expect(nour.isSelfCalculated).toBe(true);
    expect(nour.isLeader).toBe(true);
    expect(nour.bonus).toBe(2000);
    expect(nour.totalComp).toBe(2000);
    expect(res.totals.bonus).toBe(5000);
  });
});

describe("dispatch-sync/src/Code.js — Private Working Hours Parser", () => {
  it("parses exact December 26 grid with currency strings, OT, and DR rows", () => {
    expect(privateDispatch.normalizeSheetMonthKey("December 26")).toBe("2026-12");
    expect(privateDispatch.normalizeSheetMonthKey("January 27")).toBe("2027-01");
    expect(privateDispatch.normalizeSheetMonthKey("Settings")).toBeNull();

    const grid = [
      ["Date", "Muhammad WT", "Muhammad OT", "Mariam WT", "Mariam OT", "Abdulrahman DR", "", "MANAGEMENT SUMMARY"],
      ["Tuesday,  1", "0.0", "0.0", "6.0", "0.0", "3", "", "ignored"],
      ["TOTAL", "205.0", "7.5", "126.0", "3.5", "60", "", "999"],
      ["Hour Rate", "£83.14", "", "£46.19", "", "£25.00", "", ""],
      ["Compensation", "£17,667.44", "", "£5,981.52", "", "£1,500.00", "", ""]
    ];

    const parsed = privateDispatch.parseWorkingTimeSheetTab(grid, "December 26");
    expect(parsed.employees).toHaveLength(3);
    expect(parsed.employees[0]).toEqual({
      name: "Muhammad",
      totalWT: 205,
      totalOT: 7.5,
      rate: 83.14,
      baseComp: 17667.44,
      isDR: false
    });
    expect(parsed.employees[1]).toEqual({
      name: "Mariam",
      totalWT: 126,
      totalOT: 3.5,
      rate: 46.19,
      baseComp: 5981.52,
      isDR: false
    });
    expect(parsed.employees[2]).toEqual({
      name: "Abdulrahman",
      totalWT: 60,
      totalOT: 0,
      rate: 25,
      baseComp: 1500,
      isDR: true
    });
  });
});
