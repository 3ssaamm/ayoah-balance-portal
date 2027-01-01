import type {
  AuthUser,
  DailyBalanceMonthMeta,
  DailyBalanceMonthResponse,
  DispatchEfficiencyMonth,
  DispatchPayrollPeriod,
  DriverPayslipDetail,
  DriverProfileResponse,
  DriverPromoRecord,
  FleetOverviewResponse,
  LoanRecord,
  LoansAndPromosResponse,
  OverviewPeriod,
  PayslipDailyItem,
  PayslipDeductionItem,
  PortalInvitationRecord,
  PortalRole,
  PortalUserRecord,
  RollupPoint,
  SharedDriverPayslipView,
  SystemHealthResponse,
  TopDriverRow,
  WeeklyPayrollMeta,
  WeeklyPayrollResponse,
  WeeklySettingsRow
} from "../../shared/types/api";
import type { WorkerEnv } from "./index";

const ALLOWED_ROLES = new Set<PortalRole>(["owner", "admin", "ops", "dispatcher", "driver"]);

function roundToTwo(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function roundToFour(n: number): number {
  return Math.round((Number(n) || 0) * 10000) / 10000;
}

function addDaysIso(iso: string, deltaDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || "").trim());
  if (!m) return iso;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = dt.getUTCMonth() + 1;
  const dd = dt.getUTCDate();
  return `${yy}-${mm < 10 ? "0" : ""}${mm}-${dd < 10 ? "0" : ""}${dd}`;
}

function mondayOfWeekIso(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || "").trim());
  if (!m) return iso;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const day = dt.getUTCDay(); // 0=Sun..6=Sat
  const offsetToMon = day === 0 ? -6 : 1 - day;
  return addDaysIso(iso, offsetToMon);
}

function pctDelta(cur: number, prev: number): number | null {
  if (!prev || Math.abs(prev) < 0.01) return null;
  return roundToTwo(((cur - prev) / Math.abs(prev)) * 100);
}

const SHORT_MONTH_LABELS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
];

