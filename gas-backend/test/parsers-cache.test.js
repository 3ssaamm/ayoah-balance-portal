import { describe, it, expect } from "vitest";
import parsers from "../src/Parsers.js";
import cacheMod from "../src/Cache.js";
import syncMod from "../src/SupabaseSync.js";

describe("Parsers.js — A:K Isolation, Merged Dates, Formula-First & Domain Rules", () => {
  it("parses money formats including accounting parentheses", () => {
    expect(parsers.parseMoney("$1,245.50")).toBe(1245.5);
    expect(parsers.parseMoney("($320.25)")).toBe(-320.25);
    expect(parsers.parseMoney("")).toBe(0);
    expect(parsers.parseMoney(450)).toBe(450);
  });

  it("extracts month and year from standard and Unicode-dash filenames", () => {
    expect(parsers.extractMonthAndYearFromFile("October – Drivers Daily Balance", "2026")).toEqual({
      year: 2026,
      monthIndex: 9,
      month: 10,
      monthKey: "2026-10",
      label: "October 2026"
    });
  });

  it("enforces strict A:K isolation (immune to Col M+ pivot headers), forward-fills merged dates, and excludes Total rows", () => {
    const grid = [
      // Cols A..K (0..10) + deliberate Col L empty + Col M..N pivot table trying to corrupt "Driver" and "Gross Fare"!
      ["Date", "Driver", "Gross Fare", "Hours", "Driver Avg/ Hour", "CPH", "Trips", "Cash", "Tolls", "Credit/Debit", "Balance", "", "Driver", "Gross Fare"],
      ["Thursday, 01", "Marcus Vance", "$400.00", 8, 50, 2.0, 16, "$50.00", "$20.00", "$0.00", "$312.00", "", "PIVOT_BOGUS", "$999,999.00"],
      ["", "Elena Rostova", "$300.00", 6, 50, 2.0, 12, "$250.00", "$10.00", "($15.00)", "-$5.00", "", "Total", "$999,999.00"],
      ["", "Total", "$700.00", 14, 50, 2.0, 28, "$300.00", "$30.00", "($15.00)", "$307.00", "", "", ""]
    ];

    const parsed = parsers.parseDailySummaryGrid(grid, 2026, 9); // October 2026
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0].isoDate).toBe("2026-10-01");
    expect(parsed.rows[1].isoDate).toBe("2026-10-01"); // Forward-filled merged date
    expect(parsed.rows[1].driver).toBe("Elena Rostova");
    expect(parsed.rows[1].anomalies).toContain("NEGATIVE_BALANCE");
    expect(parsed.rows[1].anomalies).toContain("HIGH_CASH_RATIO");

    // Verify Total row was excluded and pivot Col M was completely ignored
    expect(parsed.totals.grossFare).toBe(700);
    expect(parsed.totals.cash).toBe(300);
    expect(parsed.totals.balance).toBe(307);
    expect(parsed.totals.fleetCommission).toBe(93); // 700 - 300 - 307
    expect(parsed.dailyRollups).toHaveLength(1);
    expect(parsed.dailyRollups[0].fleetCommission).toBe(93);
  });

  it("parses weekly Settings excluding bottom Total formula row", () => {
    const grid = [
      ["Driver Name", "Gross Fare", "Tolls", "Price no Toll", "System Rate", "Driver Pay", "Driver Total", "Cash Collected", "Credits & Debits", "Refunds / Additions", "Loan Deduction", "Driver Balance", "Company Fee", "Promo Payments Taken", "Manual Override %"],
      ["Marcus Vance", 1000, 50, 950, 0.95, 902.5, 952.5, 100, 0, 25, 0, 877.5, 47.5, "Active (2/4)", ""],
      ["Devon Brooks", 1000, 40, 960, 0.9, 883.2, 923.2, 200, 10, 0, 150, 583.2, 76.8, "Standard", 0.92],
      ["Total", 2000, 90, 1910, 0.9349, 1785.7, 1875.7, 300, 10, 25, 150, 1460.7, 124.3, "", ""]
    ];
    const res = parsers.parseLocalSettingsGrid(grid);
    expect(res.rows).toHaveLength(2);
    expect(res.totals.grossFare).toBe(2000);
    expect(res.totals.driverBalance).toBe(1460.7);
    expect(res.totals.overrideCount).toBe(1);
    expect(res.rows[1].effectiveRate).toBe(0.92);
  });

  it("enforces Master DB 2-Monday promo gate, 4-payment cap, tiered drivers, and loan buffer rule", () => {
    // Reference Saturday: 2026-12-12 -> Two Mondays before is 2026-11-30
    const promoGrid = [
      ["Driver Name", "Starting Date", "Payment 1", "Payment 2", "Payment 3", "Payment 4"],
      ["New Eligible", "12/01/2026", "", "", "", ""], // >= 2026-11-30 -> ACTIVE 95%
      ["Too Old No Stamps", "11/20/2026", "", "", "", ""], // < 2026-11-30 -> EXPIRED 90%
      ["Ongoing Promo", "11/23/2026", "11/28/2026", "12/05/2026", "", ""], // 2/4 within 35d -> ACTIVE 95%
      ["Angel Yoy", "05/01/2026", "", "", "", ""], // Tiered 80/90%
      ["No Start Date", "", "", "", "", ""] // Missing start date warning
    ];

    const promos = parsers.parseMasterPromosGrid(promoGrid, "2026-12-12", ["Angel Yoy"]);
    expect(promos.promos.find(p => p.driverName === "New Eligible").promoStatus).toBe("ACTIVE_PROMO_95");
    expect(promos.promos.find(p => p.driverName === "Too Old No Stamps").promoStatus).toBe("EXPIRED_90");
    expect(promos.promos.find(p => p.driverName === "Ongoing Promo").promoStatus).toBe("ACTIVE_PROMO_95");
    expect(promos.promos.find(p => p.driverName === "Angel Yoy").promoStatus).toBe("TIERED_80_90");
    expect(promos.promos.find(p => p.driverName === "No Start Date").missingStartDate).toBe(true);

    const loansGrid = [
      ["Driver Name", "Loan Date", "Total Loan", "Weekly Installment", "Paid So Far", "Last Payment Date", "Last Payment Amount", "Remaining Balance"],
      ["Devon Brooks", "11/01/2026", 1000, 150, 450, "12/05/2026", 150, 550],
      ["Same Week Loan", "12/10/2026", 500, 100, 0, "", 0, 500], // Loan Saturday = 2026-12-12 -> NOT > refSat 2026-12-12
      ["Paid Off Driver", "08/01/2026", 600, 150, 600, "09/12/2026", 150, 0]
    ];
    const loans = parsers.parseMasterLoansGrid(loansGrid, "2026-12-12");
    expect(loans.loans[0].remainingBalance).toBe(550);
    expect(loans.loans[0].eligibleNextSaturday).toBe(true);
    expect(loans.loans[1].eligibleNextSaturday).toBe(false);
    expect(loans.loans[2].status).toBe("paid_off");
    expect(loans.summary.totalOutstanding).toBe(1050);
  });

  it("aggregates daily rollups into monthly and yearly periods with deltas", () => {
    const daily = [
      { isoDate: "2026-10-01", totalCredit: 1000, cashCollected: 200, driversTotalBalance: 700, trips: 40, hoursWorked: 20, fleetCommission: 100 },
      { isoDate: "2026-11-01", totalCredit: 1500, cashCollected: 300, driversTotalBalance: 1050, trips: 60, hoursWorked: 30, fleetCommission: 150 }
    ];
    const agg = parsers.aggregateRollupsByPeriod(daily);
    expect(agg.monthlySeries).toHaveLength(2);
    expect(agg.yearlySeries).toHaveLength(1);
    expect(agg.totals.totalCredit).toBe(2500);
    expect(agg.totals.fleetCommission).toBe(250);
    expect(agg.totals.creditDeltaPct).toBe(50);
  });

  it("parses monthly Bonus tab (Grand Total, 0.5% Bonus) and handles empty Bonus tab cleanly", () => {
    const bonusGrid = [
      ["Driver", "Total Credit", "Week Period"],
      ["Marcus Vance", "$2,100.00", "2026-12-01 - 2026-12-07"],
      ["Elena Rostova", "$1,900.00", "2026-12-01 - 2026-12-07"],
      ["", "", ""],
      ["Grand Total", "$4,000.00", ""],
      ["0.5% Bonus", "$20.00", ""]
    ];
    const parsed = parsers.parseDailyBonusSheetGrid(bonusGrid);
    expect(parsed.hasBonusSheet).toBe(true);
    expect(parsed.qualifiedEntriesCount).toBe(2);
    expect(parsed.grandTotalCredit).toBe(4000);
    expect(parsed.bonusUsdPool).toBe(20);

    const emptyBonusGrid = [
      ["Driver", "Total Credit", "Week Period"],
      ["No drivers have reached the threshold yet for this period.", "", ""]
    ];
    const parsedEmpty = parsers.parseDailyBonusSheetGrid(emptyBonusGrid);
    expect(parsedEmpty.hasBonusSheet).toBe(true);
    expect(parsedEmpty.bonusUsdPool).toBe(0);
    expect(parsedEmpty.qualifiedEntriesCount).toBe(0);
  });

  it("uses spreadsheet timezone via Utilities.formatDate so Cairo midnight dates do not shift back 1 day", () => {
    const prevUtilities = globalThis.Utilities;
    try {
      globalThis.Utilities = {
        formatDate: (dt, tz) => {
          return new Intl.DateTimeFormat("en-CA", {
            timeZone: tz,
            year: "numeric",
            month: "2-digit",
            day: "2-digit"
          }).format(dt);
        }
      };
      // Midnight 2026-12-14 in Africa/Cairo (UTC+2) = 2026-12-13T22:00:00Z (would shift to Dec 13 in America/New_York)
      const cairoMidnightDec14 = new Date("2026-12-13T22:00:00Z");
      const grid = [
        ["Date", "Driver", "Gross Fare", "Hours", "Driver Avg/ Hour", "CPH", "Trips", "Cash", "Tolls", "Credit/Debit", "Balance"],
        [cairoMidnightDec14, "Marcus Vance", 500, 10, 50, 1.5, 15, 50, 20, 0, 420]
      ];
      const parsed = parsers.parseDailySummaryGrid(grid, 2026, 11, "Africa/Cairo");
      expect(parsed.rows).toHaveLength(1);
      expect(parsed.rows[0].isoDate).toBe("2026-12-14");
      expect(parsed.rows[0].rawDateLabel).toBe("Dec 14");
    } finally {
      if (prevUtilities === undefined) delete globalThis.Utilities;
      else globalThis.Utilities = prevUtilities;
    }
  });
});

