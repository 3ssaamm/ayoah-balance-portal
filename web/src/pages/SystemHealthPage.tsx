import React, { useCallback, useEffect, useState } from "react";
import { History, RefreshCw, ShieldCheck, UserPlus } from "lucide-react";
import type {
  AuditLogEntry,
  DriveIndexEntry,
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
  const [loading, setLoading] = useState(true);
  const [rebuilding, setRebuilding] = useState(false);
  const [backfilling, setBackfilling] = useState(false);
  const [backfillProgress, setBackfillProgress] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  // Team Access provisioning form (V1 Finish Track 0)
  const [staffEmail, setStaffEmail] = useState("");
  const [staffName, setStaffName] = useState("");
  const [staffRole, setStaffRole] = useState<PortalRole>("ops");
  const [staffDriverName, setStaffDriverName] = useState("");
  const [staffPassword, setStaffPassword] = useState("");
  const [savingUser, setSavingUser] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [healthRes, usersRes] = await Promise.allSettled([
        callPortalApi<SystemHealthResponse>("systemHealth", {}, { token }),
        callPortalApi<{ users: PortalUserRecord[] }>("listUsers", {}, { token })
      ]);
      if (healthRes.status === "fulfilled" && healthRes.value.data) {
        setData(healthRes.value.data);
      } else if (healthRes.status === "rejected") {
        throw healthRes.reason;
      }
      if (usersRes.status === "fulfilled" && usersRes.value.data?.users) {
        setUsers(usersRes.value.data.users);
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

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingUser(true);
    setBannerMsg(null);
    setError(null);
    try {
      await callPortalApi(
        "upsertPortalUser",
        {
          email: staffEmail.trim(),
          displayName: staffName.trim(),
          role: staffRole,
          driverName: staffRole === "driver" ? staffDriverName.trim() : null,
          password: staffPassword
        },
        { token }
      );
      setBannerMsg(`Saved portal access for ${staffEmail.trim().toLowerCase()} (${staffRole}).`);
      setStaffEmail("");
      setStaffName("");
      setStaffDriverName("");
      setStaffPassword("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save portal user.");
    } finally {
      setSavingUser(false);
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--ink-primary)]">
            System Health & Team Access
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
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 flex items-center gap-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          {bannerMsg}
        </div>
      )}
      {error && <ErrorBanner message={error} onRetry={load} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Months Cached" value={String(data.rollupStats.monthsCached)} accent />
        <KpiCard label="Days Aggregated" value={String(data.rollupStats.daysAggregated)} />
        <KpiCard label="Cache Version" value={data.cacheVersion} />
        <KpiCard label="Indexed Files" value={String(data.driveIndex.length)} />
      </div>

      {/* Team Access Provisioning (Supabase Auth) */}
      <div className="portal-card p-5 space-y-4">
        <div className="flex items-center gap-2">
          <UserPlus className="h-4 w-4 text-[#856814] dark:text-[#D4AF37]" />
          <div>
            <h2 className="text-base font-semibold text-[var(--ink-primary)]">Provision or Update Staff & Driver Accounts</h2>
            <p className="text-xs text-[var(--ink-muted)]">
              Create Ops, Admin, Dispatcher, or RLS-scoped Driver accounts directly in Supabase Auth. Leave password blank only when updating an existing user&apos;s role.
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveUser} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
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

          {staffRole === "driver" ? (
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
          ) : (
            <div className="space-y-1">
              <label htmlFor="ua-pw" className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                Password (min 10 chars)
              </label>
              <input
                id="ua-pw"
                type="password"
                minLength={10}
                value={staffPassword}
                onChange={(e) => setStaffPassword(e.target.value)}
                placeholder="Temporary password"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-xs text-[var(--ink-primary)]"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={savingUser}
            className="rounded-xl bg-[#D4AF37] hover:bg-[#E5C558] text-[#2C333B] font-semibold text-xs px-4 py-2.5 min-h-[38px] disabled:opacity-60"
          >
            {savingUser ? "Saving..." : "Save User"}
          </button>

          {staffRole === "driver" && (
            <div className="space-y-1 sm:col-span-2 lg:col-span-4">
              <label htmlFor="ua-drv-pw" className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                Driver Password (min 10 chars)
              </label>
              <input
                id="ua-drv-pw"
                type="password"
                minLength={10}
                value={staffPassword}
                onChange={(e) => setStaffPassword(e.target.value)}
                placeholder="Initial driver password"
                className="w-full sm:w-72 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-xs text-[var(--ink-primary)]"
              />
            </div>
          )}
        </form>
      </div>

      {users.length > 0 && (
        <DataTable title="Portal Team Accounts" rows={users} columns={userCols} rowKey={(r) => r.userId} />
      )}

      <DataTable title="DriveIndex Manifest" rows={data.driveIndex} columns={indexCols} rowKey={(r) => `${r.kind}_${r.key}`} />
      <DataTable title="Recent Security Audit Log" rows={data.recentAuditLog} columns={auditCols} rowKey={(r, i) => `${r.timestamp}_${i}`} />
    </div>
  );
}
