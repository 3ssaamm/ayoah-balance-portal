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
import { ArrowRight, Banknote, Car, Clock, Coins, CreditCard, TrendingUp, Users } from "lucide-react";
import { useNavigate } from "react-router-dom";
import type { FleetOverviewResponse, RollupPoint } from "@shared/types/api";
import { callPortalApi } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { KpiCard } from "../components/ui/KpiCard";
import { PageSkeleton } from "../components/ui/Skeleton";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { StatusBadge } from "../components/ui/StatusBadge";
import { formatCurrency, formatIsoShort, formatNumber, formatWeekDisplayLabel } from "../utils/format";

type SeriesGrain = "daily" | "monthly" | "yearly";

export function OverviewPage({ refreshKey }: { refreshKey: number }) {
  const { token, hasRole } = useAuth();
  const { resolved } = useTheme();
  const navigate = useNavigate();
  const [data, setData] = useState<FleetOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [grain, setGrain] = useState<SeriesGrain>("monthly");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await callPortalApi<FleetOverviewResponse>("overview", {}, { token });
      if (res.data) setData(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load fleet overview.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  if (loading && !data) return <PageSkeleton />;
  if (error && !data) return <ErrorBanner message={error} onRetry={() => load()} />;
  if (!data) return null;

  const { kpis, dailySeries, monthlySeries, yearlySeries, activeWeekSnapshot, freshness } = data;
  const activeSeries: RollupPoint[] =
    grain === "daily" ? dailySeries.slice(-30) : grain === "yearly" ? yearlySeries : monthlySeries;

  const gridStroke = resolved === "dark" ? "rgba(241,241,241,0.09)" : "rgba(44,51,59,0.09)";
  const tickColor = resolved === "dark" ? "#B8C0CC" : "#556272";
  const tooltipBg = resolved === "dark" ? "#2C333B" : "#FFFFFF";
  const tooltipBorder = "rgba(212,175,55,0.5)";

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--ink-primary)]">
            Fleet Executive Overview
          </h1>
          <p className="text-xs sm:text-sm text-[var(--ink-muted)] mt-0.5">
            Incremental rollup computed directly from {freshness.monthsIndexed} indexed monthly Daily Balance sheets.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone="gold">
            Latest Data: {formatIsoShort(freshness.latestDailyDate)}
          </StatusBadge>
          <StatusBadge tone="slate">
            {freshness.weeksIndexed} Weekly Payrolls Indexed
          </StatusBadge>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => load()} />}

      {/* 6 Executive KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <KpiCard
          label="Total Gross Credit"
          value={formatCurrency(kpis.totalCredit)}
          deltaPct={kpis.creditDeltaPct}
          sublabel="Aggregate fleet gross fare"
          icon={<TrendingUp className="h-4 w-4" />}
          accent
        />
        <KpiCard
          label="Fleet Commission"
          value={formatCurrency(kpis.fleetCommission)}
          deltaPct={kpis.commissionDeltaPct}
          sublabel="Credit − Cash − Drivers Balance"
          icon={<Coins className="h-4 w-4" />}
          accent
        />
        <KpiCard
          label="Drivers Total Balance"
          value={formatCurrency(kpis.driversTotalBalance)}
          sublabel="Net fleet driver payouts"
          icon={<Users className="h-4 w-4" />}
        />
        <KpiCard
          label="Cash Collected"
          value={formatCurrency(kpis.cashCollected)}
          sublabel="Cash retained by drivers"
          icon={<Banknote className="h-4 w-4" />}
        />
        <KpiCard
          label="Trips & Hours"
          value={`${formatNumber(kpis.totalTrips)} trips`}
          deltaPct={kpis.tripsDeltaPct}
          sublabel={`${formatNumber(kpis.totalHours, 1)} driving hours`}
          icon={<Car className="h-4 w-4" />}
        />
        <KpiCard
          label="Active Loan Exposure"
          value={formatCurrency(kpis.activeLoansOutstanding)}
          sublabel={`${kpis.activeLoansCount} active amortization loans`}
          icon={<CreditCard className="h-4 w-4" />}
        />
      </div>

      {/* Charts + Latest Weekly Snapshot */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="portal-card p-5 xl:col-span-2 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[var(--ink-primary)]">
                Revenue, Cash & Fleet Commission Trend
              </h2>
              <p className="text-xs text-[var(--ink-muted)]">
                {grain === "daily" ? "Last 30 active operating days" : grain === "monthly" ? "Monthly rollup comparison" : "Annual fleet totals"}
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-0.5 self-start">
              {(["daily", "monthly", "yearly"] as SeriesGrain[]).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGrain(g)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold capitalize min-h-[34px] transition-colors ${
                    grain === g ? "bg-[#D4AF37] text-[#2C333B]" : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              {grain === "daily" ? (
                <AreaChart data={activeSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="creditGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#D4AF37" stopOpacity={0.38} />
                      <stop offset="95%" stopColor="#D4AF37" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                  <XAxis dataKey="label" tick={{ fill: tickColor, fontSize: 11 }} />
                  <YAxis tick={{ fill: tickColor, fontSize: 11 }} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} />
                  <Tooltip
                    contentStyle={{ backgroundColor: tooltipBg, borderColor: tooltipBorder, borderRadius: "12px", fontSize: "12px" }}
                    formatter={(val: number, name: string) => [formatCurrency(val), name]}
                  />
                  <Area type="monotone" dataKey="totalCredit" name="Gross Credit" stroke="#D4AF37" strokeWidth={2.2} fill="url(#creditGrad)" />
                  <Area type="monotone" dataKey="fleetCommission" name="Fleet Commission" stroke="#10B981" strokeWidth={2} fillOpacity={0} />
                </AreaChart>
              ) : (
                <BarChart data={activeSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                  <XAxis dataKey="label" tick={{ fill: tickColor, fontSize: 11 }} />
                  <YAxis tick={{ fill: tickColor, fontSize: 11 }} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} />
                  <Tooltip
                    contentStyle={{ backgroundColor: tooltipBg, borderColor: tooltipBorder, borderRadius: "12px", fontSize: "12px" }}
                    formatter={(val: number, name: string) => [formatCurrency(val), name]}
                  />
                  <Bar dataKey="totalCredit" name="Gross Credit" fill="#D4AF37" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="driversTotalBalance" name="Driver Balances" fill="#64748b" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="fleetCommission" name="Fleet Commission" fill="#10B981" radius={[6, 6, 0, 0]} />
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>

        {/* Latest Weekly Payroll Snapshot */}
        {(() => {
          const canOpenPayroll = hasRole(["owner", "admin", "ops"]);
          const snapshotBody = (
            <>
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#856814] dark:text-[#D4AF37]">
                    Latest Weekly Payroll
                  </span>
                  <Clock className="h-4 w-4 text-[var(--ink-muted)]" />
                </div>
                <h2 className="text-lg font-bold text-[var(--ink-primary)]">
                  {activeWeekSnapshot ? formatWeekDisplayLabel(activeWeekSnapshot) : "No Weekly Sheet Indexed"}
                </h2>
              </div>

              {activeWeekSnapshot ? (
                <div className="space-y-3 text-sm">
                  <div className="portal-inset rounded-xl p-3.5 space-y-2">
                    <div className="flex justify-between">
                      <span className="text-[var(--ink-muted)]">Active Drivers</span>
                      <span className="font-mono font-semibold tabular-nums">{activeWeekSnapshot.driverCount}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--ink-muted)]">Weekly Gross Fare</span>
                      <span className="font-mono font-semibold tabular-nums">{formatCurrency(activeWeekSnapshot.totalGrossFare)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--ink-muted)]">Company Fee</span>
                      <span className="font-mono font-semibold tabular-nums text-[#856814] dark:text-[#F0DC82]">
                        {formatCurrency(activeWeekSnapshot.totalCompanyFee)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--ink-muted)]">Loan Repayments</span>
                      <span className="font-mono font-semibold tabular-nums">{formatCurrency(activeWeekSnapshot.totalLoanDeductions)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--ink-muted)]">Advances + 3% Fees</span>
                      <span className="font-mono font-semibold tabular-nums">{formatCurrency(activeWeekSnapshot.totalAdvances)}</span>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#D4AF37]/45 bg-[#D4AF37]/12 p-3.5 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[#856814] dark:text-[#F0DC82] whitespace-nowrap">
                      Total Driver Payout
                    </span>
                    <span className="font-mono text-lg font-bold tabular-nums text-[#856814] dark:text-[#F0DC82]">
                      {formatCurrency(activeWeekSnapshot.totalDriverBalance)}
                    </span>
                  </div>

                  {canOpenPayroll && (
                    <div className="flex items-center justify-end gap-1.5 text-xs font-semibold text-[#856814] dark:text-[#F0DC82] pt-0.5">
                      <span>View Weekly Payroll</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-sm text-[var(--ink-muted)]">Run DriveIndex sync in System Health to load weekly payrolls.</p>
              )}
            </>
          );

          return canOpenPayroll ? (
            <button
              type="button"
              onClick={() => navigate("/payroll")}
              className="portal-card portal-card-interactive p-5 flex flex-col justify-between gap-4 text-left w-full cursor-pointer hover:border-[#D4AF37]/65 focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/50 transition-all"
            >
              {snapshotBody}
            </button>
          ) : (
            <div className="portal-card p-5 flex flex-col justify-between gap-4">
              {snapshotBody}
            </div>
          );
        })()}
      </div>
    </div>
  );
}
