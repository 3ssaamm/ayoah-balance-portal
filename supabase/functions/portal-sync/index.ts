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

async function upsertRest(
  supabaseUrl: string,
  serviceKey: string,
  table: string,
  onConflict: string,
  rows: unknown[]
): Promise<void> {
  if (!rows.length) return;
  const res = await fetch(`${supabaseUrl}/rest/v1/${table}?on_conflict=${encodeURIComponent(onConflict)}`, {
    method: "POST",
    headers: serviceHeaders(serviceKey, { Prefer: "resolution=merge-duplicates,return=minimal" }),
    body: JSON.stringify(rows)
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Upsert ${table} failed (${res.status}): ${txt}`);
  }
}

async function pruneMissingKeys(
  supabaseUrl: string,
  serviceKey: string,
  table: string,
  keyCol: string,
  keepKeys: string[]
): Promise<void> {
  if (!keepKeys.length) return;
  const quotedList = keepKeys.map((k) => `"${String(k).replace(/"/g, "")}"`).join(",");
  const res = await fetch(
    `${supabaseUrl}/rest/v1/${table}?${keyCol}=not.in.(${encodeURIComponent(quotedList)})`,
    {
      method: "DELETE",
      headers: serviceHeaders(serviceKey, { Prefer: "return=minimal" })
    }
  );
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Prune ${table} failed (${res.status}): ${txt}`);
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
    if (action === "bootstrap_owner" || action === "upsert_user") {
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      const displayName = String(body.displayName || "AYOAH Owner").trim();
      const role = String(body.role || "ops").trim().toLowerCase();
      if (!email || !["owner", "admin", "ops", "dispatcher"].includes(role)) {
        return jsonResponse(400, { ok: false, error: { code: "BAD_REQUEST", message: "Valid email and role required." } });
      }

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
          app_metadata: { role, display_name: displayName }
        };
        if (password) updatePayload.password = password;
        const updRes = await fetch(`${supabaseUrl}/auth/v1/admin/users/${existing.id}`, {
          method: "PUT",
          headers: serviceHeaders(serviceKey),
          body: JSON.stringify(updatePayload)
        });
        if (!updRes.ok) throw new Error(`User update failed (${updRes.status}): ${await updRes.text()}`);
        return jsonResponse(200, { ok: true, data: { userId: existing.id, email, role, mode: "updated" } });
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
          app_metadata: { role, display_name: displayName }
        })
      });
      if (!createRes.ok) throw new Error(`User create failed (${createRes.status}): ${await createRes.text()}`);
      const created = (await createRes.json()) as { id?: string; user?: { id?: string } };
      return jsonResponse(200, {
        ok: true,
        data: { userId: created.id || created.user?.id || "", email, role, mode: "created" }
      });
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

    if (action === "ingest") {
      const snapshots = Array.isArray(body.snapshots) ? (body.snapshots as SnapshotUpsert[]) : [];
      const dailyMonths = Array.isArray(body.dailyMonths) ? (body.dailyMonths as DailyMonthUpsert[]) : [];
      const weeklyPayrolls = Array.isArray(body.weeklyPayrolls) ? (body.weeklyPayrolls as WeeklyPayrollUpsert[]) : [];
      const syncStatus = body.syncStatus as Record<string, unknown> | undefined;

      await upsertRest(
        supabaseUrl,
        serviceKey,
        "portal_snapshots",
        "snapshot_key",
        snapshots.map((s) => ({ ...s, synced_at: nowIso }))
      );
      await upsertRest(
        supabaseUrl,
        serviceKey,
        "portal_daily_months",
        "month_key",
        dailyMonths.map((d) => ({ ...d, synced_at: nowIso }))
      );
      await upsertRest(
        supabaseUrl,
        serviceKey,
        "portal_weekly_payrolls",
        "week_key",
        weeklyPayrolls.map((w) => ({ ...w, synced_at: nowIso }))
      );

      if (Array.isArray(body.keepMonthKeys) && body.keepMonthKeys.length > 0) {
        await pruneMissingKeys(supabaseUrl, serviceKey, "portal_daily_months", "month_key", body.keepMonthKeys as string[]);
      }
      if (Array.isArray(body.keepWeekKeys) && body.keepWeekKeys.length > 0) {
        await pruneMissingKeys(supabaseUrl, serviceKey, "portal_weekly_payrolls", "week_key", body.keepWeekKeys as string[]);
      }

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
          snapshotsUpserted: snapshots.length,
          dailyMonthsUpserted: dailyMonths.length,
          weeklyPayrollsUpserted: weeklyPayrolls.length
        }
      });
    }

    return jsonResponse(400, { ok: false, error: { code: "BAD_REQUEST", message: `Unsupported action: ${action}` } });
  } catch (err) {
    return jsonResponse(500, {
      ok: false,
      error: { code: "SYNC_ERROR", message: err instanceof Error ? err.message : "Edge sync error." }
    });
  }
});
