import type {
  ActiveWeekSnapshot,
  AdvanceRow,
  ApiEnvelope,
  AuditLogEntry,
  AuthUser,
  DailyAnomalyType,
  DailyBalanceDriverSummary,
  DailyBalanceMonthMeta,
  DailyBalanceMonthResponse,
  DailyBalanceRow,
  DispatchEfficiencyMonth,
  DispatchEfficiencyResponse,
  DispatchPayrollPeriod,
  DispatchPayrollResponse,
  DriveIndexEntry,
  DriverMyPayslipsResponse,
  DriverPayslipDetail,
  DriverProfileResponse,
  DriverPromoRecord,
  FleetOverviewResponse,
  LoanRecord,
  LoansAndPromosResponse,
  LoginResponse,
  OverviewPeriod,
  PayslipDailyItem,
  PayslipDeductionItem,
  PortalAction,
  PortalInvitationRecord,
  PortalRole,
  PortalUserRecord,
  RollupPoint,
  SearchIndexResponse,
  SharedDriverPayslipView,
  SystemHealthResponse,
  TopDriverRow,
  WeeklyPayrollMeta,
  WeeklyPayrollResponse,
  WeeklySettingsRow
} from "@shared/types/api";

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

interface MockDriverSeed {
  name: string;
  startDate: string | null;
  rate: number;
  promoPayments: [string | null, string | null, string | null, string | null];
  isTiered?: boolean;
  override?: number | null;
  refund?: number;
  loanDeduction?: number;
}

// 100% synthetic roster — zero real AYOAH names or numbers
const MOCK_DRIVERS: MockDriverSeed[] = [
  { name: "Marcus Vance", startDate: "2026-11-23", rate: 0.95, promoPayments: ["2026-11-28", "2026-12-05", null, null] },
  { name: "Elena Rostova", startDate: "2026-11-30", rate: 0.95, promoPayments: ["2026-12-05", null, null, null], refund: 45 },
  { name: "Devon Brooks", startDate: "2026-08-10", rate: 0.90, promoPayments: ["2026-08-15", "2026-08-22", "2026-08-29", "2026-09-05"], loanDeduction: 150 },
  { name: "Nadia Al-Mansoor", startDate: "2026-06-01", rate: 0.90, promoPayments: [null, null, null, null] },
  { name: "Carlos Mendez", startDate: "2026-11-16", rate: 0.95, promoPayments: ["2026-11-21", "2026-11-28", "2026-12-05", null], loanDeduction: 100 },
  { name: "Priya Nair", startDate: "2026-09-14", rate: 0.90, promoPayments: ["2026-09-19", "2026-09-26", "2026-10-03", "2026-10-10"] },
  { name: "Jordan Blake", startDate: "2026-07-06", rate: 0.90, promoPayments: [null, null, null, null], override: 0.92 },
  { name: "Sofia Morales", startDate: "2026-05-18", rate: 0.85, promoPayments: [null, null, null, null], isTiered: true },
  { name: "Tariq Hassan", startDate: "2026-10-12", rate: 0.90, promoPayments: ["2026-10-17", "2026-10-24", null, null], loanDeduction: 75 },
  { name: "Hannah Sterling", startDate: null, rate: 0.90, promoPayments: [null, null, null, null] }
];

const MONTHS_META: DailyBalanceMonthMeta[] = [
  { monthKey: "2026-12", label: "December 2026", year: 2026, month: 12, fileName: "December - Drivers Daily Balance", modifiedTime: "2026-12-07T22:15:00Z" },
  { monthKey: "2026-11", label: "November 2026", year: 2026, month: 11, fileName: "November - Drivers Daily Balance", modifiedTime: "2026-11-30T23:40:00Z" },
  { monthKey: "2026-10", label: "October 2026", year: 2026, month: 10, fileName: "October - Drivers Daily Balance", modifiedTime: "2026-10-31T23:55:00Z" }
];

const WEEKS_META: WeeklyPayrollMeta[] = [
  { weekKey: "live_2026-12-13", label: "2026-12-07 to 2026-12-13", fileName: "Live In-Progress Estimate (Daily Balance)", payPeriodStart: "2026-12-07", payPeriodEnd: "2026-12-13", saturdayStamp: "2026-12-19", modifiedTime: "2026-12-07T23:00:00Z", isLiveEstimate: true },
  { weekKey: "2026-12-06_wk", label: "2026-11-30 to 2026-12-06", fileName: "AYOAH Weekly Payroll 11-30 to 12-06", payPeriodStart: "2026-11-30", payPeriodEnd: "2026-12-06", saturdayStamp: "2026-12-12", modifiedTime: "2026-12-07T18:10:00Z" },
  { weekKey: "2026-11-29_wk", label: "2026-11-23 to 2026-11-29", fileName: "AYOAH Weekly Payroll 11-23 to 11-29", payPeriodStart: "2026-11-23", payPeriodEnd: "2026-11-29", saturdayStamp: "2026-12-05", modifiedTime: "2026-11-30T16:40:00Z" }
];

function buildSyntheticMonthRows(monthMeta: DailyBalanceMonthMeta): DailyBalanceRow[] {
  const days = monthMeta.month === 12 ? 7 : monthMeta.month === 11 ? 30 : 31;
  const rows: DailyBalanceRow[] = [];
  const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  for (let day = 1; day <= days; day++) {
    const mm = monthMeta.month < 10 ? `0${monthMeta.month}` : `${monthMeta.month}`;
    const dd = day < 10 ? `0${day}` : `${day}`;
    const isoDate = `${monthMeta.year}-${mm}-${dd}`;
    const dt = new Date(monthMeta.year, monthMeta.month - 1, day, 12, 0, 0);
    const rawDateLabel = `${weekdayNames[dt.getDay()]}, ${dd}`;

    for (let idx = 0; idx < MOCK_DRIVERS.length; idx++) {
      // Vary active drivers slightly per day
      if ((day + idx) % 5 === 0) continue;
      const drv = MOCK_DRIVERS[idx];
      const seed = monthMeta.month * 37 + day * 19 + idx * 13;
      const grossFare = round2(210 + (seed % 230) + (idx === 7 ? 80 : 0));
      const tolls = round2(8 + (seed % 22));
      const hours = round2(6.5 + ((seed % 5) * 0.5));
      const trips = (monthMeta.month === 12 && day === 4 && idx === 3) ? 0 : 9 + (seed % 11);
      // Inject 1 realistic high-cash / negative-balance anomaly for QA & visibility
      const isAnomalyHighCash = monthMeta.month === 12 && day === 5 && idx === 1;
      const cash = isAnomalyHighCash ? round2(grossFare * 0.94) : round2(grossFare * (0.1 + ((seed % 4) * 0.05)));
      const creditDebit = (day + idx) % 7 === 0 ? 15 : 0;

      const priceNoToll = round2(grossFare - tolls);
      const effRate = drv.override ?? (drv.isTiered ? 0.85 : drv.rate);
      const balance = round2(priceNoToll * effRate + tolls - cash + creditDebit);
      const anomalies: DailyAnomalyType[] = [];
      if (balance < 0) anomalies.push("NEGATIVE_BALANCE");
      if (grossFare > 0 && cash > grossFare * 0.7) anomalies.push("HIGH_CASH_RATIO");
      if (hours > 0 && trips === 0) anomalies.push("ZERO_TRIP_HOURS");

      rows.push({
        isoDate,
        rawDateLabel,
        driver: drv.name,
        grossFare,
        hours,
        driverAvgPerHour: hours > 0 ? round2(grossFare / hours) : 0,
        cph: hours > 0 ? round2(trips / hours) : 0,
        trips,
        cash,
        tolls,
        creditDebit,
        balance,
        anomalies
      });
    }
  }
  return rows;
}