const TECHNICAL_ERROR_PATTERN =
  /\{[\s\S]*"code"|"hint"|"details"|ON CONFLICT|SQLSTATE|PGRST|portal_[a-z_]+|Upsert\s+\w+\s+failed|Prune\s+\w+\s+failed|failed\s*\(5\d\d\)/i;

export function sanitizeGatewayError(
  err: { code?: string; message?: string } | undefined,
  fallbackCode: string,
  fallbackMessage: string
): { code: string; message: string } {
  const code = String(err?.code || fallbackCode).trim() || fallbackCode;
  const rawMessage = String(err?.message || "").trim();
  if (!rawMessage || TECHNICAL_ERROR_PATTERN.test(rawMessage)) {
    if (rawMessage) {
      console.error(`[worker-proxy] Suppressed technical upstream error (${code}):`, rawMessage);
    }
    return { code, message: fallbackMessage };
  }
  return { code, message: rawMessage };
}

function parseTimestampMs(iso?: string | null): number {
  if (!iso) return 0;
  const ms = Date.parse(String(iso));
  return Number.isNaN(ms) ? 0 : ms;
}

export function dedupeAvailableMonths(months: DailyBalanceMonthMeta[] | undefined): DailyBalanceMonthMeta[] {
  const byKey = new Map<string, DailyBalanceMonthMeta>();
  for (const m of months || []) {
    const key = String(m?.monthKey || "").trim();
    if (!key) continue;
    const prev = byKey.get(key);
    if (!prev || parseTimestampMs(m.modifiedTime) >= parseTimestampMs(prev.modifiedTime)) {
      byKey.set(key, {
        monthKey: key,
        label: String(m.label || key),
        year: Number(m.year || 0),
        month: Number(m.month || 0),
        fileName: String(m.fileName || ""),
        modifiedTime: String(m.modifiedTime || "")
      });
    }
  }
  return Array.from(byKey.values()).sort((a, b) => b.monthKey.localeCompare(a.monthKey));
}

function dedupeAvailableWeeks(weeks: WeeklyPayrollMeta[] | undefined): WeeklyPayrollMeta[] {
  const byKey = new Map<string, WeeklyPayrollMeta>();
  for (const w of weeks || []) {
    const key = String(w?.weekKey || "").trim();
    if (!key) continue;
    const prev = byKey.get(key);
    if (!prev || parseTimestampMs(w.modifiedTime) >= parseTimestampMs(prev.modifiedTime)) {
      byKey.set(key, w);
    }
  }
  return Array.from(byKey.values());
}

function formatMonthShortLabel(monthKey: string, year: number, monthOneBased: number): string {
  const short = SHORT_MONTH_LABELS[monthOneBased - 1];
  return short ? `${short} ${year}` : monthKey;
}

function normalizeDriverSpaces(raw: string): string {
  return String(raw || "").trim().replace(/\s+/g, " ");
}

function countMiddleInitials(tokens: string[]): number {
  let count = 0;
  for (let i = 1; i < tokens.length - 1; i++) {
    if (tokens[i].replace(/\./g, "").length === 1) count++;
  }
  return count;
}

function driverCoreKey(nameLower: string): string {
  const tokens = nameLower.split(" ").filter(Boolean);
  if (tokens.length <= 2) return nameLower;
  const kept = tokens.filter((tok, idx) => idx === 0 || idx === tokens.length - 1 || tok.replace(/\./g, "").length > 1);
  return kept.join(" ");
}

export interface DriverAliasResolver {
  canonicalize: (rawName: string) => string;
  getAliasesLower: (name: string) => Set<string>;
  getAliasStrings: (name: string) => string[];
}

/**
 * Pure data-driven resolver that merges split historical driver names across sheets:
 * 1) Multi-word names differing only by a middle initial (e.g., "Sam K Rivera" -> "Sam Rivera").
 * 2) Single-word first names that map unambiguously to exactly one multi-word full name.
 * Leaves ambiguous shared first names unmerged to prevent false positives.
 */
export function buildDriverAliasResolver(monthlyDocs: DailyBalanceMonthResponse[]): DriverAliasResolver {
  const statsByLower = new Map<string, { count: number; casingCounts: Map<string, number> }>();

  const recordName = (raw: string, isRow: boolean) => {
    const clean = normalizeDriverSpaces(raw);
    if (!clean) return;
    const lower = clean.toLowerCase();
    let entry = statsByLower.get(lower);
    if (!entry) {
      entry = { count: 0, casingCounts: new Map<string, number>() };
      statsByLower.set(lower, entry);
    }
    if (isRow) entry.count += 1;
    entry.casingCounts.set(clean, (entry.casingCounts.get(clean) || 0) + (isRow ? 1 : 0));
  };

  for (const doc of monthlyDocs || []) {
    for (const d of doc?.drivers || []) {
      recordName(d, false);
    }
    for (const r of doc?.rows || []) {
      recordName(r.driver, true);
    }
  }

  const preferredDisplayForLower = (lower: string): string => {
    const entry = statsByLower.get(lower);
    if (!entry) return lower;
    let best = lower;
    let bestCount = -1;
    for (const [variant, cnt] of entry.casingCounts.entries()) {
      if (cnt > bestCount) {
        best = variant;
        bestCount = cnt;
      }
    }
    return best;
  };

  // Step 1: Group multi-word names by coreKey (ignoring 1-char middle initials)
  const multiGroups = new Map<string, string[]>();
  const singleLowers: string[] = [];

  for (const lower of statsByLower.keys()) {
    const tokens = lower.split(" ").filter(Boolean);
    if (tokens.length >= 2) {
      const core = driverCoreKey(lower);
      const list = multiGroups.get(core) || [];
      list.push(lower);
      multiGroups.set(core, list);
    } else if (tokens.length === 1) {
      singleLowers.push(lower);
    }
  }

  const canonicalByLower = new Map<string, string>();
  const canonicalMultiByFirstToken = new Map<string, Set<string>>();

  for (const variants of multiGroups.values()) {
    variants.sort((a, b) => {
      const ca = statsByLower.get(a)?.count || 0;
      const cb = statsByLower.get(b)?.count || 0;
      if (cb !== ca) return cb - ca;
      const ma = countMiddleInitials(a.split(" "));
      const mb = countMiddleInitials(b.split(" "));
      if (ma !== mb) return ma - mb;
      return a.length - b.length;
    });
    const canonicalName = preferredDisplayForLower(variants[0]);
    const firstToken = variants[0].split(" ")[0];
    const bucket = canonicalMultiByFirstToken.get(firstToken) || new Set<string>();
    bucket.add(canonicalName);
    canonicalMultiByFirstToken.set(firstToken, bucket);

    for (const v of variants) {
      canonicalByLower.set(v, canonicalName);
    }
  }

  // Step 2: Map single-word first names only when they uniquely match one canonical full name
  for (const singleLower of singleLowers) {
    const matches = canonicalMultiByFirstToken.get(singleLower);
    if (matches && matches.size === 1) {
      const [onlyMatch] = matches;
      canonicalByLower.set(singleLower, onlyMatch);
    } else {
      canonicalByLower.set(singleLower, preferredDisplayForLower(singleLower));
    }
  }

  // Build reverse lookup maps for Driver 360 profile & payslip queries
  const aliasesByCanonicalLower = new Map<string, Set<string>>();
  const aliasStringsByCanonicalLower = new Map<string, Set<string>>();

  for (const [lower, canonical] of canonicalByLower.entries()) {
    const canonLower = canonical.toLowerCase();
    const lowerSet = aliasesByCanonicalLower.get(canonLower) || new Set<string>();
    lowerSet.add(canonLower);
    lowerSet.add(lower);
    aliasesByCanonicalLower.set(canonLower, lowerSet);

    const strSet = aliasStringsByCanonicalLower.get(canonLower) || new Set<string>();
    strSet.add(canonical);
    strSet.add(preferredDisplayForLower(lower));
    const entry = statsByLower.get(lower);
    if (entry) {
      for (const variant of entry.casingCounts.keys()) {
        strSet.add(variant);
      }
    }
    aliasStringsByCanonicalLower.set(canonLower, strSet);
  }

  const canonicalize = (rawName: string): string => {
    const clean = normalizeDriverSpaces(rawName);
    if (!clean) return "";
    return canonicalByLower.get(clean.toLowerCase()) || clean;
  };

  const getAliasesLower = (name: string): Set<string> => {
    const canon = canonicalize(name);
    const canonLower = canon.toLowerCase();
    const existing = aliasesByCanonicalLower.get(canonLower);
    if (existing) return new Set(existing);
    return canonLower ? new Set([canonLower]) : new Set();
  };

  const getAliasStrings = (name: string): string[] => {
    const canon = canonicalize(name);
    const canonLower = canon.toLowerCase();
    const existing = aliasStringsByCanonicalLower.get(canonLower);
    if (existing) return Array.from(existing);
    return canon ? [canon] : [];
  };

  return { canonicalize, getAliasesLower, getAliasStrings };
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isoDiffDays(startIso: string, endIso: string): number {
  const s = Date.parse(`${startIso}T00:00:00Z`);
  const e = Date.parse(`${endIso}T00:00:00Z`);
  if (Number.isNaN(s) || Number.isNaN(e)) return 0;
  return Math.round((e - s) / 86400000);
}

function formatIsoRangeLabel(startIso: string, endIso: string): string {
  const fmt = (iso: string, includeYear: boolean) => {
    const [y, m, d] = iso.split("-");
    const mon = SHORT_MONTH_LABELS[Number(m) - 1] || m;
    const day = Number(d);
    return includeYear ? `${mon} ${day}, ${y}` : `${mon} ${day}`;
  };
  if (startIso === endIso) return fmt(startIso, true);
  const sameYear = startIso.slice(0, 4) === endIso.slice(0, 4);
  if (sameYear) {
    return `${fmt(startIso, false)} – ${fmt(endIso, true)}`;
  }
  return `${fmt(startIso, true)} – ${fmt(endIso, true)}`;
}

export function computeOverviewForPeriod(
  snapshot: FleetOverviewResponse,
  monthlyDocs: DailyBalanceMonthResponse[],
  period: OverviewPeriod,
  customRange?: { startDate?: string; endDate?: string }
): FleetOverviewResponse {
  // Deduplicate monthly docs by monthKey (keep newest modifiedTime) and sort ascending
  const byMonthKey = new Map<string, DailyBalanceMonthResponse>();
  for (const doc of monthlyDocs || []) {
    if (!doc?.month?.monthKey) continue;
    const key = doc.month.monthKey;
    const prevDoc = byMonthKey.get(key);
    if (!prevDoc || parseTimestampMs(doc.month.modifiedTime) >= parseTimestampMs(prevDoc.month.modifiedTime)) {
      byMonthKey.set(key, doc);
    }
  }
  const sortedMonths = Array.from(byMonthKey.values()).sort((a, b) =>
    a.month.monthKey.localeCompare(b.month.monthKey)
  );

  if (sortedMonths.length === 0) {
    return {
      ...snapshot,
      period,
      periodLabel: "All Time",
      topDrivers: snapshot.topDrivers || []
    };
  }

  // Reconcile dailySeries, monthlySeries, and yearlySeries directly from the same deduplicated
  // portal_daily_months documents used for KPI cards so chart tooltips and KPI cards always match 100%.
  const dailyMap = new Map<
    string,
    { gross: number; cash: number; bal: number; trips: number; hours: number }
  >();
  const monthlySeries: RollupPoint[] = [];
  const yearlyMap = new Map<
    string,
    { gross: number; cash: number; bal: number; comm: number; trips: number; hours: number }
  >();

  for (const m of sortedMonths) {
    const mRows = m.rows || [];
    if (!mRows.length) continue;

    let mGross = 0;
    let mCash = 0;
    let mBal = 0;
    let mTrips = 0;
    let mHours = 0;

    for (const r of mRows) {
      mGross += r.grossFare;
      mCash += r.cash;
      mBal += r.balance;
      mTrips += r.trips;
      mHours += r.hours;

      if (r.isoDate) {
        const d = dailyMap.get(r.isoDate) || { gross: 0, cash: 0, bal: 0, trips: 0, hours: 0 };
        d.gross += r.grossFare;
        d.cash += r.cash;
        d.bal += r.balance;
        d.trips += r.trips;
        d.hours += r.hours;
        dailyMap.set(r.isoDate, d);
      }
    }

    const rGross = roundToTwo(mGross);
    const rCash = roundToTwo(mCash);
    const rBal = roundToTwo(mBal);
    const rComm = roundToTwo(rGross - rCash - rBal);
    const rTrips = Math.round(mTrips);
    const rHours = roundToTwo(mHours);

    monthlySeries.push({
      period: m.month.monthKey,
      label: formatMonthShortLabel(m.month.monthKey, m.month.year, m.month.month),
      totalCredit: rGross,
      cashCollected: rCash,
      driversTotalBalance: rBal,
      trips: rTrips,
      hoursWorked: rHours,
      fleetCommission: rComm
    });

    const yearKey = String(m.month.year);
    const y = yearlyMap.get(yearKey) || { gross: 0, cash: 0, bal: 0, comm: 0, trips: 0, hours: 0 };
    y.gross += rGross;
    y.cash += rCash;
    y.bal += rBal;
    y.comm += rComm;
    y.trips += rTrips;
    y.hours += rHours;
    yearlyMap.set(yearKey, y);
  }

  const dailySeries: RollupPoint[] = Array.from(dailyMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([isoDate, d]) => {
      const credit = roundToTwo(d.gross);
      const cash = roundToTwo(d.cash);
      const bal = roundToTwo(d.bal);
      return {
        period: isoDate,
        label: isoDate.slice(5),
        totalCredit: credit,
        cashCollected: cash,
        driversTotalBalance: bal,
        trips: Math.round(d.trips),
        hoursWorked: roundToTwo(d.hours),
        fleetCommission: roundToTwo(credit - cash - bal)
      };
    });

  const yearlySeries: RollupPoint[] = Array.from(yearlyMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([yearKey, y]) => ({
      period: yearKey,
      label: yearKey,
      totalCredit: roundToTwo(y.gross),
      cashCollected: roundToTwo(y.cash),
      driversTotalBalance: roundToTwo(y.bal),
      trips: Math.round(y.trips),
      hoursWorked: roundToTwo(y.hours),
      fleetCommission: roundToTwo(y.comm)
    }));

  const latestMonth = sortedMonths[sortedMonths.length - 1] || null;
  const prevMonth = sortedMonths.length >= 2 ? sortedMonths[sortedMonths.length - 2] : null;
  const prevPrevMonth = sortedMonths.length >= 3 ? sortedMonths[sortedMonths.length - 3] : null;

  let effectivePeriod: OverviewPeriod = period;
  let normalizedCustomRange: { startDate: string; endDate: string } | null = null;
  let periodLabel = "All Time";
  let targetRows = sortedMonths.flatMap((m) => m.rows || []);
  let compareRows: typeof targetRows = [];

  if (period === "custom") {
    const rawStart = String(customRange?.startDate || "").trim();
    const rawEnd = String(customRange?.endDate || "").trim();
    const validStart = ISO_DATE_RE.test(rawStart) ? rawStart : "";
    const validEnd = ISO_DATE_RE.test(rawEnd) ? rawEnd : "";
    if (validStart || validEnd) {
      let start = validStart || validEnd;
      let end = validEnd || validStart;
      if (start > end) {
        const tmp = start;
        start = end;
        end = tmp;
      }
      normalizedCustomRange = { startDate: start, endDate: end };
      periodLabel = formatIsoRangeLabel(start, end);
      const spanDays = Math.max(1, isoDiffDays(start, end) + 1);
      const compareEnd = addDaysIso(start, -1);
      const compareStart = addDaysIso(compareEnd, -(spanDays - 1));
      compareRows = targetRows.filter((r) => r.isoDate >= compareStart && r.isoDate <= compareEnd);
      targetRows = targetRows.filter((r) => r.isoDate >= start && r.isoDate <= end);
    } else {
      effectivePeriod = "this_month";
    }
  }

  if (effectivePeriod === "this_month" && latestMonth) {
    periodLabel = latestMonth.month.label;
    targetRows = latestMonth.rows || [];
    compareRows = prevMonth ? prevMonth.rows || [] : [];
  } else if (effectivePeriod === "last_month" && prevMonth) {
    periodLabel = prevMonth.month.label;
    targetRows = prevMonth.rows || [];
    compareRows = prevPrevMonth ? prevPrevMonth.rows || [] : [];
  } else if (effectivePeriod === "last_30_days") {
    const allDates = Array.from(new Set(targetRows.map((r) => r.isoDate))).sort();
    const recent30 = new Set(allDates.slice(-30));
    const prior30 = new Set(allDates.slice(-60, -30));
    periodLabel = "Last 30 Operating Days";
    compareRows = targetRows.filter((r) => prior30.has(r.isoDate));
    targetRows = targetRows.filter((r) => recent30.has(r.isoDate));
  } else if (effectivePeriod === "this_year") {
    const targetYear = latestMonth ? latestMonth.month.year : new Date().getUTCFullYear();
    periodLabel = `${targetYear} Year to Date`;
    targetRows = sortedMonths.filter((m) => m.month.year === targetYear).flatMap((m) => m.rows || []);
    compareRows = sortedMonths.filter((m) => m.month.year === targetYear - 1).flatMap((m) => m.rows || []);
  }

  const sumRows = (rows: typeof targetRows) => {
    let gross = 0;
    let cash = 0;
    let bal = 0;
    let trips = 0;
    let hours = 0;
    for (const r of rows) {
      gross += r.grossFare;
      cash += r.cash;
      bal += r.balance;
      trips += r.trips;
      hours += r.hours;
    }
    const rGross = roundToTwo(gross);
    const rCash = roundToTwo(cash);
    const rBal = roundToTwo(bal);
    return {
      gross: rGross,
      cash: rCash,
      bal: rBal,
      comm: roundToTwo(rGross - rCash - rBal),
      trips: Math.round(trips),
      hours: roundToTwo(hours)
    };
  };

  const cur = sumRows(targetRows);
  const prev = sumRows(compareRows);

  const driverResolver = buildDriverAliasResolver(sortedMonths);
  const byDriver = new Map<string, TopDriverRow>();
  for (const r of targetRows) {
    const key = driverResolver.canonicalize(r.driver);
    if (!key) continue;
    const prevDrv = byDriver.get(key) || {
      driverName: key,
      grossFare: 0,
      cash: 0,
      balance: 0,
      trips: 0,
      hours: 0,
      avgPerHour: 0,
      balancePerHour: 0,
      daysWorked: 0
    };
    prevDrv.grossFare = roundToTwo(prevDrv.grossFare + r.grossFare);
    prevDrv.cash = roundToTwo(prevDrv.cash + r.cash);
    prevDrv.balance = roundToTwo(prevDrv.balance + r.balance);
    prevDrv.trips += r.trips;
    prevDrv.hours = roundToTwo(prevDrv.hours + r.hours);
    prevDrv.daysWorked += 1;
    prevDrv.avgPerHour = prevDrv.hours > 0 ? roundToTwo(prevDrv.grossFare / prevDrv.hours) : 0;
    prevDrv.balancePerHour = prevDrv.hours > 0 ? roundToTwo(prevDrv.balance / prevDrv.hours) : 0;
    byDriver.set(key, prevDrv);
  }
  const topDrivers = Array.from(byDriver.values())
    .sort((a, b) => b.grossFare - a.grossFare)
    .slice(0, 12);

  let creditDeltaPct: number | null = null;
  let commissionDeltaPct: number | null = null;
  let tripsDeltaPct: number | null = null;

  if (effectivePeriod === "all_time") {
    if (monthlySeries.length >= 2) {
      const prevM = monthlySeries[monthlySeries.length - 2];
      const currM = monthlySeries[monthlySeries.length - 1];
      creditDeltaPct = pctDelta(currM.totalCredit, prevM.totalCredit);
      commissionDeltaPct = pctDelta(currM.fleetCommission || 0, prevM.fleetCommission || 0);
      tripsDeltaPct = pctDelta(currM.trips, prevM.trips);
    }
  } else if (compareRows.length) {
    creditDeltaPct = pctDelta(cur.gross, prev.gross);
    commissionDeltaPct = pctDelta(cur.comm, prev.comm);
    tripsDeltaPct = pctDelta(cur.trips, prev.trips);
  }

  const latestDailyDate =
    dailySeries.length > 0
      ? dailySeries[dailySeries.length - 1].period
      : snapshot.freshness?.latestDailyDate || null;

  const reconciledFreshness = snapshot.freshness
    ? {
        ...snapshot.freshness,
        monthsIndexed: sortedMonths.length,
        latestDailyDate
      }
    : snapshot.freshness;

  return {
    ...snapshot,
    period: effectivePeriod,
    periodLabel,
    customRange: normalizedCustomRange,
    kpis: {
      ...snapshot.kpis,
      totalCredit: cur.gross,
      cashCollected: cur.cash,
      driversTotalBalance: cur.bal,
      fleetCommission: cur.comm,
      totalTrips: cur.trips,
      totalHours: cur.hours,
      creditDeltaPct,
      commissionDeltaPct,
      tripsDeltaPct
    },
    dailySeries,
    monthlySeries,
    yearlySeries,
    freshness: reconciledFreshness,
    topDrivers
  };
}

export function buildLiveEstimateWeeks(
  latestFinalEndIso: string | null,
  monthlyDocs: DailyBalanceMonthResponse[],
  ledgers: LoansAndPromosResponse | null,
  baseAvailableWeeks: WeeklyPayrollMeta[] = []
): WeeklyPayrollResponse[] {
  const cutoff = latestFinalEndIso || "0000-00-00";
  const allRows = monthlyDocs.flatMap((m) => m.rows).filter((r) => r.isoDate > cutoff);
  if (!allRows.length) return [];

  const buckets = new Map<string, { startIso: string; endIso: string; rows: typeof allRows }>();
  for (const r of allRows) {
    const startIso = mondayOfWeekIso(r.isoDate);
    const endIso = addDaysIso(startIso, 6);
    const key = `live_${endIso}`;
    const bucket = buckets.get(key) || { startIso, endIso, rows: [] };
    bucket.rows.push(r);
    buckets.set(key, bucket);
  }

  const promoByDriver = new Map<string, DriverPromoRecord>();
  const loansByDriver = new Map<string, LoanRecord[]>();
  if (ledgers) {
    for (const p of ledgers.promos || []) {
      promoByDriver.set(p.driverName.trim().toLowerCase(), p);
    }
    for (const l of ledgers.loans || []) {
      if (l.status !== "active" || l.remainingBalance <= 0) continue;
      const k = l.driverName.trim().toLowerCase();
      const arr = loansByDriver.get(k) || [];
      arr.push(l);
      loansByDriver.set(k, arr);
    }
  }

  const orderedBuckets = Array.from(buckets.entries()).sort((a, b) => b[1].endIso.localeCompare(a[1].endIso));
  const liveMetas: WeeklyPayrollMeta[] = orderedBuckets.map(([weekKey, b]) => ({
    weekKey,
    label: `${b.startIso} to ${b.endIso}`,
    fileName: "Live In-Progress Estimate (Daily Balance)",
    payPeriodStart: b.startIso,
    payPeriodEnd: b.endIso,
    saturdayStamp: addDaysIso(b.endIso, 6),
    modifiedTime: new Date().toISOString(),
    isLiveEstimate: true
  }));

  const availableWeeks: WeeklyPayrollMeta[] = [...liveMetas, ...baseAvailableWeeks];

  return orderedBuckets.map(([, b], idx) => {
    const week = liveMetas[idx];
    const byDrv = new Map<string, { driverName: string; gross: number; tolls: number; cash: number; cd: number }>();
    for (const r of b.rows) {
      const norm = r.driver.trim().toLowerCase();
      const cur = byDrv.get(norm) || { driverName: r.driver.trim(), gross: 0, tolls: 0, cash: 0, cd: 0 };
      cur.gross = roundToTwo(cur.gross + r.grossFare);
      cur.tolls = roundToTwo(cur.tolls + r.tolls);
      cur.cash = roundToTwo(cur.cash + r.cash);
      cur.cd = roundToTwo(cur.cd + r.creditDebit);
      byDrv.set(norm, cur);
    }

    const settingsRows: WeeklySettingsRow[] = Array.from(byDrv.entries())
      .sort((a, b2) => a[1].driverName.localeCompare(b2[1].driverName))
      .map(([norm, d]) => {
        const priceNoToll = roundToTwo(d.gross - d.tolls);
        const promo = promoByDriver.get(norm);
        let sysRate = 0.9;
        let promoLabel = "Standard (90%)";
        if (promo?.isTiered) {
          sysRate = priceNoToll > 1000 ? roundToFour((1000 * 0.8 + (priceNoToll - 1000) * 0.9) / priceNoToll) : 0.8;
          promoLabel = "Tiered 80/90%";
        } else if (promo) {
          sysRate = promo.activeRate || 0.9;
          promoLabel =
            promo.promoStatus === "ACTIVE_PROMO_95"
              ? `Active (${promo.paymentsUsed}/4)`
              : "Standard (90%)";
        }

        const driverPay = roundToTwo(priceNoToll * sysRate);
        const driverTotal = roundToTwo(driverPay + d.tolls);
        const companyFee = roundToTwo(d.gross - driverTotal);

        const activeLoans = loansByDriver.get(norm) || [];
        let instSum = 0;
        let remSum = 0;
        for (const loan of activeLoans) {
          if (loan.eligibleNextSaturday || (loan.loanDate && loan.loanDate < b.startIso)) {
            instSum += loan.weeklyInstallment;
            remSum += loan.remainingBalance;
          }
        }
        const availFunds = Math.max(0, roundToTwo(driverTotal - d.cash + d.cd));
        const loanDeduction = instSum > 0 ? roundToTwo(Math.min(instSum, remSum, availFunds)) : 0;
        const driverBalance = roundToTwo(availFunds - loanDeduction);

        return {
          driverName: d.driverName,
          grossFare: d.gross,
          tolls: d.tolls,
          priceNoToll,
          systemRate: sysRate,
          driverPay,
          driverTotal,
          cashCollected: d.cash,
          creditsDebits: d.cd,
          refundsAdditions: 0,
          loanDeduction,
          driverBalance,
          companyFee,
          promoPaymentsTaken: promoLabel,
          manualOverridePct: null,
          effectiveRate: sysRate
        };
      });

    const totGross = roundToTwo(settingsRows.reduce((s, r) => s + r.grossFare, 0));
    const totTolls = roundToTwo(settingsRows.reduce((s, r) => s + r.tolls, 0));
    const totPrice = roundToTwo(settingsRows.reduce((s, r) => s + r.priceNoToll, 0));
    const totPay = roundToTwo(settingsRows.reduce((s, r) => s + r.driverPay, 0));

    return {
      week,
      availableWeeks,
      settingsRows,
      settingsTotals: {
        grossFare: totGross,
        tolls: totTolls,
        priceNoToll: totPrice,
        weightedRate: totPrice > 0 ? roundToFour(totPay / totPrice) : 0,
        driverPay: totPay,
        driverTotal: roundToTwo(settingsRows.reduce((s, r) => s + r.driverTotal, 0)),
        cashCollected: roundToTwo(settingsRows.reduce((s, r) => s + r.cashCollected, 0)),
        creditsDebits: roundToTwo(settingsRows.reduce((s, r) => s + r.creditsDebits, 0)),
        refundsAdditions: 0,
        loanDeduction: roundToTwo(settingsRows.reduce((s, r) => s + r.loanDeduction, 0)),
        driverBalance: roundToTwo(settingsRows.reduce((s, r) => s + r.driverBalance, 0)),
        companyFee: roundToTwo(settingsRows.reduce((s, r) => s + r.companyFee, 0)),
        overrideCount: 0
      },
      advances: [],
      advancesTotals: { amount: 0, fee: 0, totalDeduction: 0 }
    };
  });
}

function gatewayEnvelope(
  ok: boolean,
  data: unknown,
  error: { code: string; message: string } | undefined,
  syncedAt?: string | null
): Record<string, unknown> {
  return {
    ok,
    data: ok ? data : undefined,
    error: ok ? undefined : error,
    meta: {
      cached: false,
      generatedAt: new Date().toISOString(),
      env: "production",
      ...(syncedAt !== undefined ? { syncedAt } : {})
    }
  };
}

function jsonReply(
  status: number,
  body: Record<string, unknown>,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Portal-Backend": "supabase",
      ...corsHeaders
    }
  });
}

