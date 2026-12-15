import { useCallback, useEffect, useState } from "react";
import { Award, Calendar, Car, CreditCard, FileText, X } from "lucide-react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { DriverPayslipDetail, DriverProfileResponse } from "@shared/types/api";
import { callPortalApi } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { useDriverDrawer } from "../../context/DriverDrawerContext";
import { useTheme } from "../../context/ThemeContext";
import { formatCurrency, formatIsoShort, formatNumber, formatPercent, formatWeekDisplayLabel } from "../../utils/format";
import { useBodyScrollLock } from "../../hooks/useBodyScrollLock";
import { StatusBadge } from "../ui/StatusBadge";
import { ErrorBanner } from "../ui/ErrorBanner";
import { PrintablePayslipModal } from "../payroll/PrintablePayslipModal";

export function DriverProfileDrawer() {
  const { token, hasRole } = useAuth();
  const { activeDriverName, closeDriverProfile } = useDriverDrawer();
  const { resolved } = useTheme();
  const [data, setData] = useState<DriverProfileResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payslip, setPayslip] = useState<DriverPayslipDetail | null>(null);
  const [payslipLoading, setPayslipLoading] = useState(false);

  const canSeeFinance = hasRole(["owner", "admin", "ops"]);
  const payslipModalOpen = Boolean(payslip || payslipLoading);

  useBodyScrollLock(Boolean(activeDriverName));

  const load = useCallback(
    async (name: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await callPortalApi<DriverProfileResponse>("driverProfile", { driverName: name }, { token });
        if (res.data) setData(res.data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load driver profile.");
      } finally {
        setLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    if (!activeDriverName) {
      setData(null);
      setError(null);
      return;
    }
    void load(activeDriverName);
  }, [activeDriverName, load]);

  useEffect(() => {
    if (!activeDriverName) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !payslipModalOpen) closeDriverProfile();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeDriverName, payslipModalOpen, closeDriverProfile]);

  const openSlip = async (weekKey: string) => {
    if (!activeDriverName) return;
    setPayslipLoading(true);
    setPayslip(null);
    try {
      const res = await callPortalApi<DriverPayslipDetail>(
        "driverPayslip",
        { weekKey, driverName: activeDriverName },
        { token }
      );
      if (res.data) setPayslip(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load driver statement.");
    } finally {
      setPayslipLoading(false);
    }
  };

  if (!activeDriverName) return null;

  const tickColor = resolved === "dark" ? "#B8C0CC" : "#556272";
  const tooltipBg = resolved === "dark" ? "#2C333B" : "#FFFFFF";
  const activeLoans = (data?.loans || []).filter((l) => l.status === "active");

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Driver 360 Profile: ${activeDriverName}`}
        className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs overflow-hidden"
        onClick={closeDriverProfile}
      >
        <div
          className={`relative h-full w-full max-w-xl bg-[var(--surface-card)] border-l border-[var(--border-subtle)] shadow-2xl overscroll-contain flex flex-col ${
            payslipModalOpen ? "overflow-y-hidden" : "overflow-y-auto"
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--surface-card)]/95 backdrop-blur-md px-5 py-4">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#856814] dark:text-[#D4AF37]">
                Driver 360° Profile
              </div>
              <h2 className="text-xl font-bold text-[var(--ink-primary)] truncate">{activeDriverName}</h2>
            </div>
            <button
              type="button"
              aria-label="Close driver profile"
              onClick={closeDriverProfile}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="p-5 space-y-5 flex-1">
            {error && <ErrorBanner message={error} onRetry={() => load(activeDriverName)} />}

            {loading && !data ? (
              <div className="space-y-3 py-8 text-center text-sm text-[var(--ink-muted)]">
                Loading {activeDriverName} metrics &amp; history...
              </div>
            ) : (
              data && (
                <>
                  {/* Aggregate KPIs */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="portal-inset rounded-xl p-3">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">Gross Fare</div>
                      <div className="font-mono text-base font-bold text-[#856814] dark:text-[#F0DC82] mt-0.5 tabular-nums">
                        {formatCurrency(data.totals.grossFare)}
                      </div>
                    </div>
                    <div className="portal-inset rounded-xl p-3">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">Net Balance</div>
                      <div className="font-mono text-base font-bold text-[var(--ink-primary)] mt-0.5 tabular-nums">
                        {formatCurrency(data.totals.balance)}
                      </div>
                    </div>
                    <div className="portal-inset rounded-xl p-3">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">Avg $/Hr</div>
                      <div className="font-mono text-base font-bold text-[var(--ink-primary)] mt-0.5 tabular-nums">
                        {formatCurrency(data.totals.avgPerHour)}/h
                      </div>
                    </div>
                    <div className="portal-inset rounded-xl p-3">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">Trips · Hours</div>
                      <div className="font-mono text-sm font-bold text-[var(--ink-primary)] mt-1 tabular-nums">
                        {formatNumber(data.totals.trips)} · {formatNumber(data.totals.hours, 0)}h
                      </div>
                    </div>
                  </div>

                  {/* Rate & Promo Card */}
                  {data.promo && (
                    <div className="portal-inset rounded-xl p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                          <Award className="h-3.5 w-3.5 text-[#D4AF37]" />
                          Payout Rate &amp; Promo Status
                        </div>
                        <StatusBadge
                          tone={
                            data.promo.promoStatus === "ACTIVE_PROMO_95"
                              ? "emerald"
                              : data.promo.promoStatus === "TIERED_80_90"
                              ? "blue"
                              : data.promo.promoStatus === "MISSING_START_DATE"
                              ? "rose"
                              : "slate"
                          }
                        >
                          {data.promo.isTiered
                            ? "Tiered 80/90%"
                            : `${formatPercent(data.promo.activeRate, 0)} Rate`}
                        </StatusBadge>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                        <span className="text-[var(--ink-muted)]">
                          Start Date:{" "}
                          <strong className="text-[var(--ink-primary)]">
                            {data.promo.startDate ? formatIsoShort(data.promo.startDate) : "Missing"}
                          </strong>
                        </span>
                        <div className="flex items-center gap-1.5">
                          {data.promo.payments.map((dt, idx) => (
                            <span
                              key={idx}
                              title={dt ? `Promo Week ${idx + 1}: ${dt}` : `Promo Week ${idx + 1}: Unused`}
                              className={`inline-flex h-6 px-2 items-center justify-center rounded-md text-[11px] font-mono font-semibold border ${
                                dt
                                  ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                                  : "bg-[var(--surface-card)] border-[var(--border-subtle)] text-[var(--ink-muted)]"
                              }`}
                            >
                              P{idx + 1}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Active Loans (Owner/Admin/Ops only) */}
                  {canSeeFinance && (
                    <div className="portal-inset rounded-xl p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                          <CreditCard className="h-3.5 w-3.5 text-[#D4AF37]" />
                          Loan Ledger ({data.loans.length})
                        </div>
                        <StatusBadge tone={activeLoans.length > 0 ? "amber" : "emerald"}>
                          {activeLoans.length > 0 ? `${activeLoans.length} Active` : "No Active Debt"}
                        </StatusBadge>
                      </div>
                      {data.loans.length === 0 ? (
                        <p className="text-xs text-[var(--ink-muted)]">No loans recorded in Master DB for this driver.</p>
                      ) : (
                        <div className="space-y-2.5">
                          {data.loans.map((loan) => (
                            <div
                              key={loan.loanId}
                              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3 space-y-2 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-[var(--ink-primary)]">
                                  Issued {formatIsoShort(loan.loanDate)} · {formatCurrency(loan.totalLoan)}
                                </span>
                                <span className="font-mono font-bold text-amber-600 dark:text-amber-300">
                                  {formatCurrency(loan.remainingBalance)} left
                                </span>
                              </div>
                              <div className="h-1.5 w-full rounded-full bg-[var(--surface-inset)] overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${loan.status === "paid_off" ? "bg-emerald-500" : "bg-[#D4AF37]"}`}
                                  style={{ width: `${Math.min(100, loan.repaymentPct)}%` }}
                                />
                              </div>
                              <div className="flex justify-between text-[11px] text-[var(--ink-muted)]">
                                <span>Weekly inst.: {formatCurrency(loan.weeklyInstallment)}</span>
                                <span>Last paid: {formatIsoShort(loan.lastPaymentDate)}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Monthly Performance Chart */}
                  {data.monthlyHistory.length > 0 && (
                    <div className="portal-inset rounded-xl p-4 space-y-3">
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                        <Car className="h-3.5 w-3.5 text-[#D4AF37]" />
                        Monthly Earnings Trend
                      </div>
                      <div className="h-44 w-full">
                        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                          <BarChart data={data.monthlyHistory} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                            <XAxis dataKey="monthKey" tick={{ fill: tickColor, fontSize: 10 }} />
                            <YAxis tick={{ fill: tickColor, fontSize: 10 }} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: tooltipBg,
                                borderColor: "rgba(212,175,55,0.5)",
                                borderRadius: "10px",
                                fontSize: "11px"
                              }}
                              formatter={(val: number, name: string) => [formatCurrency(val), name]}
                            />
                            <Bar dataKey="grossFare" name="Gross Fare" fill="#D4AF37" radius={[4, 4, 0, 0]} />
                            <Bar dataKey="balance" name="Net Balance" fill="#10B981" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}

                  {/* Recent Weekly Payslips */}
                  {canSeeFinance && data.recentPayslips.length > 0 && (
                    <div className="portal-inset rounded-xl p-4 space-y-2.5">
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                        <Calendar className="h-3.5 w-3.5 text-[#D4AF37]" />
                        Recent Weekly Payslips
                      </div>
                      <div className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)]">
                        {data.recentPayslips.map((slip) => (
                          <div
                            key={slip.week.weekKey}
                            className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-[var(--ink-primary)] truncate">
                                {formatWeekDisplayLabel(slip.week)}
                              </div>
                              <div className="text-[11px] text-[var(--ink-muted)] font-mono tabular-nums">
                                Gross {formatCurrency(slip.grossFare)} · {slip.trips} trips
                              </div>
                            </div>
                            <div className="flex items-center gap-2.5 shrink-0">
                              <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                                {formatCurrency(slip.driverBalance)}
                              </span>
                              <button
                                type="button"
                                onClick={() => openSlip(slip.week.weekKey)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/45 bg-[#D4AF37]/12 hover:bg-[#D4AF37]/25 px-2.5 py-1 text-[11px] font-semibold text-[#856814] dark:text-[#F0DC82]"
                              >
                                <FileText className="h-3 w-3" />
                                View
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )
            )}
          </div>
        </div>
      </div>

      <PrintablePayslipModal
        payslip={payslip}
        loading={payslipLoading}
        onClose={() => {
          setPayslip(null);
          setPayslipLoading(false);
        }}
      />
    </>
  );
}
