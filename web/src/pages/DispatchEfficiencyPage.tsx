import { useCallback, useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { Group, Paper, Select, Stack, Text } from "@mantine/core";
import type { DispatchDriverEfficiencyRow, DispatchEfficiencyResponse, DispatcherHourRow } from "@shared/types/api";
import { callPortalApi } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { DataTable, type DataTableColumn } from "../components/ui/DataTable";
import { MetricStrip } from "../components/ui/MetricStrip";
import { PageSkeleton } from "../components/ui/Skeleton";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { StatusBadge } from "../components/ui/StatusBadge";
import { EmptyState } from "../components/ui/EmptyState";
import { formatCurrency, formatNumber } from "../utils/format";

export function DispatchEfficiencyPage({ refreshKey }: { refreshKey: number }) {
  const { token } = useAuth();
  const { resolved } = useTheme();
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>("");
  const [data, setData] = useState<DispatchEfficiencyResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  if (loading && !data) return <PageSkeleton />;
  if (error && !data) return <ErrorBanner message={error} onRetry={() => load(selectedMonthKey)} />;
  if (!data) return null;

  const m = data.selectedMonth;
  const perf = data.performanceKpis;
  const gridStroke = resolved === "dark" ? "rgba(255,255,255,0.06)" : "rgba(15,18,22,0.07)";
  const tickColor = resolved === "dark" ? "#8B94A3" : "#5A6577";
  const tooltipBg = resolved === "dark" ? "#171C24" : "#FFFFFF";
  const tooltipBorder = resolved === "dark" ? "rgba(255,255,255,0.12)" : "rgba(15,18,22,0.12)";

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

  return (
    <Stack gap="lg">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--ink-primary)]">
            Dispatch Efficiency &amp; Performance KPIs
          </h1>
          <Text size="xs" c="dimmed" mt={2}>
            Actual dispatcher timesheet coverage, labor leverage ratios &amp; rolling fleet benchmarks
          </Text>
        </div>

        <Group gap="xs" wrap="wrap">
          {m && (
            <StatusBadge tone={m.laborSource === "timesheet" ? "emerald" : "gold"}>
              {m.laborSource === "timesheet" ? "Timesheet Labor" : "Calendar Schedule"}
            </StatusBadge>
          )}
          <Select
            aria-label="Select month"
            size="xs"
            searchable
            allowDeselect={false}
            w={165}
            value={selectedMonthKey || data.selectedMonth?.monthKey || ""}
            onChange={(val) => {
              if (val) setSelectedMonthKey(val);
            }}
            data={data.availableMonths.map((mo) => ({ value: mo.monthKey, label: mo.label }))}
          />
        </Group>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => load(selectedMonthKey)} />}

      {m ? (
        <>
          <MetricStrip
            columns={3}
            items={[
              {
                label: "Fleet Dispatch Ratio",
                value: `${(m.fleetDispatchRatio * 100).toFixed(1)}%`,
                sublabel: `${formatNumber(m.totalDispatchHours, 1)} disp hrs / ${formatNumber(m.totalDriverHours, 1)} road hrs`,
                info: "How much dispatch time is spent compared to total driver road hours. Formula: Total Dispatch Hours ÷ Total Driver Road Hours. Lower % means less dispatch overhead per road hour.",
                accent: true
              },
              {
                label: "Support Mins / Road Hour",
                value: `${m.supportMinsPerRoadHour.toFixed(1)} min`,
                sublabel: "Dispatch overhead per 1 driver road hour",
                info: "Average minutes of dispatcher support behind every 1 hour a driver is on the road. Formula: Fleet Dispatch Ratio × 60.",
                accent: true
              },
              {
                label: "Driver Leverage Ratio",
                value: `${m.driverLeverageRatio.toFixed(2)}×`,
                sublabel: "Active road hours generated per 1 dispatch hr",
                info: "How many driver road hours are supported by every 1 hour of dispatcher work. Formula: Total Driver Road Hours ÷ Total Dispatch Hours. Higher is more efficient."
              },
              {
                label: "Est. Concurrent Cars",
                value: m.estConcurrentCars.toFixed(2),
                sublabel: `Across ${m.operatingWindowHours}h window (${m.daysInMonth} days)`,
                info: `Average number of cars actively running at the same time during your ${m.operatingWindowHours}-hour daily operating window. Formula: Total Road Hours ÷ (${m.daysInMonth} days × ${m.operatingWindowHours}h).`
              },
              {
                label: "Live Cars / Dispatcher",
                value: m.liveCarsPerDispatcher.toFixed(2),
                sublabel: `Normalized to ${m.avgConcurrentDispatchers} avg concurrent staff`,
                info: `Estimated number of active cars managed simultaneously per on-duty dispatcher. Formula: Est. Concurrent Cars ÷ ${m.avgConcurrentDispatchers} avg concurrent dispatchers.`
              },
              {
                label: "Total Dispatch Hours",
                value: `${formatNumber(m.totalDispatchHours, 1)} hrs`,
                sublabel: `Base ${formatNumber(m.standardDispatchHours, 1)}h + OT ${formatNumber(m.overtimeHours, 1)}h`,
                info: "Actual combined regular working hours plus overtime hours for dispatch staff in this month (including Nour's 6h/day, 5d/week estimate)."
              }
            ]}
          />

          {m.dispatcherBreakdown && m.dispatcherBreakdown.length > 0 && (
            <DataTable
              title={`Dispatcher Hours Breakdown (${m.label})`}
              rows={m.dispatcherBreakdown}
              columns={dispatcherCols}
              rowKey={(r) => r.name}
            />
          )}

          <DataTable
            title={`Driver Allocation & Efficiency (${m.label})`}
            rows={m.drivers}
            columns={driverCols}
            rowKey={(r) => r.driverName}
          />
        </>
      ) : (
        <EmptyState
          title="No dispatch efficiency records synced"
          description="No monthly dispatch efficiency records synced yet. Click Refresh in the header to generate them."
        />
      )}

      <Paper
        withBorder
        radius="md"
        p="md"
        style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-subtle)" }}
      >
        <Stack gap="md">
          <Group justify="space-between" align="center" gap="xs" wrap="wrap">
            <div>
              <Text size="sm" fw={600} c="var(--ink-primary)">
                Rolling {perf.monthsAnalyzed}-Month Performance Benchmarks
              </Text>
              <Text size="xs" c="dimmed">
                MoM gross growth, weekly &amp; daily earning pace, and driver $/hr density
              </Text>
            </div>
            {perf.latestMomGrowthPct !== null && (
              <StatusBadge tone={perf.latestMomGrowthPct >= 0 ? "emerald" : "rose"}>
                Latest MoM: {perf.latestMomGrowthPct >= 0 ? "+" : ""}
                {perf.latestMomGrowthPct.toFixed(2)}%
              </StatusBadge>
            )}
          </Group>

          <MetricStrip
            columns={4}
            items={[
              {
                label: "Avg Weekly Gross",
                value: formatCurrency(perf.avgWeeklyGross),
                info: "Average total fleet gross fare earned per active week across the most recent analyzed month."
              },
              {
                label: "Avg Daily Gross",
                value: formatCurrency(perf.avgDailyGross),
                info: "Average total fleet gross fare per active operating day in the latest analyzed month."
              },
              {
                label: "Driver Avg $/Hr",
                value: `${formatCurrency(perf.driverAvgHourlyGross)}/hr`,
                info: "Average gross fare earned per 1 driver road hour. Formula: Monthly Gross Fare ÷ Total Driver Road Hours.",
                accent: true
              },
              {
                label: "Trips / Driver Hr",
                value: perf.tripsPerDriverHour.toFixed(2),
                info: "Average completed trips per 1 driver road hour. Formula: Total Monthly Trips ÷ Total Driver Road Hours."
              }
            ]}
          />

          {perf.series.length > 0 && (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart data={perf.series} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                  <XAxis dataKey="label" tick={{ fill: tickColor, fontSize: 11 }} />
                  <YAxis tick={{ fill: tickColor, fontSize: 11 }} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} />
                  <Tooltip
                    contentStyle={{ backgroundColor: tooltipBg, borderColor: tooltipBorder, borderRadius: "6px", fontSize: "12px" }}
                    formatter={(val: number, name: string) => [
                      name.includes("Hourly") ? `${formatCurrency(val)}/hr` : formatCurrency(val),
                      name
                    ]}
                  />
                  <Bar dataKey="grossCredit" name="Monthly Gross" fill="#D4AF37" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="avgWeeklyGross" name="Avg Weekly Gross" fill="#64748b" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Stack>
      </Paper>
    </Stack>
  );
}
