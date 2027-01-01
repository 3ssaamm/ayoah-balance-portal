import "jsr:@supabase/functions-js/edge-runtime.d.ts";

interface SnapshotUpsert {
  snapshot_key: string;
  min_role: "owner" | "admin" | "ops" | "dispatcher";
  payload: unknown;
  synced_at?: string;
}

interface DailyMonthUpsert {
  month_key: string;
  label: string;
  year: number;
  month: number;
  modified_time?: string | null;
  payload: unknown;
  synced_at?: string;
}

interface WeeklyPayrollUpsert {
  week_key: string;
  label: string;
  pay_period_start?: string | null;
  pay_period_end?: string | null;
  modified_time?: string | null;
  payload: unknown;
  synced_at?: string;
}

interface DispatchEfficiencyUpsert {
  month_key: string;
  label: string;
  year: number;
  month: number;
  payload: unknown;
  synced_at?: string;
}

interface DispatchPayrollUpsert {
  period_key: string;
  label: string;
  modified_time?: string | null;
  payload: unknown;
  synced_at?: string;
}

interface DriverPayslipUpsert {
  week_key: string;
  driver_name: string;
  pay_period_start?: string | null;
  pay_period_end?: string | null;
  payload: unknown;
  synced_at?: string;
}

const DEFAULT_BONUS_LEADERS = new Set(["nour", "muhammad"]);
const DEFAULT_BONUS_EXCLUDED = new Set(["mohanad"]);
const EXCLUDED_DISPATCH_TIMESHEET_NAMES = ["abdulrahman", "abdelrahman", "abdo", "fares"];
const FIXED_SCHEDULE_NOUR_DAILY_HOURS = 6;
const DISPATCH_DAILY_OPERATING_WINDOW_HOURS = 20.0;
const DISPATCH_AVG_CONCURRENT = 1.95;

function roundToTwo(n: unknown): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function isExcludedDispatcherName(name: string): boolean {
  const norm = String(name || "").trim().toLowerCase();
  return EXCLUDED_DISPATCH_TIMESHEET_NAMES.some((sub) => norm.includes(sub));
}

function computeFixedNourMonthHours(year: number, monthOneBased: number, maxDayOfMonth?: number | null): number {
  const daysInMonth = new Date(Date.UTC(year, monthOneBased, 0)).getUTCDate();
  const limitDay =
    typeof maxDayOfMonth === "number" && maxDayOfMonth > 0 && maxDayOfMonth < daysInMonth
      ? Math.floor(maxDayOfMonth)
      : daysInMonth;
  let total = 0;
  for (let day = 1; day <= limitDay; day++) {
    const dow = new Date(Date.UTC(year, monthOneBased - 1, day)).getUTCDay();
    if (dow >= 1 && dow <= 5) {
      total += FIXED_SCHEDULE_NOUR_DAILY_HOURS;
    }
  }
  return roundToTwo(total);
}

interface PrivateDispatchEmployee {
  name: string;
  totalWT: number;
  totalOT: number;
  rate: number;
  baseComp: number;
  isDR: boolean;
}

interface PrivateDispatchTab {
  monthKey: string;
  label: string;
  sheetName: string;
  employees: PrivateDispatchEmployee[];
}

interface BonusSummaryShape {
  bonusUsdPool?: number;
  grandTotalCredit?: number;
  qualifiedEntriesCount?: number;
  hasBonusSheet?: boolean;
}

interface StoredDailyMonthRow {
  month_key: string;
  label: string;
  year: number;
  month: number;
  payload?: {
    month?: { monthKey?: string; label?: string; year?: number; month?: number };
    rows?: Array<{ isoDate?: string }>;
    driverSummaries?: Array<{ driver?: string; hours?: number; trips?: number }>;
    totals?: { hours?: number; trips?: number };
    bonusSummary?: BonusSummaryShape;
  };
}

function buildDispatchPayrollPayloadFromTab(
  tab: PrivateDispatchTab,
  fileUpdated: string | null,
  bonusSummary?: BonusSummaryShape | null
): Record<string, unknown> {
  const sourceEmployees = (tab.employees || []).map((emp) => ({
    name: String(emp.name || "").trim(),
    isDR: Boolean(emp.isDR),
    isSelfCalculated: false,
    note: undefined as string | undefined,
    totalWT: roundToTwo(emp.totalWT),
    totalOT: roundToTwo(emp.totalOT),
    rate: roundToTwo(emp.rate),
    baseComp: roundToTwo(emp.baseComp)
  })).filter((e) => Boolean(e.name));

  const hasNour = sourceEmployees.some((emp) => emp.name.toLowerCase() === "nour");
  if (!hasNour) {
    sourceEmployees.unshift({
      name: "Nour",
      isDR: false,
      isSelfCalculated: true,
      note: "Self-calc (~6h/day, 5d/wk)",
      totalWT: 0,
      totalOT: 0,
      rate: 0,
      baseComp: 0
    });
  }

  let grandWT = 0;
  let grandOT = 0;
  let grandBase = 0;

  const employees = sourceEmployees.map((emp) => {
    const lower = emp.name.toLowerCase();
    const isLeader = DEFAULT_BONUS_LEADERS.has(lower);
    const isExcluded = DEFAULT_BONUS_EXCLUDED.has(lower);
    const displayWT = emp.isDR ? roundToTwo(emp.totalWT * 0.5) : roundToTwo(emp.totalWT);
    grandWT = roundToTwo(grandWT + displayWT);
    grandOT = roundToTwo(grandOT + emp.totalOT);
    grandBase = roundToTwo(grandBase + emp.baseComp);
    return {
      name: emp.name,
      isDR: emp.isDR,
      isSelfCalculated: emp.isSelfCalculated,
      ...(emp.note ? { note: emp.note } : {}),
      totalWT: emp.totalWT,
      displayWT,
      totalOT: emp.totalOT,
      rate: emp.rate,
      baseComp: emp.baseComp,
      isLeader,
      isExcludedFromBonus: isExcluded,
      bonus: 0,
      totalComp: emp.baseComp
    };
  });

  const bonusUsdPool = bonusSummary ? Math.max(0, Number(bonusSummary.bonusUsdPool || 0)) : 0;
  const bonusSource = bonusSummary && bonusSummary.hasBonusSheet ? "daily_balance_bonus_sheet" : "manual";

  return {
    periodKey: tab.monthKey,
    label: tab.label || tab.sheetName,
    sheetName: tab.sheetName,
    modifiedTime: fileUpdated,
    bonusUsdPool,
    bonusSource,
    ...(bonusSummary && typeof bonusSummary.grandTotalCredit === "number"
      ? { bonusSheetGrandTotal: bonusSummary.grandTotalCredit }
      : {}),
    ...(bonusSummary && typeof bonusSummary.qualifiedEntriesCount === "number"
      ? { bonusQualifiedCount: bonusSummary.qualifiedEntriesCount }
      : {}),
    usdToEgpRate: 0,
    totalEgpPool: 0,
    employees,
    totals: {
      totalWT: grandWT,
      totalOT: grandOT,
      baseComp: grandBase,
      bonus: 0,
      totalComp: grandBase
    },
    committedAt: null
  };
}