const ALL_MONTH_ROWS: Record<string, DailyBalanceRow[]> = {
  "2026-10": buildSyntheticMonthRows(MONTHS_META[2]),
  "2026-11": buildSyntheticMonthRows(MONTHS_META[1]),
  "2026-12": buildSyntheticMonthRows(MONTHS_META[0])
};

function buildDailyMonthResponse(monthKey?: string): DailyBalanceMonthResponse {
  const month = MONTHS_META.find((m) => m.monthKey === monthKey) || MONTHS_META[0];
  const rows = ALL_MONTH_ROWS[month.monthKey] || [];

  const drvMap = new Map<string, DailyBalanceDriverSummary>();
  let grossFare = 0, hours = 0, trips = 0, cash = 0, tolls = 0, creditDebit = 0, balance = 0, anomalyCount = 0;

  for (const r of rows) {
    grossFare += r.grossFare;
    hours += r.hours;
    trips += r.trips;
    cash += r.cash;
    tolls += r.tolls;
    creditDebit += r.creditDebit;
    balance += r.balance;
    if (r.anomalies.length > 0) anomalyCount++;

    const cur = drvMap.get(r.driver) || {
      driver: r.driver, daysWorked: 0, grossFare: 0, hours: 0, trips: 0, cash: 0, tolls: 0, creditDebit: 0, balance: 0, avgPerHour: 0
    };
    cur.daysWorked += 1;
    cur.grossFare = round2(cur.grossFare + r.grossFare);
    cur.hours = round2(cur.hours + r.hours);
    cur.trips += r.trips;
    cur.cash = round2(cur.cash + r.cash);
    cur.tolls = round2(cur.tolls + r.tolls);
    cur.creditDebit = round2(cur.creditDebit + r.creditDebit);
    cur.balance = round2(cur.balance + r.balance);
    cur.avgPerHour = cur.hours > 0 ? round2(cur.grossFare / cur.hours) : 0;
    drvMap.set(r.driver, cur);
  }

  const driverSummaries = Array.from(drvMap.values()).sort((a, b) => a.driver.localeCompare(b.driver));
  const totCredit = round2(grossFare);
  const totCash = round2(cash);
  const totBal = round2(balance);

  return {
    month,
    availableMonths: MONTHS_META,
    drivers: driverSummaries.map((d) => d.driver),
    rows,
    driverSummaries,
    totals: {
      grossFare: totCredit,
      hours: round2(hours),
      trips,
      cash: totCash,
      tolls: round2(tolls),
      creditDebit: round2(creditDebit),
      balance: totBal,
      fleetCommission: round2(totCredit - totCash - totBal),
      anomalyCount
    }
  };
}

function buildWeeklyPayrollResponse(weekKey?: string): WeeklyPayrollResponse {
  const defaultFinalWeek = WEEKS_META.find((w) => !w.isLiveEstimate) || WEEKS_META[0];
  const week = weekKey ? WEEKS_META.find((w) => w.weekKey === weekKey) || defaultFinalWeek : defaultFinalWeek;
  const start = week.payPeriodStart || "2026-11-30";
  const end = week.payPeriodEnd || "2026-12-06";

  const combinedRows = [...(ALL_MONTH_ROWS["2026-11"] || []), ...(ALL_MONTH_ROWS["2026-12"] || [])].filter(
    (r) => r.isoDate >= start && r.isoDate <= end
  );

  const advances: AdvanceRow[] = week.isLiveEstimate
    ? []
    : week.weekKey === "2026-12-06_wk"
    ? [
        { driverName: "Marcus Vance", amount: 200, fee: 6, totalDeduction: 206 },
        { driverName: "Tariq Hassan", amount: 150, fee: 4.5, totalDeduction: 154.5 }
      ]
    : [{ driverName: "Devon Brooks", amount: 180, fee: 5.4, totalDeduction: 185.4 }];

  const advByDriver = new Map<string, number>();
  for (const a of advances) {
    advByDriver.set(a.driverName, round2((advByDriver.get(a.driverName) || 0) + a.totalDeduction));
  }

  const settingsRows: WeeklySettingsRow[] = MOCK_DRIVERS.map((drv) => {
    const drvDaily = combinedRows.filter((r) => r.driver === drv.name);
    const gross = round2(drvDaily.reduce((s, r) => s + r.grossFare, 0));
    const tolls = round2(drvDaily.reduce((s, r) => s + r.tolls, 0));
    const priceNoToll = round2(gross - tolls);
    const cash = round2(drvDaily.reduce((s, r) => s + r.cash, 0));
    const cd = round2(drvDaily.reduce((s, r) => s + r.creditDebit, 0));

    let sysRate = drv.rate;
    if (drv.isTiered && priceNoToll > 1000) {
      sysRate = Math.round((((1000 * 0.8 + (priceNoToll - 1000) * 0.9) / priceNoToll) * 10000)) / 10000;
    } else if (drv.isTiered) {
      sysRate = 0.8;
    }

    const effectiveRate = week.isLiveEstimate ? sysRate : drv.override ?? sysRate;
    const driverPay = round2(priceNoToll * effectiveRate);
    const driverTotal = round2(driverPay + tolls);
    const refunds = week.isLiveEstimate ? 0 : drv.refund || 0;
    const rawLoan = drv.loanDeduction || 0;
    const advDed = advByDriver.get(drv.name) || 0;
    const availBeforeLoan = Math.max(0, round2(driverTotal - cash + cd + refunds - advDed));
    const loanDed = week.isLiveEstimate ? Math.min(rawLoan, availBeforeLoan) : rawLoan;
    const driverBalance = round2(driverTotal - cash + cd + refunds - advDed - loanDed);
    const companyFee = round2(gross - driverTotal);
    const usedCount = drv.promoPayments.filter(Boolean).length;

    return {
      driverName: drv.name,
      grossFare: gross,
      tolls,
      priceNoToll,
      systemRate: sysRate,
      driverPay,
      driverTotal,
      cashCollected: cash,
      creditsDebits: cd,
      refundsAdditions: refunds,
      loanDeduction: loanDed,
      driverBalance,
      companyFee,
      promoPaymentsTaken: drv.isTiered ? "Tiered 80/90%" : drv.rate === 0.95 ? `Active (${usedCount}/4)` : "Standard (90%)",
      manualOverridePct: week.isLiveEstimate ? null : drv.override ?? null,
      effectiveRate
    };
  }).filter((r) => !week.isLiveEstimate || r.grossFare > 0);

  const totGross = round2(settingsRows.reduce((s, r) => s + r.grossFare, 0));
  const totTolls = round2(settingsRows.reduce((s, r) => s + r.tolls, 0));
  const totPrice = round2(settingsRows.reduce((s, r) => s + r.priceNoToll, 0));
  const totPay = round2(settingsRows.reduce((s, r) => s + r.driverPay, 0));

  return {
    week,
    availableWeeks: WEEKS_META,
    settingsRows,
    settingsTotals: {
      grossFare: totGross,
      tolls: totTolls,
      priceNoToll: totPrice,
      weightedRate: totPrice > 0 ? Math.round((totPay / totPrice) * 10000) / 10000 : 0,
      driverPay: totPay,
      driverTotal: round2(settingsRows.reduce((s, r) => s + r.driverTotal, 0)),
      cashCollected: round2(settingsRows.reduce((s, r) => s + r.cashCollected, 0)),
      creditsDebits: round2(settingsRows.reduce((s, r) => s + r.creditsDebits, 0)),
      refundsAdditions: round2(settingsRows.reduce((s, r) => s + r.refundsAdditions, 0)),
      loanDeduction: round2(settingsRows.reduce((s, r) => s + r.loanDeduction, 0)),
      driverBalance: round2(settingsRows.reduce((s, r) => s + r.driverBalance, 0)),
      companyFee: round2(settingsRows.reduce((s, r) => s + r.companyFee, 0)),
      overrideCount: settingsRows.filter((r) => r.manualOverridePct !== null).length
    },
    advances,
    advancesTotals: {
      amount: round2(advances.reduce((s, a) => s + a.amount, 0)),
      fee: round2(advances.reduce((s, a) => s + a.fee, 0)),
      totalDeduction: round2(advances.reduce((s, a) => s + a.totalDeduction, 0))
    }
  };
}