function supabaseHeaders(env: WorkerEnv, bearerToken?: string): Record<string, string> {
  const key = String(env.SUPABASE_PUBLISHABLE_KEY || "").trim();
  const hdrs: Record<string, string> = {
    apikey: key,
    "Content-Type": "application/json"
  };
  if (bearerToken) {
    hdrs.Authorization = `Bearer ${bearerToken}`;
  }
  return hdrs;
}

function extractAuthUser(rawUser: Record<string, unknown>): AuthUser | null {
  const appMeta = (rawUser.app_metadata || {}) as Record<string, unknown>;
  const role = String(appMeta.role || "").trim().toLowerCase() as PortalRole;
  if (!ALLOWED_ROLES.has(role)) return null;
  const email = String(rawUser.email || "").trim().toLowerCase();
  return {
    userId: String(rawUser.id || ""),
    email,
    displayName: String(appMeta.display_name || email || "Portal User"),
    role,
    driverName: appMeta.driver_name ? String(appMeta.driver_name) : null
  };
}

function getJwtExpiryIso(token: string, expiresIn?: number): string {
  try {
    const parts = token.split(".");
    if (parts.length === 3) {
      const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      const json = JSON.parse(atob(b64)) as { exp?: number };
      if (json.exp) return new Date(json.exp * 1000).toISOString();
    }
  } catch {
    // Fallback below
  }
  const sec = Number(expiresIn || 3600);
  return new Date(Date.now() + sec * 1000).toISOString();
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(str: string): string {
  const norm = str.replace(/-/g, "+").replace(/_/g, "/");
  return atob(norm);
}

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function getShareSigningSecret(env: WorkerEnv): Promise<CryptoKey> {
  const raw = `${String(env.SUPABASE_SYNC_SECRET || env.PROXY_SECRET || "").trim()}|payslip-share-v2`;
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(raw),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
}

export async function signPayslipShareToken(
  payload: { weekKey: string; driverName: string; exp: number },
  env: WorkerEnv
): Promise<string> {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  const payloadB64 = toBase64Url(jsonBytes);
  const key = await getShareSigningSecret(env);
  const sigBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payloadB64));
  const sigB64 = toBase64Url(new Uint8Array(sigBuf));
  return `${payloadB64}.${sigB64}`;
}

export async function verifyPayslipShareToken(
  token: string,
  env: WorkerEnv,
  nowSec: number = Math.floor(Date.now() / 1000)
): Promise<{ weekKey: string; driverName: string; exp: number } | null> {
  const parts = String(token || "").trim().split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const key = await getShareSigningSecret(env);
  const expectedBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payloadB64));
  const expectedSig = toBase64Url(new Uint8Array(expectedBuf));
  if (!constantTimeEqual(sigB64, expectedSig)) return null;

  try {
    const parsed = JSON.parse(fromBase64Url(payloadB64)) as { weekKey?: string; driverName?: string; exp?: number };
    if (!parsed.weekKey || !parsed.driverName || !parsed.exp) return null;
    if (nowSec >= Number(parsed.exp)) return null;
    return { weekKey: parsed.weekKey, driverName: parsed.driverName, exp: Number(parsed.exp) };
  } catch {
    return null;
  }
}

async function getInviteSigningSecret(env: WorkerEnv): Promise<CryptoKey> {
  const raw = `${String(env.SUPABASE_SYNC_SECRET || env.PROXY_SECRET || "").trim()}|portal-invite-v1`;
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(raw),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
}

export async function signInviteToken(
  payload: { inviteId: string; email: string; exp: number },
  env: WorkerEnv
): Promise<string> {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  const payloadB64 = toBase64Url(jsonBytes);
  const key = await getInviteSigningSecret(env);
  const sigBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payloadB64));
  const sigB64 = toBase64Url(new Uint8Array(sigBuf));
  return `${payloadB64}.${sigB64}`;
}

export async function verifyInviteToken(
  token: string,
  env: WorkerEnv,
  nowSec: number = Math.floor(Date.now() / 1000)
): Promise<{ inviteId: string; email: string; exp: number } | null> {
  const parts = String(token || "").trim().split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const key = await getInviteSigningSecret(env);
  const expectedBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payloadB64));
  const expectedSig = toBase64Url(new Uint8Array(expectedBuf));
  if (!constantTimeEqual(sigB64, expectedSig)) return null;

  try {
    const parsed = JSON.parse(fromBase64Url(payloadB64)) as { inviteId?: string; email?: string; exp?: number };
    if (!parsed.inviteId || !parsed.email || !parsed.exp) return null;
    if (nowSec >= Number(parsed.exp)) return null;
    return { inviteId: parsed.inviteId, email: parsed.email, exp: Number(parsed.exp) };
  } catch {
    return null;
  }
}

async function callPortalSyncEdge(
  fetchImpl: typeof fetch,
  env: WorkerEnv,
  bodyObj: Record<string, unknown>
): Promise<{ ok: boolean; status: number; data?: Record<string, unknown>; error?: { code: string; message: string } }> {
  const syncUrl = String(env.SUPABASE_SYNC_URL || "").trim();
  const syncSecret = String(env.SUPABASE_SYNC_SECRET || "").trim();
  if (!syncUrl || !syncSecret) {
    return {
      ok: false,
      status: 500,
      error: { code: "CONFIG_ERROR", message: "SUPABASE_SYNC_URL and SUPABASE_SYNC_SECRET are required." }
    };
  }

  const res = await fetchImpl(syncUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-sync-secret": syncSecret
    },
    body: JSON.stringify(bodyObj)
  });
  let json: {
    ok?: boolean;
    data?: Record<string, unknown>;
    error?: { code: string; message: string };
  };
  try {
    json = (await res.json()) as typeof json;
  } catch {
    return {
      ok: false,
      status: res.status || 502,
      error: {
        code: "SYNC_UNAVAILABLE",
        message: "Sync service is temporarily unavailable. Please try refreshing again shortly."
      }
    };
  }
  const ok = Boolean(res.ok && json.ok);
  const safeError = ok
    ? undefined
    : sanitizeGatewayError(
        json.error,
        "SYNC_ERROR",
        "Sync couldn't finish right now. Please try refreshing again shortly. Your existing data is safe."
      );
  return { ok, status: res.status, data: json.data, error: safeError };
}

async function fetchSyncStatus(
  fetchImpl: typeof fetch,
  env: WorkerEnv,
  bearerToken: string
): Promise<string | null> {
  try {
    const base = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
    const res = await fetchImpl(
      `${base}/rest/v1/portal_sync_status?id=eq.1&select=last_synced_at&limit=1`,
      { method: "GET", headers: supabaseHeaders(env, bearerToken) }
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{ last_synced_at?: string }>;
    return rows?.[0]?.last_synced_at || null;
  } catch {
    return null;
  }
}

async function appendAuditBestEffort(
  fetchImpl: typeof fetch,
  env: WorkerEnv,
  entry: { email: string; role: string; auditAction: string; status: string; meta: string }
): Promise<void> {
  try {
    await callPortalSyncEdge(fetchImpl, env, { action: "append_audit", ...entry });
  } catch {
    // Non-blocking audit failure
  }
}

async function fetchAuthUser(
  fetchImpl: typeof fetch,
  env: WorkerEnv,
  bearerToken: string
): Promise<AuthUser | null> {
  if (!bearerToken) return null;
  const base = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const res = await fetchImpl(`${base}/auth/v1/user`, {
    method: "GET",
    headers: supabaseHeaders(env, bearerToken)
  });
  if (!res.ok) return null;
  const rawUser = (await res.json()) as Record<string, unknown>;
  return extractAuthUser(rawUser);
}

async function fetchPrivateDispatchTabs(
  fetchImpl: typeof fetch,
  env: WorkerEnv,
  fullBackfill: boolean
): Promise<{ skipped?: boolean; ok: boolean; fileUpdated?: string | null; tabs?: unknown[] }> {
  const dispatchUrl = String(env.DISPATCH_SYNC_EXEC_URL || "").trim();
  const dispatchSecret = String(env.DISPATCH_SYNC_SECRET || "").trim();
  if (!dispatchUrl || !dispatchSecret) {
    return { skipped: true, ok: false };
  }
  try {
    const res = await fetchImpl(dispatchUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "exportDispatchTabs",
        syncSecret: dispatchSecret,
        fullBackfill,
        maxRecentTabs: fullBackfill ? 0 : 3
      }),
      redirect: "follow"
    });
    const text = await res.text();
    const parsed = JSON.parse(text) as {
      ok?: boolean;
      data?: { fileUpdated?: string | null; tabs?: unknown[] };
    };
    if (!parsed?.ok || !Array.isArray(parsed.data?.tabs)) {
      console.error("[worker-proxy] Private dispatch sync returned invalid payload.");
      return { ok: false };
    }
    return {
      ok: true,
      fileUpdated: parsed.data.fileUpdated || null,
      tabs: parsed.data.tabs
    };
  } catch (err) {
    console.error("[worker-proxy] Private dispatch sync fetch failed:", err);
    return { ok: false };
  }
}