function buildEfficiencyPayloadFromLabor(
  meta: { monthKey: string; label: string; year: number; month: number },
  totalDriverHours: number,
  totalTrips: number,
  driverSummaries: Array<{ driver?: string; hours?: number; trips?: number }>,
  labor: {
    standardHours: number;
    overtimeHours: number;
    source: string;
    label: string;
    dispatcherBreakdown: Array<{
      name: string;
      regularHours: number;
      overtimeHours: number;
      totalHours: number;
      source: string;
    }>;
  }
): Record<string, unknown> {
  const daysInMonth = new Date(Date.UTC(meta.year, meta.month, 0)).getUTCDate();
  const safeDriverHours = roundToTwo(totalDriverHours);
  const standardDispatchHours = roundToTwo(labor.standardHours);
  const overtimeHours = roundToTwo(labor.overtimeHours);
  const totalDispatchHours = roundToTwo(standardDispatchHours + overtimeHours);

  const fleetDispatchRatio = safeDriverHours > 0 ? Number((totalDispatchHours / safeDriverHours).toFixed(4)) : 0;
  const supportMinsPerRoadHour = roundToTwo(fleetDispatchRatio * 60);
  const driverLeverageRatio = totalDispatchHours > 0 ? Number((safeDriverHours / totalDispatchHours).toFixed(2)) : 0;
  const estConcurrentCars =
    safeDriverHours > 0 ? Number((safeDriverHours / daysInMonth / DISPATCH_DAILY_OPERATING_WINDOW_HOURS).toFixed(2)) : 0;
  const liveCarsPerDispatcher =
    estConcurrentCars > 0 ? Number((estConcurrentCars / DISPATCH_AVG_CONCURRENT).toFixed(2)) : 0;

  const drivers = (driverSummaries || []).map((d) => {
    const hrs = roundToTwo(d.hours || 0);
    const trips = Number(d.trips || 0);
    const sharePct = safeDriverHours > 0 ? Number(((hrs / safeDriverHours) * 100).toFixed(1)) : 0;
    const allocDisp = roundToTwo(hrs * fleetDispatchRatio);
    return {
      driverName: String(d.driver || ""),
      driverHours: hrs,
      shareOfFleetPct: sharePct,
      allocatedDispatchHours: allocDisp,
      completedTrips: trips,
      tripsPerDriverHour: hrs > 0 ? Number((trips / hrs).toFixed(2)) : 0,
      tripsPerDispatchHour: allocDisp > 0 ? Number((trips / allocDisp).toFixed(2)) : 0
    };
  });

  return {
    monthKey: meta.monthKey,
    label: meta.label,
    year: meta.year,
    month: meta.month,
    daysInMonth,
    laborSource: labor.source,
    laborSourceLabel: labor.label,
    totalDriverHours: safeDriverHours,
    standardDispatchHours,
    overtimeHours,
    totalDispatchHours,
    fleetDispatchRatio,
    supportMinsPerRoadHour,
    driverLeverageRatio,
    estConcurrentCars,
    liveCarsPerDispatcher,
    operatingWindowHours: DISPATCH_DAILY_OPERATING_WINDOW_HOURS,
    avgConcurrentDispatchers: DISPATCH_AVG_CONCURRENT,
    totalTrips,
    dispatcherBreakdown: labor.dispatcherBreakdown,
    drivers
  };
}

function buildTimesheetLaborFromTab(
  tab: PrivateDispatchTab,
  year: number,
  monthOneBased: number,
  maxDayOfMonth?: number | null
): {
  standardHours: number;
  overtimeHours: number;
  source: string;
  label: string;
  dispatcherBreakdown: Array<{
    name: string;
    regularHours: number;
    overtimeHours: number;
    totalHours: number;
    source: string;
  }>;
} {
  let wtSum = 0;
  let otSum = 0;
  let hasNour = false;
  const breakdown: Array<{
    name: string;
    regularHours: number;
    overtimeHours: number;
    totalHours: number;
    source: string;
  }> = [];

  for (const emp of tab.employees || []) {
    if (emp.isDR || isExcludedDispatcherName(emp.name)) continue;
    const regHrs = roundToTwo(emp.totalWT || 0);
    const otHrs = roundToTwo(emp.totalOT || 0);
    wtSum += regHrs;
    otSum += otHrs;
    breakdown.push({
      name: String(emp.name || "").trim(),
      regularHours: regHrs,
      overtimeHours: otHrs,
      totalHours: roundToTwo(regHrs + otHrs),
      source: "Timesheet"
    });
    if (String(emp.name || "").trim().toLowerCase() === "nour") {
      hasNour = true;
    }
  }

  if (!hasNour) {
    const nourHrs = computeFixedNourMonthHours(year, monthOneBased, maxDayOfMonth);
    wtSum += nourHrs;
    breakdown.push({
      name: "Nour",
      regularHours: nourHrs,
      overtimeHours: 0,
      totalHours: nourHrs,
      source: "Fixed Schedule (6h/day, 5d/wk · Self-calc)"
    });
  }

  return {
    standardHours: roundToTwo(wtSum),
    overtimeHours: roundToTwo(otSum),
    source: "timesheet",
    label: `Timesheet (${tab.sheetName}) + Fixed Nour (6h/day, 5d/wk)`,
    dispatcherBreakdown: breakdown
  };
}

const VALID_ROLES = new Set(["owner", "admin", "ops", "dispatcher", "driver"]);

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" }
  });
}

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function serviceHeaders(serviceKey: string, extra?: Record<string, string>): Record<string, string> {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
    ...(extra || {})
  };
}