function buildDriverPayslip(weekKey: string | undefined, driverName: string): DriverPayslipDetail {
  const payWeek = buildWeeklyPayrollResponse(weekKey);
  const row = payWeek.settingsRows.find((r) => r.driverName === driverName) || payWeek.settingsRows[0];
  const start = payWeek.week.payPeriodStart || "2026-11-30";
  const end = payWeek.week.payPeriodEnd || "2026-12-06";

  const rawDaily = [...(ALL_MONTH_ROWS["2026-11"] || []), ...(ALL_MONTH_ROWS["2026-12"] || [])]
    .filter((r) => r.driver === row.driverName && r.isoDate >= start && r.isoDate <= end)
    .sort((a, b) => a.isoDate.localeCompare(b.isoDate));

  const dailyItems: PayslipDailyItem[] = rawDaily.map((r) => {
    const pNoToll = round2(r.grossFare - r.tolls);
    const dPay = round2(pNoToll * row.effectiveRate);
    const dTot = round2(dPay + r.tolls);
    return {
      isoDate: r.isoDate,
      dayLabel: r.rawDateLabel,
      trips: r.trips,
      grossFare: r.grossFare,
      tolls: r.tolls,
      priceNoToll: pNoToll,
      driverPay: dPay,
      driverTotal: dTot,
      cash: r.cash,
      creditDebit: r.creditDebit,
      balance: r.balance
    };
  });

  const drvAdvances = payWeek.advances.filter((a) => a.driverName === row.driverName);
  const advAmt = round2(drvAdvances.reduce((s, a) => s + a.amount, 0));
  const advFee = round2(drvAdvances.reduce((s, a) => s + a.fee, 0));

  const deductions: PayslipDeductionItem[] = [];
  if (row.cashCollected !== 0) deductions.push({ label: "Cash Collected", category: "cash", amount: -Math.abs(row.cashCollected) });
  if (row.creditsDebits !== 0) deductions.push({ label: "Credits & Debits", category: "credit_debit", amount: row.creditsDebits });
  if (advAmt > 0) deductions.push({ label: "Cash Advances", category: "advance", amount: -Math.abs(advAmt) });
  if (advFee > 0) deductions.push({ label: "Advance Fee (3%)", category: "advance_fee", amount: -Math.abs(advFee) });
  if (row.loanDeduction > 0) deductions.push({ label: "Loan Installment Deduction", category: "loan", amount: -Math.abs(row.loanDeduction) });
  if (row.refundsAdditions !== 0) deductions.push({ label: "Refunds / Additions", category: "refund", amount: row.refundsAdditions });

  return {
    week: payWeek.week,
    driverName: row.driverName,
    activeRate: row.effectiveRate,
    isOverride: row.manualOverridePct !== null,
    promoPaymentsTaken: row.promoPaymentsTaken,
    dailyItems,
    summary: {
      trips: dailyItems.reduce((s, d) => s + d.trips, 0),
      grossFare: row.grossFare,
      tolls: row.tolls,
      priceNoToll: row.priceNoToll,
      driverPay: row.driverPay,
      driverTotal: row.driverTotal,
      cashCollected: row.cashCollected,
      creditsDebits: row.creditsDebits,
      refundsAdditions: row.refundsAdditions,
      advancesAmount: advAmt,
      advancesFee: advFee,
      loanDeduction: row.loanDeduction,
      driverBalance: row.driverBalance,
      companyFee: row.companyFee
    },
    deductions
  };
}

function buildLedgersResponse(): LoansAndPromosResponse {
  const loans: LoanRecord[] = [
    { loanId: "loan_1", driverName: "Devon Brooks", loanDate: "2026-10-05", totalLoan: 1200, weeklyInstallment: 150, paidSoFar: 750, lastPaymentDate: "2026-12-05", lastPaymentAmount: 150, remainingBalance: 450, repaymentPct: 62.5, status: "active", eligibleNextSaturday: true },
    { loanId: "loan_2", driverName: "Carlos Mendez", loanDate: "2026-11-02", totalLoan: 800, weeklyInstallment: 100, paidSoFar: 300, lastPaymentDate: "2026-12-05", lastPaymentAmount: 100, remainingBalance: 500, repaymentPct: 37.5, status: "active", eligibleNextSaturday: true },
    { loanId: "loan_3", driverName: "Tariq Hassan", loanDate: "2026-11-18", totalLoan: 600, weeklyInstallment: 75, paidSoFar: 150, lastPaymentDate: "2026-12-05", lastPaymentAmount: 75, remainingBalance: 450, repaymentPct: 25, status: "active", eligibleNextSaturday: true },
    { loanId: "loan_4", driverName: "Jordan Blake", loanDate: "2026-12-08", totalLoan: 500, weeklyInstallment: 100, paidSoFar: 0, lastPaymentDate: null, lastPaymentAmount: 0, remainingBalance: 500, repaymentPct: 0, status: "active", eligibleNextSaturday: false },
    { loanId: "loan_5", driverName: "Nadia Al-Mansoor", loanDate: "2026-08-01", totalLoan: 900, weeklyInstallment: 150, paidSoFar: 900, lastPaymentDate: "2026-09-19", lastPaymentAmount: 150, remainingBalance: 0, repaymentPct: 100, status: "paid_off", eligibleNextSaturday: false },
    { loanId: "loan_6", driverName: "Priya Nair", loanDate: "2026-09-01", totalLoan: 450, weeklyInstallment: 150, paidSoFar: 450, lastPaymentDate: "2026-10-03", lastPaymentAmount: 150, remainingBalance: 0, repaymentPct: 100, status: "paid_off", eligibleNextSaturday: false }
  ];

  const promos: DriverPromoRecord[] = MOCK_DRIVERS.map((d) => {
    const used = d.promoPayments.filter(Boolean).length;
    const promoStatus = d.isTiered
      ? "TIERED_80_90"
      : !d.startDate
        ? "MISSING_START_DATE"
        : d.rate === 0.95
          ? "ACTIVE_PROMO_95"
          : used >= 4
            ? "STANDARD_90"
            : "EXPIRED_90";
    return {
      driverName: d.name,
      startDate: d.startDate,
      payments: d.promoPayments,
      paymentsUsed: used,
      promoStatus,
      activeRate: d.rate,
      isTiered: Boolean(d.isTiered),
      missingStartDate: !d.startDate
    };
  });

  return {
    refSaturday: "2026-12-12",
    loans,
    loanSummary: {
      totalIssued: 4450,
      totalPaid: 2550,
      totalOutstanding: 1900,
      activeCount: 4,
      paidOffCount: 2
    },
    promos,
    promoSummary: {
      totalDrivers: promos.length,
      activePromoCount: promos.filter((p) => p.promoStatus === "ACTIVE_PROMO_95").length,
      standardCount: promos.filter((p) => p.promoStatus === "STANDARD_90" || p.promoStatus === "EXPIRED_90").length,
      tieredCount: promos.filter((p) => p.isTiered).length,
      missingStartDateCount: promos.filter((p) => p.missingStartDate).length
    }
  };
}

