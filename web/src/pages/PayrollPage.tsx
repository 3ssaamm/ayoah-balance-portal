import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, Columns3, CreditCard, FileText, Sparkles } from "lucide-react";
import type { AdvanceRow, DriverPayslipDetail, WeeklyPayrollMeta, WeeklyPayrollResponse, WeeklySettingsRow } from "@shared/types/api";
import { callPortalApi, getCachedPortalData } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useDriverDrawer } from "../context/DriverDrawerContext";
import { DataTable, type DataTableColumn } from "../components/ui/DataTable";
import { KpiCard } from "../components/ui/KpiCard";
import { PageSkeleton } from "../components/ui/Skeleton";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { StatusBadge } from "../components/ui/StatusBadge";
import { PrintablePayslipModal } from "../components/payroll/PrintablePayslipModal";
import { LedgersPage } from "./LedgersPage";
import { extractWeekSortDate, formatCurrency, formatPercent, formatWeekDisplayLabel, getWeekMonthBucket } from "../utils/format";

type PayrollSubTab = "settings" | "advances" | "ledgers";

export function PayrollPage({ refreshKey }: { refreshKey: number }) {
  const { token } = useAuth();
  const { openDriverProfile } = useDriverDrawer();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedWeek = searchParams.get("week") || "";
  const rawTab = searchParams.get("tab");
  const tab: PayrollSubTab =
    rawTab === "advances" ? "advances" : rawTab === "ledgers" ? "ledgers" : "settings";

  const setTab = (next: PayrollSubTab) => {
    const nextParams: Record<string, string> = {};
    if (selectedWeek) nextParams.week = selectedWeek;
    if (next !== "settings") nextParams.tab = next;
    setSearchParams(nextParams, { replace: true });
  };

  const setSelectedWeek = (weekKey: string) => {
    const nextParams: Record<string, string> = {};
    if (weekKey) nextParams.week = weekKey;
    if (tab !== "settings") nextParams.tab = tab;
    setSearchParams(nextParams, { replace: true });
  };

  const [showAllColumns, setShowAllColumns] = useState(false);
  const [data, setData] = useState<WeeklyPayrollResponse | null>(() =>
    getCachedPortalData<WeeklyPayrollResponse>("payrollWeek", selectedWeek ? { weekKey: selectedWeek } : {}, token)
  );
  const [loading, setLoading] = useState(() => !data);
  const [error, setError] = useState<string | null>(null);

  const [payslip, setPayslip] = useState<DriverPayslipDetail | null>(null);
  const [payslipLoading, setPayslipLoading] = useState(false);

  const load = useCallback(
    async (weekKey?: string) => {
      const payload = weekKey ? { weekKey } : {};
      const cached = getCachedPortalData<WeeklyPayrollResponse>("payrollWeek", payload, token);
      if (cached) {
        setData(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await callPortalApi<WeeklyPayrollResponse>("payrollWeek", payload, { token });
        if (res.data) {
          setData(res.data);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load weekly payroll.");
      } finally {
        setLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    void load(selectedWeek || undefined);
  }, [load, selectedWeek, refreshKey]);

  const openPayslip = async (driverName: string) => {
    setPayslipLoading(true);
    setPayslip(null);
    try {
      const res = await callPortalApi<DriverPayslipDetail>(
        "driverPayslip",
        { weekKey: data?.week.weekKey, driverName },
        { token }
      );
      if (res.data) setPayslip(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load driver payslip.");
    } finally {
      setPayslipLoading(false);
    }
  };

  const sortedWeeks: WeeklyPayrollMeta[] = useMemo(() => {
    if (!data?.availableWeeks?.length) return [];
    return [...data.availableWeeks].sort((a, b) => extractWeekSortDate(b).localeCompare(extractWeekSortDate(a)));
  }, [data?.availableWeeks]);

  const monthGroups = useMemo(() => {
    const groups: Array<{ monthKey: string; monthLabel: string; weeks: WeeklyPayrollMeta[] }> = [];
    const byKey = new Map<string, { monthKey: string; monthLabel: string; weeks: WeeklyPayrollMeta[] }>();
    for (const w of sortedWeeks) {
      const bucket = getWeekMonthBucket(w);
      let g = byKey.get(bucket.monthKey);
      if (!g) {
        g = { monthKey: bucket.monthKey, monthLabel: bucket.monthLabel, weeks: [] };
        byKey.set(bucket.monthKey, g);
        groups.push(g);
      }
      g.weeks.push(w);
    }
    return groups;
  }, [sortedWeeks]);

  const activeWeekKey = selectedWeek || data?.week.weekKey || "";
  const activeWeekIndex = sortedWeeks.findIndex((w) => w.weekKey === activeWeekKey);
  const activeMonthBucket = useMemo(() => {
    const cur = sortedWeeks[activeWeekIndex] || data?.week;
    return cur ? getWeekMonthBucket(cur).monthKey : monthGroups[0]?.monthKey || "";
  }, [sortedWeeks, activeWeekIndex, data?.week, monthGroups]);

  const weeksInSelectedMonth = useMemo(() => {
    return monthGroups.find((g) => g.monthKey === activeMonthBucket)?.weeks || sortedWeeks;
  }, [monthGroups, activeMonthBucket, sortedWeeks]);

  const latestLiveWeek = useMemo(() => sortedWeeks.find((w) => w.isLiveEstimate) || null, [sortedWeeks]);

  if (loading && !data) return <PageSkeleton />;
  if (error && !data) return <ErrorBanner message={error} onRetry={() => load(selectedWeek || undefined)} />;
  if (!data) return null;

  const activeWeekDisplay = formatWeekDisplayLabel(data.week);
  const canGoNewer = activeWeekIndex > 0;
  const canGoOlder = activeWeekIndex >= 0 && activeWeekIndex < sortedWeeks.length - 1;

  const allSettingsColumns: DataTableColumn<WeeklySettingsRow>[] = [
    {
      key: "driverName",
      header: "Driver",
      sticky: showAllColumns ? "left" : undefined,
      sortValue: (r) => r.driverName,
      csvValue: (r) => r.driverName,
      render: (r) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openDriverProfile(r.driverName);
          }}
          className="font-semibold text-[var(--ink-primary)] hover:text-[#856814] dark:hover:text-[#F0DC82] hover:underline text-left"
        >
          {r.driverName}
        </button>
      )
    },
    {
      key: "grossFare",
      header: "Gross Fare",
      align: "right",
      sortValue: (r) => r.grossFare,
      csvValue: (r) => r.grossFare,
      render: (r) => <span className="font-mono tabular-nums">{formatCurrency(r.grossFare)}</span>
    },
    {
      key: "tolls",
      header: "Tolls",
      align: "right",
      sortValue: (r) => r.tolls,
      csvValue: (r) => r.tolls,
      render: (r) => <span className="font-mono tabular-nums">{formatCurrency(r.tolls)}</span>
    },
    {
      key: "priceNoToll",
      header: "Price No Toll",
      align: "right",
      sortValue: (r) => r.priceNoToll,
      csvValue: (r) => r.priceNoToll,
      render: (r) => <span className="font-mono tabular-nums">{formatCurrency(r.priceNoToll)}</span>
    },
    {
      key: "effectiveRate",
      header: "Active Rate",
      align: "center",
      sortValue: (r) => r.effectiveRate,
      csvValue: (r) => formatPercent(r.effectiveRate, 2),
      render: (r) => (
        <div className="inline-flex items-center gap-1">
          <span className="font-mono tabular-nums font-medium">{formatPercent(r.effectiveRate, 1)}</span>
          {r.manualOverridePct !== null && <StatusBadge tone="amber">OVR</StatusBadge>}
        </div>
      )
    },
    {
      key: "driverTotal",
      header: "Driver Total",
      align: "right",
      sortValue: (r) => r.driverTotal,
      csvValue: (r) => r.driverTotal,
      render: (r) => <span className="font-mono tabular-nums">{formatCurrency(r.driverTotal)}</span>
    },
    {
      key: "cashCollected",
      header: "Cash",
      align: "right",
      sortValue: (r) => r.cashCollected,
      csvValue: (r) => r.cashCollected,
      render: (r) => <span className="font-mono tabular-nums">{formatCurrency(r.cashCollected)}</span>
    },
    {
      key: "creditsDebits",
      header: "Cred/Deb",
      align: "right",
      sortValue: (r) => r.creditsDebits,
      csvValue: (r) => r.creditsDebits,
      render: (r) => <span className="font-mono tabular-nums">{formatCurrency(r.creditsDebits)}</span>
    },
    {
      key: "refundsAdditions",
      header: "Refunds",
      align: "right",
      sortValue: (r) => r.refundsAdditions,
      csvValue: (r) => r.refundsAdditions,
      render: (r) => (
        <span className={`font-mono tabular-nums ${r.refundsAdditions !== 0 ? "text-amber-600 dark:text-amber-300 font-semibold" : "text-[var(--ink-muted)]"}`}>
          {formatCurrency(r.refundsAdditions)}
        </span>
      )
    },
    {
      key: "loanDeduction",
      header: "Loan Ded.",
      align: "right",
      sortValue: (r) => r.loanDeduction,
      csvValue: (r) => r.loanDeduction,
      render: (r) => <span className="font-mono tabular-nums">{formatCurrency(r.loanDeduction)}</span>
    },
    {
      key: "companyFee",
      header: "Company Fee",
      align: "right",
      sortValue: (r) => r.companyFee,
      csvValue: (r) => r.companyFee,
      render: (r) => <span className="font-mono tabular-nums">{formatCurrency(r.companyFee)}</span>
    },
    {
      key: "promo",
      header: "Promo",
      csvValue: (r) => r.promoPaymentsTaken,
      render: (r) => (
        <StatusBadge tone={r.promoPaymentsTaken.includes("Active") ? "emerald" : r.promoPaymentsTaken.includes("Tiered") ? "blue" : "slate"}>
          {r.promoPaymentsTaken || "Standard"}
        </StatusBadge>
      )
    },
    {
      key: "driverBalance",
      header: "Driver Balance",
      align: "right",
      sticky: showAllColumns ? "right" : undefined,
      stickyOffsetClass: "right-[86px]",
      sortValue: (r) => r.driverBalance,
      csvValue: (r) => r.driverBalance,
      render: (r) => (
        <span className="font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
          {formatCurrency(r.driverBalance)}
        </span>
      )
    },
    {
      key: "payslip",
      header: "Payslip",
      align: "center",
      sticky: showAllColumns ? "right" : undefined,
      render: (r) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void openPayslip(r.driverName);
          }}
          className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/45 bg-[#D4AF37]/12 hover:bg-[#D4AF37]/25 px-2.5 py-1.5 text-xs font-semibold text-[#856814] dark:text-[#F0DC82] min-h-[34px] transition-colors"
        >
          <FileText className="h-3.5 w-3.5" />
          View
        </button>
      )
    }
  ];

  const compactKeys = new Set([
    "driverName",
    "grossFare",
    "effectiveRate",
    "cashCollected",
    "loanDeduction",
    "companyFee",
    "driverBalance",
    "payslip"
  ]);
  const visibleColumns = showAllColumns
    ? allSettingsColumns
    : allSettingsColumns.filter((c) => compactKeys.has(c.key));

  const advanceColumns: DataTableColumn<AdvanceRow>[] = [
    { key: "driver", header: "Driver Name", sortValue: (r) => r.driverName, render: (r) => <span className="font-semibold">{r.driverName}</span> },
    { key: "amount", header: "Advance Amount", align: "right", sortValue: (r) => r.amount, render: (r) => <span className="font-mono tabular-nums">{formatCurrency(r.amount)}</span> },
    { key: "fee", header: "3% Processing Fee", align: "right", sortValue: (r) => r.fee, render: (r) => <span className="font-mono tabular-nums text-amber-600 dark:text-amber-300">{formatCurrency(r.fee)}</span> },
    { key: "total", header: "Total Deduction", align: "right", sortValue: (r) => r.totalDeduction, render: (r) => <span className="font-mono font-bold tabular-nums">{formatCurrency(r.totalDeduction)}</span> }
  ];

  const t = data.settingsTotals;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--ink-primary)]">
            Weekly Payroll &amp; Payslips
          </h1>
          <p className="text-xs sm:text-sm text-[var(--ink-muted)] mt-0.5">
            Driver settlements, advances, loan amortization &amp; promo rates
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {tab !== "ledgers" && latestLiveWeek && !data.week.isLiveEstimate && (
            <button
              type="button"
              onClick={() => setSelectedWeek(latestLiveWeek.weekKey)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#D4AF37]/50 bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 px-3 py-1.5 text-xs font-semibold text-[#856814] dark:text-[#F0DC82] min-h-[38px] transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Live Current Week
            </button>
          )}

          {tab !== "ledgers" && (
            <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-1">
              {monthGroups.length > 1 && (
                <select
                  aria-label="Select Payroll Month"
                  value={activeMonthBucket}
                  onChange={(e) => {
                    const chosenGroup = monthGroups.find((g) => g.monthKey === e.target.value);
                    if (chosenGroup?.weeks[0]) {
                      setSelectedWeek(chosenGroup.weeks[0].weekKey);
                    }
                  }}
                  className="rounded-lg bg-[var(--surface-inset)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink-primary)] min-h-[36px] border border-[var(--border-subtle)]"
                >
                  {monthGroups.map((g) => (
                    <option key={g.monthKey} value={g.monthKey}>
                      {g.monthLabel}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                aria-label="Previous Payroll Week"
                disabled={!canGoOlder}
                onClick={() => {
                  if (canGoOlder) setSelectedWeek(sortedWeeks[activeWeekIndex + 1].weekKey);
                }}
                title="Older week"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--ink-primary)] hover:border-[#D4AF37]/60 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <select
                aria-label="Select Payroll Week"
                value={activeWeekKey}
                onChange={(e) => setSelectedWeek(e.target.value)}
                className="rounded-lg bg-transparent px-2.5 py-1.5 text-xs sm:text-sm font-semibold text-[var(--ink-primary)] min-h-[36px]"
              >
                {weeksInSelectedMonth.map((w) => (
                  <option key={w.weekKey} value={w.weekKey}>
                    {formatWeekDisplayLabel(w)}
                  </option>
                ))}
              </select>

              <button
                type="button"
                aria-label="Next Payroll Week"
                disabled={!canGoNewer}
                onClick={() => {
                  if (canGoNewer) setSelectedWeek(sortedWeeks[activeWeekIndex - 1].weekKey);
                }}
                title="Newer week"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--ink-primary)] hover:border-[#D4AF37]/60 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          <div className="inline-flex flex-wrap rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-0.5">
            <button
              type="button"
              onClick={() => setTab("settings")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold min-h-[36px] transition-colors ${
                tab === "settings" ? "bg-[#D4AF37] text-[#2C333B]" : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              }`}
            >
              Payroll Audit ({data.settingsRows.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("advances")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold min-h-[36px] transition-colors ${
                tab === "advances" ? "bg-[#D4AF37] text-[#2C333B]" : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              }`}
            >
              Advances ({data.advances.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("ledgers")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold min-h-[36px] transition-colors ${
                tab === "ledgers" ? "bg-[#D4AF37] text-[#2C333B]" : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              }`}
            >
              <CreditCard className="h-3.5 w-3.5" />
              Loans &amp; Promos
            </button>
          </div>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => load(selectedWeek || undefined)} />}

      {tab === "ledgers" ? (
        <LedgersPage refreshKey={refreshKey} embedded />
      ) : (
        <>
          {data.week.isLiveEstimate && (
            <div className="rounded-xl border border-[#D4AF37]/50 bg-[#D4AF37]/12 p-3.5 flex items-start gap-2.5 text-xs text-[#856814] dark:text-[#F0DC82]">
              <Sparkles className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                <strong>LIVE ESTIMATE · FROM DAILY BALANCE:</strong> Calculated from active Daily Balance shifts + Master DB rates and eligible loan installments. Cash advances, manual overrides, and refunds from a finalized Saturday sheet are not yet locked.
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard label="Total Driver Payout" value={formatCurrency(t.driverBalance)} sublabel={`${data.settingsRows.length} drivers`} accent />
            <KpiCard label="Company Fee" value={formatCurrency(t.companyFee)} sublabel={`Weighted rate ${formatPercent(t.weightedRate, 1)}`} accent />
            <KpiCard label="Loan Deductions" value={formatCurrency(t.loanDeduction)} sublabel={`${t.overrideCount} manual rate override(s)`} />
            <KpiCard label="Advances + 3% Fee" value={formatCurrency(data.advancesTotals.totalDeduction)} sublabel={`Fee: ${formatCurrency(data.advancesTotals.fee)}`} />
          </div>

          {tab === "settings" ? (
            <DataTable
              title={`Weekly Settings Audit — ${activeWeekDisplay}`}
              subtitle="Click any driver name for their 360° profile, or 'View' for their printable payslip"
              rows={data.settingsRows}
              columns={visibleColumns}
              rowKey={(r) => r.driverName}
              onRowClick={(r) => openPayslip(r.driverName)}
              searchPlaceholder="Search driver..."
              searchFilter={(r, q) => r.driverName.toLowerCase().includes(q)}
              csvFilename={`ayoah-payroll-${data.week.weekKey}.csv`}
              headerActions={
                <button
                  type="button"
                  onClick={() => setShowAllColumns((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold min-h-[40px] transition-colors ${
                    showAllColumns
                      ? "border-[#D4AF37]/60 bg-[#D4AF37]/15 text-[#856814] dark:text-[#F0DC82]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--ink-primary)] hover:border-[#D4AF37]/60"
                  }`}
                >
                  <Columns3 className="h-3.5 w-3.5 text-[#9A7B1C] dark:text-[#D4AF37]" />
                  {showAllColumns ? "Compact (8 cols)" : "Full Audit (14 cols)"}
                </button>
              }
              footerRow={
                showAllColumns ? (
                  <tr className="font-mono text-xs tabular-nums">
                    <td className="px-3.5 py-3 font-sans font-bold sticky left-0 z-10 bg-[var(--surface-inset)] border-r border-[var(--border-subtle)]">Total</td>
                    <td className="px-3.5 py-3 text-right">{formatCurrency(t.grossFare)}</td>
                    <td className="px-3.5 py-3 text-right">{formatCurrency(t.tolls)}</td>
                    <td className="px-3.5 py-3 text-right">{formatCurrency(t.priceNoToll)}</td>
                    <td className="px-3.5 py-3 text-center">{formatPercent(t.weightedRate, 2)}</td>
                    <td className="px-3.5 py-3 text-right">{formatCurrency(t.driverTotal)}</td>
                    <td className="px-3.5 py-3 text-right">{formatCurrency(t.cashCollected)}</td>
                    <td className="px-3.5 py-3 text-right">{formatCurrency(t.creditsDebits)}</td>
                    <td className="px-3.5 py-3 text-right">{formatCurrency(t.refundsAdditions)}</td>
                    <td className="px-3.5 py-3 text-right">{formatCurrency(t.loanDeduction)}</td>
                    <td className="px-3.5 py-3 text-right">{formatCurrency(t.companyFee)}</td>
                    <td className="px-3.5 py-3" />
                    <td className="px-3.5 py-3 text-right text-emerald-600 dark:text-emerald-400 font-bold sticky right-[86px] z-10 bg-[var(--surface-inset)] border-l border-[var(--border-subtle)]">
                      {formatCurrency(t.driverBalance)}
                    </td>
                    <td className="px-3.5 py-3 sticky right-0 z-10 bg-[var(--surface-inset)] border-l border-[var(--border-subtle)]" />
                  </tr>
                ) : (
                  <tr className="font-mono text-xs tabular-nums">
                    <td className="px-3.5 py-3 font-sans font-bold">Total</td>
                    <td className="px-3.5 py-3 text-right">{formatCurrency(t.grossFare)}</td>
                    <td className="px-3.5 py-3 text-center">{formatPercent(t.weightedRate, 2)}</td>
                    <td className="px-3.5 py-3 text-right">{formatCurrency(t.cashCollected)}</td>
                    <td className="px-3.5 py-3 text-right">{formatCurrency(t.loanDeduction)}</td>
                    <td className="px-3.5 py-3 text-right">{formatCurrency(t.companyFee)}</td>
                    <td className="px-3.5 py-3 text-right text-emerald-600 dark:text-emerald-400 font-bold">
                      {formatCurrency(t.driverBalance)}
                    </td>
                    <td className="px-3.5 py-3" />
                  </tr>
                )
              }
            />
          ) : (
            <DataTable
              title={`Advances Register — ${activeWeekDisplay}`}
              subtitle="Native 3% advance fee formula applied"
              rows={data.advances}
              columns={advanceColumns}
              rowKey={(r, i) => `${r.driverName}_${i}`}
              csvFilename={`ayoah-advances-${data.week.weekKey}.csv`}
            />
          )}
        </>
      )}

      <PrintablePayslipModal
        payslip={payslip}
        loading={payslipLoading}
        onClose={() => {
          setPayslip(null);
          setPayslipLoading(false);
        }}
      />
    </div>
  );
}
