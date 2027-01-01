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
      const dispatchEfficiencyUpserted = await upsertRest(
        supabaseUrl,
        serviceKey,
        "portal_dispatch_efficiency",
        "month_key",
        dispatchEfficiency.map((de) => ({ ...de, synced_at: nowIso }))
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
