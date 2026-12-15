import React, { useCallback, useEffect, useState } from "react";
import { Check, Copy, History, Mail, RefreshCw, ShieldCheck, UserPlus, XCircle } from "lucide-react";
import type {
  AuditLogEntry,
  DriveIndexEntry,
  InviteUserResponse,
  PortalInvitationRecord,
  PortalRole,
  PortalUserRecord,
  SystemHealthResponse
} from "@shared/types/api";
import { callPortalApi } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { DataTable, type DataTableColumn } from "../components/ui/DataTable";
import { KpiCard } from "../components/ui/KpiCard";
import { PageSkeleton } from "../components/ui/Skeleton";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { StatusBadge } from "../components/ui/StatusBadge";

export function SystemHealthPage({ onGlobalRefresh }: { onGlobalRefresh: () => void }) {
  const { token, user: currentUser } = useAuth();
  const [data, setData] = useState<SystemHealthResponse | null>(null);
  const [users, setUsers] = useState<PortalUserRecord[]>([]);
  const [invites, setInvites] = useState<PortalInvitationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [rebuilding, setRebuilding] = useState(false);
  const [backfilling, setBackfilling] = useState(false);
  const [backfillProgress, setBackfillProgress] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  // Invite provisioning form (no temporary passwords)
  const [staffEmail, setStaffEmail] = useState("");
  const [staffName, setStaffName] = useState("");
  const [staffRole, setStaffRole] = useState<PortalRole>("ops");
  const [staffDriverName, setStaffDriverName] = useState("");
  const [sendingInvite, setSendingInvite] = useState(false);
  const [latestInviteLink, setLatestInviteLink] = useState<string | null>(null);
  const [inviteWarning, setInviteWarning] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [healthRes, usersRes, invitesRes] = await Promise.allSettled([
        callPortalApi<SystemHealthResponse>("systemHealth", {}, { token }),
        callPortalApi<{ users: PortalUserRecord[] }>("listUsers", {}, { token }),
        callPortalApi<{ invites: PortalInvitationRecord[] }>("listInvites", {}, { token })
      ]);
      if (healthRes.status === "fulfilled" && healthRes.value.data) {
        setData(healthRes.value.data);
      } else if (healthRes.status === "rejected") {
        throw healthRes.reason;
      }
      if (usersRes.status === "fulfilled" && usersRes.value.data?.users) {
        setUsers(usersRes.value.data.users);
      }
      if (invitesRes.status === "fulfilled" && invitesRes.value.data?.invites) {
        setInvites(invitesRes.value.data.invites);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load system health.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const handleRebuild = async () => {
    setRebuilding(true);
    setBannerMsg(null);
    setError(null);
    try {
      await callPortalApi("refreshIndex", {}, { token, forceRefresh: true });
      setBannerMsg("DriveIndex rebuilt, Sheets synced incrementally to Supabase, and audit logged.");
      await load();
      onGlobalRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rebuild index.");
    } finally {
      setRebuilding(false);
    }
  };

  const handleBackfillHistory = async () => {
    setBackfilling(true);
    setBackfillProgress("Starting...");
    setBannerMsg(null);
    setError(null);
    try {
      let offset = 0;
      const limit = 6;
      let totalSynced = 0;
      let totalMonths = 0;
      for (let iter = 0; iter < 10; iter++) {
        const res = await callPortalApi<{ processed?: number; total?: number; hasMore?: boolean }>(
          "syncSupabase",
          { backfillKind: "daily", offset, limit },
          { token }
        );
        const processed = Number(res.data?.processed || 0);
        totalMonths = Number(res.data?.total || totalMonths);
        totalSynced += processed;
        setBackfillProgress(totalMonths > 0 ? `Backfilling ${Math.min(totalSynced, totalMonths)}/${totalMonths}...` : "Backfilling...");
        if (!res.data?.hasMore || processed === 0) break;
        offset += limit;
      }
      setBannerMsg(`Historical backfill complete: synced ${totalSynced} monthly Daily Balance & Dispatch Efficiency records to Supabase.`);
      await load();
      onGlobalRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to backfill historical months.");
    } finally {
      setBackfilling(false);
      setBackfillProgress("");
    }
  };

  const sendInviteRequest = async (payload: {
    email: string;
    displayName: string;
    role: PortalRole;
    driverName: string | null;
  }) => {
    setSendingInvite(true);
    setBannerMsg(null);
    setError(null);
    setInviteWarning(null);
    setCopiedLink(false);
    try {
      const originBase = typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : "";
      const res = await callPortalApi<InviteUserResponse>(
        "invitePortalUser",
        {
          email: payload.email.trim().toLowerCase(),
          displayName: payload.displayName.trim(),
          role: payload.role,
          driverName: payload.role === "driver" ? (payload.driverName || "").trim() : null,
          redirectTo: originBase
        },
        { token }
      );
      if (res.data) {
        const fullUrl = `${originBase}${res.data.invitePath}`;
        setLatestInviteLink(fullUrl);
        setInviteWarning(res.data.emailWarning || null);
        setBannerMsg(
          res.data.emailSent
            ? `Invite email sent to ${res.data.invitation.email} (${res.data.invitation.role}). You can also copy the backup setup link below.`
            : `Invitation recorded for ${res.data.invitation.email} (${res.data.invitation.role}). Copy and share the setup link below.`
        );
      }
      setStaffEmail("");
      setStaffName("");
      setStaffDriverName("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send invite.");
    } finally {
      setSendingInvite(false);
    }
  };

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendInviteRequest({
      email: staffEmail,
      displayName: staffName,
      role: staffRole,
      driverName: staffRole === "driver" ? staffDriverName : null
    });
  };

  const handleRevokeInvite = async (inviteId: string) => {
    setError(null);
    setBannerMsg(null);
    try {
      await callPortalApi("revokeInvite", { inviteId }, { token });
      setBannerMsg("Pending invitation revoked.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to revoke invitation.");
    }
  };

  const handleCopyInviteLink = async () => {
    if (!latestInviteLink) return;
    try {
      await navigator.clipboard.writeText(latestInviteLink);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // Clipboard blocked in non-HTTPS test context; link input remains selectable
    }
  };

  if (loading && !data) return <PageSkeleton />;
  if (error && !data) return <ErrorBanner message={error} onRetry={load} />;
  if (!data) return null;

  const indexCols: DataTableColumn<DriveIndexEntry>[] = [
    { key: "kind", header: "Kind", render: (r) => <StatusBadge tone={r.kind === "daily_month" ? "gold" : "blue"}>{r.kind === "daily_month" ? "Daily Month" : "Weekly Payroll"}</StatusBadge> },
    { key: "label", header: "Label", sortValue: (r) => r.label, render: (r) => <span className="font-semibold">{r.label}</span> },
    { key: "key", header: "Key", render: (r) => <span className="font-mono text-xs">{r.key}</span> },
    { key: "masked", header: "Sheet ID (Masked)", render: (r) => <span className="font-mono text-xs text-[var(--ink-muted)]">{r.fileIdMasked}</span> },
    { key: "modified", header: "Drive Modified", sortValue: (r) => r.modifiedTime, render: (r) => <span className="text-xs text-[var(--ink-muted)]">{r.modifiedTime.slice(0, 16).replace("T", " ")}</span> }
  ];

  const auditCols: DataTableColumn<AuditLogEntry>[] = [
    { key: "ts", header: "Timestamp", render: (r) => <span className="font-mono text-xs">{r.timestamp.slice(0, 19).replace("T", " ")}</span> },
    { key: "email", header: "User", render: (r) => <span className="font-medium">{r.email}</span> },
    { key: "role", header: "Role", render: (r) => <StatusBadge tone="slate">{r.role}</StatusBadge> },
    { key: "action", header: "Action", render: (r) => <span className="font-mono text-xs">{r.action}</span> },
    { key: "status", header: "Status", render: (r) => <StatusBadge tone={r.status === "success" ? "emerald" : "rose"}>{r.status}</StatusBadge> },
    { key: "meta", header: "Details", render: (r) => <span className="text-xs text-[var(--ink-muted)]">{r.meta}</span> }
  ];

  const userCols: DataTableColumn<PortalUserRecord>[] = [
    { key: "email", header: "Email", sortValue: (r) => r.email, render: (r) => <span className="font-semibold">{r.email}</span> },
    { key: "name", header: "Display Name", render: (r) => <span>{r.displayName}</span> },
    { key: "role", header: "Role", render: (r) => <StatusBadge tone={r.role === "owner" ? "gold" : r.role === "driver" ? "blue" : "slate"}>{r.role}</StatusBadge> },
    { key: "drv", header: "Scoped Driver", render: (r) => <span className="text-xs text-[var(--ink-muted)]">{r.driverName || "—"}</span> },
    { key: "last", header: "Last Sign-In", render: (r) => <span className="font-mono text-xs text-[var(--ink-muted)]">{r.lastSignInAt ? r.lastSignInAt.slice(0, 16).replace("T", " ") : "Never"}</span> }
  ];

  const inviteCols: DataTableColumn<PortalInvitationRecord>[] = [
    {
      key: "email",
      header: "Invitee",
      sortValue: (r) => r.email,
      render: (r) => (
        <div className="space-y-0.5">
          <div className="font-semibold text-[var(--ink-primary)]">{r.displayName}</div>
          <div className="text-xs text-[var(--ink-muted)]">{r.email}</div>
        </div>
      )
    },
    {
      key: "role",
      header: "Role",
      render: (r) => (
        <div className="inline-flex items-center gap-1.5">
          <StatusBadge tone={r.role === "driver" ? "blue" : "slate"}>{r.role}</StatusBadge>
          {r.driverName && <span className="text-[11px] text-[var(--ink-muted)]">({r.driverName})</span>}
        </div>
      )
    },
    {
      key: "sent",
      header: "Sent",
      sortValue: (r) => r.invitedAt,
      render: (r) => (
        <div className="space-y-0.5">
          <div className="font-mono text-xs text-[var(--ink-primary)]">{r.invitedAt.slice(0, 16).replace("T", " ")}</div>
          <div className="text-[11px] text-[var(--ink-muted)]">by {r.invitedBy}</div>
        </div>
      )
    },
    {
      key: "status",
      header: "Status",
      render: (r) => (
        <div className="space-y-0.5">
          <StatusBadge tone={r.status === "accepted" ? "emerald" : r.status === "pending" ? "amber" : "slate"}>
            {r.status}
          </StatusBadge>
          <div className="font-mono text-[11px] text-[var(--ink-muted)]">
            {r.acceptedAt ? r.acceptedAt.slice(0, 10) : r.revokedAt ? r.revokedAt.slice(0, 10) : "Awaiting user"}
          </div>
        </div>
      )
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      render: (r) =>
        r.status === "pending" ? (
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              disabled={sendingInvite}
              onClick={() =>
                sendInviteRequest({
                  email: r.email,
                  displayName: r.displayName,
                  role: r.role,
                  driverName: r.driverName || null
                })
              }
              className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/45 bg-[#D4AF37]/12 hover:bg-[#D4AF37]/25 px-2.5 py-1 text-[11px] font-semibold text-[#856814] dark:text-[#F0DC82]"
            >
              <Mail className="h-3 w-3" />
              Resend / Link
            </button>
            <button
              type="button"
              onClick={() => handleRevokeInvite(r.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300"
            >
              <XCircle className="h-3 w-3" />
              Revoke
            </button>
          </div>
        ) : (
          <span className="text-xs text-[var(--ink-muted)]">—</span>
        )
    }
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--ink-primary)]">
            System Health &amp; Team Access
          </h1>
          <p className="text-xs sm:text-sm text-[var(--ink-muted)] mt-0.5">
            Admin-only diagnostics · Environment: {data.environment.toUpperCase()} · Timezone: {data.timezone}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleBackfillHistory}
            disabled={backfilling || rebuilding}
            className="inline-flex items-center justify-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-inset)] hover:border-[#D4AF37]/60 text-[var(--ink-primary)] font-semibold text-xs px-4 py-2.5 disabled:opacity-60 min-h-[42px] transition-colors"
          >
            <History className={`h-4 w-4 text-[#9A7B1C] dark:text-[#D4AF37] ${backfilling ? "animate-spin" : ""}`} />
            {backfilling ? backfillProgress || "Backfilling..." : "Backfill All Months"}
          </button>

          <button
            type="button"
            onClick={handleRebuild}
            disabled={rebuilding || backfilling}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-[#D4AF37] hover:bg-[#E5C558] text-[#2C333B] font-semibold text-xs px-4 py-2.5 disabled:opacity-60 min-h-[42px] transition-colors"
          >
            <RefreshCw className={`h-4 w-4 ${rebuilding ? "animate-spin" : ""}`} />
            {rebuilding ? "Rebuilding Index..." : "Rebuild DriveIndex & Sync"}
          </button>
        </div>
      </div>

      {bannerMsg && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 space-y-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>{bannerMsg}</span>
          </div>
          {inviteWarning && (
            <div className="text-[11px] text-amber-700 dark:text-amber-300">{inviteWarning}</div>
          )}
          {latestInviteLink && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
              <input
                type="text"
                readOnly
                aria-label="Personal Invite Link"
                value={latestInviteLink}
                onFocus={(e) => e.target.select()}
                className="flex-1 rounded-lg border border-emerald-500/35 bg-[var(--surface-card)] px-3 py-1.5 font-mono text-[11px] text-[var(--ink-primary)]"
              />
              <button
                type="button"
                onClick={handleCopyInviteLink}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] px-3 py-1.5 text-xs font-semibold text-[#2C333B]"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedLink ? "Copied" : "Copy Invite Link"}
              </button>
            </div>
          )}
        </div>
      )}
      {error && <ErrorBanner message={error} onRetry={load} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Months Cached" value={String(data.rollupStats.monthsCached)} accent />
        <KpiCard label="Days Aggregated" value={String(data.rollupStats.daysAggregated)} />
        <KpiCard label="Cache Version" value={data.cacheVersion} />
        <KpiCard label="Indexed Files" value={String(data.driveIndex.length)} />
      </div>

      {/* Invite Staff & Drivers (Self-Service Password Setup) */}
      <div className="portal-card p-5 space-y-4">
        <div className="flex items-center gap-2">
          <UserPlus className="h-4 w-4 text-[#856814] dark:text-[#D4AF37]" />
          <div>
            <h2 className="text-base font-semibold text-[var(--ink-primary)]">Invite Staff &amp; Drivers</h2>
            <p className="text-xs text-[var(--ink-muted)]">
              Send an email invitation and personal 7-day setup link so each team member creates their own password (no temporary passwords).
            </p>
          </div>
        </div>

        <form onSubmit={handleSendInvite} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div className="space-y-1">
            <label htmlFor="ua-email" className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              Email
            </label>
            <input
              id="ua-email"
              type="email"
              required
              value={staffEmail}
              onChange={(e) => setStaffEmail(e.target.value)}
              placeholder="ops@ayoahgo.com"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-xs text-[var(--ink-primary)]"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="ua-name" className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              Display Name
            </label>
            <input
              id="ua-name"
              type="text"
              required
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              placeholder="Operations Lead"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-xs text-[var(--ink-primary)]"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="ua-role" className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              Role
            </label>
            <select
              id="ua-role"
              value={staffRole}
              onChange={(e) => setStaffRole(e.target.value as PortalRole)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-xs text-[var(--ink-primary)]"
            >
              {currentUser?.role === "owner" && <option value="admin">Admin</option>}
              <option value="ops">Ops</option>
              <option value="dispatcher">Dispatcher</option>
              <option value="driver">Driver (Self-Service Only)</option>
            </select>
          </div>

          {staffRole === "driver" && (
            <div className="space-y-1">
              <label htmlFor="ua-driver-name" className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                Exact Sheet Driver Name
              </label>
              <input
                id="ua-driver-name"
                type="text"
                required
                value={staffDriverName}
                onChange={(e) => setStaffDriverName(e.target.value)}
                placeholder="Matches Payroll Sheet"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-xs text-[var(--ink-primary)]"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={sendingInvite}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C558] text-[#2C333B] font-semibold text-xs px-4 py-2.5 min-h-[38px] disabled:opacity-60"
          >
            <Mail className="h-3.5 w-3.5" />
            {sendingInvite ? "Sending..." : "Send Invite"}
          </button>
        </form>
      </div>

      <DataTable
        title="Sent Invitations"
        subtitle="Audit log of every invitation sent, its delivery state, and whether the user has created their password"
        rows={invites}
        columns={inviteCols}
        rowKey={(r) => r.id}
      />

      {users.length > 0 && (
        <DataTable title="Portal Team Accounts" rows={users} columns={userCols} rowKey={(r) => r.userId} />
      )}

      <DataTable title="DriveIndex Manifest" rows={data.driveIndex} columns={indexCols} rowKey={(r) => `${r.kind}_${r.key}`} />
      <DataTable title="Recent Security Audit Log" rows={data.recentAuditLog} columns={auditCols} rowKey={(r, i) => `${r.timestamp}_${i}`} />
    </div>
  );
}
