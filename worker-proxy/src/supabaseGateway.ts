import type {
  AuthUser,
  DailyBalanceMonthResponse,
  DriverPayslipDetail,
  PayslipDailyItem,
  PayslipDeductionItem,
  PortalRole,
  SystemHealthResponse,
  WeeklyPayrollResponse
} from "../../shared/types/api";
import type { WorkerEnv } from "./index";

const ALLOWED_ROLES = new Set<PortalRole>(["owner", "admin", "ops", "dispatcher"]);

function roundToTwo(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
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
    role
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
  const syncUrl = String(env.SUPABASE_SYNC_URL || "").trim();
  const syncSecret = String(env.SUPABASE_SYNC_SECRET || "").trim();
  if (!syncUrl || !syncSecret) return;
  try {
    await fetchImpl(syncUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-sync-secret": syncSecret
      },
      body: JSON.stringify({ action: "append_audit", ...entry })
    });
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

  const upstream = await fetchImpl(gasUrl, {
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
  });
  const text = await upstream.text();
  const gasRes = JSON.parse(text) as {
    ok: boolean;
    data?: { ingestPayload?: Record<string, unknown>; summary?: Record<string, unknown> };
    error?: { code: string; message: string };
  };
  if (!gasRes.ok || !gasRes.data?.ingestPayload) {
    return { ok: false, error: gasRes.error || { code: "SYNC_ERROR", message: "GAS failed to build sync bundle." } };
  }

  const edgeRes = await fetchImpl(syncUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-sync-secret": syncSecret
    },
    body: JSON.stringify(gasRes.data.ingestPayload)
  });
  const edgeJson = (await edgeRes.json()) as {
    ok: boolean;
    data?: Record<string, unknown>;
    error?: { code: string; message: string };
  };
  if (!edgeRes.ok || !edgeJson.ok) {
    return { ok: false, error: edgeJson.error || { code: "SYNC_ERROR", message: "Supabase ingest failed." } };
  }

  return {
    ok: true,
    data: {
      ...(gasRes.data.summary || {}),
      ...(edgeJson.data || {})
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
    {}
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

    // Verify current password first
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

    // Issue fresh session token
    const reAuthRes = await fetchImpl(`${base}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: supabaseHeaders(env),
      body: JSON.stringify({ email: user.email, password: newPassword })
    });
    const reAuthJson = reAuthRes.ok
      ? ((await reAuthRes.json()) as { access_token?: string; expires_in?: number })
      : { access_token: bearerToken, expires_in: 3600 };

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
          expiresAt: getJwtExpiryIso(nextToken, reAuthJson.expires_in),
          user
        },
        undefined
      ),
      corsHeaders
    );
  }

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

  // Optional forceRefresh before data reads
  if (forceRefresh && ["owner", "admin", "ops"].includes(user.role)) {
    const gasSync = await triggerGasSync(fetchImpl, env, user, "syncSupabase", {});
    if (!gasSync.ok) {
      return jsonReply(
        200,
        gatewayEnvelope(false, undefined, gasSync.error || { code: "SYNC_ERROR", message: "Failed to refresh sheets." }),
        corsHeaders
      );
    }
  }

  const snapshotActionKey: Record<string, { key: string; allowed: PortalRole[] }> = {
    overview: { key: "overview", allowed: ["owner", "admin", "ops", "dispatcher"] },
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
    const [res, syncedAt] = await Promise.all([
      fetchImpl(`${base}/rest/v1/portal_daily_months?${query}`, {
        method: "GET",
        headers: supabaseHeaders(env, bearerToken)
      }),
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
    return jsonReply(200, gatewayEnvelope(true, rows[0].payload, undefined, syncedAt || rows[0].synced_at || null), corsHeaders);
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
    const query = weekKey
      ? `week_key=eq.${encodeURIComponent(weekKey)}&select=payload,synced_at&limit=1`
      : `select=payload,synced_at&order=pay_period_end.desc.nullslast,modified_time.desc&limit=1`;
    const [res, syncedAt] = await Promise.all([
      fetchImpl(`${base}/rest/v1/portal_weekly_payrolls?${query}`, {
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
    return jsonReply(200, gatewayEnvelope(true, rows[0].payload, undefined, syncedAt || rows[0].synced_at || null), corsHeaders);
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
