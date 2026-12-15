import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowDownUp, Calendar, Download, Search } from "lucide-react";
import type { DailyBalanceMonthResponse, DailyBalanceRow } from "@shared/types/api";
import { callPortalApi, getCachedPortalData } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useDriverDrawer } from "../context/DriverDrawerContext";
import { KpiCard } from "../components/ui/KpiCard";
import { PageSkeleton } from "../components/ui/Skeleton";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import {
  downloadCsv,
  formatCurrency,
  formatIsoWithWeekday,
  formatNumber
} from "../utils/format";

interface DailyGroup {
  isoDate: string;
  displayDate: string;
  rows: DailyBalanceRow[];
  gross: number;
  cash: number;
  balance: number;
  trips: number;
  hours: number;
}

export function DailyBalancesPage({ refreshKey }: { refreshKey: number }) {
  const { token } = useAuth();
  const { openDriverProfile } = useDriverDrawer();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedMonth = searchParams.get("month") || "";
  const setSelectedMonth = (mk: string) => {
    setSearchParams(mk ? { month: mk } : {}, { replace: true });
  };
  const [selectedDriver, setSelectedDriver] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [data, setData] = useState<DailyBalanceMonthResponse | null>(() =>
    getCachedPortalData<DailyBalanceMonthResponse>("dailyBalance", selectedMonth ? { monthKey: selectedMonth } : {}, token)
  );
  const [loading, setLoading] = useState(() => !data);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (monthKey?: string) => {
      const payload = monthKey ? { monthKey } : {};
      const cached = getCachedPortalData<DailyBalanceMonthResponse>("dailyBalance", payload, token);
      if (cached) {
        setData(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await callPortalApi<DailyBalanceMonthResponse>("dailyBalance", payload, { token });
        if (res.data) {
          setData(res.data);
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
    load(selectedMonth || undefined);
  }, [load, selectedMonth, refreshKey]);

  const filteredRows = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.rows.filter((r) => {
      if (selectedDriver !== "ALL" && r.driver !== selectedDriver) return false;
      if (q) {
        const dayDisplay = formatIsoWithWeekday(r.isoDate).toLowerCase();
        if (
          !r.driver.toLowerCase().includes(q) &&
          !r.isoDate.toLowerCase().includes(q) &&
          !dayDisplay.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [data, selectedDriver, searchQuery]);

  const filteredTotals = useMemo(() => {
    let gross = 0;
    let cash = 0;
    let bal = 0;
    let trips = 0;
    let hours = 0;
    for (const r of filteredRows) {
      gross += r.grossFare;
      cash += r.cash;
      bal += r.balance;
      trips += r.trips;
      hours += r.hours;
    }
    return { gross, cash, bal, trips, hours };
  }, [filteredRows]);

  const dayGroups: DailyGroup[] = useMemo(() => {
    const map = new Map<string, DailyGroup>();
    for (const row of filteredRows) {
      let group = map.get(row.isoDate);
      if (!group) {
        group = {
          isoDate: row.isoDate,
          displayDate: formatIsoWithWeekday(row.isoDate),
          rows: [],
          gross: 0,
          cash: 0,
          balance: 0,
          trips: 0,
          hours: 0
        };
        map.set(row.isoDate, group);
      }
      group.rows.push(row);
      group.gross += row.grossFare;
      group.cash += row.cash;
      group.balance += row.balance;
      group.trips += row.trips;
      group.hours += row.hours;
    }

    const groups = Array.from(map.values()).sort((a, b) =>
      sortOrder === "desc" ? b.isoDate.localeCompare(a.isoDate) : a.isoDate.localeCompare(b.isoDate)
    );
    for (const g of groups) {
      g.rows.sort((a, b) => a.driver.localeCompare(b.driver));
    }
    return groups;
  }, [filteredRows, sortOrder]);

  if (loading && !data) return <PageSkeleton />;
  if (error && !data) return <ErrorBanner message={error} onRetry={() => load(selectedMonth || undefined)} />;
  if (!data) return null;

  const handleExportCsv = () => {
    const headers = [
      "Date",
      "Day",
      "Driver",
      "Gross Fare",
      "Hours",
      "Avg/Hr",
      "CPH",
      "Trips",
      "Cash",
      "Tolls",
      "Credit/Debit",
      "Balance"
    ];
    const csvRows = dayGroups.flatMap((g) =>
      g.rows.map((r) => [
        r.isoDate,
        g.displayDate,
        r.driver,
        r.grossFare,
        r.hours,
        r.driverAvgPerHour,
        r.cph,
        r.trips,
        r.cash,
        r.tolls,
        r.creditDebit,
        r.balance
      ])
    );
    downloadCsv(`ayoah-daily-balance-${data.month.monthKey}.csv`, headers, csvRows);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--ink-primary)]">
            Monthly Daily Balances
          </h1>
          <p className="text-xs sm:text-sm text-[var(--ink-muted)] mt-0.5">
            Daily driver earnings &amp; trip shifts grouped by operating day
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Select Month"
            value={selectedMonth || data.month.monthKey}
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
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => load(selectedMonth || undefined)} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Filtered Gross Fare" value={formatCurrency(filteredTotals.gross)} accent />
        <KpiCard label="Filtered Balances" value={formatCurrency(filteredTotals.bal)} />
        <KpiCard label="Filtered Cash" value={formatCurrency(filteredTotals.cash)} />
        <KpiCard
          label="Trips & Hours"
          value={`${formatNumber(filteredTotals.trips)}`}
          sublabel={`${formatNumber(filteredTotals.hours, 1)} driving hours`}
        />
      </div>

      <div className="portal-card overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[var(--border-subtle)] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[var(--ink-primary)]">
              {data.month.label} — Daily Ledger
            </h3>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              {dayGroups.length} operating {dayGroups.length === 1 ? "day" : "days"} · {filteredRows.length} driver shifts
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:flex-initial min-w-[200px]">
              <Search className="h-4 w-4 text-[var(--ink-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search driver or day..."
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] pl-9 pr-3 py-2 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[#D4AF37] min-h-[40px]"
              />
            </div>

            <button
              type="button"
              onClick={() => setSortOrder((o) => (o === "desc" ? "asc" : "desc"))}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-xs font-semibold text-[var(--ink-primary)] hover:border-[#D4AF37]/60 min-h-[40px]"
            >
              <ArrowDownUp className="h-3.5 w-3.5 text-[#9A7B1C] dark:text-[#D4AF37]" />
              {sortOrder === "desc" ? "Newest First" : "Oldest First"}
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-xs font-semibold text-[var(--ink-primary)] hover:border-[#D4AF37]/60 min-h-[40px]"
            >
              <Download className="h-3.5 w-3.5 text-[#9A7B1C] dark:text-[#D4AF37]" />
              Export CSV
            </button>
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--surface-inset)] text-xs uppercase tracking-wider text-[var(--ink-muted)]">
                <th className="px-3.5 py-3 font-semibold whitespace-nowrap text-left">Driver</th>
                <th className="px-3.5 py-3 font-semibold whitespace-nowrap text-right">Gross Fare</th>
                <th className="px-3.5 py-3 font-semibold whitespace-nowrap text-right">Hours</th>
                <th className="px-3.5 py-3 font-semibold whitespace-nowrap text-right">Avg/Hr</th>
                <th className="px-3.5 py-3 font-semibold whitespace-nowrap text-right">CPH</th>
                <th className="px-3.5 py-3 font-semibold whitespace-nowrap text-right">Trips</th>
                <th className="px-3.5 py-3 font-semibold whitespace-nowrap text-right">Cash</th>
                <th className="px-3.5 py-3 font-semibold whitespace-nowrap text-right">Tolls</th>
                <th className="px-3.5 py-3 font-semibold whitespace-nowrap text-right">Credit/Debit</th>
                <th className="px-3.5 py-3 font-semibold whitespace-nowrap text-right">Balance</th>
              </tr>
            </thead>
            <tbody>
              {dayGroups.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-sm text-[var(--ink-muted)]">
                    No matching records found.
                  </td>
                </tr>
              ) : (
                dayGroups.map((group) => (
                  <Fragment key={group.isoDate}>
                    <tr className="bg-[#D4AF37]/10 border-y border-[#D4AF37]/30">
                      <td colSpan={10} className="px-3.5 py-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="inline-flex items-center gap-2">
                            <Calendar className="h-3.5 w-3.5 text-[#856814] dark:text-[#F0DC82]" />
                            <span className="font-semibold text-xs sm:text-sm text-[var(--ink-primary)]">
                              {group.displayDate}
                            </span>
                            <span className="rounded-full bg-[var(--surface-card)] border border-[var(--border-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-muted)]">
                              {group.rows.length} {group.rows.length === 1 ? "driver" : "drivers"}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums text-[var(--ink-secondary)]">
                            <span>Gross: <strong className="text-[var(--ink-primary)]">{formatCurrency(group.gross)}</strong></span>
                            <span>Cash: <strong>{formatCurrency(group.cash)}</strong></span>
                            <span>
                              Balance:{" "}
                              <strong className={group.balance < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"}>
                                {formatCurrency(group.balance)}
                              </strong>
                            </span>
                            <span>{formatNumber(group.trips)} trips</span>
                          </div>
                        </div>
                      </td>
                    </tr>
                    {group.rows.map((r, idx) => (
                      <tr
                        key={`${group.isoDate}_${r.driver}_${idx}`}
                        className="border-b border-[var(--border-subtle)] hover:bg-[#D4AF37]/[0.05] transition-colors"
                      >
                        <td className="px-3.5 py-2.5 pl-5 border-l-2 border-[#D4AF37]/50 font-medium text-[var(--ink-primary)] whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openDriverProfile(r.driver)}
                            className="font-semibold hover:text-[#856814] dark:hover:text-[#F0DC82] hover:underline text-left"
                          >
                            {r.driver}
                          </button>
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatCurrency(r.grossFare)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatNumber(r.hours, 1)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[var(--ink-muted)] whitespace-nowrap">
                          {formatCurrency(r.driverAvgPerHour)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[var(--ink-muted)] whitespace-nowrap">
                          {formatNumber(r.cph, 2)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {r.trips}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatCurrency(r.cash)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatCurrency(r.tolls)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatCurrency(r.creditDebit)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                          <span className={r.balance < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"}>
                            {formatCurrency(r.balance)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