async function verifySyncSecret(supabaseUrl: string, serviceKey: string, incomingSecret: string): Promise<boolean> {
  if (!incomingSecret) return false;
  const incomingHash = await sha256Hex(incomingSecret.trim());
  const res = await fetch(
    `${supabaseUrl}/rest/v1/portal_internal_keys?key=eq.sync_secret_sha256&select=value_hash&limit=1`,
    { headers: serviceHeaders(serviceKey) }
  );
  if (!res.ok) return false;
  const rows = (await res.json()) as Array<{ value_hash?: string }>;
  const expectedHash = String(rows?.[0]?.value_hash || "").trim().toLowerCase();
  return constantTimeEqual(incomingHash, expectedHash);
}

class SyncEdgeError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 500) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function parseIsoMs(val: unknown): number {
  if (!val) return 0;
  const ms = Date.parse(String(val));
  return Number.isNaN(ms) ? 0 : ms;
}

function dedupeRowsByConflictKeys(rows: unknown[], onConflict: string, table: string): unknown[] {
  if (!rows.length) return rows;
  const cols = onConflict
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);
  if (!cols.length) return rows;

  const map = new Map<string, Record<string, unknown>>();
  let dropped = 0;

  for (const item of rows) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const key = cols.map((c) => String(rec[c] ?? "")).join("\u0000");
    const existing = map.get(key);
    if (!existing) {
      map.set(key, rec);
      continue;
    }
    dropped++;
    const exMs = parseIsoMs(existing.modified_time);
    const incMs = parseIsoMs(rec.modified_time);
    if (incMs >= exMs) {
      map.set(key, rec);
    }
  }

  if (dropped > 0) {
    console.warn(`[portal-sync] Deduplicated ${dropped} duplicate row(s) for ${table} on (${onConflict}).`);
  }
  return Array.from(map.values());
}

async function upsertRest(
  supabaseUrl: string,
  serviceKey: string,
  table: string,
  onConflict: string,
  rows: unknown[]
): Promise<number> {
  const deduped = dedupeRowsByConflictKeys(rows, onConflict, table);
  if (!deduped.length) return 0;
  const res = await fetch(`${supabaseUrl}/rest/v1/${table}?on_conflict=${encodeURIComponent(onConflict)}`, {
    method: "POST",
    headers: serviceHeaders(serviceKey, { Prefer: "resolution=merge-duplicates,return=minimal" }),
    body: JSON.stringify(deduped)
  });
  if (!res.ok) {
    const txt = await res.text();
    console.error(`[portal-sync] Upsert ${table} failed (${res.status}):`, txt);
    const isConflict = txt.includes('"21000"') || txt.includes('"23505"') || txt.includes("ON CONFLICT");
    throw new SyncEdgeError(
      isConflict ? "SYNC_CONFLICT" : "SYNC_DB_ERROR",
      "Sync couldn't finish saving the latest records right now. Please try refreshing again shortly.",
      500
    );
  }
  return deduped.length;
}