const MOCK_MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MOCK_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

function mockAddDaysIso(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = dt.getUTCMonth() + 1;
  const dd = dt.getUTCDate();
  return `${yy}-${mm < 10 ? "0" : ""}${mm}-${dd < 10 ? "0" : ""}${dd}`;
}

function mockFormatRangeLabel(startIso: string, endIso: string): string {
  const fmt = (iso: string, includeYear: boolean) => {
    const [y, m, d] = iso.split("-");
    const mon = MOCK_MONTH_SHORT[Number(m) - 1] || m;
    return includeYear ? `${mon} ${Number(d)}, ${y}` : `${mon} ${Number(d)}`;
  };
  if (startIso === endIso) return fmt(startIso, true);
  if (startIso.slice(0, 4) === endIso.slice(0, 4)) return `${fmt(startIso, false)} – ${fmt(endIso, true)}`;
  return `${fmt(startIso, true)} – ${fmt(endIso, true)}`;
}

function buildFleetOverviewResponse(
  period: OverviewPeriod = "this_month",
  customRange?: { startDate?: string; endDate?: string }
): FleetOverviewResponse {
  const byDayMap = new Map<string, RollupPoint>();
  const monthlySeries: RollupPoint[] = [];

  for (const mMeta of [...MONTHS_META].reverse()) {
    const rows = ALL_MONTH_ROWS[mMeta.monthKey] || [];
    const dayMap = new Map<string, RollupPoint>();
    for (const r of rows) {
      const d = dayMap.get(r.isoDate) || {
        period: r.isoDate, label: r.isoDate.slice(5),
        totalCredit: 0, cashCollected: 0, driversTotalBalance: 0, trips: 0, hoursWorked: 0, fleetCommission: 0
      };
      d.totalCredit = round2(d.totalCredit + r.grossFare);
      d.cashCollected = round2(d.cashCollected + r.cash);
      d.driversTotalBalance = round2(d.driversTotalBalance + r.balance);
      d.trips += r.trips;
      d.hoursWorked = round2(d.hoursWorked + r.hours);
      d.fleetCommission = round2(d.totalCredit - d.cashCollected - d.driversTotalBalance);
      dayMap.set(r.isoDate, d);
    }
    const mDays = Array.from(dayMap.values()).sort((a, b) => a.period.localeCompare(b.period));
    mDays.forEach((pt) => byDayMap.set(pt.period, pt));

    const mCredit = round2(mDays.reduce((s, d) => s + d.totalCredit, 0));
    const mCash = round2(mDays.reduce((s, d) => s + d.cashCollected, 0));
    const mBal = round2(mDays.reduce((s, d) => s + d.driversTotalBalance, 0));
    monthlySeries.push({
      period: mMeta.monthKey,
      label: mMeta.label.slice(0, 3) + " " + mMeta.year,
      totalCredit: mCredit,
      cashCollected: mCash,
      driversTotalBalance: mBal,
      trips: mDays.reduce((s, d) => s + d.trips, 0),
      hoursWorked: round2(mDays.reduce((s, d) => s + d.hoursWorked, 0)),
      fleetCommission: round2(mCredit - mCash - mBal)
    });
  }

  const dailySeries = Array.from(byDayMap.values()).sort((a, b) => a.period.localeCompare(b.period));
  const allRows = [...(ALL_MONTH_ROWS["2026-10"] || []), ...(ALL_MONTH_ROWS["2026-11"] || []), ...(ALL_MONTH_ROWS["2026-12"] || [])];

  let effectivePeriod: OverviewPeriod = period;
  let normalizedCustomRange: { startDate: string; endDate: string } | null = null;
  let periodLabel = "December 2026";
  let targetRows = ALL_MONTH_ROWS["2026-12"] || [];
  let compareRows = ALL_MONTH_ROWS["2026-11"] || [];
  if (period === "custom") {
    const rawStart = String(customRange?.startDate || "").trim();
    const rawEnd = String(customRange?.endDate || "").trim();
    const validStart = MOCK_ISO_RE.test(rawStart) ? rawStart : "";
    const validEnd = MOCK_ISO_RE.test(rawEnd) ? rawEnd : "";
    if (validStart || validEnd) {
      let start = validStart || validEnd;
      let end = validEnd || validStart;
      if (start > end) {
        const tmp = start;
        start = end;
        end = tmp;
      }
      normalizedCustomRange = { startDate: start, endDate: end };
      periodLabel = mockFormatRangeLabel(start, end);
      const spanDays = Math.max(1, Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1);
      const compareEnd = mockAddDaysIso(start, -1);
      const compareStart = mockAddDaysIso(compareEnd, -(spanDays - 1));
      compareRows = allRows.filter((r) => r.isoDate >= compareStart && r.isoDate <= compareEnd);
      targetRows = allRows.filter((r) => r.isoDate >= start && r.isoDate <= end);
    } else {
      effectivePeriod = "this_month";
    }
  } else if (period === "last_month") {
    periodLabel = "November 2026";
    targetRows = ALL_MONTH_ROWS["2026-11"] || [];
    compareRows = ALL_MONTH_ROWS["2026-10"] || [];
  } else if (period === "last_30_days") {
    periodLabel = "Last 30 Operating Days";
    const dates = dailySeries.map((d) => d.period);
    const rec = new Set(dates.slice(-30));
    const pri = new Set(dates.slice(-60, -30));
    targetRows = allRows.filter((r) => rec.has(r.isoDate));
    compareRows = allRows.filter((r) => pri.has(r.isoDate));
  } else if (period === "this_year") {
    periodLabel = "2026 Year to Date";
    targetRows = allRows;
    compareRows = [];
  } else if (period === "all_time") {
    periodLabel = "All Time";
    targetRows = allRows;
    compareRows = [];
  }

  const sumBucket = (rows: DailyBalanceRow[]) => {
    const gross = round2(rows.reduce((s, r) => s + r.grossFare, 0));
    const cash = round2(rows.reduce((s, r) => s + r.cash, 0));
    const bal = round2(rows.reduce((s, r) => s + r.balance, 0));
    return {
      gross,
      cash,
      bal,
      comm: round2(gross - cash - bal),
      trips: rows.reduce((s, r) => s + r.trips, 0),
      hours: round2(rows.reduce((s, r) => s + r.hours, 0))
    };
  };
  const cur = sumBucket(targetRows);
  const prev = sumBucket(compareRows);
  const pct = (c: number, p: number) => (p ? round2(((c - p) / Math.abs(p)) * 100) : null);

  const byDriver = new Map<string, TopDriverRow>();
  for (const r of targetRows) {
    const d = byDriver.get(r.driver) || {
      driverName: r.driver,
      grossFare: 0,
      cash: 0,
      balance: 0,
      trips: 0,
      hours: 0,
      avgPerHour: 0,
      balancePerHour: 0,
      daysWorked: 0
    };
    d.grossFare = round2(d.grossFare + r.grossFare);
    d.cash = round2(d.cash + r.cash);
    d.balance = round2(d.balance + r.balance);
    d.trips += r.trips;
    d.hours = round2(d.hours + r.hours);
    d.daysWorked += 1;
    d.avgPerHour = d.hours > 0 ? round2(d.grossFare / d.hours) : 0;
    d.balancePerHour = d.hours > 0 ? round2(d.balance / d.hours) : 0;
    byDriver.set(r.driver, d);
  }
  const topDrivers = Array.from(byDriver.values()).sort((a, b) => b.grossFare - a.grossFare);

  const allSums = sumBucket(allRows);
  const yearlySeries: RollupPoint[] = [
    {
      period: "2026",
      label: "2026",
      totalCredit: allSums.gross,
      cashCollected: allSums.cash,
      driversTotalBalance: allSums.bal,
      trips: allSums.trips,
      hoursWorked: allSums.hours,
      fleetCommission: allSums.comm
    }
  ];

  const finalMeta = WEEKS_META.find((w) => !w.isLiveEstimate) || WEEKS_META[0];
  const latestWeek = buildWeeklyPayrollResponse(finalMeta.weekKey);
  const activeWeekSnapshot: ActiveWeekSnapshot = {
    weekKey: latestWeek.week.weekKey,
    label: latestWeek.week.label,
    payPeriodStart: latestWeek.week.payPeriodStart,
    payPeriodEnd: latestWeek.week.payPeriodEnd,
    driverCount: latestWeek.settingsRows.length,
    totalGrossFare: latestWeek.settingsTotals.grossFare,
    totalDriverBalance: latestWeek.settingsTotals.driverBalance,
    totalCompanyFee: latestWeek.settingsTotals.companyFee,
    totalAdvances: latestWeek.advancesTotals.totalDeduction,
    totalLoanDeductions: latestWeek.settingsTotals.loanDeduction
  };

  return {
    period: effectivePeriod,
    periodLabel,
    customRange: normalizedCustomRange,
    kpis: {
      totalCredit: cur.gross,
      cashCollected: cur.cash,
      driversTotalBalance: cur.bal,
      fleetCommission: cur.comm,
      totalTrips: cur.trips,
      totalHours: cur.hours,
      activeLoansOutstanding: 1900,
      activeLoansCount: 4,
      creditDeltaPct: compareRows.length ? pct(cur.gross, prev.gross) : null,
      commissionDeltaPct: compareRows.length ? pct(cur.comm, prev.comm) : null,
      tripsDeltaPct: compareRows.length ? pct(cur.trips, prev.trips) : null
    },
    dailySeries,
    monthlySeries,
    yearlySeries,
    activeWeekSnapshot,
    topDrivers,
    freshness: {
      lastIndexedAt: "2026-12-07T22:20:00Z",
      monthsIndexed: MONTHS_META.length,
      weeksIndexed: WEEKS_META.filter((w) => !w.isLiveEstimate).length,
      latestDailyDate: dailySeries[dailySeries.length - 1]?.period || null,
      activeMonthUpdatedAt: MONTHS_META[0].modifiedTime,
      source: "incremental_daily_balance"
    }
  };
}