describe("Cache.js — Chunked CacheService & Incremental Rollup Planner", () => {
  it("splits and reassembles payloads exceeding chunk limit", () => {
    const mem = new Map();
    const mockCache = {
      put: (k, v) => mem.set(k, v),
      putAll: (obj) => Object.entries(obj).forEach(([k, v]) => mem.set(k, v)),
      get: (k) => mem.get(k) ?? null,
      getAll: (keys) => Object.fromEntries(keys.map(k => [k, mem.get(k)]))
    };

    const bigPayload = { rows: Array.from({ length: 50 }, (_, i) => ({ id: i, driver: "Driver_" + i, note: "x".repeat(40) })) };
    cacheMod.cachePutChunked(mockCache, "big_key", bigPayload, 600, 300);
    expect(mem.size).toBeGreaterThan(2); // Split across manifest + chunks
    const restored = cacheMod.cacheGetChunked(mockCache, "big_key");
    expect(restored).toEqual(bigPayload);
  });

  it("plans incremental rollup sync skipping unmodified historical months", () => {
    const discovered = [
      { key: "2026-12", fileId: "f_dec", modifiedTime: "2026-12-07T12:00:00Z" },
      { key: "2026-11", fileId: "f_nov", modifiedTime: "2026-11-30T23:00:00Z" }
    ];
    const existing = [
      { monthKey: "2026-11", fileId: "f_nov", modifiedTime: "2026-11-30T23:00:00Z", isoDate: "2026-11-01", totalCredit: 500 },
      { monthKey: "2026-12", fileId: "f_dec", modifiedTime: "2026-12-06T12:00:00Z", isoDate: "2026-12-01", totalCredit: 300 }
    ];

    const plan = cacheMod.planIncrementalRollupSync(discovered, existing, false);
    expect(plan.monthsToParse.map(m => m.key)).toEqual(["2026-12"]);
    expect(plan.unchangedRows).toHaveLength(1);
    expect(plan.unchangedRows[0].monthKey).toBe("2026-11");

    // Empty month (0 rollup rows) matching DriveIndex fileId & modifiedTime is skipped cleanly
    const withEmpty = [
      ...discovered,
      { key: "2025-08", fileId: "f_aug", modifiedTime: "2025-09-20T14:49:23Z" }
    ];
    const indexByKey = {
      "2025-08": { key: "2025-08", fileId: "f_aug", modifiedTime: "2025-09-20T14:49:23Z" }
    };
    const planWithEmpty = cacheMod.planIncrementalRollupSync(withEmpty, existing, false, indexByKey);
    expect(planWithEmpty.monthsToParse.map(m => m.key)).toEqual(["2026-12"]);
  });

  it("normalizes Google Sheets auto-parsed Date objects in DriveIndex & FleetRollupCache", () => {
    const fakeSsAdmin = {
      getSheetByName: (name) => {
        if (name === "DriveIndex") {
          return {
            getLastRow: () => 2,
            getRange: () => ({
              getValues: () => [[
                "daily_month",
                new Date("2026-12-01T05:00:00Z"),
                "December 2026",
                "file_123",
                new Date("2026-12-01T05:00:00Z"),
                "",
                "2026-12-07T12:00:00Z",
                "2026-12-07T12:00:00Z"
              ]]
            })
          };
        }
        return {
          getLastRow: () => 2,
          getRange: () => ({
            getValues: () => [[
              new Date("2026-12-01T05:00:00Z"),
              "file_123",
              "2026-12-07T12:00:00Z",
              new Date("2026-12-03T05:00:00Z"),
              1200, 300, 800, 40, 20, 100
            ]]
          })
        };
      }
    };
    const idx = cacheMod.readDriveIndex(fakeSsAdmin);
    expect(idx[0].key).toBe("2026-12");
    expect(idx[0].periodStart).toBe("2026-12-01");
    const roll = cacheMod.readFleetRollupCacheRows(fakeSsAdmin);
    expect(roll[0].monthKey).toBe("2026-12");
    expect(roll[0].isoDate).toBe("2026-12-03");
  });

  it("deduplicates duplicate DriveIndex month files keeping newest modifiedTime and heals mixed FleetRollupCache rows", () => {
    const warnings = [];
    const deduped = cacheMod.deduplicateIndexEntries(
      [
        {
          kind: "daily_month",
          key: "2026-12",
          label: "December 2026",
          fileId: "sheet_old_0bHRf8",
          fileName: "Copy of December 2026 - Drivers Daily Balance",
          modifiedTime: "2026-12-26T11:34:32.845Z"
        },
        {
          kind: "daily_month",
          key: "2026-12",
          label: "December 2026",
          fileId: "sheet_new_-94YLk",
          fileName: "December 2026 - Drivers Daily Balance",
          modifiedTime: "2027-01-01T18:16:35.343Z"
        },
        {
          kind: "daily_month",
          key: "2026-11",
          label: "November 2026",
          fileId: "sheet_nov_111111",
          fileName: "November 2026 - Drivers Daily Balance",
          modifiedTime: "2026-12-01T10:00:00.000Z"
        }
      ],
      warnings
    );

    expect(deduped).toHaveLength(2);
    expect(deduped.find((e) => e.key === "2026-12").fileId).toBe("sheet_new_-94YLk");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("...-94YLk");
    expect(warnings[0]).toContain("...0bHRf8");
    expect(warnings[0]).not.toContain("sheet_old_0bHRf8");

    // Equal timestamps tie-break against "Copy of ..." files
    const tieBroken = cacheMod.deduplicateIndexEntries([
      { kind: "daily_month", key: "2026-10", fileId: "copy_1", fileName: "Copy of October 2026", modifiedTime: "2026-11-01T00:00:00Z" },
      { kind: "daily_month", key: "2026-10", fileId: "orig_1", fileName: "October 2026 - Drivers Daily Balance", modifiedTime: "2026-11-01T00:00:00Z" }
    ]);
    expect(tieBroken).toHaveLength(1);
    expect(tieBroken[0].fileId).toBe("orig_1");

    // Mixed FleetRollupCache (containing rows from BOTH duplicate files for 2026-12) must trigger re-parse
    const mixedRollups = [
      { monthKey: "2026-12", fileId: "sheet_new_-94YLk", modifiedTime: "2027-01-01T18:16:35.343Z", isoDate: "2026-12-01", totalCredit: 1000 },
      { monthKey: "2026-12", fileId: "sheet_old_0bHRf8", modifiedTime: "2026-12-26T11:34:32.845Z", isoDate: "2026-12-01", totalCredit: 900 },
      { monthKey: "2026-11", fileId: "sheet_nov_111111", modifiedTime: "2026-12-01T10:00:00.000Z", isoDate: "2026-11-02", totalCredit: 500 }
    ];
    const plan = cacheMod.planIncrementalRollupSync(deduped, mixedRollups, false);
    expect(plan.monthsToParse.map((m) => m.key)).toEqual(["2026-12"]);
    expect(plan.unchangedRows.map((r) => r.monthKey)).toEqual(["2026-11"]);

    // deduplicateRollupRows purges superseded fileIds & duplicate isoDates so aggregateRollupsByPeriod never double-counts
    const cleaned = cacheMod.deduplicateRollupRows(mixedRollups, {
      "2026-12": "sheet_new_-94YLk",
      "2026-11": "sheet_nov_111111"
    });
    expect(cleaned).toHaveLength(2);
    expect(cleaned.find((r) => r.isoDate === "2026-12-01").totalCredit).toBe(1000);
  });

  it("deduplicates SupabaseSync upsert payloads by single and composite conflict keys", () => {
    const dedupedMonths = syncMod.dedupeRecordsByKey(
      [
        { month_key: "2026-12", modified_time: "2026-12-26T11:34:32Z", payload: { ver: "old" } },
        { month_key: "2026-12", modified_time: "2027-01-01T18:16:35Z", payload: { ver: "new" } },
        { month_key: "2026-11", modified_time: "2026-12-01T10:00:00Z", payload: { ver: "nov" } }
      ],
      (r) => r.month_key,
      (r) => r.modified_time
    );
    expect(dedupedMonths).toHaveLength(2);
    expect(dedupedMonths.find((r) => r.month_key === "2026-12").payload.ver).toBe("new");

    const dedupedPayslips = syncMod.dedupeRecordsByKey(
      [
        { week_key: "2026-12-27_wk1", driver_name: "Driver A", payload: { v: 1 } },
        { week_key: "2026-12-27_wk1", driver_name: "Driver A", payload: { v: 2 } },
        { week_key: "2026-12-27_wk1", driver_name: "Driver B", payload: { v: 1 } }
      ],
      (r) => r.week_key + "\u0000" + r.driver_name
    );
    expect(dedupedPayslips).toHaveLength(2);
    expect(dedupedPayslips.find((r) => r.driver_name === "Driver A").payload.v).toBe(2);

    expect(syncMod.dedupeStringKeys(["2026-12", "2026-12", "2026-11", ""])).toEqual(["2026-12", "2026-11"]);
  });
});
