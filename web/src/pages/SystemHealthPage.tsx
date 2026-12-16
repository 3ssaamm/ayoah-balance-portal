import React, { useCallback, useEffect, useState } from "react";
import { Alert, Button, Group, Select, Stack, Text, TextInput } from "@mantine/core";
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
import { PageHeader } from "../components/layout/PageHeader";
import { DataTable, type DataTableColumn } from "../components/ui/DataTable";
import { MetricStrip } from "../components/ui/MetricStrip";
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
      // Clipboard blocked in non-HTTPS context
    }
  };

  if (loading && !data) return <PageSkeleton />;
  if (error && !data) return <ErrorBanner message={error} onRetry={load} />;
  if (!data) return null;

  const indexCols: DataTableColumn<DriveIndexEntry>[] = [
    { key: "kind", header: "Kind", render: (r) => <StatusBadge tone={r.kind === "daily_month" ? "gold" : "blue"}>{r.kind === "daily_month" ? "Daily Month" : "Weekly Payroll"}</StatusBadge> },
    { key: "label", header: "Label", sortValue: (r) => r.label, render: (r) => <span className="font-medium">{r.label}</span> },
    { key: "key", header: "Key", render: (r) => <span className="font-mono text-xs">{r.key}</span> },
    { key: "masked", header: "Sheet ID (Masked)", render: (r) => <span className="font-mono text-xs text-[var(--ink-muted)]">{r.fileIdMasked}</span> },
    { key: "modified", header: "Drive Modified", sortValue: (r) => r.modifiedTime, render: (r) => <span className="text-xs text-[var(--ink-muted)]">{r.modifiedTime.slice(0, 16).replace("T", " ")}</span> }
  ];

  const auditCols: DataTableColumn<AuditLogEntry>[] = [
    { key: "ts", header: "Timestamp", render: (r) => <span className="num text-xs">{r.timestamp.slice(0, 19).replace("T", " ")}</span> },
    { key: "email", header: "User", render: (r) => <span className="font-medium">{r.email}</span> },
    { key: "role", header: "Role", render: (r) => <StatusBadge tone="slate">{r.role}</StatusBadge> },
    { key: "action", header: "Action", render: (r) => <span className="font-mono text-xs">{r.action}</span> },
    { key: "status", header: "Status", render: (r) => <StatusBadge tone={r.status === "success" ? "emerald" : "rose"}>{r.status}</StatusBadge> },
    { key: "meta", header: "Details", render: (r) => <span className="text-xs text-[var(--ink-muted)]">{r.meta}</span> }
  ];

  const userCols: DataTableColumn<PortalUserRecord>[] = [
    { key: "email", header: "Email", sortValue: (r) => r.email, render: (r) => <span className="font-medium">{r.email}</span> },
    { key: "name", header: "Display Name", render: (r) => <span>{r.displayName}</span> },
    { key: "role", header: "Role", render: (r) => <StatusBadge tone={r.role === "owner" ? "gold" : r.role === "driver" ? "blue" : "slate"}>{r.role}</StatusBadge> },
    { key: "drv", header: "Scoped Driver", render: (r) => <span className="text-xs text-[var(--ink-muted)]">{r.driverName || "—"}</span> },
    { key: "last", header: "Last Sign-In", render: (r) => <span className="num text-xs text-[var(--ink-muted)]">{r.lastSignInAt ? r.lastSignInAt.slice(0, 16).replace("T", " ") : "Never"}</span> }
  ];

  const inviteCols: DataTableColumn<PortalInvitationRecord>[] = [
    {
      key: "email",
      header: "Invitee",
      sortValue: (r) => r.email,
      render: (r) => (
        <div className="space-y-0.5">
          <div className="font-medium text-[var(--ink-primary)]">{r.displayName}</div>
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
          <div className="num text-xs text-[var(--ink-primary)]">{r.invitedAt.slice(0, 16).replace("T", " ")}</div>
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
          <div className="num text-[11px] text-[var(--ink-muted)]">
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
          <Group gap={6} justify="flex-end" wrap="nowrap">
            <Button
              type="button"
              size="xs"
              variant="subtle"
              color="gray"
              disabled={sendingInvite}
              onClick={() =>
                sendInviteRequest({
                  email: r.email,
                  displayName: r.displayName,
                  role: r.role,
                  driverName: r.driverName || null
                })
              }
              leftSection={<Mail className="h-3 w-3" />}
            >
              Resend / Link
            </Button>
            <Button
              type="button"
              size="xs"
              variant="subtle"
              color="red"
              onClick={() => handleRevokeInvite(r.id)}
              leftSection={<XCircle className="h-3 w-3" />}
            >
              Revoke
            </Button>
          </Group>
        ) : (
          <span className="text-xs text-[var(--ink-muted)]">—</span>
        )
    }
  ];

  const roleOptions = [
    ...(currentUser?.role === "owner" ? [{ value: "admin", label: "Admin" }] : []),
    { value: "ops", label: "Ops" },
    { value: "dispatcher", label: "Dispatcher" },
    { value: "driver", label: "Driver (Self-Service Only)" }
  ];

  return (
    <div className="flex flex-col">
      <PageHeader
        title="System Health & Team Access"
        subtitle={`Environment: ${data.environment.toUpperCase()} · Timezone: ${data.timezone}`}
        actions={
          <Group gap="xs" wrap="wrap">
            <Button
              type="button"
              size="xs"
              variant="default"
              onClick={handleBackfillHistory}
              disabled={backfilling || rebuilding}
              loading={backfilling}
              leftSection={<History className="h-3.5 w-3.5" />}
            >
              {backfilling ? backfillProgress || "Backfilling..." : "Backfill All Months"}
            </Button>

            <Button
              type="button"
              size="xs"
              variant="default"
              onClick={handleRebuild}
              disabled={rebuilding || backfilling}
              loading={rebuilding}
              leftSection={<RefreshCw className="h-3.5 w-3.5" />}
            >
              {rebuilding ? "Rebuilding Index..." : "Rebuild DriveIndex & Sync"}
            </Button>
          </Group>
        }
      />

      {bannerMsg && (
        <div className="px-5 sm:px-6 py-2.5 border-b border-[var(--border-subtle)]">
          <Alert color="teal" variant="light" radius="sm" icon={<ShieldCheck className="h-4 w-4" />}>
            <Stack gap="xs">
              <Text size="xs">{bannerMsg}</Text>
              {inviteWarning && (
                <Text size="11px" c="yellow">
                  {inviteWarning}
                </Text>
              )}
              {latestInviteLink && (
                <Group gap="xs" wrap="wrap">
                  <TextInput
                    readOnly
                    size="xs"
                    aria-label="Personal Invite Link"
                    value={latestInviteLink}
                    onFocus={(e) => e.currentTarget.select()}
                    className="flex-1 min-w-[220px]"
                    classNames={{ input: "font-mono text-[11px]" }}
                  />
                  <Button
                    type="button"
                    size="xs"
                    color="ayoahGold"
                    c="#0F1011"
                    onClick={handleCopyInviteLink}
                    leftSection={copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  >
                    {copiedLink ? "Copied" : "Copy Invite Link"}
                  </Button>
                </Group>
              )}
            </Stack>
          </Alert>
        </div>
      )}

      {error && (
        <div className="px-6 py-3 border-b border-[var(--border-subtle)]">
          <ErrorBanner message={error} onRetry={load} />
        </div>
      )}

      <MetricStrip
        columns={4}
        items={[
          { label: "Months Cached", value: String(data.rollupStats.monthsCached), accent: true },
          { label: "Days Aggregated", value: String(data.rollupStats.daysAggregated) },
          { label: "Cache Version", value: data.cacheVersion },
          { label: "Indexed Files", value: String(data.driveIndex.length) }
        ]}
      />

      {/* Invite Staff & Drivers Strip */}
      <div className="px-5 sm:px-6 py-4 border-b border-[var(--border-subtle)] space-y-3 bg-[var(--surface-card)]/30">
        <Group gap="xs">
          <UserPlus className="h-4 w-4 text-[#D4AF37]" />
          <div>
            <Text size="13px" fw={600} c="var(--ink-primary)">
              Invite Staff &amp; Drivers
            </Text>
            <Text size="11px" c="dimmed">
              Send an email invitation and personal 7-day setup link so each team member creates their own password (no temporary passwords).
            </Text>
          </div>
        </Group>

        <form onSubmit={handleSendInvite} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <TextInput
            id="ua-email"
            label="Email"
            type="email"
            size="xs"
            required
            value={staffEmail}
            onChange={(e) => setStaffEmail(e.currentTarget.value)}
            placeholder="ops@ayoahgo.com"
            styles={{ input: { backgroundColor: "var(--surface-card)", borderColor: "var(--border-subtle)" } }}
          />

          <TextInput
            id="ua-name"
            label="Display Name"
            size="xs"
            required
            value={staffName}
            onChange={(e) => setStaffName(e.currentTarget.value)}
            placeholder="Operations Lead"
            styles={{ input: { backgroundColor: "var(--surface-card)", borderColor: "var(--border-subtle)" } }}
          />

          <Select
            id="ua-role"
            label="Role"
            size="xs"
            allowDeselect={false}
            value={staffRole}
            onChange={(val) => setStaffRole((val || "ops") as PortalRole)}
            data={roleOptions}
            styles={{ input: { backgroundColor: "var(--surface-card)", borderColor: "var(--border-subtle)" } }}
          />

          {staffRole === "driver" && (
            <TextInput
              id="ua-driver-name"
              label="Exact Sheet Driver Name"
              size="xs"
              required
              value={staffDriverName}
              onChange={(e) => setStaffDriverName(e.currentTarget.value)}
              placeholder="Matches Payroll Sheet"
              styles={{ input: { backgroundColor: "var(--surface-card)", borderColor: "var(--border-subtle)" } }}
            />
          )}

          <Button
            type="submit"
            size="xs"
            color="ayoahGold"
            c="#0F1011"
            loading={sendingInvite}
            leftSection={<Mail className="h-3.5 w-3.5" />}
          >
            {sendingInvite ? "Sending..." : "Send Invite"}
          </Button>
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
