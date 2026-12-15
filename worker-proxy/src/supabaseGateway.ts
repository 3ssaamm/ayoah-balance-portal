import type {
  AuthUser,
  DailyBalanceMonthResponse,
  DispatchEfficiencyMonth,
  DispatchPayrollPeriod,
  DriverPayslipDetail,
  PayslipDailyItem,
  PayslipDeductionItem,
  PortalInvitationRecord,
  PortalRole,
  PortalUserRecord,
  SharedDriverPayslipView,
  SystemHealthResponse,
  WeeklyPayrollMeta,
  WeeklyPayrollResponse
} from "../../shared/types/api";
import type { WorkerEnv } from "./index";

const ALLOWED_ROLES = new Set<PortalRole>(["owner", "admin", "ops", "dispatcher", "driver"]);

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
  const json = (await res.json()) as {
    ok?: boolean;
    data?: Record<string, unknown>;
    error?: { code: string; message: string };
  };
  return { ok: Boolean(res.ok && json.ok), status: res.status, data: json.data, error: json.error };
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
    return { ok: false, error: gasRes.error || { code: "SYNC_ERROR", message: "GAS failed to build sync bundle." } };
  }

  const edgeRes = await callPortalSyncEdge(fetchImpl, env, gasRes.data.ingestPayload);
  if (!edgeRes.ok) {
    return { ok: false, error: edgeRes.error || { code: "SYNC_ERROR", message: "Supabase ingest failed." } };
  }

  return {
    ok: true,
    data: {
      ...(gasRes.data.summary || {}),
      ...(edgeRes.data || {})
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
          expiresAt: getJwtExpiryIso(authJson.access_token, authJson.expires_in),
          user: loggedUser
        },
        undefined,
        syncedAt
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

    const [slipsRes, syncedAt] = await Promise.all([
      fetchImpl(
        `${base}/rest/v1/portal_driver_payslips?driver_name=ilike.${encodeURIComponent(targetDriver)}&select=week_key,payload&order=pay_period_end.desc.nullslast`,
        { method: "GET", headers: supabaseHeaders(env, bearerToken) }
      ),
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
    return jsonReply(
      200,
      gatewayEnvelope(
        true,
        {
          driverName: targetDriver,
          weeks,
          selectedPayslip: chosen ? chosen.payload : null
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

  // V1 Snapshot & Ledger Routes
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
