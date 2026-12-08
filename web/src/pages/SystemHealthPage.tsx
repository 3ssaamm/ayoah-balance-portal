import { useCallback, useEffect, useState } from "react";
import { RefreshCw, ShieldCheck } from "lucide-react";
import type { AuditLogEntry, DriveIndexEntry, SystemHealthResponse } from "@shared/types/api";
import { callPortalApi } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { DataTable, type DataTableColumn } from "../components/ui/DataTable";
import { KpiCard } from "../components/ui/KpiCard";
import { PageSkeleton } from "../components/ui/Skeleton";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { StatusBadge } from "../components/ui/StatusBadge";

export function SystemHealthPage({ onGlobalRefresh }: { onGlobalRefresh: () => void }) {
  const { token } = useAuth();
  const [data, setData] = useState<SystemHealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [rebuilding, setRebuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await callPortalApi<SystemHealthResponse>("systemHealth", {}, { token });
      if (res.data) setData(res.data);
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
      setBannerMsg("DriveIndex rebuilt, incremental rollup refreshed, and API cache version bumped.");
      await load();
      onGlobalRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rebuild index.");
    } finally {
      setRebuilding(false);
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--ink-primary)]">
            System Health & Audit Log
          </h1>
          <p className="text-xs sm:text-sm text-[var(--ink-muted)] mt-0.5">
            Admin-only diagnostics · Environment: {data.environment.toUpperCase()} · Timezone: {data.timezone}
          </p>
        </div>

        <button
          type="button"
          onClick={handleRebuild}
          disabled={rebuilding}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-[#D4AF37] hover:bg-[#E5C558] text-[#2C333B] font-semibold text-xs px-4 py-2.5 disabled:opacity-60 min-h-[42px] transition-colors"
        >
          <RefreshCw className={`h-4 w-4 ${rebuilding ? "animate-spin" : ""}`} />
          {rebuilding ? "Rebuilding Index..." : "Rebuild DriveIndex & Clear Cache"}
        </button>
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

      <DataTable title="DriveIndex Manifest" rows={data.driveIndex} columns={indexCols} rowKey={(r) => `${r.kind}_${r.key}`} />
      <DataTable title="Recent Security Audit Log" rows={data.recentAuditLog} columns={auditCols} rowKey={(r, i) => `${r.timestamp}_${i}`} />
    </div>
  );
}
