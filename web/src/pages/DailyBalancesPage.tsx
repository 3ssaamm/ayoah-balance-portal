import { useCallback, useEffect, useMemo, useState } from "react";
import type { DailyBalanceMonthResponse, DailyBalanceRow } from "@shared/types/api";
import { callPortalApi } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { DataTable, type DataTableColumn } from "../components/ui/DataTable";
import { KpiCard } from "../components/ui/KpiCard";
import { PageSkeleton } from "../components/ui/Skeleton";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { StatusBadge } from "../components/ui/StatusBadge";
import { formatCurrency, formatIsoShort, formatNumber } from "../utils/format";

export function DailyBalancesPage({ refreshKey }: { refreshKey: number }) {
  const { token } = useAuth();
  const [selectedMonth, setSelectedMonth] = useState<string>("");
  const [selectedDriver, setSelectedDriver] = useState<string>("ALL");
  const [onlyAnomalies, setOnlyAnomalies] = useState(false);
  const [data, setData] = useState<DailyBalanceMonthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (monthKey?: string, force = false) => {
      setLoading(true);
      setError(null);
      try {
        const res = await callPortalApi<DailyBalanceMonthResponse>(
          "dailyBalance",
          monthKey ? { monthKey } : {},
          { token, forceRefresh: force }
        );
        if (res.data) {
          setData(res.data);
          if (!monthKey) setSelectedMonth(res.data.month.monthKey);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load daily balances.");
      } finally {
        setLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    load(selectedMonth || undefined, refreshKey > 0);
  }, [load, selectedMonth, refreshKey]);

  const filteredRows = useMemo(() => {
    if (!data) return [];
    return data.rows.filter((r) => {
      if (selectedDriver !== "ALL" && r.driver !== selectedDriver) return false;
      if (onlyAnomalies && r.anomalies.length === 0) return false;
      return true;
    });
  }, [data, selectedDriver, onlyAnomalies]);

  const filteredTotals = useMemo(() => {
    let gross = 0, cash = 0, bal = 0, trips = 0, hours = 0, anomalies = 0;
    for (const r of filteredRows) {
      gross += r.grossFare;
      cash += r.cash;
      bal += r.balance;
      trips += r.trips;
      hours += r.hours;
      if (r.anomalies.length > 0) anomalies++;
    }
    return { gross, cash, bal, trips, hours, anomalies };
  }, [filteredRows]);

  if (loading && !data) return <PageSkeleton />;
  if (error && !data) return <ErrorBanner message={error} onRetry={() => load(selectedMonth, true)} />;
  if (!data) return null;

  const columns: DataTableColumn<DailyBalanceRow>[] = [
    {
      key: "isoDate",
      header: "Date",
      sortValue: (r) => r.isoDate,
      csvValue: (r) => r.isoDate,
      render: (r) => <span className="font-medium text-[var(--ink-primary)]">{formatIsoShort(r.isoDate)}</span>
    },
    {
      key: "driver",
      header: "Driver",
      sortValue: (r) => r.driver,
      csvValue: (r) => r.driver,
      render: (r) => <span className="font-medium text-[var(--ink-primary)]">{r.driver}</span>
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
      key: "hours",
      header: "Hours",
      align: "right",
      sortValue: (r) => r.hours,
      csvValue: (r) => r.hours,
      render: (r) => <span className="font-mono tabular-nums">{formatNumber(r.hours, 1)}</span>
    },
    {
      key: "avgHr",
      header: "Avg/Hr",
      align: "right",
      sortValue: (r) => r.driverAvgPerHour,
      csvValue: (r) => r.driverAvgPerHour,
      render: (r) => <span className="font-mono tabular-nums text-[var(--ink-muted)]">{formatCurrency(r.driverAvgPerHour)}</span>
    },
    {
      key: "cph",
      header: "CPH",
      align: "right",
      sortValue: (r) => r.cph,
      csvValue: (r) => r.cph,
      render: (r) => <span className="font-mono tabular-nums text-[var(--ink-muted)]">{formatNumber(r.cph, 2)}</span>
    },
    {
      key: "trips",
      header: "Trips",
      align: "right",
      sortValue: (r) => r.trips,
      csvValue: (r) => r.trips,
      render: (r) => <span className="font-mono tabular-nums">{r.trips}</span>
    },
    {
      key: "cash",
      header: "Cash",
      align: "right",
      sortValue: (r) => r.cash,
      csvValue: (r) => r.cash,
      render: (r) => <span className="font-mono tabular-nums">{formatCurrency(r.cash)}</span>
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
      key: "creditDebit",
      header: "Credit/Debit",
      align: "right",
      sortValue: (r) => r.creditDebit,
      csvValue: (r) => r.creditDebit,
      render: (r) => <span className="font-mono tabular-nums">{formatCurrency(r.creditDebit)}</span>
    },
    {
      key: "balance",
      header: "Balance",
      align: "right",
      sortValue: (r) => r.balance,
      csvValue: (r) => r.balance,
      render: (r) => (
        <span
          className={`font-mono font-semibold tabular-nums ${
            r.balance < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"
          }`}
        >
          {formatCurrency(r.balance)}
        </span>
      )
    },
    {
      key: "flags",
      header: "Flags",
      csvValue: (r) => r.anomalies.join("; "),
      render: (r) =>
        r.anomalies.length === 0 ? (
          <StatusBadge tone="slate">OK</StatusBadge>
        ) : (
          <div className="flex flex-wrap gap-1">
            {r.anomalies.map((a) => (
              <StatusBadge key={a} tone={a === "NEGATIVE_BALANCE" ? "rose" : "amber"}>
                {a === "NEGATIVE_BALANCE" ? "Neg Bal" : a === "HIGH_CASH_RATIO" ? "High Cash" : "0 Trips"}
              </StatusBadge>
            ))}
          </div>
        )
    }
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--ink-primary)]">
            Monthly Daily Balances
          </h1>
          <p className="text-xs sm:text-sm text-[var(--ink-muted)] mt-0.5">
            Pillar A · Strictly isolated to Columns A–K (Summary tab).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Select Month"
            value={data.month.monthKey}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-sm font-medium text-[var(--ink-primary)] min-h-[42px]"
          >
            {data.availableMonths.map((m) => (
              <option key={m.monthKey} value={m.monthKey}>
                {m.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Driver"
            value={selectedDriver}
            onChange={(e) => setSelectedDriver(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-sm font-medium text-[var(--ink-primary)] min-h-[42px]"
          >
            <option value="ALL">All Drivers ({data.drivers.length})</option>
            {data.drivers.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setOnlyAnomalies((v) => !v)}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold min-h-[42px] transition-colors ${
              onlyAnomalies
                ? "border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--ink-secondary)]"
            }`}
          >
            Anomalies Only ({data.totals.anomalyCount})
          </button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => load(selectedMonth, true)} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Filtered Gross Fare" value={formatCurrency(filteredTotals.gross)} accent />
        <KpiCard label="Filtered Balances" value={formatCurrency(filteredTotals.bal)} />
        <KpiCard label="Filtered Cash" value={formatCurrency(filteredTotals.cash)} />
        <KpiCard
          label="Trips & Hours"
          value={`${formatNumber(filteredTotals.trips)}`}
          sublabel={`${formatNumber(filteredTotals.hours, 1)} hrs · ${filteredTotals.anomalies} flagged`}
        />
      </div>

      <DataTable
        title={`${data.month.label} — Daily Ledger`}
        subtitle={`${filteredRows.length} records shown`}
        rows={filteredRows}
        columns={columns}
        rowKey={(r, i) => `${r.isoDate}_${r.driver}_${i}`}
        searchPlaceholder="Search driver or date..."
        searchFilter={(r, q) => r.driver.toLowerCase().includes(q) || r.isoDate.includes(q)}
        csvFilename={`ayoah-daily-balance-${data.month.monthKey}.csv`}
      />
    </div>
  );
}