async function triggerGasSync(
  fetchImpl: typeof fetch,
  env: WorkerEnv,
  user: AuthUser,
  action: "syncSupabase" | "refreshIndex",
  payload: Record<string, unknown>
): Promise<{ ok: boolean; data?: Record<string, unknown>; error?: { code: string; message: string } }> {
  const gasUrl = String(env.GAS_EXEC_URL || "").trim();
  const syncUrl = String(env.SUPABASE_SYNC_URL || "").trim();
  const syncSecret = String(env.SUPABASE_SYNC_SECRET || "").trim();
  if (!gasUrl || !syncUrl || !syncSecret) {
    return {
      ok: false,
      error: { code: "CONFIG_ERROR", message: "GAS_EXEC_URL, SUPABASE_SYNC_URL, and SUPABASE_SYNC_SECRET are required for sync." }
    };
  }

  const fullBackfill = action === "refreshIndex" || Boolean(payload.fullDispatchBackfill);
  const [upstream, privateDispatch] = await Promise.all([
    fetchImpl(gasUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "syncSupabase",
        payload: { ...payload, forceFullRebuild: action === "refreshIndex" },
        proxySecret: String(env.PROXY_SECRET || "").trim(),
        syncSecret,
        trustedUser: user
      }),
      redirect: "follow"
    }),
    fetchPrivateDispatchTabs(fetchImpl, env, fullBackfill)
  ]);

  const text = await upstream.text();
  let gasRes: {
    ok: boolean;
    data?: { ingestPayload?: Record<string, unknown>; summary?: Record<string, unknown> };
    error?: { code: string; message: string };
  };
  try {
    gasRes = JSON.parse(text);
  } catch {
    return {
      ok: false,
      error: {
        code: "UPSTREAM_INVALID",
        message: "Upstream Apps Script returned a non-JSON response (verify Drive sheet sharing)."
      }
    };
  }
  if (!gasRes.ok || !gasRes.data?.ingestPayload) {
    return {
      ok: false,
      error: sanitizeGatewayError(
        gasRes.error,
        "SYNC_ERROR",
        "Unable to collect the latest spreadsheet data right now. Please try refreshing again shortly."
      )
    };
  }

  // Run main ingest first so portal_daily_months and Bonus summaries are fresh before merging private dispatch tabs.
  const edgeRes = await callPortalSyncEdge(fetchImpl, env, gasRes.data.ingestPayload);
  if (!edgeRes.ok) {
    return {
      ok: false,
      error: sanitizeGatewayError(
        edgeRes.error,
        "SYNC_ERROR",
        "Sync couldn't finish right now. Please try refreshing again shortly. Your existing data is safe."
      )
    };
  }

  let dispatchSynced = false;
  let dispatchSyncMeta: Record<string, unknown> = {};
  if (privateDispatch.ok && Array.isArray(privateDispatch.tabs) && privateDispatch.tabs.length > 0) {
    try {
      const dispatchEdge = await callPortalSyncEdge(fetchImpl, env, {
        action: "ingest_dispatch",
        fileUpdated: privateDispatch.fileUpdated || null,
        tabs: privateDispatch.tabs
      });
      if (dispatchEdge.ok) {
        dispatchSynced = true;
        dispatchSyncMeta = dispatchEdge.data || {};
      } else {
        console.error("[worker-proxy] ingest_dispatch failed:", dispatchEdge.error);
      }
    } catch (err) {
      console.error("[worker-proxy] ingest_dispatch threw:", err);
    }
  }

  return {
    ok: true,
    data: {
      ...(gasRes.data.summary || {}),
      ...(edgeRes.data || {}),
      ...dispatchSyncMeta,
      dispatchSynced
    }
  };
}

export async function runScheduledSupabaseSync(env: WorkerEnv, fetchImpl: typeof fetch = fetch): Promise<void> {
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY || !env.SUPABASE_SYNC_URL || !env.SUPABASE_SYNC_SECRET) {
    return;
  }
  await triggerGasSync(
    fetchImpl,
    env,
    { userId: "cron", email: "cron@ayoahgo.com", displayName: "Scheduled Sync", role: "owner" },
    "syncSupabase",
    { fullDriveScan: true }
  );
}

function buildPayslipFromStored(
  weekData: WeeklyPayrollResponse,
  monthlyDocs: DailyBalanceMonthResponse[],
  driverName: string
): DriverPayslipDetail | null {
  const targetNorm = String(driverName || "").trim().toLowerCase();
  const driverRow = weekData.settingsRows.find((r) => r.driverName.toLowerCase() === targetNorm);
  if (!driverRow) return null;

  let advancesAmt = 0;
  let advancesFee = 0;
  for (const adv of weekData.advances) {
    if (adv.driverName.toLowerCase() === targetNorm) {
      advancesAmt += adv.amount;
      advancesFee += adv.fee;
    }
  }

  const dailyItems: PayslipDailyItem[] = [];
  const startIso = weekData.week.payPeriodStart;
  const endIso = weekData.week.payPeriodEnd;
  if (startIso && endIso) {
    for (const monthDoc of monthlyDocs) {
      for (const row of monthDoc.rows) {
        if (row.driver.toLowerCase() === targetNorm && row.isoDate >= startIso && row.isoDate <= endIso) {
          const pNoToll = roundToTwo(row.grossFare - row.tolls);
          const dPay = roundToTwo(pNoToll * driverRow.effectiveRate);
          const dTot = roundToTwo(dPay + row.tolls);
          dailyItems.push({
            isoDate: row.isoDate,
            dayLabel: row.rawDateLabel,
            trips: row.trips,
            grossFare: row.grossFare,
            tolls: row.tolls,
            priceNoToll: pNoToll,
            driverPay: dPay,
            driverTotal: dTot,
            cash: row.cash,
            creditDebit: row.creditDebit,
            balance: row.balance
          });
        }
      }
    }
  }
  dailyItems.sort((a, b) => a.isoDate.localeCompare(b.isoDate));

  const deductions: PayslipDeductionItem[] = [];
  if (driverRow.cashCollected !== 0) {
    deductions.push({ label: "Cash Collected", category: "cash", amount: -Math.abs(driverRow.cashCollected) });
  }
  if (driverRow.creditsDebits !== 0) {
    deductions.push({ label: "Credits & Debits", category: "credit_debit", amount: driverRow.creditsDebits });
  }
  if (advancesAmt > 0) {
    deductions.push({ label: "Cash Advances", category: "advance", amount: -Math.abs(roundToTwo(advancesAmt)) });
  }
  if (advancesFee > 0) {
    deductions.push({
      label: "Advance Processing Fee (3%)",
      category: "advance_fee",
      amount: -Math.abs(roundToTwo(advancesFee))
    });
  }
  if (driverRow.loanDeduction > 0) {
    deductions.push({
      label: "Loan Installment Deduction",
      category: "loan",
      amount: -Math.abs(driverRow.loanDeduction)
    });
  }
  if (driverRow.refundsAdditions !== 0) {
    deductions.push({
      label: "Refunds / Additions",
      category: "refund",
      amount: driverRow.refundsAdditions
    });
  }

  const totalTrips = dailyItems.reduce((sum, d) => sum + d.trips, 0);
  return {
    week: weekData.week,
    driverName: driverRow.driverName,
    activeRate: driverRow.effectiveRate,
    isOverride: driverRow.manualOverridePct !== null,
    promoPaymentsTaken: driverRow.promoPaymentsTaken,
    dailyItems,
    summary: {
      trips: totalTrips,
      grossFare: driverRow.grossFare,
      tolls: driverRow.tolls,
      priceNoToll: driverRow.priceNoToll,
      driverPay: driverRow.driverPay,
      driverTotal: driverRow.driverTotal,
      cashCollected: driverRow.cashCollected,
      creditsDebits: driverRow.creditsDebits,
      refundsAdditions: driverRow.refundsAdditions,
      advancesAmount: roundToTwo(advancesAmt),
      advancesFee: roundToTwo(advancesFee),
      loanDeduction: driverRow.loanDeduction,
      driverBalance: driverRow.driverBalance,
      companyFee: driverRow.companyFee
    },
    deductions
  };
}

