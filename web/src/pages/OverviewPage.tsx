import { useCallback, useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { Button, Divider, Group, Paper, SegmentedControl, Stack, Table, Text } from "@mantine/core";
import { ArrowRight, Clock, Trophy } from "lucide-react";
import { useNavigate } from "react-router-dom";
import type { FleetOverviewResponse, OverviewPeriod, RollupPoint } from "@shared/types/api";
import { callPortalApi, getCachedPortalData } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useDriverDrawer } from "../context/DriverDrawerContext";
import { useTheme } from "../context/ThemeContext";
import { MetricStrip } from "../components/ui/MetricStrip";
import { PageSkeleton } from "../components/ui/Skeleton";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { StatusBadge } from "../components/ui/StatusBadge";
import { formatCurrency, formatIsoShort, formatNumber, formatWeekDisplayLabel } from "../utils/format";

type SeriesGrain = "daily" | "monthly" | "yearly";

const PERIOD_OPTIONS: Array<{ id: OverviewPeriod; label: string }> = [
  { id: "this_month", label: "This Month" },
  { id: "last_month", label: "Last Month" },
  { id: "last_30_days", label: "Last 30 Days" },
  { id: "this_year", label: "This Year" },
  { id: "all_time", label: "All Time" }
];

export function OverviewPage({ refreshKey }: { refreshKey: number }) {
  const { token, hasRole } = useAuth();
  const { openDriverProfile } = useDriverDrawer();
  const { resolved } = useTheme();
  const navigate = useNavigate();
  const [period, setPeriod] = useState<OverviewPeriod>("this_month");
  const [data, setData] = useState<FleetOverviewResponse | null>(() =>
    getCachedPortalData<FleetOverviewResponse>("overview", { period: "this_month" }, token)
  );
  const [loading, setLoading] = useState(() => !data);
  const [error, setError] = useState<string | null>(null);
  const [grain, setGrain] = useState<SeriesGrain>("monthly");

  const load = useCallback(
    async (p: OverviewPeriod) => {
      const cached = getCachedPortalData<FleetOverviewResponse>("overview", { period: p }, token);
      if (cached) {
        setData(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await callPortalApi<FleetOverviewResponse>("overview", { period: p }, { token });
        if (res.data) setData(res.data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load fleet overview.");
      } finally {
        setLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    void load(period);
  }, [load, period, refreshKey]);

  if (loading && !data) return <PageSkeleton />;
  if (error && !data) return <ErrorBanner message={error} onRetry={() => load(period)} />;
  if (!data) return null;

  const { kpis, dailySeries, monthlySeries, yearlySeries, activeWeekSnapshot, freshness, topDrivers } = data;
  const activeSeries: RollupPoint[] =
    grain === "daily" ? dailySeries.slice(-30) : grain === "yearly" ? yearlySeries : monthlySeries;

  const gridStroke = resolved === "dark" ? "rgba(255,255,255,0.06)" : "rgba(15,18,22,0.07)";
  const tickColor = resolved === "dark" ? "#8B94A3" : "#5A6577";
  const tooltipBg = resolved === "dark" ? "#171C24" : "#FFFFFF";
  const tooltipBorder = resolved === "dark" ? "rgba(255,255,255,0.12)" : "rgba(15,18,22,0.12)";

  const canOpenPayroll = hasRole(["owner", "admin", "ops"]);

  const snapshotBody = (
    <Stack h="100%" justify="space-between" gap="md">
      <div>
        <Group justify="space-between" align="center" gap="xs" mb={4}>
          <Text size="11px" fw={600} tt="uppercase" c="#D4AF37" style={{ letterSpacing: "0.06em" }}>
            Latest Weekly Payroll
          </Text>
          <Clock className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
        </Group>
        <Text size="md" fw={700} c="var(--ink-primary)">
          {activeWeekSnapshot ? formatWeekDisplayLabel(activeWeekSnapshot) : "No Weekly Sheet Indexed"}
        </Text>
      </div>

      {activeWeekSnapshot ? (
        <Stack gap="sm">
          <Paper
            withBorder
            radius="sm"
            p="sm"
            style={{ backgroundColor: "var(--surface-inset)", borderColor: "var(--border-subtle)" }}
          >
            <Stack gap={6} fz="xs">
              <Group justify="space-between">
                <Text c="dimmed" size="xs">Active Drivers</Text>
                <span className="font-mono font-semibold tabular-nums">{activeWeekSnapshot.driverCount}</span>
              </Group>
              <Group justify="space-between">
                <Text c="dimmed" size="xs">Weekly Gross Fare</Text>
                <span className="font-mono font-semibold tabular-nums">{formatCurrency(activeWeekSnapshot.totalGrossFare)}</span>
              </Group>
              <Group justify="space-between">
                <Text c="dimmed" size="xs">Company Fee</Text>
                <span className="font-mono font-semibold tabular-nums text-[#856814] dark:text-[#F0DC82]">
                  {formatCurrency(activeWeekSnapshot.totalCompanyFee)}
                </span>
              </Group>
              <Group justify="space-between">
                <Text c="dimmed" size="xs">Loan Repayments</Text>
                <span className="font-mono font-semibold tabular-nums">{formatCurrency(activeWeekSnapshot.totalLoanDeductions)}</span>
              </Group>
              <Group justify="space-between">
                <Text c="dimmed" size="xs">Advances + 3% Fees</Text>
                <span className="font-mono font-semibold tabular-nums">{formatCurrency(activeWeekSnapshot.totalAdvances)}</span>
              </Group>
            </Stack>
          </Paper>

          <Divider color="var(--border-subtle)" />

          <Group justify="space-between" align="center" gap="xs">
            <Text size="xs" fw={600} tt="uppercase" c="#D4AF37" style={{ letterSpacing: "0.05em" }}>
              Total Driver Payout
            </Text>
            <span className="font-mono text-lg font-bold tabular-nums text-[#856814] dark:text-[#F0DC82]">
              {formatCurrency(activeWeekSnapshot.totalDriverBalance)}
            </span>
          </Group>

          {canOpenPayroll && (
            <Group justify="flex-end" gap={4} c="#D4AF37">
              <Text size="xs" fw={600}>
                View Weekly Payroll
              </Text>
              <ArrowRight className="h-3.5 w-3.5" />
            </Group>
          )}
        </Stack>
      ) : (
        <Text size="xs" c="dimmed">
          Run DriveIndex sync in System Health to load weekly payrolls.
        </Text>
      )}
    </Stack>
  );

  return (
    <Stack gap="lg">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--ink-primary)]">
            Fleet Executive Overview
          </h1>
          <Text size="xs" c="dimmed" mt={2}>
            {data.periodLabel ? `${data.periodLabel} · ` : ""}
            {freshness.monthsIndexed} monthly Daily Balance sheets · Latest data {formatIsoShort(freshness.latestDailyDate)}
          </Text>
        </div>

        <div role="group" aria-label="Overview Time Period" className="flex flex-wrap items-center gap-1 rounded-sm border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-0.5">
          {PERIOD_OPTIONS.map((opt) => (
            <Button
              key={opt.id}
              type="button"
              size="xs"
              variant={period === opt.id ? "default" : "subtle"}
              color="gray"
              onClick={() => setPeriod(opt.id)}
              styles={
                period === opt.id
                  ? {
                      root: {
                        backgroundColor: "var(--surface-card)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--ink-primary)",
                        borderBottom: "2px solid #D4AF37",
                        fontWeight: 600
                      }
                    }
                  : { root: { color: "var(--ink-muted)" } }
              }
            >
              {opt.label}
            </Button>
          ))}
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => load(period)} />}

      <MetricStrip
        columns={3}
        items={[
          {
            label: "Total Gross Credit",
            value: formatCurrency(kpis.totalCredit),
            deltaPct: kpis.creditDeltaPct,
            sublabel: data.periodLabel || "Aggregate fleet gross fare",
            accent: true
          },
          {
            label: "Fleet Commission",
            value: formatCurrency(kpis.fleetCommission),
            deltaPct: kpis.commissionDeltaPct,
            sublabel: "Credit − Cash − Drivers Balance",
            accent: true
          },
          {
            label: "Drivers Total Balance",
            value: formatCurrency(kpis.driversTotalBalance),
            sublabel: "Net fleet driver payouts"
          },
          {
            label: "Cash Collected",
            value: formatCurrency(kpis.cashCollected),
            sublabel: "Cash retained by drivers"
          },
          {
            label: "Trips & Hours",
            value: `${formatNumber(kpis.totalTrips)} trips`,
            deltaPct: kpis.tripsDeltaPct,
            sublabel: `${formatNumber(kpis.totalHours, 1)} driving hours`
          },
          {
            label: "Active Loan Exposure",
            value: formatCurrency(kpis.activeLoansOutstanding),
            sublabel: `${kpis.activeLoansCount} active amortization loans`
          }
        ]}
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Paper
          withBorder
          radius="md"
          p="md"
          className="xl:col-span-2"
          style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-subtle)" }}
        >
          <Stack gap="md">
            <Group justify="space-between" align="center" gap="sm" wrap="wrap">
              <div>
                <Text size="sm" fw={600} c="var(--ink-primary)">
                  Revenue, Cash &amp; Fleet Commission Trend
                </Text>
                <Text size="xs" c="dimmed">
                  {grain === "daily" ? "Last 30 active operating days" : grain === "monthly" ? "Monthly rollup comparison" : "Annual fleet totals"}
                </Text>
              </div>
              <SegmentedControl
                size="xs"
                value={grain}
                onChange={(val) => setGrain(val as SeriesGrain)}
                data={[
                  { value: "daily", label: "Daily" },
                  { value: "monthly", label: "Monthly" },
                  { value: "yearly", label: "Yearly" }
                ]}
              />
            </Group>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                {grain === "daily" ? (
                  <AreaChart data={activeSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="creditGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#D4AF37" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#D4AF37" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                    <XAxis dataKey="label" tick={{ fill: tickColor, fontSize: 11 }} />
                    <YAxis tick={{ fill: tickColor, fontSize: 11 }} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: tooltipBg, borderColor: tooltipBorder, borderRadius: "6px", fontSize: "12px" }}
                      formatter={(val: number, name: string) => [formatCurrency(val), name]}
                    />
                    <Area type="monotone" dataKey="totalCredit" name="Gross Credit" stroke="#D4AF37" strokeWidth={2} fill="url(#creditGrad)" />
                    <Area type="monotone" dataKey="fleetCommission" name="Fleet Commission" stroke="#10B981" strokeWidth={1.75} fillOpacity={0} />
                  </AreaChart>
                ) : (
                  <BarChart data={activeSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                    <XAxis dataKey="label" tick={{ fill: tickColor, fontSize: 11 }} />
                    <YAxis tick={{ fill: tickColor, fontSize: 11 }} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: tooltipBg, borderColor: tooltipBorder, borderRadius: "6px", fontSize: "12px" }}
                      formatter={(val: number, name: string) => [formatCurrency(val), name]}
                    />
                    <Bar dataKey="totalCredit" name="Gross Credit" fill="#D4AF37" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="driversTotalBalance" name="Driver Balances" fill="#64748b" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="fleetCommission" name="Fleet Commission" fill="#10B981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          </Stack>
        </Paper>

        {canOpenPayroll ? (
          <Paper
            component="button"
            type="button"
            withBorder
            radius="md"
            p="md"
            onClick={() => navigate("/payroll")}
            className="portal-card-interactive text-left w-full cursor-pointer transition-colors"
            style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-subtle)" }}
          >
            {snapshotBody}
          </Paper>
        ) : (
          <Paper
            withBorder
            radius="md"
            p="md"
            style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-subtle)" }}
          >
            {snapshotBody}
          </Paper>
        )}
      </div>

      {topDrivers && topDrivers.length > 0 && (
        <Paper
          withBorder
          radius="md"
          style={{
            backgroundColor: "var(--surface-card)",
            borderColor: "var(--border-subtle)",
            overflow: "hidden"
          }}
        >
          <div className="px-4 py-3 sm:px-5 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
            <Group gap="xs">
              <Trophy className="h-4 w-4 text-[#D4AF37]" />
              <div>
                <Text size="sm" fw={600} c="var(--ink-primary)">
                  Top Drivers — {data.periodLabel || "Selected Period"}
                </Text>
                <Text size="xs" c="dimmed">
                  Click any driver to open their 360° performance, promo &amp; loan profile
                </Text>
              </div>
            </Group>
            <StatusBadge tone="slate">{topDrivers.length} drivers</StatusBadge>
          </div>

          <div className="overflow-x-auto">
            <Table
              highlightOnHover
              horizontalSpacing="sm"
              verticalSpacing="xs"
              styles={{
                table: { fontSize: "0.8125rem" },
                th: {
                  fontSize: "0.6875rem",
                  fontWeight: 600,
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
                  color: "var(--ink-muted)",
                  backgroundColor: "var(--surface-inset)",
                  borderBottom: "1px solid var(--border-subtle)"
                },
                td: { borderColor: "var(--border-subtle)" }
              }}
            >
              <Table.Thead>
                <Table.Tr>
                  <Table.Th w={40}>#</Table.Th>
                  <Table.Th>Driver</Table.Th>
                  <Table.Th ta="right">Gross Fare</Table.Th>
                  <Table.Th ta="right">Trips</Table.Th>
                  <Table.Th ta="right">Hours</Table.Th>
                  <Table.Th ta="right">Avg $/Hr</Table.Th>
                  <Table.Th ta="right">Driver Balance</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {topDrivers.map((d, idx) => (
                  <Table.Tr key={d.driverName}>
                    <Table.Td className="font-mono text-xs text-[var(--ink-muted)]">{idx + 1}</Table.Td>
                    <Table.Td>
                      <button
                        type="button"
                        onClick={() => openDriverProfile(d.driverName)}
                        className="font-semibold text-[var(--ink-primary)] hover:text-[#856814] dark:hover:text-[#F0DC82] hover:underline text-left"
                      >
                        {d.driverName}
                      </button>
                    </Table.Td>
                    <Table.Td ta="right" className="font-mono tabular-nums font-semibold">
                      {formatCurrency(d.grossFare)}
                    </Table.Td>
                    <Table.Td ta="right" className="font-mono tabular-nums">
                      {formatNumber(d.trips)}
                    </Table.Td>
                    <Table.Td ta="right" className="font-mono tabular-nums">
                      {formatNumber(d.hours, 1)}
                    </Table.Td>
                    <Table.Td ta="right" className="font-mono tabular-nums text-[var(--ink-muted)]">
                      {formatCurrency(d.avgPerHour)}/h
                    </Table.Td>
                    <Table.Td ta="right" className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatCurrency(d.balance)}
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </div>
        </Paper>
      )}
    </Stack>
  );
}
