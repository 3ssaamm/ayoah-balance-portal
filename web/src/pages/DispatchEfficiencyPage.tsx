import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { Activity, Clock, Gauge, RotateCcw, SlidersHorizontal, TrendingUp } from "lucide-react";
import type { DispatchDriverEfficiencyRow, DispatchEfficiencyResponse, DispatcherHourRow } from "@shared/types/api";
import { callPortalApi } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { DataTable, type DataTableColumn } from "../components/ui/DataTable";
import { KpiCard } from "../components/ui/KpiCard";
import { PageSkeleton } from "../components/ui/Skeleton";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { StatusBadge } from "../components/ui/StatusBadge";
import { formatCurrency, formatNumber } from "../utils/format";

export function DispatchEfficiencyPage({ refreshKey }: { refreshKey: number }) {
  const { token } = useAuth();
  const { resolved } = useTheme();
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>("");
  const [data, setData] = useState<DispatchEfficiencyResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [simulatedOvertime, setSimulatedOvertime] = useState<number>(0);

  const load = useCallback(
    async (mk?: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await callPortalApi<DispatchEfficiencyResponse>(
          "dispatchEfficiency",
          { monthKey: mk || undefined },
          { token }
        );
        if (res.data) {
          setData(res.data);
          if (res.data.selectedMonth) {
            setSimulatedOvertime(res.data.selectedMonth.overtimeHours || 0);
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load dispatch efficiency analytics.");
      } finally {
        setLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    load(selectedMonthKey || undefined);
  }, [load, selectedMonthKey, refreshKey]);

  // Live Interactive Overtime Simulator math (mirrors Dispatch-Efficiency-Ratio/AnalysisBuilder.js)
  const simulated = useMemo(() => {
    const m = data?.selectedMonth;
    if (!m) return null;
    const totalDispatchHours = Math.max(0, Number((m.standardDispatchHours + simulatedOvertime).toFixed(2)));
    const fleetDispatchRatio = m.totalDriverHours > 0 ? Number((totalDispatchHours / m.totalDriverHours).toFixed(4)) : 0;
    const supportMinsPerRoadHour = Number((fleetDispatchRatio * 60).toFixed(2));
    const driverLeverageRatio = totalDispatchHours > 0 ? Number((m.totalDriverHours / totalDispatchHours).toFixed(2)) : 0;

    const drivers: DispatchDriverEfficiencyRow[] = m.drivers.map((d) => {
      const alloc = Number((d.driverHours * fleetDispatchRatio).toFixed(2));
      return {
        ...d,
        allocatedDispatchHours: alloc,
        tripsPerDispatchHour: alloc > 0 ? Number((d.completedTrips / alloc).toFixed(2)) : 0
      };
    });

    return {
      ...m,
      overtimeHours: simulatedOvertime,
      totalDispatchHours,
      fleetDispatchRatio,
      supportMinsPerRoadHour,
      driverLeverageRatio,
      drivers
    };
  }, [data?.selectedMonth, simulatedOvertime]);

  if (loading && !data) return <PageSkeleton />;
  if (error && !data) return <ErrorBanner message={error} onRetry={() => load(selectedMonthKey)} />;
  if (!data) return null;

  const perf = data.performanceKpis;
  const gridStroke = resolved === "dark" ? "rgba(241,241,241,0.09)" : "rgba(44,51,59,0.09)";
  const tickColor = resolved === "dark" ? "#B8C0CC" : "#556272";
  const tooltipBg = resolved === "dark" ? "#2C333B" : "#FFFFFF";
  const tooltipBorder = "rgba(212,175,55,0.5)";

  const driverCols: DataTableColumn<DispatchDriverEfficiencyRow>[] = [
    { key: "name", header: "Driver", sortValue: (r) => r.driverName, render: (r) => <span className="font-semibold">{r.driverName}</span> },
    { key: "hrs", header: "Road Hours", align: "right", sortValue: (r) => r.driverHours, render: (r) => <span className="font-mono tabular-nums">{formatNumber(r.driverHours, 1)}</span> },
    { key: "share", header: "Fleet Share", align: "right", sortValue: (r) => r.shareOfFleetPct, render: (r) => <span className="font-mono tabular-nums">{r.shareOfFleetPct.toFixed(1)}%</span> },
    { key: "alloc", header: "Alloc. Dispatch Hrs", align: "right", sortValue: (r) => r.allocatedDispatchHours, render: (r) => <span className="font-mono tabular-nums text-[#856814] dark:text-[#F0DC82]">{formatNumber(r.allocatedDispatchHours, 2)}</span> },
    { key: "trips", header: "Trips", align: "right", sortValue: (r) => r.completedTrips, render: (r) => <span className="font-mono tabular-nums">{formatNumber(r.completedTrips)}</span> },
    { key: "tpd", header: "Trips / Driver Hr", align: "right", sortValue: (r) => r.tripsPerDriverHour, render: (r) => <span className="font-mono tabular-nums">{r.tripsPerDriverHour.toFixed(2)}</span> },
    { key: "tpdisp", header: "Trips / Dispatch Hr", align: "right", sortValue: (r) => r.tripsPerDispatchHour, render: (r) => <span className="font-mono tabular-nums font-semibold">{r.tripsPerDispatchHour.toFixed(2)}</span> }
  ];

  const dispatcherCols: DataTableColumn<DispatcherHourRow>[] = [
    { key: "name", header: "Dispatcher", sortValue: (r) => r.name, render: (r) => <span className="font-semibold">{r.name}</span> },
    { key: "reg", header: "Regular WT (hrs)", align: "right", sortValue: (r) => r.regularHours, render: (r) => <span className="font-mono tabular-nums">{formatNumber(r.regularHours, 1)}</span> },
    { key: "ot", header: "Overtime OT (hrs)", align: "right", sortValue: (r) => r.overtimeHours, render: (r) => <span className="font-mono tabular-nums">{formatNumber(r.overtimeHours, 1)}</span> },
    { key: "tot", header: "Total Hours", align: "right", sortValue: (r) => r.totalHours, render: (r) => <span className="font-mono tabular-nums font-semibold text-[#856814] dark:text-[#F0DC82]">{formatNumber(r.totalHours, 1)}</span> },
    { key: "src", header: "Source", render: (r) => <StatusBadge tone={r.source === "Timesheet" ? "emerald" : "gold"}>{r.source}</StatusBadge> }
  ];

  const isSimModified = Boolean(data.selectedMonth && Math.abs(simulatedOvertime - (data.selectedMonth.overtimeHours || 0)) > 0.01);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--ink-primary)]">
            Dispatch Efficiency & Performance KPIs
          </h1>
          <p className="text-xs sm:text-sm text-[var(--ink-muted)] mt-0.5">
            Calendar-accurate 20h dispatch coverage, labor leverage ratios & 6-month fleet benchmarks
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {simulated && (
            <StatusBadge tone={simulated.laborSource === "timesheet" ? "emerald" : "gold"}>
              {simulated.laborSource === "timesheet" ? "Timesheet Labor" : "Calendar Schedule"}
            </StatusBadge>
          )}
          <select
            aria-label="Select month"
            value={selectedMonthKey || data.selectedMonth?.monthKey || ""}
            onChange={(e) => setSelectedMonthKey(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3.5 py-2 text-xs font-medium text-[var(--ink-primary)] min-h-[40px]"
          >
            {data.availableMonths.map((m) => (
              <option key={m.monthKey} value={m.monthKey}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => load(selectedMonthKey)} />}

      {simulated ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <KpiCard
              label="Fleet Dispatch Ratio"
              value={`${(simulated.fleetDispatchRatio * 100).toFixed(1)}%`}
              sublabel={`${formatNumber(simulated.totalDispatchHours, 1)} disp hrs / ${formatNumber(simulated.totalDriverHours, 1)} road hrs`}
              icon={<Gauge className="h-4 w-4" />}
              accent
            />
            <KpiCard
              label="Support Mins / Road Hour"
              value={`${simulated.supportMinsPerRoadHour.toFixed(1)} min`}
              sublabel="Dispatch overhead per 1 driver road hour"
              icon={<Clock className="h-4 w-4" />}
              accent
            />
            <KpiCard
              label="Driver Leverage Ratio"
              value={`${simulated.driverLeverageRatio.toFixed(2)}×`}
              sublabel="Active road hours generated per 1 dispatch hr"
              icon={<TrendingUp className="h-4 w-4" />}
            />
            <KpiCard
              label="Est. Concurrent Cars"
              value={simulated.estConcurrentCars.toFixed(2)}
              sublabel={`Across ${simulated.operatingWindowHours}h window (${simulated.daysInMonth} days)`}
              icon={<Activity className="h-4 w-4" />}
            />
            <KpiCard
              label="Live Cars / Dispatcher"
              value={simulated.liveCarsPerDispatcher.toFixed(2)}
              sublabel={`Normalized to ${simulated.avgConcurrentDispatchers} avg concurrent staff`}
            />
            <KpiCard
              label="Total Dispatch Hours"
              value={`${formatNumber(simulated.totalDispatchHours, 1)} hrs`}
              sublabel={`Base ${formatNumber(simulated.standardDispatchHours, 1)}h + OT ${formatNumber(simulated.overtimeHours, 1)}h`}
            />
          </div>

          {/* Interactive Overtime Simulator */}
          <div className="portal-card p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#856814] dark:text-[#D4AF37]">
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Interactive Overtime / Adjustment Simulator
                </div>
                <p className="text-xs text-[var(--ink-muted)]">
                  Test what-if overtime hours for {simulated.label} (non-destructive live preview; does not alter Google Sheets).
                </p>
              </div>
              {isSimModified && (
                <button
                  type="button"
                  onClick={() => setSimulatedOvertime(data.selectedMonth?.overtimeHours || 0)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-1.5 text-xs font-semibold text-[var(--ink-primary)] hover:border-[#D4AF37]/50 self-start"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset to Sheet ({data.selectedMonth?.overtimeHours || 0}h)
                </button>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <input
                aria-label="Simulate overtime hours"
                type="range"
                min={-40}
                max={120}
                step={1}
                value={simulatedOvertime}
                onChange={(e) => setSimulatedOvertime(Number(e.target.value))}
                className="flex-1 accent-[#D4AF37]"
              />
              <div className="flex items-center gap-2">
                <label htmlFor="sim-ot-input" className="text-xs font-medium text-[var(--ink-muted)]">
                  OT Hours:
                </label>
                <input
                  id="sim-ot-input"
                  type="number"
                  value={simulatedOvertime}
                  onChange={(e) => setSimulatedOvertime(Number(e.target.value || 0))}
                  className="w-24 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-1.5 text-right font-mono text-xs text-[var(--ink-primary)]"
                />
              </div>
            </div>
          </div>

          {simulated.dispatcherBreakdown && simulated.dispatcherBreakdown.length > 0 && (
            <DataTable
              title={`Dispatcher Hours Breakdown (${simulated.label})`}
              rows={simulated.dispatcherBreakdown}
              columns={dispatcherCols}
              rowKey={(r) => r.name}
            />
          )}

          <DataTable
            title={`Driver Allocation & Efficiency (${simulated.label})`}
            rows={simulated.drivers}
            columns={driverCols}
            rowKey={(r) => r.driverName}
          />
        </>
      ) : (
        <div className="portal-card p-8 text-center text-sm text-[var(--ink-muted)]">
          No monthly dispatch efficiency records synced yet. Click Refresh in the header to generate them.
        </div>
      )}

      {/* 6-Month Rolling Performance KPIs (Performance-Reports parity) */}
      <div className="portal-card p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[var(--ink-primary)]">
              Rolling {perf.monthsAnalyzed}-Month Performance Benchmarks
            </h2>
            <p className="text-xs text-[var(--ink-muted)]">
              MoM gross growth, weekly & daily earning pace, and driver $/hr density
            </p>
          </div>
          {perf.latestMomGrowthPct !== null && (
            <StatusBadge tone={perf.latestMomGrowthPct >= 0 ? "emerald" : "rose"}>
              Latest MoM: {perf.latestMomGrowthPct >= 0 ? "+" : ""}
              {perf.latestMomGrowthPct.toFixed(2)}%
            </StatusBadge>
          )}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="portal-inset rounded-xl p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-[var(--ink-muted)]">Avg Weekly Gross</div>
            <div className="font-mono text-lg font-bold text-[var(--ink-primary)] mt-1 tabular-nums">
              {formatCurrency(perf.avgWeeklyGross)}
            </div>
          </div>
          <div className="portal-inset rounded-xl p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-[var(--ink-muted)]">Avg Daily Gross</div>
            <div className="font-mono text-lg font-bold text-[var(--ink-primary)] mt-1 tabular-nums">
              {formatCurrency(perf.avgDailyGross)}
            </div>
          </div>
          <div className="portal-inset rounded-xl p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-[var(--ink-muted)]">Driver Avg $/Hr</div>
            <div className="font-mono text-lg font-bold text-[#856814] dark:text-[#F0DC82] mt-1 tabular-nums">
              {formatCurrency(perf.driverAvgHourlyGross)}/hr
            </div>
          </div>
          <div className="portal-inset rounded-xl p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-[var(--ink-muted)]">Trips / Driver Hr</div>
            <div className="font-mono text-lg font-bold text-[var(--ink-primary)] mt-1 tabular-nums">
              {perf.tripsPerDriverHour.toFixed(2)}
            </div>
          </div>
        </div>

        {perf.series.length > 0 && (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={perf.series} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis dataKey="label" tick={{ fill: tickColor, fontSize: 11 }} />
                <YAxis tick={{ fill: tickColor, fontSize: 11 }} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} />
                <Tooltip
                  contentStyle={{ backgroundColor: tooltipBg, borderColor: tooltipBorder, borderRadius: "12px", fontSize: "12px" }}
                  formatter={(val: number, name: string) => [
                    name.includes("Hourly") ? `${formatCurrency(val)}/hr` : formatCurrency(val),
                    name
                  ]}
                />
                <Bar dataKey="grossCredit" name="Monthly Gross" fill="#D4AF37" radius={[6, 6, 0, 0]} />
                <Bar dataKey="avgWeeklyGross" name="Avg Weekly Gross" fill="#64748b" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}