function buildSystemHealthResponse(): SystemHealthResponse {
  const driveIndex: DriveIndexEntry[] = [
    ...MONTHS_META.map((m) => ({
      kind: "daily_month" as const,
      key: m.monthKey,
      label: m.label,
      fileIdMasked: "...m" + m.monthKey.slice(-2) + "9x",
      periodStart: `${m.monthKey}-01`,
      periodEnd: null,
      modifiedTime: m.modifiedTime,
      indexedAt: "2026-12-07T22:20:00Z"
    })),
    ...WEEKS_META.map((w) => ({
      kind: "weekly_payroll" as const,
      key: w.weekKey,
      label: w.label,
      fileIdMasked: "..." + w.weekKey.slice(0, 6),
      periodStart: w.payPeriodStart,
      periodEnd: w.payPeriodEnd,
      modifiedTime: w.modifiedTime,
      indexedAt: "2026-12-07T22:20:00Z"
    }))
  ];

  const recentAuditLog: AuditLogEntry[] = [
    { timestamp: "2026-12-07T22:20:04Z", email: "demo.ops@ayoah-sandbox.local", role: "admin", action: "refreshIndex", status: "success", meta: "Rebuilt DriveIndex & cleared cache" },
    { timestamp: "2026-12-07T21:55:11Z", email: "ops.lead@ayoah-sandbox.local", role: "ops", action: "login", status: "success", meta: "Signed in" },
    { timestamp: "2026-12-07T20:14:42Z", email: "unknown@external.test", role: "unknown", action: "login", status: "denied", meta: "Invalid credentials" }
  ];

  return {
    environment: "mock",
    timezone: "America/New_York",
    lastIndexedAt: "2026-12-07T22:20:00Z",
    cacheVersion: "v1765146000",
    driveIndex,
    rollupStats: {
      monthsCached: MONTHS_META.length,
      daysAggregated: 68,
      yearsCovered: [2026]
    },
    recentAuditLog
  };
}

let lastMockSyncedAt = new Date().toISOString();

const MOCK_PORTAL_USERS: PortalUserRecord[] = [
  {
    userId: "sandbox_owner",
    email: "owner.demo@ayoah-sandbox.local",
    displayName: "Fleet Owner (Demo)",
    role: "owner",
    driverName: null,
    createdAt: "2026-10-01T10:00:00Z",
    lastSignInAt: "2026-12-14T19:20:00Z"
  },
  {
    userId: "sandbox_admin",
    email: "demo.ops@ayoah-sandbox.local",
    displayName: "AYOAH Demo Admin",
    role: "admin",
    driverName: null,
    createdAt: "2026-10-05T14:30:00Z",
    lastSignInAt: "2026-12-15T01:05:00Z"
  },
  {
    userId: "sandbox_driver",
    email: "marcus.driver@ayoah-sandbox.local",
    displayName: "Marcus Vance",
    role: "driver",
    driverName: "Marcus Vance",
    createdAt: "2026-11-23T09:00:00Z",
    lastSignInAt: "2026-12-12T18:10:00Z"
  }
];

const MOCK_PORTAL_INVITES: PortalInvitationRecord[] = [
  {
    id: "inv_seed_1",
    email: "ops.lead@ayoah-sandbox.local",
    displayName: "Ops Coordinator",
    role: "ops",
    driverName: null,
    invitedBy: "owner.demo@ayoah-sandbox.local",
    status: "accepted",
    deliveryMethod: "email",
    invitedAt: "2026-12-10T10:15:00Z",
    acceptedAt: "2026-12-10T10:28:00Z",
    revokedAt: null
  },
  {
    id: "inv_seed_2",
    email: "elena.driver@ayoah-sandbox.local",
    displayName: "Elena Rostova",
    role: "driver",
    driverName: "Elena Rostova",
    invitedBy: "owner.demo@ayoah-sandbox.local",
    status: "pending",
    deliveryMethod: "email",
    invitedAt: "2026-12-14T16:40:00Z",
    acceptedAt: null,
    revokedAt: null
  }
];