async function pruneMissingKeys(
  supabaseUrl: string,
  serviceKey: string,
  table: string,
  keyCol: string,
  keepKeys: string[]
): Promise<void> {
  const uniqueKeys = Array.from(new Set(keepKeys.map((k) => String(k || "").trim()).filter(Boolean)));
  if (!uniqueKeys.length) return;
  const quotedList = uniqueKeys.map((k) => `"${k.replace(/"/g, "")}"`).join(",");
  const res = await fetch(
    `${supabaseUrl}/rest/v1/${table}?${keyCol}=not.in.(${encodeURIComponent(quotedList)})`,
    {
      method: "DELETE",
      headers: serviceHeaders(serviceKey, { Prefer: "return=minimal" })
    }
  );
  if (!res.ok) {
    const txt = await res.text();
    console.error(`[portal-sync] Prune ${table} failed (${res.status}):`, txt);
    throw new SyncEdgeError(
      "SYNC_PRUNE_ERROR",
      "Sync couldn't finish cleaning up older records right now. Please try refreshing again shortly.",
      500
    );
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return jsonResponse(405, { ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "Use POST." } });
  }

  const supabaseUrl = String(Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
  const serviceKey = String(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "");
  if (!supabaseUrl || !serviceKey) {
    return jsonResponse(500, { ok: false, error: { code: "CONFIG_ERROR", message: "Missing Supabase env." } });
  }

  const syncSecret = req.headers.get("x-sync-secret") || "";
  const authorized = await verifySyncSecret(supabaseUrl, serviceKey, syncSecret);
  if (!authorized) {
    return jsonResponse(403, { ok: false, error: { code: "FORBIDDEN", message: "Invalid sync secret." } });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse(400, { ok: false, error: { code: "INVALID_JSON", message: "Malformed JSON body." } });
  }

  const action = String(body.action || "ingest").trim();
  const nowIso = new Date().toISOString();

  try {
    if (action === "list_users") {
      const listRes = await fetch(
        `${supabaseUrl}/auth/v1/admin/users?page=1&per_page=200`,
        { headers: serviceHeaders(serviceKey) }
      );
      if (!listRes.ok) {
        throw new Error(`Admin users list failed (${listRes.status})`);
      }
      const listJson = (await listRes.json()) as {
        users?: Array<{
          id: string;
          email?: string;
          created_at?: string;
          last_sign_in_at?: string | null;
          app_metadata?: { role?: string; display_name?: string; driver_name?: string | null };
        }>;
      };
      const users = (listJson.users || []).map((u) => ({
        userId: u.id,
        email: String(u.email || "").toLowerCase(),
        displayName: String(u.app_metadata?.display_name || u.email || "Portal User"),
        role: String(u.app_metadata?.role || "ops").toLowerCase(),
        driverName: u.app_metadata?.driver_name || null,
        createdAt: u.created_at || nowIso,
        lastSignInAt: u.last_sign_in_at || null
      }));
      return jsonResponse(200, { ok: true, data: { users } });
    }

    if (action === "bootstrap_owner" || action === "upsert_user") {
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      const displayName = String(body.displayName || "AYOAH User").trim();
      const role = String(body.role || "ops").trim().toLowerCase();
      const driverName = body.driverName ? String(body.driverName).trim() : null;

      if (!email || !VALID_ROLES.has(role)) {
        return jsonResponse(400, { ok: false, error: { code: "BAD_REQUEST", message: "Valid email and role required." } });
      }
      if (role === "driver" && !driverName) {
        return jsonResponse(400, { ok: false, error: { code: "BAD_REQUEST", message: "Driver name is required for driver accounts." } });
      }

      const appMeta: Record<string, unknown> = {
        role,
        display_name: displayName,
        driver_name: role === "driver" ? driverName : null
      };

      const listRes = await fetch(
        `${supabaseUrl}/auth/v1/admin/users?page=1&per_page=200`,
        { headers: serviceHeaders(serviceKey) }
      );
      if (!listRes.ok) {
        throw new Error(`Admin users list failed (${listRes.status})`);
      }
      const listJson = (await listRes.json()) as { users?: Array<{ id: string; email?: string }> };
      const existing = (listJson.users || []).find((u) => String(u.email || "").toLowerCase() === email);

      if (existing) {
        const updatePayload: Record<string, unknown> = {
          email_confirm: true,
          app_metadata: appMeta
        };
        if (password) updatePayload.password = password;
        const updRes = await fetch(`${supabaseUrl}/auth/v1/admin/users/${existing.id}`, {
          method: "PUT",
          headers: serviceHeaders(serviceKey),
          body: JSON.stringify(updatePayload)
        });
        if (!updRes.ok) throw new Error(`User update failed (${updRes.status}): ${await updRes.text()}`);
        return jsonResponse(200, {
          ok: true,
          data: { userId: existing.id, email, displayName, role, driverName, mode: "updated" }
        });
      }

      if (!password || password.length < 10) {
        return jsonResponse(400, { ok: false, error: { code: "BAD_REQUEST", message: "Password (min 10 chars) required to create user." } });
      }
      const createRes = await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
        method: "POST",
        headers: serviceHeaders(serviceKey),
        body: JSON.stringify({
          email,
          password,
          email_confirm: true,
          app_metadata: appMeta
        })
      });
      if (!createRes.ok) throw new Error(`User create failed (${createRes.status}): ${await createRes.text()}`);
      const created = (await createRes.json()) as { id?: string; user?: { id?: string } };
      return jsonResponse(200, {
        ok: true,
        data: { userId: created.id || created.user?.id || "", email, displayName, role, driverName, mode: "created" }
      });
    }

    if (action === "list_invites") {
      const [invRes, listUsersRes] = await Promise.all([
        fetch(`${supabaseUrl}/rest/v1/portal_invitations?select=*&order=invited_at.desc&limit=200`, {
          headers: serviceHeaders(serviceKey)
        }),
        fetch(`${supabaseUrl}/auth/v1/admin/users?page=1&per_page=200`, {
          headers: serviceHeaders(serviceKey)
        })
      ]);
      if (!invRes.ok) {
        throw new Error(`Invitations query failed (${invRes.status}): ${await invRes.text()}`);
      }
      const rawInvites = (await invRes.json()) as Array<{
        id: string;
        email: string;
        display_name: string;
        role: string;
        driver_name: string | null;
        invited_by: string;
        status: "pending" | "accepted" | "revoked";
        delivery_method: "email" | "link_only";
        invited_at: string;
        accepted_at: string | null;
        revoked_at: string | null;
      }>;
      const lastSignInByEmail = new Map<string, string>();
      if (listUsersRes.ok) {
        const usersJson = (await listUsersRes.json()) as {
          users?: Array<{ email?: string; last_sign_in_at?: string | null }>;
        };
        for (const u of usersJson.users || []) {
          if (u.email && u.last_sign_in_at) {
            lastSignInByEmail.set(String(u.email).toLowerCase(), u.last_sign_in_at);
          }
        }
      }

      const reconciledIds: Array<{ id: string; acceptedAt: string }> = [];
      const invites = rawInvites.map((row) => {
        let status = row.status;
        let acceptedAt = row.accepted_at;
        if (status === "pending") {
          const signedAt = lastSignInByEmail.get(row.email.toLowerCase());
          if (signedAt && signedAt >= row.invited_at) {
            status = "accepted";
            acceptedAt = signedAt;
            reconciledIds.push({ id: row.id, acceptedAt: signedAt });
          }
        }
        return {
          id: row.id,
          email: row.email,
          displayName: row.display_name,
          role: row.role,
          driverName: row.driver_name,
          invitedBy: row.invited_by,
          status,
          deliveryMethod: row.delivery_method,
          invitedAt: row.invited_at,
          acceptedAt,
          revokedAt: row.revoked_at
        };
      });

      if (reconciledIds.length > 0) {
        await Promise.all(
          reconciledIds.map((r) =>
            fetch(`${supabaseUrl}/rest/v1/portal_invitations?id=eq.${encodeURIComponent(r.id)}`, {
              method: "PATCH",
              headers: serviceHeaders(serviceKey, { Prefer: "return=minimal" }),
              body: JSON.stringify({ status: "accepted", accepted_at: r.acceptedAt })
            })
          )
        );
      }

      return jsonResponse(200, { ok: true, data: { invites } });
    }

    if (action === "create_invite") {
      const email = String(body.email || "").trim().toLowerCase();
      const displayName = String(body.displayName || "").trim();
      const role = String(body.role || "ops").trim().toLowerCase();
      const driverName = body.driverName ? String(body.driverName).trim() : null;
      const invitedBy = String(body.invitedBy || "owner").trim().toLowerCase();
      const redirectTo = body.redirectTo ? String(body.redirectTo).trim() : "";

      if (!email || !displayName || !VALID_ROLES.has(role)) {
        return jsonResponse(400, { ok: false, error: { code: "BAD_REQUEST", message: "Valid email, display name, and role are required." } });
      }
      if (role === "driver" && !driverName) {
        return jsonResponse(400, { ok: false, error: { code: "BAD_REQUEST", message: "Exact Sheet Driver Name is required for driver invites." } });
      }

      // Revoke any older pending invites for the same email
      await fetch(
        `${supabaseUrl}/rest/v1/portal_invitations?email=ilike.${encodeURIComponent(email)}&status=eq.pending`,
        {
          method: "PATCH",
          headers: serviceHeaders(serviceKey, { Prefer: "return=minimal" }),
          body: JSON.stringify({ status: "revoked", revoked_at: nowIso })
        }
      );

      const appMeta: Record<string, unknown> = {
        role,
        display_name: displayName,
        driver_name: role === "driver" ? driverName : null
      };

      let emailSent = false;
      let emailWarning: string | null = null;

      // Check if user already exists in Supabase Auth
      const listRes = await fetch(
        `${supabaseUrl}/auth/v1/admin/users?page=1&per_page=200`,
        { headers: serviceHeaders(serviceKey) }
      );
      if (listRes.ok) {
        const listJson = (await listRes.json()) as {
          users?: Array<{ id: string; email?: string; email_confirmed_at?: string | null; last_sign_in_at?: string | null }>;
        };
        const existing = (listJson.users || []).find((u) => String(u.email || "").toLowerCase() === email);

        if (existing) {
          // Ensure app_metadata reflects newest role & displayName
          await fetch(`${supabaseUrl}/auth/v1/admin/users/${existing.id}`, {
            method: "PUT",
            headers: serviceHeaders(serviceKey),
            body: JSON.stringify({ app_metadata: appMeta })
          });
          emailWarning = existing.last_sign_in_at
            ? "Account already registered; share the copyable link below so they can set a new password."
            : "Account already exists; share the copyable link below so they can finish setting their password.";
        } else {
          const inviteBody: Record<string, unknown> = {
            email,
            data: { display_name: displayName }
          };
          const inviteUrl = redirectTo
            ? `${supabaseUrl}/auth/v1/invite?redirect_to=${encodeURIComponent(redirectTo)}`
            : `${supabaseUrl}/auth/v1/invite`;
          const invRes = await fetch(inviteUrl, {
            method: "POST",
            headers: serviceHeaders(serviceKey),
            body: JSON.stringify(inviteBody)
          });
          if (invRes.ok) {
            const invJson = (await invRes.json()) as { id?: string; user?: { id?: string } };
            const createdUserId = invJson.id || invJson.user?.id || "";
            if (createdUserId) {
              await fetch(`${supabaseUrl}/auth/v1/admin/users/${createdUserId}`, {
                method: "PUT",
                headers: serviceHeaders(serviceKey),
                body: JSON.stringify({ app_metadata: appMeta })
              });
            }
            emailSent = true;
          } else {
            const errTxt = await invRes.text();
            emailWarning = `Supabase email delivery unavailable (${invRes.status}); share the copyable invite link directly. ${errTxt.slice(0, 120)}`;
          }
        }
      } else {
        emailWarning = "Could not query existing Auth users for email dispatch; share the copyable invite link directly.";
      }

      const insRes = await fetch(`${supabaseUrl}/rest/v1/portal_invitations`, {
        method: "POST",
        headers: serviceHeaders(serviceKey, { Prefer: "return=representation" }),
        body: JSON.stringify([
          {
            email,
            display_name: displayName,
            role,
            driver_name: role === "driver" ? driverName : null,
            invited_by: invitedBy,
            status: "pending",
            delivery_method: emailSent ? "email" : "link_only",
            invited_at: nowIso
          }
        ])
      });
      if (!insRes.ok) {
        throw new Error(`Failed to record invitation (${insRes.status}): ${await insRes.text()}`);
      }
      const inserted = (await insRes.json()) as Array<{
        id: string;
        email: string;
        display_name: string;
        role: string;
        driver_name: string | null;
        invited_by: string;
        status: "pending" | "accepted" | "revoked";
        delivery_method: "email" | "link_only";
        invited_at: string;
        accepted_at: string | null;
        revoked_at: string | null;
      }>;
      const row = inserted[0];
      return jsonResponse(200, {
        ok: true,
        data: {
          invitation: {
            id: row.id,
            email: row.email,
            displayName: row.display_name,
            role: row.role,
            driverName: row.driver_name,
            invitedBy: row.invited_by,
            status: row.status,
            deliveryMethod: row.delivery_method,
            invitedAt: row.invited_at,
            acceptedAt: row.accepted_at,
            revokedAt: row.revoked_at
          },
          emailSent,
          emailWarning
        }
      });
    }

    if (action === "get_invite") {
      const inviteId = String(body.inviteId || "").trim();
      if (!inviteId) {
        return jsonResponse(400, { ok: false, error: { code: "BAD_REQUEST", message: "inviteId is required." } });
      }
      const res = await fetch(
        `${supabaseUrl}/rest/v1/portal_invitations?id=eq.${encodeURIComponent(inviteId)}&select=*&limit=1`,
        { headers: serviceHeaders(serviceKey) }
      );
      if (!res.ok) throw new Error(`Invite lookup failed (${res.status})`);
      const rows = (await res.json()) as Array<{
        id: string;
        email: string;
        display_name: string;
        role: string;
        driver_name: string | null;
        invited_by: string;
        status: "pending" | "accepted" | "revoked";
        delivery_method: "email" | "link_only";
        invited_at: string;
        accepted_at: string | null;
        revoked_at: string | null;
      }>;
      if (!rows.length) {
        return jsonResponse(404, { ok: false, error: { code: "INVALID_INVITE", message: "Invitation not found." } });
      }
      const r = rows[0];
      return jsonResponse(200, {
        ok: true,
        data: {
          invitation: {
            id: r.id,
            email: r.email,
            displayName: r.display_name,
            role: r.role,
            driverName: r.driver_name,
            invitedBy: r.invited_by,
            status: r.status,
            deliveryMethod: r.delivery_method,
            invitedAt: r.invited_at,
            acceptedAt: r.accepted_at,
            revokedAt: r.revoked_at
          }
        }
      });
    }

    if (action === "revoke_invite") {
      const inviteId = String(body.inviteId || "").trim();
      if (!inviteId) {
        return jsonResponse(400, { ok: false, error: { code: "BAD_REQUEST", message: "inviteId is required." } });
      }
      const res = await fetch(
        `${supabaseUrl}/rest/v1/portal_invitations?id=eq.${encodeURIComponent(inviteId)}&status=eq.pending`,
        {
          method: "PATCH",
          headers: serviceHeaders(serviceKey, { Prefer: "return=minimal" }),
          body: JSON.stringify({ status: "revoked", revoked_at: nowIso })
        }
      );
      if (!res.ok) throw new Error(`Revoke invite failed (${res.status}): ${await res.text()}`);
      return jsonResponse(200, { ok: true, data: { revoked: true } });
    }

    if (action === "complete_invite") {
      const inviteId = String(body.inviteId || "").trim();
      const password = String(body.password || "");
      if (!inviteId || password.length < 10) {
        return jsonResponse(400, { ok: false, error: { code: "BAD_REQUEST", message: "Valid invite and password (min 10 chars) required." } });
      }
      const invRes = await fetch(
        `${supabaseUrl}/rest/v1/portal_invitations?id=eq.${encodeURIComponent(inviteId)}&select=*&limit=1`,
        { headers: serviceHeaders(serviceKey) }
      );
      if (!invRes.ok) throw new Error(`Invite lookup failed (${invRes.status})`);
      const invRows = (await invRes.json()) as Array<{
        id: string;
        email: string;
        display_name: string;
        role: string;
        driver_name: string | null;
        status: string;
      }>;
      if (!invRows.length || invRows[0].status !== "pending") {
        return jsonResponse(400, {
          ok: false,
          error: { code: "INVALID_INVITE", message: "This invitation is invalid, already accepted, or revoked." }
        });
      }
      const inv = invRows[0];
      const appMeta: Record<string, unknown> = {
        role: inv.role,
        display_name: inv.display_name,
        driver_name: inv.role === "driver" ? inv.driver_name : null
      };

      const listRes = await fetch(
        `${supabaseUrl}/auth/v1/admin/users?page=1&per_page=200`,
        { headers: serviceHeaders(serviceKey) }
      );
      if (!listRes.ok) throw new Error(`Admin users list failed (${listRes.status})`);
      const listJson = (await listRes.json()) as { users?: Array<{ id: string; email?: string }> };
      const existing = (listJson.users || []).find((u) => String(u.email || "").toLowerCase() === inv.email.toLowerCase());

      if (existing) {
        const updRes = await fetch(`${supabaseUrl}/auth/v1/admin/users/${existing.id}`, {
          method: "PUT",
          headers: serviceHeaders(serviceKey),
          body: JSON.stringify({
            password,
            email_confirm: true,
            app_metadata: appMeta
          })
        });
        if (!updRes.ok) throw new Error(`Failed to set user password (${updRes.status}): ${await updRes.text()}`);
      } else {
        const createRes = await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
          method: "POST",
          headers: serviceHeaders(serviceKey),
          body: JSON.stringify({
            email: inv.email,
            password,
            email_confirm: true,
            app_metadata: appMeta
          })
        });
        if (!createRes.ok) throw new Error(`Failed to create user (${createRes.status}): ${await createRes.text()}`);
      }

      await fetch(`${supabaseUrl}/rest/v1/portal_invitations?id=eq.${encodeURIComponent(inviteId)}`, {
        method: "PATCH",
        headers: serviceHeaders(serviceKey, { Prefer: "return=minimal" }),
        body: JSON.stringify({ status: "accepted", accepted_at: nowIso })
      });

      return jsonResponse(200, {
        ok: true,
        data: {
          email: inv.email,
          displayName: inv.display_name,
          role: inv.role,
          driverName: inv.driver_name
        }
      });
    }

    if (action === "mark_invite_accepted_by_email") {
      const email = String(body.email || "").trim().toLowerCase();
      if (!email) {
        return jsonResponse(400, { ok: false, error: { code: "BAD_REQUEST", message: "email is required." } });
      }
      await fetch(
        `${supabaseUrl}/rest/v1/portal_invitations?email=ilike.${encodeURIComponent(email)}&status=eq.pending`,
        {
          method: "PATCH",
          headers: serviceHeaders(serviceKey, { Prefer: "return=minimal" }),
          body: JSON.stringify({ status: "accepted", accepted_at: nowIso })
        }
      );
      return jsonResponse(200, { ok: true, data: { accepted: true } });
    }

    if (action === "get_driver_ledger_slice") {
      const driverName = String(body.driverName || "").trim();
      if (!driverName) {
        return jsonResponse(400, { ok: false, error: { code: "BAD_REQUEST", message: "driverName is required." } });
      }
      const res = await fetch(
        `${supabaseUrl}/rest/v1/portal_snapshots?snapshot_key=eq.ledgers&select=payload&limit=1`,
        { headers: serviceHeaders(serviceKey) }
      );
      if (!res.ok) throw new Error(`Ledgers snapshot query failed (${res.status})`);
      const rows = (await res.json()) as Array<{
        payload?: {
          loans?: Array<{ driverName?: string; status?: string }>;
          promos?: Array<{ driverName?: string }>;
        };
      }>;
      const targetNorm = driverName.toLowerCase();
      const payloadObj = rows[0]?.payload || {};
      const loans = (payloadObj.loans || []).filter(
        (l) => String(l.driverName || "").trim().toLowerCase() === targetNorm
      );
      const promo =
        (payloadObj.promos || []).find((p) => String(p.driverName || "").trim().toLowerCase() === targetNorm) || null;
      return jsonResponse(200, { ok: true, data: { loans, promo } });
    }

    if (action === "get_driver_payslip") {
      const weekKey = String(body.weekKey || "").trim();
      const driverName = String(body.driverName || "").trim();
      if (!weekKey || !driverName) {
        return jsonResponse(400, { ok: false, error: { code: "BAD_REQUEST", message: "weekKey and driverName are required." } });
      }
      const q = `${supabaseUrl}/rest/v1/portal_driver_payslips?week_key=eq.${encodeURIComponent(weekKey)}&driver_name=ilike.${encodeURIComponent(driverName)}&select=payload&limit=1`;
      const res = await fetch(q, { headers: serviceHeaders(serviceKey) });
      if (!res.ok) throw new Error(`Driver payslip query failed (${res.status})`);
      const rows = (await res.json()) as Array<{ payload?: Record<string, unknown> }>;
      if (!rows.length || !rows[0].payload) {
        return jsonResponse(404, { ok: false, error: { code: "NOT_FOUND", message: "Payslip not found." } });
      }
      const slip = { ...rows[0].payload };
      if (slip.summary && typeof slip.summary === "object") {
        const cleanSummary = { ...(slip.summary as Record<string, unknown>) };
        delete cleanSummary.companyFee;
        slip.summary = cleanSummary;
      }
      return jsonResponse(200, { ok: true, data: slip });
    }

    if (action === "append_audit") {
      const entry = {
        created_at: nowIso,
        email: String(body.email || "unknown").trim().toLowerCase(),
        role: String(body.role || "unknown").trim().toLowerCase(),
        action: String(body.auditAction || "login").trim(),
        status: String(body.status || "success").trim(),
        meta: String(body.meta || "").trim()
      };
      const insRes = await fetch(`${supabaseUrl}/rest/v1/portal_audit_log`, {
        method: "POST",
        headers: serviceHeaders(serviceKey, { Prefer: "return=minimal" }),
        body: JSON.stringify([entry])
      });
      if (!insRes.ok) throw new Error(`Audit insert failed (${insRes.status}): ${await insRes.text()}`);
      return jsonResponse(200, { ok: true, data: { loggedAt: nowIso } });
    }

    if (action === "ingest_dispatch") {
      const fileUpdated = body.fileUpdated ? String(body.fileUpdated) : nowIso;
      const rawTabs = Array.isArray(body.tabs) ? (body.tabs as PrivateDispatchTab[]) : [];
      const tabs = rawTabs.filter((t) => t && typeof t.monthKey === "string" && t.monthKey.trim() && Array.isArray(t.employees));
      if (tabs.length === 0) {
        return jsonResponse(200, {
          ok: true,
          data: { syncedAt: nowIso, dispatchPayrollsUpserted: 0, dispatchEfficiencyUpserted: 0 }
        });
      }

      const monthKeys = Array.from(new Set(tabs.map((t) => t.monthKey.trim())));
      const inList = monthKeys.map((k) => `"${k.replace(/"/g, "")}"`).join(",");
      const dailyRes = await fetch(
        `${supabaseUrl}/rest/v1/portal_daily_months?month_key=in.(${encodeURIComponent(inList)})&select=month_key,label,year,month,payload`,
        { headers: serviceHeaders(serviceKey) }
      );
      const dailyByKey = new Map<string, StoredDailyMonthRow>();
      if (dailyRes.ok) {
        const dRows = (await dailyRes.json()) as StoredDailyMonthRow[];
        for (const row of dRows) {
          dailyByKey.set(row.month_key, row);
        }
      }

      const now = new Date();
      const curYear = now.getUTCFullYear();
      const curMonth = now.getUTCMonth() + 1;

      const payrollRows: DispatchPayrollUpsert[] = [];
      const effRows: DispatchEfficiencyUpsert[] = [];

      for (const tab of tabs) {
        const mk = tab.monthKey.trim();
        const dailyRow = dailyByKey.get(mk);
        const bonusSummary = dailyRow?.payload?.bonusSummary || null;

        payrollRows.push({
          period_key: mk,
          label: String(tab.label || tab.sheetName || mk),
          modified_time: fileUpdated,
          payload: buildDispatchPayrollPayloadFromTab(tab, fileUpdated, bonusSummary),
          synced_at: nowIso
        });

        if (dailyRow?.payload) {
          const year = Number(dailyRow.year || dailyRow.payload.month?.year || mk.slice(0, 4));
          const month = Number(dailyRow.month || dailyRow.payload.month?.month || mk.slice(5, 7));
          const label = String(dailyRow.label || dailyRow.payload.month?.label || tab.label || mk);

          let maxDayOfMonth: number | null = null;
          if (year === curYear && month === curMonth && Array.isArray(dailyRow.payload.rows) && dailyRow.payload.rows.length > 0) {
            let maxIso = "";
            for (const r of dailyRow.payload.rows) {
              const iso = String(r?.isoDate || "");
              if (iso.startsWith(`${mk}-`) && iso > maxIso) maxIso = iso;
            }
            if (maxIso.length === 10) {
              const parsedDay = parseInt(maxIso.slice(8, 10), 10);
              if (!Number.isNaN(parsedDay) && parsedDay > 0) maxDayOfMonth = parsedDay;
            }
          }

          const labor = buildTimesheetLaborFromTab(tab, year, month, maxDayOfMonth);
          const effPayload = buildEfficiencyPayloadFromLabor(
            { monthKey: mk, label, year, month },
            Number(dailyRow.payload.totals?.hours || 0),
            Number(dailyRow.payload.totals?.trips || 0),
            dailyRow.payload.driverSummaries || [],
            labor
          );
          effRows.push({
            month_key: mk,
            label,
            year,
            month,
            payload: effPayload,
            synced_at: nowIso
          });
        }
      }

      const dispatchPayrollsUpserted = await upsertRest(
        supabaseUrl,
        serviceKey,
        "portal_dispatch_payrolls",
        "period_key",
        payrollRows
      );
      const dispatchEfficiencyUpserted = await upsertRest(
        supabaseUrl,
        serviceKey,
        "portal_dispatch_efficiency",
        "month_key",
        effRows
      );

      // Clear any stale "Working Time spreadsheet is not shared" warning from portal_sync_status.
      const statusRes = await fetch(
        `${supabaseUrl}/rest/v1/portal_sync_status?id=eq.1&select=last_error&limit=1`,
        { headers: serviceHeaders(serviceKey) }
      );
      if (statusRes.ok) {
        const sRows = (await statusRes.json()) as Array<{ last_error?: string | null }>;
        const currentErr = String(sRows?.[0]?.last_error || "");
        if (currentErr.includes("Working Time spreadsheet is not shared")) {
          const remaining = currentErr
            .split("|")
            .map((p) => p.trim())
            .filter((p) => p && !p.includes("Working Time spreadsheet is not shared"));
          await fetch(`${supabaseUrl}/rest/v1/portal_sync_status?id=eq.1`, {
            method: "PATCH",
            headers: serviceHeaders(serviceKey, { Prefer: "return=minimal" }),
            body: JSON.stringify({ last_error: remaining.length > 0 ? remaining.join(" | ") : null })
          });
        }
      }

      return jsonResponse(200, {
        ok: true,
        data: {
          syncedAt: nowIso,
          dispatchPayrollsUpserted,
          dispatchEfficiencyUpserted
        }
      });
    }

    if (action === "ingest") {
      const snapshots = Array.isArray(body.snapshots) ? (body.snapshots as SnapshotUpsert[]) : [];
      const dailyMonths = Array.isArray(body.dailyMonths) ? (body.dailyMonths as DailyMonthUpsert[]) : [];
      const weeklyPayrolls = Array.isArray(body.weeklyPayrolls) ? (body.weeklyPayrolls as WeeklyPayrollUpsert[]) : [];
      const dispatchEfficiency = Array.isArray(body.dispatchEfficiency)
        ? (body.dispatchEfficiency as DispatchEfficiencyUpsert[])
        : [];
      const dispatchPayrolls = Array.isArray(body.dispatchPayrolls)
        ? (body.dispatchPayrolls as DispatchPayrollUpsert[])
        : [];
      const driverPayslips = Array.isArray(body.driverPayslips)
        ? (body.driverPayslips as DriverPayslipUpsert[])
        : [];
      const syncStatus = body.syncStatus as Record<string, unknown> | undefined;

      // Persist base detail tables first so snapshots & sync_status only advance after detail writes succeed.
      const dailyMonthsUpserted = await upsertRest(
        supabaseUrl,
        serviceKey,
        "portal_daily_months",
        "month_key",
        dailyMonths.map((d) => ({ ...d, synced_at: nowIso }))
      );
      const weeklyPayrollsUpserted = await upsertRest(
        supabaseUrl,
        serviceKey,
        "portal_weekly_payrolls",
        "week_key",
        weeklyPayrolls.map((w) => ({ ...w, synced_at: nowIso }))
      );
      // Protect real timesheet-backed dispatchEfficiency rows from being overwritten by calendar_fallback from info@ayoahgo.com.
      const protectedDispatchEff: DispatchEfficiencyUpsert[] = dispatchEfficiency.slice();
      const fallbackKeys = Array.from(
        new Set(
          protectedDispatchEff
            .filter((de) => (de?.payload as Record<string, unknown> | undefined)?.laborSource === "calendar_fallback")
            .map((de) => String(de.month_key || "").trim())
            .filter(Boolean)
        )
      );
      if (fallbackKeys.length > 0) {
        const inList = fallbackKeys.map((k) => `"${k.replace(/"/g, "")}"`).join(",");
        const existingEffRes = await fetch(
          `${supabaseUrl}/rest/v1/portal_dispatch_efficiency?month_key=in.(${encodeURIComponent(inList)})&select=month_key,payload`,
          { headers: serviceHeaders(serviceKey) }
        );
        if (existingEffRes.ok) {
          const existingRows = (await existingEffRes.json()) as Array<{
            month_key: string;
            payload?: Record<string, unknown>;
          }>;
          const existingTsByKey = new Map<string, Record<string, unknown>>();
          for (const ex of existingRows) {
            if (ex?.payload?.laborSource === "timesheet") {
              existingTsByKey.set(ex.month_key, ex.payload);
            }
          }
          for (let i = 0; i < protectedDispatchEff.length; i++) {
            const de = protectedDispatchEff[i];
            const inc = (de.payload || {}) as Record<string, unknown>;
            const prevTs = existingTsByKey.get(de.month_key);
            if (inc.laborSource === "calendar_fallback" && prevTs) {
              const incDrivers = Array.isArray(inc.drivers)
                ? (inc.drivers as Array<{ driverName?: string; driverHours?: number; completedTrips?: number }>).map((d) => ({
                    driver: d.driverName,
                    hours: d.driverHours,
                    trips: d.completedTrips
                  }))
                : [];
              protectedDispatchEff[i] = {
                ...de,
                payload: buildEfficiencyPayloadFromLabor(
                  { monthKey: de.month_key, label: de.label, year: de.year, month: de.month },
                  Number(inc.totalDriverHours || 0),
                  Number(inc.totalTrips || 0),
                  incDrivers,
                  {
                    standardHours: Number(prevTs.standardDispatchHours || 0),
                    overtimeHours: Number(prevTs.overtimeHours || 0),
                    source: "timesheet",
                    label: String(prevTs.laborSourceLabel || "Timesheet"),
                    dispatcherBreakdown: Array.isArray(prevTs.dispatcherBreakdown)
                      ? (prevTs.dispatcherBreakdown as Array<{
                          name: string;
                          regularHours: number;
                          overtimeHours: number;
                          totalHours: number;
                          source: string;
                        }>)
                      : []
                  }
                )
              };
            }
          }
        }
      }

      const dispatchEfficiencyUpserted = await upsertRest(
        supabaseUrl,
        serviceKey,
        "portal_dispatch_efficiency",
        "month_key",
        protectedDispatchEff.map((de) => ({ ...de, synced_at: nowIso }))
      );
      const dispatchPayrollsUpserted = await upsertRest(
        supabaseUrl,
        serviceKey,
        "portal_dispatch_payrolls",
        "period_key",
        dispatchPayrolls.map((dp) => ({ ...dp, synced_at: nowIso }))
      );
      const driverPayslipsUpserted = await upsertRest(
        supabaseUrl,
        serviceKey,
        "portal_driver_payslips",
        "week_key,driver_name",
        driverPayslips.map((sl) => ({ ...sl, synced_at: nowIso }))
      );

      if (Array.isArray(body.keepMonthKeys) && body.keepMonthKeys.length > 0) {
        await pruneMissingKeys(supabaseUrl, serviceKey, "portal_daily_months", "month_key", body.keepMonthKeys as string[]);
        await pruneMissingKeys(supabaseUrl, serviceKey, "portal_dispatch_efficiency", "month_key", body.keepMonthKeys as string[]);
      }
      if (Array.isArray(body.keepWeekKeys) && body.keepWeekKeys.length > 0) {
        await pruneMissingKeys(supabaseUrl, serviceKey, "portal_weekly_payrolls", "week_key", body.keepWeekKeys as string[]);
      }

      const snapshotsUpserted = await upsertRest(
        supabaseUrl,
        serviceKey,
        "portal_snapshots",
        "snapshot_key",
        snapshots.map((s) => ({ ...s, synced_at: nowIso }))
      );

      if (syncStatus) {
        await upsertRest(supabaseUrl, serviceKey, "portal_sync_status", "id", [
          {
            id: 1,
            last_synced_at: String(syncStatus.last_synced_at || nowIso),
            months_indexed: Number(syncStatus.months_indexed || 0),
            weeks_indexed: Number(syncStatus.weeks_indexed || 0),
            days_aggregated: Number(syncStatus.days_aggregated || 0),
            latest_daily_date: syncStatus.latest_daily_date ? String(syncStatus.latest_daily_date) : null,
            status: String(syncStatus.status || "ok"),
            last_error: syncStatus.last_error ? String(syncStatus.last_error) : null
          }
        ]);
      }

      return jsonResponse(200, {
        ok: true,
        data: {
          syncedAt: nowIso,
          snapshotsUpserted,
          dailyMonthsUpserted,
          weeklyPayrollsUpserted,
          dispatchEfficiencyUpserted,
          dispatchPayrollsUpserted,
          driverPayslipsUpserted
        }
      });
    }

    return jsonResponse(400, { ok: false, error: { code: "BAD_REQUEST", message: `Unsupported action: ${action}` } });
  } catch (err) {
    if (err instanceof SyncEdgeError) {
      return jsonResponse(err.status, {
        ok: false,
        error: { code: err.code, message: err.message }
      });
    }
    console.error("[portal-sync] Unhandled error:", err);
    return jsonResponse(500, {
      ok: false,
      error: {
        code: "SYNC_ERROR",
        message: "Sync encountered a temporary server error. Please try refreshing again shortly."
      }
    });
  }
});
