import { useCallback, useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { Button, Group, Popover, SegmentedControl, Stack, Table, Text } from "@mantine/core";
import { ArrowRight, Calendar } from "lucide-react";
import { useNavigate } from "react-router-dom";
import type { FleetOverviewResponse, OverviewPeriod, RollupPoint } from "@shared/types/api";
import { callPortalApi, getCachedPortalData } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useDriverDrawer } from "../context/DriverDrawerContext";
import { useTheme } from "../context/ThemeContext";
import { PageHeader } from "../components/layout/PageHeader";
import { MetricStrip } from "../components/ui/MetricStrip";
import { PageSkeleton } from "../components/ui/Skeleton";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { formatCurrency, formatIsoShort, formatNumber, formatWeekDisplayLabel } from "../utils/format";
import { toUserFriendlyError } from "../utils/errorMessages";

type SeriesGrain = "daily" | "monthly" | "yearly";

type PresetPeriod = Exclude<OverviewPeriod, "custom">;

const PERIOD_OPTIONS: Array<{ id: PresetPeriod; label: string }> = [
  { id: "this_month", label: "This Month" },
  { id: "last_month", label: "Last Month" },
  { id: "last_30_days", label: "Last 30 Days" },
  { id: "this_year", label: "This Year" },
  { id: "all_time", label: "All Time" }
];

function formatCompactRangeButtonLabel(range: { startDate: string; endDate: string } | null): string {
  if (!range?.startDate || !range?.endDate) return "Custom";
  if (range.startDate === range.endDate) return formatIsoShort(range.startDate);
  const startLabel = formatIsoShort(range.startDate).replace(/,\s*\d{4}$/, "");
  const endLabel = formatIsoShort(range.endDate).replace(/,\s*\d{4}$/, "");
  return `${startLabel} – ${endLabel}`;
}