export async function handleSupabaseAction(
  action: string,
  payload: Record<string, unknown>,
  bearerToken: string,
  forceRefresh: boolean,
  env: WorkerEnv,
  corsHeaders: Record<string, string>,
  fetchImpl: typeof fetch
): Promise<Response> {
  const base = String(env.SUPABASE_URL || "").replace(/\/+$/, "");

  if (action === "health") {
    return jsonReply(
      200,
      gatewayEnvelope(true, { status: "ok", env: "production", backend: "supabase" }, undefined),
      corsHeaders
    );
  }

  if (action === "demoLogin") {
    return jsonReply(
      200,
      gatewayEnvelope(false, undefined, { code: "FORBIDDEN", message: "Demo login is disabled in production mode." }),
      corsHeaders
    );
  }

  // Public signed share link viewer (HMAC-verified, single driver + single week only)
  if (action === "getSharedPayslip") {
    const shareToken = String(payload.token || "").trim();
    const verified = await verifyPayslipShareToken(shareToken, env);
    if (!verified) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "UNAUTHORIZED", message: "Payslip share link is invalid or expired." }),
        corsHeaders
      );
    }
    const edgeRes = await callPortalSyncEdge(fetchImpl, env, {
      action: "get_driver_payslip",
      weekKey: verified.weekKey,
      driverName: verified.driverName
    });
    if (!edgeRes.ok || !edgeRes.data) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, edgeRes.error || { code: "NOT_FOUND", message: "Payslip not found." }),
        corsHeaders
      );
    }
    const view: SharedDriverPayslipView = {
      ...(edgeRes.data as unknown as SharedDriverPayslipView),
      expiresAt: new Date(verified.exp * 1000).toISOString()
    };
    return jsonReply(200, gatewayEnvelope(true, view, undefined), corsHeaders);
  }

  // Public invite verification & password setup (placed before authenticated JWT guard)
  if (action === "verifyInviteToken") {
    const supabaseAccessToken = String(payload.supabaseAccessToken || "").trim();
    if (supabaseAccessToken) {
      const authUser = await fetchAuthUser(fetchImpl, env, supabaseAccessToken);
      if (!authUser) {
        return jsonReply(
          200,
          gatewayEnvelope(false, undefined, { code: "INVALID_INVITE", message: "Email invite session is invalid or expired. Ask an Admin for a fresh invite link." }),
          corsHeaders
        );
      }
      return jsonReply(
        200,
        gatewayEnvelope(
          true,
          {
            email: authUser.email,
            displayName: authUser.displayName,
            role: authUser.role,
            driverName: authUser.driverName || null
          },
          undefined
        ),
        corsHeaders
      );
    }

    const inviteToken = String(payload.token || "").trim();
    const verified = await verifyInviteToken(inviteToken, env);
    if (!verified) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "INVALID_INVITE", message: "This invitation link is invalid or expired." }),
        corsHeaders
      );
    }

    const edgeRes = await callPortalSyncEdge(fetchImpl, env, {
      action: "get_invite",
      inviteId: verified.inviteId
    });
    const inv = edgeRes.data?.invitation as PortalInvitationRecord | undefined;
    if (!edgeRes.ok || !inv || inv.status !== "pending") {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "INVALID_INVITE", message: "This invitation has already been accepted or revoked." }),
        corsHeaders
      );
    }

    return jsonReply(
      200,
      gatewayEnvelope(
        true,
        {
          invitationId: inv.id,
          email: inv.email,
          displayName: inv.displayName,
          role: inv.role,
          driverName: inv.driverName || null,
          expiresAt: new Date(verified.exp * 1000).toISOString()
        },
        undefined
      ),
      corsHeaders
    );
  }

  if (action === "completeInvite") {
    const newPassword = String(payload.password || "");
    if (newPassword.length < 10) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "BAD_REQUEST", message: "Password must be at least 10 characters long." }),
        corsHeaders
      );
    }

    const supabaseAccessToken = String(payload.supabaseAccessToken || "").trim();
    const inviteToken = String(payload.inviteToken || "").trim();
    let verifiedEmail = "";

    if (inviteToken) {
      const verified = await verifyInviteToken(inviteToken, env);
      if (!verified) {
        return jsonReply(
          200,
          gatewayEnvelope(false, undefined, { code: "INVALID_INVITE", message: "This invitation link is invalid or expired." }),
          corsHeaders
        );
      }
      const edgeRes = await callPortalSyncEdge(fetchImpl, env, {
        action: "complete_invite",
        inviteId: verified.inviteId,
        password: newPassword
      });
      if (!edgeRes.ok || !edgeRes.data?.email) {
        return jsonReply(
          200,
          gatewayEnvelope(false, undefined, edgeRes.error || { code: "INVALID_INVITE", message: "Unable to complete invitation." }),
          corsHeaders
        );
      }
      verifiedEmail = String(edgeRes.data.email).toLowerCase();
    } else if (supabaseAccessToken) {
      const authUser = await fetchAuthUser(fetchImpl, env, supabaseAccessToken);
      if (!authUser) {
        return jsonReply(
          200,
          gatewayEnvelope(false, undefined, { code: "INVALID_INVITE", message: "Email invite session is invalid or expired." }),
          corsHeaders
        );
      }
      const updRes = await fetchImpl(`${base}/auth/v1/user`, {
        method: "PUT",
        headers: supabaseHeaders(env, supabaseAccessToken),
        body: JSON.stringify({ password: newPassword })
      });
      if (!updRes.ok) {
        return jsonReply(
          200,
          gatewayEnvelope(false, undefined, { code: "PASSWORD_UPDATE_FAILED", message: "Unable to set password for invited account." }),
          corsHeaders
        );
      }
      await callPortalSyncEdge(fetchImpl, env, {
        action: "mark_invite_accepted_by_email",
        email: authUser.email
      });
      verifiedEmail = authUser.email;
    } else {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "INVALID_INVITE", message: "Missing invitation credentials." }),
        corsHeaders
      );
    }

    // Sign in automatically with the newly set password
    const authRes = await fetchImpl(`${base}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: supabaseHeaders(env),
      body: JSON.stringify({ email: verifiedEmail, password: newPassword })
    });
    if (!authRes.ok) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "LOGIN_FAILED", message: "Password was saved, please sign in normally." }),
        corsHeaders
      );
    }
    const authJson = (await authRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      user?: Record<string, unknown>;
    };
    const loggedUser = authJson.user ? extractAuthUser(authJson.user) : null;
    if (!loggedUser || !authJson.access_token) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "FORBIDDEN", message: "Account role is not permitted on this portal." }),
        corsHeaders
      );
    }

    await appendAuditBestEffort(fetchImpl, env, {
      email: loggedUser.email,
      role: loggedUser.role,
      auditAction: "completeInvite",
      status: "success",
      meta: "Accepted invitation & set password"
    });
    const syncedAt = await fetchSyncStatus(fetchImpl, env, authJson.access_token);

    return jsonReply(
      200,
      gatewayEnvelope(
        true,
        {
          token: authJson.access_token,
          refreshToken: authJson.refresh_token || null,
          expiresAt: getJwtExpiryIso(authJson.access_token, authJson.expires_in),
          user: loggedUser
        },
        undefined,
        syncedAt
      ),
      corsHeaders
    );
  }

  if (action === "refreshSession") {
    const refreshToken = String(payload.refreshToken || "").trim();
    if (!refreshToken) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "SESSION_EXPIRED", message: "Missing refresh token." }),
        corsHeaders
      );
    }
    const refRes = await fetchImpl(`${base}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: supabaseHeaders(env),
      body: JSON.stringify({ refresh_token: refreshToken })
    });
    if (!refRes.ok) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "SESSION_EXPIRED", message: "Your session has expired. Please sign in again." }),
        corsHeaders
      );
    }
    const authJson = (await refRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      user?: Record<string, unknown>;
    };
    const user = authJson.user ? extractAuthUser(authJson.user) : null;
    if (!user || !authJson.access_token) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "SESSION_EXPIRED", message: "Session renewal denied." }),
        corsHeaders
      );
    }
    const syncedAt = await fetchSyncStatus(fetchImpl, env, authJson.access_token);
    return jsonReply(
      200,
      gatewayEnvelope(
        true,
        {
          token: authJson.access_token,
          refreshToken: authJson.refresh_token || refreshToken,
          expiresAt: getJwtExpiryIso(authJson.access_token, authJson.expires_in),
          user
        },
        undefined,
        syncedAt
      ),
      corsHeaders
    );
  }

  if (action === "requestPasswordReset") {
    const email = String(payload.email || "").trim().toLowerCase();
    const redirectTo = String(payload.redirectTo || "").trim();
    if (!email) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "BAD_REQUEST", message: "Enter your work email address." }),
        corsHeaders
      );
    }
    const recoverUrl = redirectTo
      ? `${base}/auth/v1/recover?redirect_to=${encodeURIComponent(redirectTo)}`
      : `${base}/auth/v1/recover`;
    await fetchImpl(recoverUrl, {
      method: "POST",
      headers: supabaseHeaders(env),
      body: JSON.stringify({ email })
    });
    await appendAuditBestEffort(fetchImpl, env, {
      email,
      role: "unknown",
      auditAction: "requestPasswordReset",
      status: "success",
      meta: "Requested password recovery link"
    });
    return jsonReply(
      200,
      gatewayEnvelope(
        true,
        {
          sent: true,
          message: "If an account exists for that email, a password reset link has been sent."
        },
        undefined
      ),
      corsHeaders
    );
  }

  if (action === "login") {
    const email = String(payload.email || "").trim().toLowerCase();
    const password = String(payload.password || "");
    if (!email || !password) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "INVALID_CREDENTIALS", message: "Invalid email or password." }),
        corsHeaders
      );
    }

    const authRes = await fetchImpl(`${base}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: supabaseHeaders(env),
      body: JSON.stringify({ email, password })
    });
    if (!authRes.ok) {
      await appendAuditBestEffort(fetchImpl, env, {
        email,
        role: "unknown",
        auditAction: "login",
        status: "denied",
        meta: "Invalid credentials"
      });
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "INVALID_CREDENTIALS", message: "Invalid email or password." }),
        corsHeaders
      );
    }

    const authJson = (await authRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      user?: Record<string, unknown>;
    };
    const user = authJson.user ? extractAuthUser(authJson.user) : null;
    if (!user || !authJson.access_token) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "FORBIDDEN", message: "Account role is not permitted on this portal." }),
        corsHeaders
      );
    }

    await appendAuditBestEffort(fetchImpl, env, {
      email: user.email,
      role: user.role,
      auditAction: "login",
      status: "success",
      meta: "Signed in"
    });
    const syncedAt = await fetchSyncStatus(fetchImpl, env, authJson.access_token);

    return jsonReply(
      200,
      gatewayEnvelope(
        true,
        {
          token: authJson.access_token,
          refreshToken: authJson.refresh_token || null,
          expiresAt: getJwtExpiryIso(authJson.access_token, authJson.expires_in),
          user
        },
        undefined,
        syncedAt
      ),
      corsHeaders
    );
  }

  // All remaining actions require valid Supabase JWT
  const user = await fetchAuthUser(fetchImpl, env, bearerToken);
  if (!user) {
    return jsonReply(
      200,
      gatewayEnvelope(false, undefined, { code: "UNAUTHORIZED", message: "Session expired or invalid. Please sign in again." }),
      corsHeaders
    );
  }

  if (action === "me") {
    const syncedAt = await fetchSyncStatus(fetchImpl, env, bearerToken);
    return jsonReply(
      200,
      gatewayEnvelope(true, { user, expiresAt: getJwtExpiryIso(bearerToken) }, undefined, syncedAt),
      corsHeaders
    );
  }

  if (action === "changePassword") {
    const currentPassword = String(payload.currentPassword || "");
    const newPassword = String(payload.newPassword || "");
    if (!currentPassword || newPassword.length < 10) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "BAD_REQUEST", message: "New password must be at least 10 characters long." }),
        corsHeaders
      );
    }
    if (newPassword === currentPassword) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "BAD_REQUEST", message: "New password must differ from your current password." }),
        corsHeaders
      );
    }

    const verifyRes = await fetchImpl(`${base}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: supabaseHeaders(env),
      body: JSON.stringify({ email: user.email, password: currentPassword })
    });
    if (!verifyRes.ok) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "INVALID_CREDENTIALS", message: "Current password is incorrect." }),
        corsHeaders
      );
    }

    const updRes = await fetchImpl(`${base}/auth/v1/user`, {
      method: "PUT",
      headers: supabaseHeaders(env, bearerToken),
      body: JSON.stringify({ password: newPassword })
    });
    if (!updRes.ok) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "PASSWORD_UPDATE_FAILED", message: "Unable to update password." }),
        corsHeaders
      );
    }

    const reAuthRes = await fetchImpl(`${base}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: supabaseHeaders(env),
      body: JSON.stringify({ email: user.email, password: newPassword })
    });
    const reAuthJson = reAuthRes.ok
      ? ((await reAuthRes.json()) as { access_token?: string; refresh_token?: string; expires_in?: number })
      : { access_token: bearerToken, refresh_token: undefined, expires_in: 3600 };

    await appendAuditBestEffort(fetchImpl, env, {
      email: user.email,
      role: user.role,
      auditAction: "changePassword",
      status: "success",
      meta: "Password updated"
    });

    const nextToken = reAuthJson.access_token || bearerToken;
    return jsonReply(
      200,
      gatewayEnvelope(
        true,
        {
          token: nextToken,
          refreshToken: reAuthJson.refresh_token || null,
          expiresAt: getJwtExpiryIso(nextToken, reAuthJson.expires_in),
          user
        },
        undefined
      ),
      corsHeaders
    );
  }

  // V1 Track 0: Team Access Management (Owner / Admin)
  if (action === "listUsers") {
    if (!["owner", "admin"].includes(user.role)) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "FORBIDDEN", message: "Only Owner/Admin can view portal users." }),
        corsHeaders
      );
    }
    const res = await callPortalSyncEdge(fetchImpl, env, { action: "list_users" });
    if (!res.ok) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, res.error || { code: "QUERY_FAILED", message: "Failed to list portal users." }),
        corsHeaders
      );
    }
    const users = (res.data?.users || []) as PortalUserRecord[];
    return jsonReply(200, gatewayEnvelope(true, { users }, undefined), corsHeaders);
  }

  if (action === "upsertPortalUser") {
    if (!["owner", "admin"].includes(user.role)) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "FORBIDDEN", message: "Only Owner/Admin can manage portal users." }),
        corsHeaders
      );
    }
    const targetRole = String(payload.role || "ops").trim().toLowerCase() as PortalRole;
    if (!ALLOWED_ROLES.has(targetRole)) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "BAD_REQUEST", message: "Invalid portal role." }),
        corsHeaders
      );
    }
    if (user.role === "admin" && (targetRole === "owner" || targetRole === "admin")) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "FORBIDDEN", message: "Only the Owner can provision Owner or Admin roles." }),
        corsHeaders
      );
    }

    const res = await callPortalSyncEdge(fetchImpl, env, {
      action: "upsert_user",
      email: payload.email,
      displayName: payload.displayName,
      role: targetRole,
      driverName: payload.driverName || null,
      password: payload.password || ""
    });
    if (!res.ok) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, res.error || { code: "UPSERT_FAILED", message: "Unable to save portal user." }),
        corsHeaders
      );
    }
    await appendAuditBestEffort(fetchImpl, env, {
      email: user.email,
      role: user.role,
      auditAction: "upsertPortalUser",
      status: "success",
      meta: `${String(res.data?.mode || "saved")}: ${String(payload.email || "").toLowerCase()} (${targetRole})`
    });
    return jsonReply(200, gatewayEnvelope(true, res.data, undefined), corsHeaders);
  }

  if (action === "listInvites") {
    if (!["owner", "admin"].includes(user.role)) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "FORBIDDEN", message: "Only Owner/Admin can view invitations." }),
        corsHeaders
      );
    }
    const res = await callPortalSyncEdge(fetchImpl, env, { action: "list_invites" });
    if (!res.ok) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, res.error || { code: "QUERY_FAILED", message: "Failed to load invitations." }),
        corsHeaders
      );
    }
    return jsonReply(200, gatewayEnvelope(true, { invites: res.data?.invites || [] }, undefined), corsHeaders);
  }

  if (action === "invitePortalUser") {
    if (!["owner", "admin"].includes(user.role)) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "FORBIDDEN", message: "Only Owner/Admin can invite users." }),
        corsHeaders
      );
    }
    const targetRole = String(payload.role || "ops").trim().toLowerCase() as PortalRole;
    if (!ALLOWED_ROLES.has(targetRole)) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "BAD_REQUEST", message: "Invalid portal role." }),
        corsHeaders
      );
    }
    if (user.role === "admin" && (targetRole === "owner" || targetRole === "admin")) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "FORBIDDEN", message: "Only the Owner can invite Owner or Admin roles." }),
        corsHeaders
      );
    }

    const res = await callPortalSyncEdge(fetchImpl, env, {
      action: "create_invite",
      email: payload.email,
      displayName: payload.displayName,
      role: targetRole,
      driverName: payload.driverName || null,
      invitedBy: user.email,
      redirectTo: payload.redirectTo || ""
    });
    const invitation = res.data?.invitation as PortalInvitationRecord | undefined;
    if (!res.ok || !invitation) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, res.error || { code: "INVITE_FAILED", message: "Unable to create invitation." }),
        corsHeaders
      );
    }

    const exp = Math.floor(Date.now() / 1000) + 7 * 86400;
    const inviteToken = await signInviteToken({ inviteId: invitation.id, email: invitation.email, exp }, env);
    await appendAuditBestEffort(fetchImpl, env, {
      email: user.email,
      role: user.role,
      auditAction: "invitePortalUser",
      status: "success",
      meta: `Invited ${invitation.email} (${targetRole})`
    });

    return jsonReply(
      200,
      gatewayEnvelope(
        true,
        {
          invitation,
          invitePath: `#/accept-invite?token=${encodeURIComponent(inviteToken)}`,
          emailSent: Boolean(res.data?.emailSent),
          emailWarning: (res.data?.emailWarning as string | null | undefined) || null
        },
        undefined
      ),
      corsHeaders
    );
  }

  if (action === "revokeInvite") {
    if (!["owner", "admin"].includes(user.role)) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "FORBIDDEN", message: "Only Owner/Admin can revoke invitations." }),
        corsHeaders
      );
    }
    const inviteId = String(payload.inviteId || "").trim();
    if (!inviteId) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "BAD_REQUEST", message: "inviteId is required." }),
        corsHeaders
      );
    }
    const res = await callPortalSyncEdge(fetchImpl, env, { action: "revoke_invite", inviteId });
    if (!res.ok) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, res.error || { code: "REVOKE_FAILED", message: "Unable to revoke invitation." }),
        corsHeaders
      );
    }
    await appendAuditBestEffort(fetchImpl, env, {
      email: user.email,
      role: user.role,
      auditAction: "revokeInvite",
      status: "success",
      meta: `Revoked ${inviteId}`
    });
    return jsonReply(200, gatewayEnvelope(true, { revoked: true }, undefined), corsHeaders);
  }

  // Sync / Index Rebuild
  if (action === "syncSupabase" || action === "refreshIndex") {
    if (action === "refreshIndex" && !["owner", "admin"].includes(user.role)) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "FORBIDDEN", message: "You do not have permission to rebuild the index." }),
        corsHeaders
      );
    }
    if (action === "syncSupabase" && !["owner", "admin", "ops"].includes(user.role)) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "FORBIDDEN", message: "You do not have permission to sync data." }),
        corsHeaders
      );
    }

    const gasSync = await triggerGasSync(fetchImpl, env, user, action, payload);
    if (!gasSync.ok) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, gasSync.error || { code: "SYNC_ERROR", message: "Google Sheets sync failed." }),
        corsHeaders
      );
    }
    await appendAuditBestEffort(fetchImpl, env, {
      email: user.email,
      role: user.role,
      auditAction: action,
      status: "success",
      meta: "Synced Google Sheets -> Supabase"
    });
    const syncedAt = String(gasSync.data?.syncedAt || new Date().toISOString());
    return jsonReply(200, gatewayEnvelope(true, gasSync.data, undefined, syncedAt), corsHeaders);
  }

  // Pillar F: Scoped Read-Only Driver Portal (`/my-payslips`)
  if (action === "myPayslips") {
    if (!["driver", "owner", "admin", "ops"].includes(user.role)) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "FORBIDDEN", message: "Access denied." }),
        corsHeaders
      );
    }
    const targetDriver =
      user.role === "driver"
        ? String(user.driverName || "")
        : String(payload.driverName || user.driverName || "");
    if (!targetDriver) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "BAD_REQUEST", message: "Driver profile is missing a mapped driverName." }),
        corsHeaders
      );
    }

    const [slipsRes, ledgerSliceRes, syncedAt] = await Promise.all([
      fetchImpl(
        `${base}/rest/v1/portal_driver_payslips?driver_name=ilike.${encodeURIComponent(targetDriver)}&select=week_key,payload&order=pay_period_end.desc.nullslast`,
        { method: "GET", headers: supabaseHeaders(env, bearerToken) }
      ),
      callPortalSyncEdge(fetchImpl, env, {
        action: "get_driver_ledger_slice",
        driverName: targetDriver
      }),
      fetchSyncStatus(fetchImpl, env, bearerToken)
    ]);
    if (!slipsRes.ok) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "QUERY_FAILED", message: "Unable to load payslips." }),
        corsHeaders
      );
    }
    const rows = (await slipsRes.json()) as Array<{ week_key: string; payload: SharedDriverPayslipView }>;
    const weeks: WeeklyPayrollMeta[] = rows.map((r) => r.payload.week);
    const reqWeek = String(payload.weekKey || "").trim();
    const chosen = reqWeek ? rows.find((r) => r.week_key === reqWeek) || rows[0] : rows[0];
    const allDriverLoans = (ledgerSliceRes.ok ? (ledgerSliceRes.data?.loans as LoanRecord[] | undefined) : undefined) || [];
    const activeLoans = allDriverLoans.filter((l) => l.status === "active");
    const promo = ledgerSliceRes.ok ? ((ledgerSliceRes.data?.promo as DriverPromoRecord | null | undefined) ?? null) : null;
    return jsonReply(
      200,
      gatewayEnvelope(
        true,
        {
          driverName: targetDriver,
          weeks,
          selectedPayslip: chosen ? chosen.payload : null,
          activeLoans,
          promo
        },
        undefined,
        syncedAt
      ),
      corsHeaders
    );
  }

  // Drivers cannot access fleet-wide V1/V2 dashboards below this guard
  if (user.role === "driver") {
    return jsonReply(
      200,
      gatewayEnvelope(false, undefined, { code: "FORBIDDEN", message: "Driver accounts are scoped strictly to My Payslips." }),
      corsHeaders
    );
  }

  // Pillar F: Sign 7-day read-only Share Link
  if (action === "createPayslipShareLink") {
    if (!["owner", "admin", "ops"].includes(user.role)) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "FORBIDDEN", message: "You do not have permission to share payslips." }),
        corsHeaders
      );
    }
    const weekKey = String(payload.weekKey || "").trim();
    const driverName = String(payload.driverName || "").trim();
    const ttlDays = Math.min(30, Math.max(1, Number(payload.expiresInDays || 7)));
    if (!weekKey || !driverName) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "BAD_REQUEST", message: "weekKey and driverName are required." }),
        corsHeaders
      );
    }
    const exp = Math.floor(Date.now() / 1000) + ttlDays * 86400;
    const token = await signPayslipShareToken({ weekKey, driverName, exp }, env);
    await appendAuditBestEffort(fetchImpl, env, {
      email: user.email,
      role: user.role,
      auditAction: "createPayslipShareLink",
      status: "success",
      meta: `Shared ${weekKey}`
    });
    return jsonReply(
      200,
      gatewayEnvelope(
        true,
        {
          token,
          expiresAt: new Date(exp * 1000).toISOString(),
          sharePath: `#/payslip-share?token=${encodeURIComponent(token)}`
        },
        undefined
      ),
      corsHeaders
    );
  }

  // Pointers: Read endpoints serve directly from Supabase Postgres without blocking on GAS sync.
  // Pillar D: Dispatch Efficiency & 6-Month Rolling KPIs
  if (action === "dispatchEfficiency") {
    const [effRes, perfRes, syncedAt] = await Promise.all([
      fetchImpl(
        `${base}/rest/v1/portal_dispatch_efficiency?select=month_key,label,year,month,payload&order=year.desc,month.desc`,
        { method: "GET", headers: supabaseHeaders(env, bearerToken) }
      ),
      fetchImpl(
        `${base}/rest/v1/portal_snapshots?snapshot_key=eq.performance_kpis&select=payload&limit=1`,
        { method: "GET", headers: supabaseHeaders(env, bearerToken) }
      ),
      fetchSyncStatus(fetchImpl, env, bearerToken)
    ]);

    if (!effRes.ok) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "QUERY_FAILED", message: "Unable to load dispatch efficiency data." }),
        corsHeaders
      );
    }

    const effRows = (await effRes.json()) as Array<{
      month_key: string;
      label: string;
      year: number;
      month: number;
      payload: DispatchEfficiencyMonth;
    }>;
    const perfRows = perfRes.ok ? ((await perfRes.json()) as Array<{ payload: Record<string, unknown> }>) : [];
    const reqMonthKey = String(payload.monthKey || "").trim();
    const chosen = reqMonthKey ? effRows.find((r) => r.month_key === reqMonthKey) || effRows[0] : effRows[0];

    return jsonReply(
      200,
      gatewayEnvelope(
        true,
        {
          availableMonths: effRows.map((r) => ({ monthKey: r.month_key, label: r.label, year: r.year, month: r.month })),
          selectedMonth: chosen ? chosen.payload : null,
          performanceKpis: perfRows[0]?.payload || {
            monthsAnalyzed: 0,
            latestMomGrowthPct: null,
            avgWeeklyGross: 0,
            avgDailyGross: 0,
            driverAvgHourlyGross: 0,
            tripsPerDriverHour: 0,
            series: []
          }
        },
        undefined,
        syncedAt
      ),
      corsHeaders
    );
  }

  // Pillar E: Dispatcher Payroll & Live USD->EGP Exchange Rate + Dual-Write Commit
  if (action === "dispatchPayroll") {
    if (!["owner", "admin"].includes(user.role)) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "FORBIDDEN", message: "Dispatcher payroll is restricted to Owner/Admin." }),
        corsHeaders
      );
    }
    const [res, syncedAt] = await Promise.all([
      fetchImpl(
        `${base}/rest/v1/portal_dispatch_payrolls?select=payload,synced_at&order=period_key.desc`,
        { method: "GET", headers: supabaseHeaders(env, bearerToken) }
      ),
      fetchSyncStatus(fetchImpl, env, bearerToken)
    ]);
    if (!res.ok) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "QUERY_FAILED", message: "Failed to load dispatcher payrolls." }),
        corsHeaders
      );
    }
    const rows = (await res.json()) as Array<{ payload: DispatchPayrollPeriod }>;
    return jsonReply(
      200,
      gatewayEnvelope(true, { periods: rows.map((r) => r.payload) }, undefined, syncedAt),
      corsHeaders
    );
  }

  if (action === "exchangeRate") {
    if (!["owner", "admin"].includes(user.role)) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "FORBIDDEN", message: "Access denied." }),
        corsHeaders
      );
    }
    const endpoints = [
      { url: "https://api.exchangerate-api.com/v4/latest/USD", source: "exchangerate-api" },
      { url: "https://open.er-api.com/v6/latest/USD", source: "open.er-api" }
    ];
    for (const ep of endpoints) {
      try {
        const fxRes = await fetchImpl(ep.url, { method: "GET" });
        if (!fxRes.ok) continue;
        const fxJson = (await fxRes.json()) as { rates?: { EGP?: number } };
        const rate = Number(fxJson?.rates?.EGP || 0);
        if (!rate) continue;
        return jsonReply(
          200,
          gatewayEnvelope(true, { rate: roundToTwo(rate), source: ep.source, fetchedAt: new Date().toISOString() }, undefined),
          corsHeaders
        );
      } catch {
        // Try fallback provider
      }
    }
    return jsonReply(
      200,
      gatewayEnvelope(false, undefined, { code: "FX_UNAVAILABLE", message: "Could not fetch live USD/EGP rate. Enter manually." }),
      corsHeaders
    );
  }

  if (action === "commitDispatchPayroll") {
    if (!["owner", "admin"].includes(user.role)) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "FORBIDDEN", message: "Only Owner/Admin can commit dispatcher payroll." }),
        corsHeaders
      );
    }
    const gasUrl = String(env.GAS_EXEC_URL || "").trim();
    const syncSecret = String(env.SUPABASE_SYNC_SECRET || "").trim();
    const upstream = await fetchImpl(gasUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "commitDispatchPayroll",
        payload,
        proxySecret: String(env.PROXY_SECRET || "").trim(),
        syncSecret,
        trustedUser: user
      }),
      redirect: "follow"
    });
    const rawCommit = await upstream.text();
    let gasJson: {
      ok: boolean;
      data?: { period_key: string; label: string; modified_time?: string | null; payload: DispatchPayrollPeriod };
      error?: { code: string; message: string };
    };
    try {
      gasJson = JSON.parse(rawCommit);
    } catch {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, {
          code: "UPSTREAM_INVALID",
          message: "Upstream Apps Script returned a non-JSON response (verify Working Time sheet sharing)."
        }),
        corsHeaders
      );
    }
    if (!gasJson.ok || !gasJson.data?.payload) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, gasJson.error || { code: "COMMIT_FAILED", message: "Failed to write payroll to sheet." }),
        corsHeaders
      );
    }

    // Immediate Dual-Write sync into Supabase Postgres
    const edgeRes = await callPortalSyncEdge(fetchImpl, env, {
      action: "ingest",
      dispatchPayrolls: [gasJson.data]
    });
    await appendAuditBestEffort(fetchImpl, env, {
      email: user.email,
      role: user.role,
      auditAction: "commitDispatchPayroll",
      status: edgeRes.ok ? "success" : "error",
      meta: `Dual-Write: ${gasJson.data.label}`
    });

    return jsonReply(
      200,
      gatewayEnvelope(
        true,
        { period: gasJson.data.payload, syncedAt: String(edgeRes.data?.syncedAt || new Date().toISOString()) },
        undefined
      ),
      corsHeaders
    );
  }

  if (action === "overview") {
    const rawPeriod = String(payload.period || "this_month").trim() as OverviewPeriod;
    const period: OverviewPeriod = ["this_month", "last_month", "last_30_days", "this_year", "all_time", "custom"].includes(rawPeriod)
      ? rawPeriod
      : "this_month";
    const startDate = String(payload.startDate || "").trim();
    const endDate = String(payload.endDate || "").trim();

    const [snapRes, monthsRes, syncedAt] = await Promise.all([
      fetchImpl(
        `${base}/rest/v1/portal_snapshots?snapshot_key=eq.overview&select=payload,synced_at&limit=1`,
        { method: "GET", headers: supabaseHeaders(env, bearerToken) }
      ),
      fetchImpl(
        `${base}/rest/v1/portal_daily_months?select=payload&order=year.desc,month.desc&limit=120`,
        { method: "GET", headers: supabaseHeaders(env, bearerToken) }
      ),
      fetchSyncStatus(fetchImpl, env, bearerToken)
    ]);
    if (!snapRes.ok) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "QUERY_FAILED", message: "Unable to read overview snapshot." }),
        corsHeaders
      );
    }
    const snapRows = (await snapRes.json()) as Array<{ payload: FleetOverviewResponse; synced_at?: string }>;
    if (!snapRows.length) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "NOT_FOUND", message: "Overview snapshot not synced yet. Click Refresh to run sync." }),
        corsHeaders
      );
    }
    const monthlyDocs = monthsRes.ok
      ? ((await monthsRes.json()) as Array<{ payload: DailyBalanceMonthResponse }>).map((r) => r.payload)
      : [];
    const data = computeOverviewForPeriod(
      snapRows[0].payload,
      monthlyDocs,
      period,
      period === "custom" ? { startDate, endDate } : undefined
    );
    return jsonReply(200, gatewayEnvelope(true, data, undefined, syncedAt || snapRows[0].synced_at || null), corsHeaders);
  }

  if (action === "searchIndex") {
    const canSeeWeeks = ["owner", "admin", "ops"].includes(user.role);
    const [monthsRes, weeksRes, ledgersRes] = await Promise.all([
      fetchImpl(
        `${base}/rest/v1/portal_daily_months?select=month_key,label,payload&order=year.desc,month.desc&limit=120`,
        { method: "GET", headers: supabaseHeaders(env, bearerToken) }
      ),
      canSeeWeeks
        ? fetchImpl(
            `${base}/rest/v1/portal_weekly_payrolls?select=week_key,label,pay_period_start,pay_period_end,modified_time&order=pay_period_end.desc.nullslast,modified_time.desc&limit=60`,
            { method: "GET", headers: supabaseHeaders(env, bearerToken) }
          )
        : Promise.resolve(null),
      canSeeWeeks
        ? fetchImpl(
            `${base}/rest/v1/portal_snapshots?snapshot_key=eq.ledgers&select=payload&limit=1`,
            { method: "GET", headers: supabaseHeaders(env, bearerToken) }
          )
        : Promise.resolve(null)
    ]);

    const monthRows = monthsRes.ok
      ? ((await monthsRes.json()) as Array<{ month_key: string; label: string; payload: DailyBalanceMonthResponse }>)
      : [];
    const monthlyDocs: DailyBalanceMonthResponse[] = monthRows.map((mr) => mr.payload);
    const driverResolver = buildDriverAliasResolver(monthlyDocs);
    const driverSet = new Set<string>();
    for (const doc of monthlyDocs) {
      for (const d of doc?.drivers || []) {
        const canon = driverResolver.canonicalize(d);
        if (canon) driverSet.add(canon);
      }
      for (const r of doc?.rows || []) {
        const canon = driverResolver.canonicalize(r.driver);
        if (canon) driverSet.add(canon);
      }
    }

    let weeks: WeeklyPayrollMeta[] = [];
    if (weeksRes && weeksRes.ok) {
      const wkRows = (await weeksRes.json()) as Array<{
        week_key: string;
        label: string;
        pay_period_start: string | null;
        pay_period_end: string | null;
        modified_time: string;
      }>;
      const finalMetas: WeeklyPayrollMeta[] = wkRows.map((w) => ({
        weekKey: w.week_key,
        label: w.label,
        fileName: w.label,
        payPeriodStart: w.pay_period_start,
        payPeriodEnd: w.pay_period_end,
        saturdayStamp: null,
        modifiedTime: w.modified_time
      }));
      const latestEnd = wkRows.find((w) => w.pay_period_end)?.pay_period_end || null;
      const ledgerRows = ledgersRes && ledgersRes.ok ? ((await ledgersRes.json()) as Array<{ payload: LoansAndPromosResponse }>) : [];
      const liveWeeks = buildLiveEstimateWeeks(latestEnd, monthlyDocs.slice(0, 2), ledgerRows[0]?.payload || null, finalMetas);
      weeks = liveWeeks.length ? liveWeeks[0].availableWeeks : finalMetas;
    }

    return jsonReply(
      200,
      gatewayEnvelope(
        true,
        {
          drivers: Array.from(driverSet).sort((a, b) => a.localeCompare(b)),
          months: monthRows.map((m) => ({ monthKey: m.month_key, label: m.label })),
          weeks
        },
        undefined
      ),
      corsHeaders
    );
  }

  if (action === "driverProfile") {
    const driverName = String(payload.driverName || "").trim();
    if (!driverName) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "BAD_REQUEST", message: "driverName is required." }),
        corsHeaders
      );
    }
    const canSeeFinance = ["owner", "admin", "ops"].includes(user.role);

    const [monthsRes, ledgersRes] = await Promise.all([
      fetchImpl(
        `${base}/rest/v1/portal_daily_months?select=month_key,label,year,month,payload&order=year.desc,month.desc&limit=120`,
        { method: "GET", headers: supabaseHeaders(env, bearerToken) }
      ),
      canSeeFinance
        ? fetchImpl(
            `${base}/rest/v1/portal_snapshots?snapshot_key=eq.ledgers&select=payload&limit=1`,
            { method: "GET", headers: supabaseHeaders(env, bearerToken) }
          )
        : Promise.resolve(null)
    ]);

    const monthRows = monthsRes.ok
      ? ((await monthsRes.json()) as Array<{ month_key: string; label: string; payload: DailyBalanceMonthResponse }>)
      : [];
    const driverResolver = buildDriverAliasResolver(monthRows.map((m) => m.payload));
    const canonicalName = driverResolver.canonicalize(driverName);
    const aliasSet = driverResolver.getAliasesLower(canonicalName);
    const aliasStrings = driverResolver.getAliasStrings(canonicalName);

    let slipsRes: Response | null = null;
    if (canSeeFinance) {
      const escapedAliases = aliasStrings
        .map((s) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"'))
        .filter(Boolean);
      const slipsQuery =
        escapedAliases.length > 1
          ? `driver_name=in.(${encodeURIComponent(escapedAliases.map((s) => `"${s}"`).join(","))})&select=payload&order=pay_period_end.desc.nullslast&limit=20`
          : `driver_name=ilike.${encodeURIComponent(canonicalName)}&select=payload&order=pay_period_end.desc.nullslast&limit=20`;
      slipsRes = await fetchImpl(`${base}/rest/v1/portal_driver_payslips?${slipsQuery}`, {
        method: "GET",
        headers: supabaseHeaders(env, bearerToken)
      });
    }

    const monthlyHistory: DriverProfileResponse["monthlyHistory"] = [];
    let totGross = 0;
    let totHours = 0;
    let totTrips = 0;
    let totBalance = 0;

    for (const mr of monthRows) {
      const mRows = (mr.payload.rows || []).filter((r) => aliasSet.has(normalizeDriverSpaces(r.driver).toLowerCase()));
      if (!mRows.length) continue;
      let g = 0;
      let h = 0;
      let tr = 0;
      let c = 0;
      let b = 0;
      const days = new Set<string>();
      for (const r of mRows) {
        g += r.grossFare;
        h += r.hours;
        tr += r.trips;
        c += r.cash;
        b += r.balance;
        days.add(r.isoDate);
      }
      totGross += g;
      totHours += h;
      totTrips += tr;
      totBalance += b;
      monthlyHistory.push({
        monthKey: mr.month_key,
        label: mr.label,
        daysWorked: days.size,
        grossFare: roundToTwo(g),
        hours: roundToTwo(h),
        trips: tr,
        cash: roundToTwo(c),
        balance: roundToTwo(b),
        avgPerHour: h > 0 ? roundToTwo(g / h) : 0,
        cph: h > 0 ? roundToTwo(tr / h) : 0
      });
    }

    const ledgerRows = ledgersRes && ledgersRes.ok ? ((await ledgersRes.json()) as Array<{ payload: LoansAndPromosResponse }>) : [];
    const ledgers = ledgerRows[0]?.payload || null;
    const promo = ledgers?.promos?.find((p) => aliasSet.has(normalizeDriverSpaces(p.driverName).toLowerCase())) || null;
    const loans = canSeeFinance
      ? (ledgers?.loans || []).filter((l) => aliasSet.has(normalizeDriverSpaces(l.driverName).toLowerCase()))
      : [];

    const slipRows = slipsRes && slipsRes.ok ? ((await slipsRes.json()) as Array<{ payload: DriverPayslipDetail }>) : [];
    const seenWeeks = new Set<string>();
    const recentPayslips: DriverProfileResponse["recentPayslips"] = [];
    for (const s of slipRows) {
      const wkKey = s.payload?.week?.weekKey;
      if (!wkKey || seenWeeks.has(wkKey)) continue;
      seenWeeks.add(wkKey);
      recentPayslips.push({
        week: s.payload.week,
        driverBalance: s.payload.summary.driverBalance,
        grossFare: s.payload.summary.grossFare,
        trips: s.payload.summary.trips
      });
    }
    recentPayslips.sort((a, b) =>
      String(b.week.payPeriodEnd || b.week.weekKey).localeCompare(String(a.week.payPeriodEnd || a.week.weekKey))
    );

    const profile: DriverProfileResponse = {
      driverName: canonicalName,
      promo,
      loans,
      monthlyHistory: [...monthlyHistory].reverse(),
      totals: {
        grossFare: roundToTwo(totGross),
        hours: roundToTwo(totHours),
        trips: totTrips,
        balance: roundToTwo(totBalance),
        avgPerHour: totHours > 0 ? roundToTwo(totGross / totHours) : 0,
        cph: totHours > 0 ? roundToTwo(totTrips / totHours) : 0
      },
      recentPayslips: recentPayslips.slice(0, 10)
    };
    return jsonReply(200, gatewayEnvelope(true, profile, undefined), corsHeaders);
  }

  // V1 Snapshot & Ledger Routes
  const snapshotActionKey: Record<string, { key: string; allowed: PortalRole[] }> = {
    dailyMonths: { key: "daily_months_meta", allowed: ["owner", "admin", "ops", "dispatcher"] },
    payrollWeeks: { key: "payroll_weeks_meta", allowed: ["owner", "admin", "ops"] },
    ledgers: { key: "ledgers", allowed: ["owner", "admin", "ops"] },
    systemHealth: { key: "system_health", allowed: ["owner", "admin"] }
  };

  if (snapshotActionKey[action]) {
    const spec = snapshotActionKey[action];
    if (!spec.allowed.includes(user.role)) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "FORBIDDEN", message: "You do not have permission to access this resource." }),
        corsHeaders
      );
    }

    const snapPromise = fetchImpl(
      `${base}/rest/v1/portal_snapshots?snapshot_key=eq.${encodeURIComponent(spec.key)}&select=payload,synced_at&limit=1`,
      { method: "GET", headers: supabaseHeaders(env, bearerToken) }
    );
    const syncPromise = fetchSyncStatus(fetchImpl, env, bearerToken);
    const auditPromise =
      action === "systemHealth"
        ? fetchImpl(
            `${base}/rest/v1/portal_audit_log?select=created_at,email,role,action,status,meta&order=created_at.desc&limit=40`,
            { method: "GET", headers: supabaseHeaders(env, bearerToken) }
          )
        : null;

    const [snapRes, syncedAt, auditRes] = await Promise.all([snapPromise, syncPromise, auditPromise]);
    if (!snapRes.ok) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "QUERY_FAILED", message: "Unable to read snapshot from database." }),
        corsHeaders
      );
    }
    const rows = (await snapRes.json()) as Array<{ payload: Record<string, unknown>; synced_at?: string }>;
    if (!rows.length) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "NOT_FOUND", message: "Snapshot not synced yet. Click Refresh to run sync." }),
        corsHeaders
      );
    }

    const data = rows[0].payload;
    if (action === "systemHealth" && auditRes && auditRes.ok) {
      const auditRows = (await auditRes.json()) as Array<{
        created_at: string;
        email: string;
        role: PortalRole | "unknown";
        action: string;
        status: "success" | "denied" | "error";
        meta: string;
      }>;
      const sysData = data as unknown as SystemHealthResponse;
      sysData.recentAuditLog = auditRows.map((r) => ({
        timestamp: r.created_at,
        email: r.email,
        role: r.role,
        action: r.action,
        status: r.status,
        meta: r.meta
      }));
    }

    return jsonReply(
      200,
      gatewayEnvelope(true, data, undefined, syncedAt || rows[0].synced_at || null),
      corsHeaders
    );
  }

  if (action === "dailyBalance") {
    const monthKey = String(payload.monthKey || "").trim();
    const query = monthKey
      ? `month_key=eq.${encodeURIComponent(monthKey)}&select=payload,synced_at&limit=1`
      : `select=payload,synced_at&order=year.desc,month.desc&limit=1`;
    const [res, monthsListRes, syncedAt] = await Promise.all([
      fetchImpl(`${base}/rest/v1/portal_daily_months?${query}`, {
        method: "GET",
        headers: supabaseHeaders(env, bearerToken)
      }),
      fetchImpl(
        `${base}/rest/v1/portal_daily_months?select=month_key,label,year,month,modified_time&order=year.desc,month.desc&limit=120`,
        {
          method: "GET",
          headers: supabaseHeaders(env, bearerToken)
        }
      ),
      fetchSyncStatus(fetchImpl, env, bearerToken)
    ]);
    if (!res.ok) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "QUERY_FAILED", message: "Failed to load Daily Balance data." }),
        corsHeaders
      );
    }
    const rows = (await res.json()) as Array<{ payload: DailyBalanceMonthResponse; synced_at?: string }>;
    if (!rows.length) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "NOT_FOUND", message: "Monthly Daily Balance data not found." }),
        corsHeaders
      );
    }

    let availableMonths = dedupeAvailableMonths(rows[0].payload.availableMonths);
    if (monthsListRes.ok) {
      const metaRows = (await monthsListRes.json()) as Array<{
        month_key?: string;
        label?: string;
        year?: number;
        month?: number;
        modified_time?: string | null;
      }>;
      if (Array.isArray(metaRows) && metaRows.length > 0) {
        const liveMonths = dedupeAvailableMonths(
          metaRows.map((m) => ({
            monthKey: String(m.month_key || ""),
            label: String(m.label || m.month_key || ""),
            year: Number(m.year || 0),
            month: Number(m.month || 0),
            fileName: "",
            modifiedTime: String(m.modified_time || "")
          }))
        );
        if (liveMonths.length > 0) {
          availableMonths = liveMonths;
        }
      }
    }

    const dedupedDrivers = Array.from(
      new Set((rows[0].payload.drivers || []).map((d) => String(d || "").trim()).filter(Boolean))
    );
    const data: DailyBalanceMonthResponse = {
      ...rows[0].payload,
      availableMonths,
      drivers: dedupedDrivers
    };
    return jsonReply(200, gatewayEnvelope(true, data, undefined, syncedAt || rows[0].synced_at || null), corsHeaders);
  }

  if (action === "payrollWeek") {
    if (!["owner", "admin", "ops"].includes(user.role)) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "FORBIDDEN", message: "You do not have permission to access payrolls." }),
        corsHeaders
      );
    }
    const weekKey = String(payload.weekKey || "").trim();
    const isLiveReq = weekKey.startsWith("live_");
    const query =
      weekKey && !isLiveReq
        ? `week_key=eq.${encodeURIComponent(weekKey)}&select=payload,synced_at&limit=1`
        : `select=payload,synced_at&order=pay_period_end.desc.nullslast,modified_time.desc&limit=1`;

    const [res, latestFinalRes, monthsRes, ledgersRes, syncedAt] = await Promise.all([
      fetchImpl(`${base}/rest/v1/portal_weekly_payrolls?${query}`, {
        method: "GET",
        headers: supabaseHeaders(env, bearerToken)
      }),
      fetchImpl(
        `${base}/rest/v1/portal_weekly_payrolls?select=pay_period_end&pay_period_end=not.is.null&order=pay_period_end.desc&limit=1`,
        { method: "GET", headers: supabaseHeaders(env, bearerToken) }
      ),
      fetchImpl(`${base}/rest/v1/portal_daily_months?select=payload&order=year.desc,month.desc&limit=2`, {
        method: "GET",
        headers: supabaseHeaders(env, bearerToken)
      }),
      fetchImpl(`${base}/rest/v1/portal_snapshots?snapshot_key=eq.ledgers&select=payload&limit=1`, {
        method: "GET",
        headers: supabaseHeaders(env, bearerToken)
      }),
      fetchSyncStatus(fetchImpl, env, bearerToken)
    ]);

    if (!res.ok) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "QUERY_FAILED", message: "Failed to load Weekly Payroll data." }),
        corsHeaders
      );
    }
    const rows = (await res.json()) as Array<{ payload: WeeklyPayrollResponse; synced_at?: string }>;
    if (!rows.length) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "NOT_FOUND", message: "Weekly payroll data not found." }),
        corsHeaders
      );
    }
    const basePayload = rows[0].payload;
    const latestEndRows = latestFinalRes.ok
      ? ((await latestFinalRes.json()) as Array<{ pay_period_end: string | null }>)
      : [];
    const latestFinalEnd = latestEndRows[0]?.pay_period_end || null;
    const monthlyDocs = monthsRes.ok
      ? ((await monthsRes.json()) as Array<{ payload: DailyBalanceMonthResponse }>).map((r) => r.payload)
      : [];
    const ledgerRows = ledgersRes.ok
      ? ((await ledgersRes.json()) as Array<{ payload: LoansAndPromosResponse }>)
      : [];
    const baseAvailableWeeks = dedupeAvailableWeeks(basePayload.availableWeeks);
    const liveWeeks = buildLiveEstimateWeeks(
      latestFinalEnd,
      monthlyDocs,
      ledgerRows[0]?.payload || null,
      baseAvailableWeeks
    );

    if (isLiveReq) {
      const matchedLive = liveWeeks.find((lw) => lw.week.weekKey === weekKey) || liveWeeks[0];
      if (!matchedLive) {
        return jsonReply(
          200,
          gatewayEnvelope(false, undefined, { code: "NOT_FOUND", message: "Live estimate week not available." }),
          corsHeaders
        );
      }
      const dedupedLive = {
        ...matchedLive,
        availableWeeks: dedupeAvailableWeeks(matchedLive.availableWeeks)
      };
      return jsonReply(200, gatewayEnvelope(true, dedupedLive, undefined, syncedAt || rows[0].synced_at || null), corsHeaders);
    }

    const enriched: WeeklyPayrollResponse = liveWeeks.length
      ? { ...basePayload, availableWeeks: dedupeAvailableWeeks(liveWeeks[0].availableWeeks) }
      : { ...basePayload, availableWeeks: baseAvailableWeeks };
    return jsonReply(200, gatewayEnvelope(true, enriched, undefined, syncedAt || rows[0].synced_at || null), corsHeaders);
  }

  if (action === "driverPayslip") {
    if (!["owner", "admin", "ops"].includes(user.role)) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "FORBIDDEN", message: "You do not have permission to access payslips." }),
        corsHeaders
      );
    }
    const weekKey = String(payload.weekKey || "").trim();
    const driverName = String(payload.driverName || "").trim();
    if (!driverName) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "BAD_REQUEST", message: "Driver name is required." }),
        corsHeaders
      );
    }

    if (weekKey.startsWith("live_")) {
      const [latestFinalRes, monthsRes, ledgersRes, syncedAt] = await Promise.all([
        fetchImpl(
          `${base}/rest/v1/portal_weekly_payrolls?select=pay_period_end&pay_period_end=not.is.null&order=pay_period_end.desc&limit=1`,
          { method: "GET", headers: supabaseHeaders(env, bearerToken) }
        ),
        fetchImpl(`${base}/rest/v1/portal_daily_months?select=payload&order=year.desc,month.desc&limit=2`, {
          method: "GET",
          headers: supabaseHeaders(env, bearerToken)
        }),
        fetchImpl(`${base}/rest/v1/portal_snapshots?snapshot_key=eq.ledgers&select=payload&limit=1`, {
          method: "GET",
          headers: supabaseHeaders(env, bearerToken)
        }),
        fetchSyncStatus(fetchImpl, env, bearerToken)
      ]);
      const latestEndRows = latestFinalRes.ok
        ? ((await latestFinalRes.json()) as Array<{ pay_period_end: string | null }>)
        : [];
      const monthlyDocs = monthsRes.ok
        ? ((await monthsRes.json()) as Array<{ payload: DailyBalanceMonthResponse }>).map((r) => r.payload)
        : [];
      const ledgerRows = ledgersRes.ok
        ? ((await ledgersRes.json()) as Array<{ payload: LoansAndPromosResponse }>)
        : [];
      const liveWeeks = buildLiveEstimateWeeks(latestEndRows[0]?.pay_period_end || null, monthlyDocs, ledgerRows[0]?.payload || null);
      const liveWeek = liveWeeks.find((w) => w.week.weekKey === weekKey) || liveWeeks[0];
      const slip = liveWeek ? buildPayslipFromStored(liveWeek, monthlyDocs, driverName) : null;
      if (!slip) {
        return jsonReply(
          200,
          gatewayEnvelope(false, undefined, { code: "NOT_FOUND", message: "Driver not found in live estimate week." }),
          corsHeaders
        );
      }
      return jsonReply(200, gatewayEnvelope(true, slip, undefined, syncedAt), corsHeaders);
    }

    const weekQuery = weekKey
      ? `week_key=eq.${encodeURIComponent(weekKey)}&select=payload,synced_at&limit=1`
      : `select=payload,synced_at&order=pay_period_end.desc.nullslast,modified_time.desc&limit=1`;
    const [weekRes, syncedAt] = await Promise.all([
      fetchImpl(`${base}/rest/v1/portal_weekly_payrolls?${weekQuery}`, {
        method: "GET",
        headers: supabaseHeaders(env, bearerToken)
      }),
      fetchSyncStatus(fetchImpl, env, bearerToken)
    ]);
    if (!weekRes.ok) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "QUERY_FAILED", message: "Failed to load payroll week." }),
        corsHeaders
      );
    }
    const weekRows = (await weekRes.json()) as Array<{ payload: WeeklyPayrollResponse; synced_at?: string }>;
    if (!weekRows.length) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "NOT_FOUND", message: "Weekly payroll not found." }),
        corsHeaders
      );
    }
    const weekData = weekRows[0].payload;
    const startIso = weekData.week.payPeriodStart;
    const endIso = weekData.week.payPeriodEnd;
    let monthlyDocs: DailyBalanceMonthResponse[] = [];
    if (startIso && endIso) {
      const startMk = startIso.slice(0, 7);
      const endMk = endIso.slice(0, 7);
      const monthKeys = startMk === endMk ? [startMk] : [startMk, endMk];
      const inList = monthKeys.map((k) => `"${k}"`).join(",");
      const monthsRes = await fetchImpl(
        `${base}/rest/v1/portal_daily_months?month_key=in.(${encodeURIComponent(inList)})&select=payload`,
        { method: "GET", headers: supabaseHeaders(env, bearerToken) }
      );
      if (monthsRes.ok) {
        const mRows = (await monthsRes.json()) as Array<{ payload: DailyBalanceMonthResponse }>;
        monthlyDocs = mRows.map((r) => r.payload);
      }
    }

    const slip = buildPayslipFromStored(weekData, monthlyDocs, driverName);
    if (!slip) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, { code: "NOT_FOUND", message: "Driver not found in selected weekly payroll." }),
        corsHeaders
      );
    }
    return jsonReply(200, gatewayEnvelope(true, slip, undefined, syncedAt || weekRows[0].synced_at || null), corsHeaders);
  }

  return jsonReply(
    200,
    gatewayEnvelope(false, undefined, { code: "BAD_REQUEST", message: `Unsupported action: ${action}` }),
    corsHeaders
  );
}