function buildMockDispatchEfficiency(monthKey?: string): DispatchEfficiencyResponse {
  const targetMeta = MONTHS_META.find((m) => m.monthKey === monthKey) || MONTHS_META[0];
  const daily = buildDailyMonthResponse(targetMeta.monthKey);
  const totalDriverHours = daily.totals.hours;
  const totalTrips = daily.totals.trips;
  const daysInMonth = targetMeta.month === 12 ? 31 : targetMeta.month === 11 ? 30 : 31;
  const standardDispatchHours = targetMeta.month === 12 ? 328 : 495;
  const overtimeHours = targetMeta.month === 12 ? 12 : 18;
  const totalDispatchHours = standardDispatchHours + overtimeHours;
  const fleetDispatchRatio = totalDriverHours > 0 ? Number((totalDispatchHours / totalDriverHours).toFixed(4)) : 0;
  const supportMinsPerRoadHour = round2(fleetDispatchRatio * 60);
  const driverLeverageRatio = totalDispatchHours > 0 ? Number((totalDriverHours / totalDispatchHours).toFixed(2)) : 0;
  const estConcurrentCars = totalDriverHours > 0 ? Number(((totalDriverHours / daysInMonth) / 20).toFixed(2)) : 0;
  const liveCarsPerDispatcher = Number((estConcurrentCars / 1.95).toFixed(2));

  const selectedMonth: DispatchEfficiencyMonth = {
    monthKey: targetMeta.monthKey,
    label: targetMeta.label,
    year: targetMeta.year,
    month: targetMeta.month,
    daysInMonth,
    laborSource: "timesheet",
    laborSourceLabel: `Synthetic Timesheet (${targetMeta.label})`,
    totalDriverHours,
    standardDispatchHours,
    overtimeHours,
    totalDispatchHours,
    fleetDispatchRatio,
    supportMinsPerRoadHour,
    driverLeverageRatio,
    estConcurrentCars,
    liveCarsPerDispatcher,
    operatingWindowHours: 20,
    avgConcurrentDispatchers: 1.95,
    totalTrips,
    drivers: daily.driverSummaries.map((d) => {
      const alloc = round2(d.hours * fleetDispatchRatio);
      return {
        driverName: d.driver,
        driverHours: d.hours,
        shareOfFleetPct: totalDriverHours > 0 ? Number(((d.hours / totalDriverHours) * 100).toFixed(1)) : 0,
        allocatedDispatchHours: alloc,
        completedTrips: d.trips,
        tripsPerDriverHour: d.hours > 0 ? Number((d.trips / d.hours).toFixed(2)) : 0,
        tripsPerDispatchHour: alloc > 0 ? Number((d.trips / alloc).toFixed(2)) : 0
      };
    })
  };

  const ov = buildFleetOverviewResponse();
  const series = ov.monthlySeries.map((m, idx, arr) => {
    const prev = idx > 0 ? arr[idx - 1] : null;
    const momGrowthPct = prev && prev.totalCredit > 0 ? Number((((m.totalCredit - prev.totalCredit) / prev.totalCredit) * 100).toFixed(2)) : null;
    const days = idx === 2 ? 7 : 30;
    const weeks = idx === 2 ? 1 : 4;
    return {
      monthKey: m.period,
      label: m.label,
      grossCredit: m.totalCredit,
      momGrowthPct,
      activeWeeks: weeks,
      activeDays: days,
      avgWeeklyGross: round2(m.totalCredit / weeks),
      avgDailyGross: round2(m.totalCredit / days),
      totalHours: m.hoursWorked,
      totalTrips: m.trips,
      driverAvgHourlyGross: m.hoursWorked > 0 ? round2(m.totalCredit / m.hoursWorked) : 0,
      tripsPerDriverHour: m.hoursWorked > 0 ? Number((m.trips / m.hoursWorked).toFixed(2)) : 0
    };
  });
  const latest = series[series.length - 1];

  return {
    availableMonths: MONTHS_META.map((m) => ({ monthKey: m.monthKey, label: m.label, year: m.year, month: m.month })),
    selectedMonth,
    performanceKpis: {
      monthsAnalyzed: series.length,
      latestMomGrowthPct: latest?.momGrowthPct ?? null,
      avgWeeklyGross: latest?.avgWeeklyGross ?? 0,
      avgDailyGross: latest?.avgDailyGross ?? 0,
      driverAvgHourlyGross: latest?.driverAvgHourlyGross ?? 0,
      tripsPerDriverHour: latest?.tripsPerDriverHour ?? 0,
      series
    }
  };
}

let mockDispatchPeriods: DispatchPayrollPeriod[] = [
  {
    periodKey: "2026-12",
    label: "December 2026",
    sheetName: "December 26",
    modifiedTime: "2026-12-12T18:00:00Z",
    bonusUsdPool: 200,
    usdToEgpRate: 50,
    totalEgpPool: 10000,
    employees: [
      { name: "Layla Dispatch", isDR: false, totalWT: 160, displayWT: 160, totalOT: 12, rate: 110, baseComp: 19240, bonus: 4000, totalComp: 23240, isLeader: true, isExcludedFromBonus: false },
      { name: "Samir Shift", isDR: false, totalWT: 170, displayWT: 170, totalOT: 8, rate: 95, baseComp: 17290, bonus: 2000, totalComp: 19290, isLeader: false, isExcludedFromBonus: false },
      { name: "Rana Ops", isDR: false, totalWT: 168, displayWT: 168, totalOT: 6, rate: 95, baseComp: 16815, bonus: 2000, totalComp: 18815, isLeader: false, isExcludedFromBonus: false },
      { name: "Ziad Trainee", isDR: false, totalWT: 140, displayWT: 140, totalOT: 0, rate: 80, baseComp: 11200, bonus: 2000, totalComp: 13200, isLeader: false, isExcludedFromBonus: false },
      { name: "Fleet Driver Adj", isDR: true, totalWT: 40, displayWT: 20, totalOT: 0, rate: 150, baseComp: 3000, bonus: 0, totalComp: 3000, isLeader: false, isExcludedFromBonus: false }
    ],
    totals: { totalWT: 658, totalOT: 26, baseComp: 67545, bonus: 10000, totalComp: 77545 },
    committedAt: "2026-12-12T18:00:00Z"
  }
];

function buildMockDriverProfile(driverName: string): DriverProfileResponse {
  const ledgers = buildLedgersResponse();
  const targetNorm = driverName.trim().toLowerCase();
  const promo = ledgers.promos.find((p) => p.driverName.toLowerCase() === targetNorm) || null;
  const loans = ledgers.loans.filter((l) => l.driverName.toLowerCase() === targetNorm);

  let totGross = 0;
  let totHours = 0;
  let totTrips = 0;
  let totBalance = 0;

  const monthlyHistory = [...MONTHS_META].reverse().map((mMeta) => {
    const mRows = (ALL_MONTH_ROWS[mMeta.monthKey] || []).filter((r) => r.driver.toLowerCase() === targetNorm);
    const gross = round2(mRows.reduce((s, r) => s + r.grossFare, 0));
    const hours = round2(mRows.reduce((s, r) => s + r.hours, 0));
    const trips = mRows.reduce((s, r) => s + r.trips, 0);
    const cash = round2(mRows.reduce((s, r) => s + r.cash, 0));
    const bal = round2(mRows.reduce((s, r) => s + r.balance, 0));
    totGross = round2(totGross + gross);
    totHours = round2(totHours + hours);
    totTrips += trips;
    totBalance = round2(totBalance + bal);
    return {
      monthKey: mMeta.monthKey,
      label: mMeta.label,
      daysWorked: mRows.length,
      grossFare: gross,
      hours,
      trips,
      cash,
      balance: bal,
      avgPerHour: hours > 0 ? round2(gross / hours) : 0,
      cph: hours > 0 ? round2(trips / hours) : 0
    };
  });

  const finalWeeks = WEEKS_META.filter((w) => !w.isLiveEstimate);
  const recentPayslips = finalWeeks.map((w) => {
    const slip = buildDriverPayslip(w.weekKey, driverName);
    return {
      week: w,
      driverBalance: slip.summary.driverBalance,
      grossFare: slip.summary.grossFare,
      trips: slip.summary.trips
    };
  });

  return {
    driverName,
    promo,
    loans,
    monthlyHistory,
    totals: {
      grossFare: totGross,
      hours: totHours,
      trips: totTrips,
      balance: totBalance,
      avgPerHour: totHours > 0 ? round2(totGross / totHours) : 0,
      cph: totHours > 0 ? round2(totTrips / totHours) : 0
    },
    recentPayslips
  };
}