export function OverviewPage({ refreshKey }: { refreshKey: number }) {
  const { token, hasRole } = useAuth();
  const { openDriverProfile } = useDriverDrawer();
  const { resolved } = useTheme();
  const navigate = useNavigate();
  const [period, setPeriod] = useState<OverviewPeriod>("this_month");
  const [customRange, setCustomRange] = useState<{ startDate: string; endDate: string } | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draftStart, setDraftStart] = useState("");
  const [draftEnd, setDraftEnd] = useState("");
  const [data, setData] = useState<FleetOverviewResponse | null>(() =>
    getCachedPortalData<FleetOverviewResponse>("overview", { period: "this_month" }, token)
  );
  const [loading, setLoading] = useState(() => !data);
  const [error, setError] = useState<string | null>(null);
  const [grain, setGrain] = useState<SeriesGrain>("monthly");

  const load = useCallback(
    async (p: OverviewPeriod, range?: { startDate: string; endDate: string } | null) => {
      const payload =
        p === "custom" && range?.startDate && range?.endDate
          ? { period: p, startDate: range.startDate, endDate: range.endDate }
          : { period: p };
      const cached = getCachedPortalData<FleetOverviewResponse>("overview", payload, token);
      if (cached) {
        setData(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await callPortalApi<FleetOverviewResponse>("overview", payload, { token });
        if (res.data) setData(res.data);
      } catch (err) {
        setError(toUserFriendlyError(err, "load"));
      } finally {
        setLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    void load(period, customRange);
  }, [load, period, customRange, refreshKey]);

  const handleOpenCustomPicker = () => {
    if (!pickerOpen) {
      if (customRange?.startDate && customRange?.endDate) {
        setDraftStart(customRange.startDate);
        setDraftEnd(customRange.endDate);
      } else {
        const latest = data?.freshness?.latestDailyDate || new Date().toISOString().slice(0, 10);
        setDraftStart(`${latest.slice(0, 7)}-01`);
        setDraftEnd(latest);
      }
    }
    setPickerOpen((o) => !o);
  };

  const handleApplyCustomRange = () => {
    if (!draftStart && !draftEnd) return;
    let start = draftStart || draftEnd;
    let end = draftEnd || draftStart;
    if (start > end) {
      const tmp = start;
      start = end;
      end = tmp;
    }
    const nextRange = { startDate: start, endDate: end };
    setCustomRange(nextRange);
    setPeriod("custom");
    setPickerOpen(false);
    const spanDays = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1;
    if (spanDays <= 92) {
      setGrain("daily");
    }
  };

  if (loading && !data) return <PageSkeleton />;
  if (error && !data) return <ErrorBanner message={error} onRetry={() => load(period, customRange)} />;
  if (!data) return null;

  const { kpis, dailySeries, monthlySeries, yearlySeries, activeWeekSnapshot, freshness, topDrivers } = data;
  const activeSeries: RollupPoint[] =
    grain === "daily"
      ? period === "custom" && customRange
        ? dailySeries.filter((pt) => pt.period >= customRange.startDate && pt.period <= customRange.endDate)
        : dailySeries.slice(-30)
      : grain === "yearly"
        ? yearlySeries
        : monthlySeries;

  const gridStroke = resolved === "dark" ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.06)";
  const tickColor = resolved === "dark" ? "#8A8F98" : "#6B7280";
  const tooltipBg = resolved === "dark" ? "#131417" : "#FFFFFF";
  const tooltipBorder = resolved === "dark" ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.10)";
  const cursorStroke = resolved === "dark" ? "rgba(255,255,255,0.18)" : "rgba(0,0,0,0.18)";

  const canOpenPayroll = hasRole(["owner", "admin", "ops"]);

  const snapshotContent = (
    <div className="h-full flex flex-col justify-between px-5 sm:px-6 py-4 gap-4">
      <div className="space-y-0.5">
        <div className="text-[11px] font-medium text-[var(--ink-muted)]">
          Latest Weekly Payroll
        </div>
        <div className="text-sm font-semibold text-[var(--ink-primary)]">
          {activeWeekSnapshot ? formatWeekDisplayLabel(activeWeekSnapshot) : "No Weekly Sheet Indexed"}
        </div>
      </div>

      {activeWeekSnapshot ? (
        <div className="space-y-2.5 text-xs">
          <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
            <div className="flex justify-between py-1.5">
              <span className="text-[var(--ink-muted)]">Active Drivers</span>
              <span className="num font-medium text-[var(--ink-primary)]">{activeWeekSnapshot.driverCount}</span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="text-[var(--ink-muted)]">Weekly Gross Fare</span>
              <span className="num font-medium text-[var(--ink-primary)]">{formatCurrency(activeWeekSnapshot.totalGrossFare)}</span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="text-[var(--ink-muted)]">Company Fee</span>
              <span className="num font-medium text-[var(--ink-primary)]">{formatCurrency(activeWeekSnapshot.totalCompanyFee)}</span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="text-[var(--ink-muted)]">Loan Repayments</span>
              <span className="num font-medium text-[var(--ink-primary)]">{formatCurrency(activeWeekSnapshot.totalLoanDeductions)}</span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="text-[var(--ink-muted)]">Advances + 3% Fees</span>
              <span className="num font-medium text-[var(--ink-primary)]">{formatCurrency(activeWeekSnapshot.totalAdvances)}</span>
            </div>
          </div>

          <div className="flex items-baseline justify-between pt-0.5">
            <span className="text-xs font-medium text-[var(--ink-muted)]">Total Driver Payout</span>
            <span className="num text-base font-semibold text-[#856814] dark:text-[#E5C558]">
              {formatCurrency(activeWeekSnapshot.totalDriverBalance)}
            </span>
          </div>

          {canOpenPayroll && (
            <div className="flex items-center justify-end gap-1 text-xs font-medium text-[var(--ink-secondary)]">
              <span>View Weekly Payroll</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </div>
          )}
        </div>
      ) : (
        <Text size="xs" c="dimmed">
          Run DriveIndex sync in System Health to load weekly payrolls.
        </Text>
      )}
    </div>
  );

  return (
    <div className="flex flex-col">
      <PageHeader
        title="Fleet Executive Overview"
        subtitle={`${data.periodLabel ? `${data.periodLabel} · ` : ""}${freshness.monthsIndexed} months · Latest ${formatIsoShort(freshness.latestDailyDate)}`}
        actions={
          <div
            role="group"
            aria-label="Overview Time Period"
            className="inline-flex flex-wrap items-center rounded-md border border-[var(--border-subtle)] bg-[var(--surface-card)] p-0.5 gap-0.5"
          >
            {PERIOD_OPTIONS.map((opt) => {
              const active = period === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setPeriod(opt.id);
                    setPickerOpen(false);
                  }}
                  className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                    active
                      ? "bg-[var(--surface-hover)] text-[var(--ink-primary)] border-b border-[#D4AF37]"
                      : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}

            <Popover
              opened={pickerOpen}
              onChange={setPickerOpen}
              position="bottom-end"
              shadow="md"
              withinPortal
            >
              <Popover.Target>
                <button
                  type="button"
                  aria-label="Custom date range"
                  onClick={handleOpenCustomPicker}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                    period === "custom"
                      ? "bg-[var(--surface-hover)] text-[var(--ink-primary)] border-b border-[#D4AF37]"
                      : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  <Calendar className="h-3.5 w-3.5 shrink-0" />
                  <span>{period === "custom" ? formatCompactRangeButtonLabel(customRange) : "Custom"}</span>
                </button>
              </Popover.Target>
              <Popover.Dropdown
                style={{
                  backgroundColor: "var(--surface-card)",
                  borderColor: "var(--border-strong)",
                  width: 268
                }}
              >
                <Stack gap="xs">
                  <Group justify="space-between" align="center">
                    <Text size="xs" fw={600} c="var(--ink-primary)">
                      Select Date or Range
                    </Text>
                    <button
                      type="button"
                      onClick={() => {
                        if (draftStart) setDraftEnd(draftStart);
                      }}
                      className="text-[11px] font-medium text-[#856814] dark:text-[#E5C558] hover:underline"
                    >
                      Same Day
                    </button>
                  </Group>

                  <label className="flex flex-col gap-1 text-[11px] font-medium text-[var(--ink-secondary)]">
                    From
                    <input
                      type="date"
                      aria-label="Start date"
                      value={draftStart}
                      max={freshness.latestDailyDate || undefined}
                      onChange={(e) => {
                        const val = e.currentTarget.value;
                        setDraftStart(val);
                        if (val && draftEnd && val > draftEnd) {
                          setDraftEnd(val);
                        }
                      }}
                      style={{
                        colorScheme: resolved,
                        accentColor: "#D4AF37",
                        backgroundColor: "var(--bg-canvas)",
                        border: "1px solid var(--border-strong)",
                        color: "var(--ink-primary)",
                        borderRadius: 6,
                        padding: "6px 8px",
                        fontSize: "12px"
                      }}
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-[11px] font-medium text-[var(--ink-secondary)]">
                    To
                    <input
                      type="date"
                      aria-label="End date"
                      value={draftEnd}
                      min={draftStart || undefined}
                      max={freshness.latestDailyDate || undefined}
                      onChange={(e) => setDraftEnd(e.currentTarget.value)}
                      style={{
                        colorScheme: resolved,
                        accentColor: "#D4AF37",
                        backgroundColor: "var(--bg-canvas)",
                        border: "1px solid var(--border-strong)",
                        color: "var(--ink-primary)",
                        borderRadius: 6,
                        padding: "6px 8px",
                        fontSize: "12px"
                      }}
                    />
                  </label>

                  <Text size="11px" c="dimmed">
                    Set the same date in both fields for a single day.
                  </Text>

                  <Group justify="flex-end" gap="xs" pt={2}>
                    <Button size="xs" variant="subtle" color="gray" onClick={() => setPickerOpen(false)}>
                      Cancel
                    </Button>
                    <Button
                      size="xs"
                      color="ayoahGold"
                      disabled={!draftStart && !draftEnd}
                      onClick={handleApplyCustomRange}
                    >
                      Apply
                    </Button>
                  </Group>
                </Stack>
              </Popover.Dropdown>
            </Popover>
          </div>
        }
      />

      {error && (
        <div className="px-6 py-3 border-b border-[var(--border-subtle)]">
          <ErrorBanner message={error} onRetry={() => load(period, customRange)} onDismiss={() => setError(null)} />
        </div>
      )}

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
            sublabel: "Credit − Cash − Drivers Balance"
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

      {/* Flush Linear Split Section: Smooth Trend Area + Weekly Payroll Snapshot */}
      <div className="grid grid-cols-1 lg:grid-cols-3 border-b border-[var(--border-subtle)] divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-subtle)]">
        <div className="lg:col-span-2 px-5 sm:px-6 py-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[13px] font-semibold text-[var(--ink-primary)]">
                Revenue, Cash &amp; Fleet Commission Trend
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--ink-muted)] mt-0.5">
                <span>
                  {grain === "daily"
                    ? period === "custom" && data.periodLabel
                      ? data.periodLabel
                      : "Last 30 operating days"
                    : grain === "monthly"
                      ? "Monthly rollup"
                      : "Annual totals"}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#D4AF37]" />
                  Gross
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#8A8F98]" />
                  Drivers
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  Commission
                </span>
              </div>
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
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <AreaChart data={activeSeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="linearGoldFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#D4AF37" stopOpacity={0.18} />
                    <stop offset="100%" stopColor="#D4AF37" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke={gridStroke} vertical={false} />
                <XAxis dataKey="label" tick={{ fill: tickColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fill: tickColor, fontSize: 11 }}
                  tickFormatter={(v) => `$${Math.round(v / 1000)}k`}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ stroke: cursorStroke, strokeWidth: 1, fill: "transparent" }}
                  contentStyle={{
                    backgroundColor: tooltipBg,
                    borderColor: tooltipBorder,
                    borderRadius: "6px",
                    fontSize: "12px",
                    color: resolved === "dark" ? "#F7F8F8" : "#111318"
                  }}
                  itemStyle={{ color: resolved === "dark" ? "#C8CDD5" : "#374151" }}
                  labelStyle={{ color: resolved === "dark" ? "#F7F8F8" : "#111318", fontWeight: 600, marginBottom: 4 }}
                  formatter={(val: number, name: string) => [formatCurrency(val), name]}
                />
                <Area
                  type="monotone"
                  dataKey="totalCredit"
                  name="Gross Credit"
                  stroke="#D4AF37"
                  strokeWidth={2}
                  fill="url(#linearGoldFill)"
                />
                <Area
                  type="monotone"
                  dataKey="driversTotalBalance"
                  name="Driver Balances"
                  stroke={resolved === "dark" ? "#6B7280" : "#9CA3AF"}
                  strokeWidth={1.5}
                  fillOpacity={0}
                />
                <Area
                  type="monotone"
                  dataKey="fleetCommission"
                  name="Fleet Commission"
                  stroke="#10B981"
                  strokeWidth={1.75}
                  fillOpacity={0}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {canOpenPayroll ? (
          <button
            type="button"
            onClick={() => navigate("/payroll")}
            className="text-left w-full hover:bg-[var(--surface-hover)]/40 transition-colors cursor-pointer"
          >
            {snapshotContent}
          </button>
        ) : (
          <div>{snapshotContent}</div>
        )}
      </div>

      {/* Top Drivers Framed Table */}
      {topDrivers && topDrivers.length > 0 && (
        <div className="mx-4 sm:mx-6 my-4 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] overflow-hidden">
          <div className="px-4 sm:px-5 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
            <div>
              <div className="text-[13px] font-semibold text-[var(--ink-primary)]">
                Top Drivers — {data.periodLabel || "Selected Period"}
              </div>
              <div className="text-[11px] text-[var(--ink-muted)]">
                Click any driver to open their 360° performance, promo &amp; loan profile
              </div>
            </div>
            <span className="text-[11px] text-[var(--ink-muted)] num">{topDrivers.length} drivers</span>
          </div>

          <div className="overflow-x-auto">
            <Table
              highlightOnHover
              horizontalSpacing="sm"
              verticalSpacing={8}
              styles={{
                table: { fontSize: "0.8125rem" },
                th: {
                  fontSize: "0.7rem",
                  fontWeight: 600,
                  color: "var(--ink-secondary)",
                  backgroundColor: "var(--surface-table-head)",
                  borderBottom: "1px solid var(--border-strong)",
                  paddingTop: 9,
                  paddingBottom: 9
                },
                td: { borderColor: "var(--border-subtle)", fontVariantNumeric: "tabular-nums" }
              }}
            >
              <Table.Thead>
                <Table.Tr>
                  <Table.Th w={40} className="pl-4 sm:pl-5">#</Table.Th>
                  <Table.Th>Driver</Table.Th>
                  <Table.Th ta="right">Gross Fare</Table.Th>
                  <Table.Th ta="right">Trips</Table.Th>
                  <Table.Th ta="right">Hours</Table.Th>
                  <Table.Th ta="right">Gross $/Hr</Table.Th>
                  <Table.Th ta="right">Bal $/Hr</Table.Th>
                  <Table.Th ta="right" className="pr-4 sm:pr-5">Driver Balance</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {topDrivers.map((d, idx) => (
                  <Table.Tr key={d.driverName} className={idx % 2 === 1 ? "bg-[var(--surface-stripe)]" : ""}>
                    <Table.Td className="num text-xs text-[var(--ink-muted)] pl-4 sm:pl-5">{idx + 1}</Table.Td>
                    <Table.Td>
                      <button
                        type="button"
                        onClick={() => openDriverProfile(d.driverName)}
                        className="font-medium text-[var(--ink-primary)] hover:text-[#D4AF37] hover:underline text-left"
                      >
                        {d.driverName}
                      </button>
                    </Table.Td>
                    <Table.Td ta="right" className="num font-medium">
                      {formatCurrency(d.grossFare)}
                    </Table.Td>
                    <Table.Td ta="right" className="num text-[var(--ink-secondary)]">
                      {formatNumber(d.trips)}
                    </Table.Td>
                    <Table.Td ta="right" className="num text-[var(--ink-secondary)]">
                      {formatNumber(d.hours, 1)}
                    </Table.Td>
                    <Table.Td ta="right" className="num text-[var(--ink-muted)]">
                      {formatCurrency(d.avgPerHour)}/h
                    </Table.Td>
                    <Table.Td ta="right" className="num text-[var(--ink-secondary)]">
                      {formatCurrency(d.balancePerHour ?? (d.hours > 0 ? d.balance / d.hours : 0))}/h
                    </Table.Td>
                    <Table.Td ta="right" className="num font-medium text-emerald-600 dark:text-emerald-400 pr-4 sm:pr-5">
                      {formatCurrency(d.balance)}
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </div>
        </div>
      )}
    </div>
  );
}
