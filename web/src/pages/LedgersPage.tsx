import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Group, Progress, Select, Text } from "@mantine/core";
import { AlertTriangle } from "lucide-react";
import type { DriverPromoRecord, LoanRecord, LoansAndPromosResponse } from "@shared/types/api";
import { callPortalApi, getCachedPortalData } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useDriverDrawer } from "../context/DriverDrawerContext";
import { PageHeader } from "../components/layout/PageHeader";
import { DataTable, type DataTableColumn } from "../components/ui/DataTable";
import { MetricStrip } from "../components/ui/MetricStrip";
import { PageSkeleton } from "../components/ui/Skeleton";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { StatusBadge } from "../components/ui/StatusBadge";
import { formatCurrency, formatIsoShort, formatPercent } from "../utils/format";
import { toUserFriendlyError } from "../utils/errorMessages";

export function LedgersPage({ refreshKey, embedded = false }: { refreshKey: number; embedded?: boolean }) {
  const { token } = useAuth();
  const { openDriverProfile } = useDriverDrawer();
  const [tab, setTab] = useState<"loans" | "promos">("loans");
  const [loanFilter, setLoanFilter] = useState<"all" | "active" | "paid_off">("all");
  const [data, setData] = useState<LoansAndPromosResponse | null>(() =>
    getCachedPortalData<LoansAndPromosResponse>("ledgers", {}, token)
  );
  const [loading, setLoading] = useState(() => !data);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const cached = getCachedPortalData<LoansAndPromosResponse>("ledgers", {}, token);
    if (cached) {
      setData(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await callPortalApi<LoansAndPromosResponse>("ledgers", {}, { token });
      if (res.data) setData(res.data);
    } catch (err) {
      setError(toUserFriendlyError(err, "load"));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const filteredLoans = useMemo(() => {
    if (!data) return [];
    if (loanFilter === "all") return data.loans;
    return data.loans.filter((l) => l.status === loanFilter);
  }, [data, loanFilter]);

  if (loading && !data) return <PageSkeleton />;
  if (error && !data) return <ErrorBanner message={error} onRetry={() => load()} />;
  if (!data) return null;

  const loanColumns: DataTableColumn<LoanRecord>[] = [
    {
      key: "driver",
      header: "Driver",
      sortValue: (r) => r.driverName,
      render: (r) => (
        <button
          type="button"
          onClick={() => openDriverProfile(r.driverName)}
          className="font-medium text-left hover:text-[#D4AF37] hover:underline"
        >
          {r.driverName}
        </button>
      )
    },
    { key: "loanDate", header: "Issued Date", sortValue: (r) => r.loanDate, render: (r) => <span className="num">{formatIsoShort(r.loanDate)}</span> },
    { key: "total", header: "Total Loan", align: "right", sortValue: (r) => r.totalLoan, render: (r) => <span className="num">{formatCurrency(r.totalLoan)}</span> },
    { key: "install", header: "Weekly Inst.", align: "right", sortValue: (r) => r.weeklyInstallment, render: (r) => <span className="num">{formatCurrency(r.weeklyInstallment)}</span> },
    {
      key: "progress",
      header: "Repayment Progress",
      sortValue: (r) => r.repaymentPct,
      render: (r) => (
        <div className="min-w-[140px] space-y-1">
          <div className="num flex justify-between text-[11px]">
            <span>{formatCurrency(r.paidSoFar)}</span>
            <span className="text-[var(--ink-muted)]">{r.repaymentPct.toFixed(0)}%</span>
          </div>
          <Progress
            value={Math.min(100, r.repaymentPct)}
            color={r.status === "paid_off" ? "teal" : "ayoahGold"}
            size="xs"
            radius="sm"
          />
        </div>
      )
    },
    {
      key: "remaining",
      header: "Remaining",
      align: "right",
      sortValue: (r) => r.remainingBalance,
      render: (r) => (
        <span className={`num font-medium ${r.remainingBalance > 0 ? "text-amber-600 dark:text-amber-300" : "text-emerald-600 dark:text-emerald-400"}`}>
          {formatCurrency(r.remainingBalance)}
        </span>
      )
    },
    { key: "lastPay", header: "Last Payment", sortValue: (r) => r.lastPaymentDate || "", render: (r) => <span className="text-xs text-[var(--ink-muted)]">{formatIsoShort(r.lastPaymentDate)}</span> },
    {
      key: "status",
      header: "Status",
      render: (r) =>
        r.status === "paid_off" ? (
          <StatusBadge tone="emerald">Paid Off</StatusBadge>
        ) : r.eligibleNextSaturday ? (
          <StatusBadge tone="amber">Active · Eligible</StatusBadge>
        ) : (
          <StatusBadge tone="slate">Active · Buffer Wait</StatusBadge>
        )
    }
  ];

  const promoColumns: DataTableColumn<DriverPromoRecord>[] = [
    {
      key: "driver",
      header: "Driver",
      sortValue: (r) => r.driverName,
      render: (r) => (
        <button
          type="button"
          onClick={() => openDriverProfile(r.driverName)}
          className="font-medium text-left hover:text-[#D4AF37] hover:underline"
        >
          {r.driverName}
        </button>
      )
    },
    {
      key: "startDate",
      header: "Starting Date",
      sortValue: (r) => r.startDate || "",
      render: (r) =>
        r.missingStartDate ? (
          <StatusBadge tone="rose">
            Missing Start Date
          </StatusBadge>
        ) : (
          <span>{formatIsoShort(r.startDate)}</span>
        )
    },
    {
      key: "slots",
      header: "4-Week Promo Slots",
      render: (r) => (
        <Group gap={5}>
          {r.payments.map((dt, idx) => (
            <span
              key={idx}
              title={dt ? `Payment ${idx + 1}: ${dt}` : `Payment ${idx + 1}: Unused`}
              className={`num inline-flex h-5 px-1.5 items-center justify-center rounded text-[11px] font-medium border ${
                dt
                  ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300"
                  : "bg-[var(--surface-card)] border-[var(--border-subtle)] text-[var(--ink-muted)]"
              }`}
            >
              P{idx + 1}
            </span>
          ))}
        </Group>
      )
    },
    {
      key: "status",
      header: "Eligibility",
      sortValue: (r) => r.promoStatus,
      render: (r) => {
        if (r.promoStatus === "ACTIVE_PROMO_95") return <StatusBadge tone="emerald">Active 95% ({r.paymentsUsed}/4)</StatusBadge>;
        if (r.promoStatus === "TIERED_80_90") return <StatusBadge tone="blue">Tiered 80/90%</StatusBadge>;
        if (r.promoStatus === "MISSING_START_DATE") return <StatusBadge tone="rose">Halts Payroll Setup</StatusBadge>;
        return <StatusBadge tone="slate">Standard 90%</StatusBadge>;
      }
    },
    {
      key: "rate",
      header: "Rate",
      align: "right",
      sortValue: (r) => r.activeRate,
      render: (r) => <span className="num font-medium">{r.isTiered ? "80/90%" : formatPercent(r.activeRate, 0)}</span>
    }
  ];

  return (
    <div className="flex flex-col">
      <PageHeader
        headingLevel={embedded ? 2 : 1}
        title="Master DB: Loans & Promos"
        subtitle={`Reference Saturday ${formatIsoShort(data.refSaturday)} · 2-Monday promo & loan buffer rules`}
        actions={
          <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--surface-card)] p-0.5 gap-0.5">
            <button
              type="button"
              onClick={() => setTab("loans")}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                tab === "loans"
                  ? "bg-[var(--surface-hover)] text-[var(--ink-primary)] border-b border-[#D4AF37]"
                  : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              }`}
            >
              Loans Ledger ({data.loans.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("promos")}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                tab === "promos"
                  ? "bg-[var(--surface-hover)] text-[var(--ink-primary)] border-b border-[#D4AF37]"
                  : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              }`}
            >
              Promos &amp; Rates ({data.promos.length})
            </button>
          </div>
        }
      />

      {error && (
        <div className="px-6 py-3 border-b border-[var(--border-subtle)]">
          <ErrorBanner message={error} onRetry={() => load()} onDismiss={() => setError(null)} />
        </div>
      )}

      {data.promoSummary.missingStartDateCount > 0 && (
        <div className="px-5 sm:px-6 py-2.5 border-b border-[var(--border-subtle)]">
          <Alert color="yellow" variant="light" radius="sm" icon={<AlertTriangle className="h-4 w-4" />}>
            <Text size="xs">
              <strong>{data.promoSummary.missingStartDateCount} driver(s)</strong> in Master DB lack a Starting Date in Column B (will pause weekly Settings generation until populated).
            </Text>
          </Alert>
        </div>
      )}

      {tab === "loans" ? (
        <>
          <MetricStrip
            columns={4}
            items={[
              { label: "Total Issued", value: formatCurrency(data.loanSummary.totalIssued) },
              { label: "Total Repaid", value: formatCurrency(data.loanSummary.totalPaid), accent: true },
              { label: "Outstanding Exposure", value: formatCurrency(data.loanSummary.totalOutstanding) },
              { label: "Active / Paid Off", value: `${data.loanSummary.activeCount} / ${data.loanSummary.paidOffCount}` }
            ]}
          />

          <DataTable
            title="Driver Loans Amortization"
            rows={filteredLoans}
            columns={loanColumns}
            rowKey={(r) => r.loanId}
            searchPlaceholder="Search driver..."
            searchFilter={(r, q) => r.driverName.toLowerCase().includes(q)}
            csvFilename="ayoah-loans-ledger.csv"
            headerActions={
              <Select
                aria-label="Filter loan status"
                size="xs"
                allowDeselect={false}
                w={135}
                value={loanFilter}
                onChange={(val) => setLoanFilter((val || "all") as "all" | "active" | "paid_off")}
                data={[
                  { value: "all", label: "All Statuses" },
                  { value: "active", label: "Active Only" },
                  { value: "paid_off", label: "Paid Off Only" }
                ]}
              />
            }
          />
        </>
      ) : (
        <>
          <MetricStrip
            columns={4}
            items={[
              { label: "Total Drivers", value: String(data.promoSummary.totalDrivers) },
              { label: "Active 95% Promo", value: String(data.promoSummary.activePromoCount), accent: true },
              { label: "Standard 90% / Tiered", value: `${data.promoSummary.standardCount} / ${data.promoSummary.tieredCount}` },
              { label: "Missing Start Dates", value: String(data.promoSummary.missingStartDateCount) }
            ]}
          />

          <DataTable
            title="Driver Promo & Rate Eligibility"
            rows={data.promos}
            columns={promoColumns}
            rowKey={(r) => r.driverName}
            searchPlaceholder="Search driver..."
            searchFilter={(r, q) => r.driverName.toLowerCase().includes(q)}
            csvFilename="ayoah-promos-directory.csv"
          />
        </>
      )}
    </div>
  );
}