function buildMockMyPayslips(weekKey?: string, driverName?: string): DriverMyPayslipsResponse {
  const targetDriver = driverName || "Marcus Vance";
  const finalWeeks = WEEKS_META.filter((w) => !w.isLiveEstimate);
  const slip = buildDriverPayslip(weekKey || finalWeeks[0].weekKey, targetDriver);
  const { companyFee: _omit, ...safeSummary } = slip.summary;
  const safeSlip: SharedDriverPayslipView = {
    week: slip.week,
    driverName: slip.driverName,
    activeRate: slip.activeRate,
    isOverride: slip.isOverride,
    promoPaymentsTaken: slip.promoPaymentsTaken,
    dailyItems: slip.dailyItems,
    deductions: slip.deductions,
    summary: safeSummary
  };
  const ledgers = buildLedgersResponse();
  const norm = targetDriver.toLowerCase();
  const activeLoans = ledgers.loans.filter((l) => l.driverName.toLowerCase() === norm && l.status === "active");
  const promo = ledgers.promos.find((p) => p.driverName.toLowerCase() === norm) || null;
  return {
    driverName: targetDriver,
    weeks: finalWeeks,
    selectedPayslip: safeSlip,
    activeLoans,
    promo
  };
}

const DEMO_USER: AuthUser = {
  userId: "sandbox_admin",
  email: "demo.ops@ayoah-sandbox.local",
  displayName: "AYOAH Demo Admin",
  role: "admin"
};

export async function handleMockRequest<T>(
  action: PortalAction,
  payload: Record<string, unknown> = {}
): Promise<ApiEnvelope<T>> {
  const meta = {
    cached: action !== "refreshIndex" && action !== "systemHealth",
    generatedAt: new Date().toISOString(),
    env: "mock" as const,
    syncedAt: lastMockSyncedAt
  };

  if (action === "login") {
    const email = String(payload.email || "").trim().toLowerCase();
    const pass = String(payload.password || "");
    if (!email || !pass) {
      return { ok: false, error: { code: "INVALID_CREDENTIALS", message: "Enter email and password." }, meta };
    }
    const role: PortalRole = email.includes("driver")
      ? "driver"
      : email.includes("ops")
      ? "ops"
      : email.includes("owner")
      ? "owner"
      : "admin";
    const resp: LoginResponse = {
      token: `mock_tok_${role}_2026`,
      expiresAt: new Date(Date.now() + 8 * 3600 * 1000).toISOString(),
      user: {
        userId: `mock_${role}`,
        email,
        displayName: role === "driver" ? "Marcus Vance" : role === "ops" ? "Ops Coordinator" : "Portal Admin",
        role,
        driverName: role === "driver" ? "Marcus Vance" : null
      }
    };
    return { ok: true, data: resp as unknown as T, meta };
  }

  if (action === "demoLogin") {
    const resp: LoginResponse = {
      token: "mock_tok_admin_2026",
      expiresAt: new Date(Date.now() + 8 * 3600 * 1000).toISOString(),
      user: DEMO_USER
    };
    return { ok: true, data: resp as unknown as T, meta };
  }

  if (action === "changePassword") {
    return {
      ok: false,
      error: { code: "FORBIDDEN", message: "Password updates are disabled in sandbox/demo mode." },
      meta
    };
  }

  if (action === "me") {
    return { ok: true, data: { user: DEMO_USER, expiresAt: new Date(Date.now() + 8 * 3600 * 1000).toISOString() } as unknown as T, meta };
  }

  if (action === "refreshSession") {
    return { ok: false, error: { code: "SESSION_EXPIRED", message: "Refresh disabled in mock mode." }, meta };
  }
  if (action === "requestPasswordReset") {
    return {
      ok: true,
      data: {
        sent: true,
        message: "If an account exists for that email, a password reset link has been sent."
      } as unknown as T,
      meta
    };
  }

  if (action === "overview") {
    const reqPeriod = (payload.period as OverviewPeriod) || "this_month";
    return {
      ok: true,
      data: buildFleetOverviewResponse(
        reqPeriod,
        reqPeriod === "custom"
          ? { startDate: payload.startDate as string | undefined, endDate: payload.endDate as string | undefined }
          : undefined
      ) as unknown as T,
      meta
    };
  }
  if (action === "driverProfile") {
    return { ok: true, data: buildMockDriverProfile(String(payload.driverName || "Marcus Vance")) as unknown as T, meta };
  }
  if (action === "searchIndex") {
    const resp: SearchIndexResponse = {
      drivers: MOCK_DRIVERS.map((d) => d.name).sort(),
      months: MONTHS_META.map((m) => ({ monthKey: m.monthKey, label: m.label })),
      weeks: WEEKS_META
    };
    return { ok: true, data: resp as unknown as T, meta };
  }
  if (action === "dailyMonths") return { ok: true, data: MONTHS_META as unknown as T, meta };
  if (action === "dailyBalance") return { ok: true, data: buildDailyMonthResponse(payload.monthKey as string | undefined) as unknown as T, meta };
  if (action === "payrollWeeks") return { ok: true, data: WEEKS_META as unknown as T, meta };
  if (action === "payrollWeek") return { ok: true, data: buildWeeklyPayrollResponse(payload.weekKey as string | undefined) as unknown as T, meta };
  if (action === "driverPayslip") return { ok: true, data: buildDriverPayslip(payload.weekKey as string | undefined, String(payload.driverName || "Marcus Vance")) as unknown as T, meta };
  if (action === "ledgers") return { ok: true, data: buildLedgersResponse() as unknown as T, meta };
  if (action === "systemHealth") return { ok: true, data: buildSystemHealthResponse() as unknown as T, meta };
  if (action === "listUsers") return { ok: true, data: { users: MOCK_PORTAL_USERS } as unknown as T, meta };
  if (action === "upsertPortalUser") {
    const email = String(payload.email || "").trim().toLowerCase();
    const role = (String(payload.role || "ops").toLowerCase() as PortalRole);
    const displayName = String(payload.displayName || email);
    const driverName = payload.driverName ? String(payload.driverName) : null;
    const idx = MOCK_PORTAL_USERS.findIndex((u) => u.email === email);
    const nextRec: PortalUserRecord = {
      userId: idx >= 0 ? MOCK_PORTAL_USERS[idx].userId : `mock_${Date.now()}`,
      email,
      displayName,
      role,
      driverName,
      createdAt: idx >= 0 ? MOCK_PORTAL_USERS[idx].createdAt : new Date().toISOString(),
      lastSignInAt: idx >= 0 ? MOCK_PORTAL_USERS[idx].lastSignInAt : null
    };
    if (idx >= 0) MOCK_PORTAL_USERS[idx] = nextRec;
    else MOCK_PORTAL_USERS.push(nextRec);
    return { ok: true, data: { ...nextRec, mode: idx >= 0 ? "updated" : "created" } as unknown as T, meta };
  }
  if (action === "listInvites") {
    return { ok: true, data: { invites: [...MOCK_PORTAL_INVITES] } as unknown as T, meta };
  }
  if (action === "invitePortalUser") {
    const email = String(payload.email || "").trim().toLowerCase();
    const role = (String(payload.role || "ops").toLowerCase() as PortalRole);
    const displayName = String(payload.displayName || email);
    const driverName = payload.driverName ? String(payload.driverName) : null;
    for (const oldInv of MOCK_PORTAL_INVITES) {
      if (oldInv.email === email && oldInv.status === "pending") {
        oldInv.status = "revoked";
        oldInv.revokedAt = new Date().toISOString();
      }
    }
    const rec: PortalInvitationRecord = {
      id: `inv_${Date.now()}`,
      email,
      displayName,
      role,
      driverName: role === "driver" ? driverName : null,
      invitedBy: "owner.demo@ayoah-sandbox.local",
      status: "pending",
      deliveryMethod: "email",
      invitedAt: new Date().toISOString(),
      acceptedAt: null,
      revokedAt: null
    };
    MOCK_PORTAL_INVITES.unshift(rec);
    const mockTok = btoa(JSON.stringify({ inviteId: rec.id, email }));
    return {
      ok: true,
      data: {
        invitation: rec,
        invitePath: `#/accept-invite?token=${encodeURIComponent(mockTok)}`,
        emailSent: true,
        emailWarning: null
      } as unknown as T,
      meta
    };
  }
  if (action === "revokeInvite") {
    const id = String(payload.inviteId || "");
    const found = MOCK_PORTAL_INVITES.find((i) => i.id === id);
    if (found && found.status === "pending") {
      found.status = "revoked";
      found.revokedAt = new Date().toISOString();
    }
    return { ok: true, data: { revoked: true } as unknown as T, meta };
  }
  if (action === "verifyInviteToken") {
    try {
      const parsed = JSON.parse(atob(String(payload.token || ""))) as { inviteId?: string };
      const inv = MOCK_PORTAL_INVITES.find((i) => i.id === parsed.inviteId && i.status === "pending");
      if (!inv) return { ok: false, error: { code: "INVALID_INVITE", message: "Invalid or expired invite." }, meta };
      return {
        ok: true,
        data: {
          invitationId: inv.id,
          email: inv.email,
          displayName: inv.displayName,
          role: inv.role,
          driverName: inv.driverName
        } as unknown as T,
        meta
      };
    } catch {
      return { ok: false, error: { code: "INVALID_INVITE", message: "Invalid invite token." }, meta };
    }
  }
  if (action === "completeInvite") {
    try {
      const parsed = JSON.parse(atob(String(payload.inviteToken || ""))) as { inviteId?: string };
      const inv = MOCK_PORTAL_INVITES.find((i) => i.id === parsed.inviteId && i.status === "pending");
      if (!inv) return { ok: false, error: { code: "INVALID_INVITE", message: "Invalid or expired invite." }, meta };
      inv.status = "accepted";
      inv.acceptedAt = new Date().toISOString();
      const resp: LoginResponse = {
        token: `mock_tok_${inv.role}_invited`,
        expiresAt: new Date(Date.now() + 8 * 3600 * 1000).toISOString(),
        user: {
          userId: `mock_${inv.id}`,
          email: inv.email,
          displayName: inv.displayName,
          role: inv.role,
          driverName: inv.driverName || null
        }
      };
      return { ok: true, data: resp as unknown as T, meta };
    } catch {
      return { ok: false, error: { code: "INVALID_INVITE", message: "Invalid invite token." }, meta };
    }
  }
  if (action === "dispatchEfficiency") {
    return { ok: true, data: buildMockDispatchEfficiency(payload.monthKey as string | undefined) as unknown as T, meta };
  }
  if (action === "dispatchPayroll") {
    return { ok: true, data: { periods: mockDispatchPeriods } as DispatchPayrollResponse as unknown as T, meta };
  }
  if (action === "exchangeRate") {
    return { ok: true, data: { rate: 49.85, source: "mock", fetchedAt: new Date().toISOString() } as unknown as T, meta };
  }
  if (action === "commitDispatchPayroll") {
    const p = mockDispatchPeriods[0];
    const bonusUsdPool = Number(payload.bonusUsdPool || 0);
    const usdToEgpRate = Number(payload.usdToEgpRate || 50);
    const totalEgpPool = round2(bonusUsdPool * usdToEgpRate);
    const updated: DispatchPayrollPeriod = {
      ...p,
      bonusUsdPool,
      usdToEgpRate,
      totalEgpPool,
      committedAt: new Date().toISOString()
    };
    mockDispatchPeriods = [updated];
    return { ok: true, data: { period: updated, syncedAt: new Date().toISOString() } as unknown as T, meta };
  }
  if (action === "createPayslipShareLink") {
    const wk = String(payload.weekKey || WEEKS_META[0].weekKey);
    const drv = String(payload.driverName || "Marcus Vance");
    const mockTok = btoa(JSON.stringify({ weekKey: wk, driverName: drv, exp: Math.floor(Date.now() / 1000) + 7 * 86400 }));
    return {
      ok: true,
      data: {
        token: mockTok,
        expiresAt: new Date(Date.now() + 7 * 86400 * 1000).toISOString(),
        sharePath: `#/payslip-share?token=${encodeURIComponent(mockTok)}`
      } as unknown as T,
      meta
    };
  }
  if (action === "getSharedPayslip") {
    try {
      const parsed = JSON.parse(atob(String(payload.token || ""))) as { weekKey?: string; driverName?: string; exp?: number };
      const view = buildMockMyPayslips(parsed.weekKey, parsed.driverName).selectedPayslip;
      return {
        ok: true,
        data: { ...view, expiresAt: parsed.exp ? new Date(parsed.exp * 1000).toISOString() : undefined } as unknown as T,
        meta
      };
    } catch {
      return { ok: false, error: { code: "UNAUTHORIZED", message: "Invalid mock share token." }, meta };
    }
  }
  if (action === "myPayslips") {
    return { ok: true, data: buildMockMyPayslips(payload.weekKey as string | undefined, payload.driverName as string | undefined) as unknown as T, meta };
  }
  if (action === "refreshIndex" || action === "syncSupabase") {
    lastMockSyncedAt = new Date().toISOString();
    return {
      ok: true,
      data: {
        indexedMonths: 3,
        indexedWeeks: 2,
        reParsedMonths: 1,
        cachedRollupDays: 68,
        cacheVersion: "v" + Date.now(),
        syncedAt: lastMockSyncedAt,
        refreshedAt: lastMockSyncedAt
      } as unknown as T,
      meta: { ...meta, cached: false, syncedAt: lastMockSyncedAt }
    };
  }

  return { ok: false, error: { code: "BAD_REQUEST", message: `Unknown action: ${action}` }, meta };
}
