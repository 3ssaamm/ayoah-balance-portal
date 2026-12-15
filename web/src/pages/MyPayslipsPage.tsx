import { useCallback, useEffect, useMemo, useState } from "react";
import { Award, ChevronLeft, ChevronRight, CreditCard, Printer } from "lucide-react";
import type { DriverMyPayslipsResponse } from "@shared/types/api";
import { callPortalApi, getCachedPortalData } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { DriverPayslipBody } from "../components/payroll/DriverPayslipBody";
import { PageSkeleton } from "../components/ui/Skeleton";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { StatusBadge } from "../components/ui/StatusBadge";
import { extractWeekSortDate, formatCurrency, formatIsoShort, formatPercent, formatWeekDisplayLabel } from "../utils/format";

/**
 * Scoped Read-Only Driver Portal (`/my-payslips`).
 * Postgres RLS limits `driver` accounts strictly to rows matching their own `app_metadata.driver_name`.
 */
export function MyPayslipsPage({ refreshKey }: { refreshKey: number }) {
  const { token, user } = useAuth();
  const [selectedWeek, setSelectedWeek] = useState<string>("");
  const [data, setData] = useState<DriverMyPayslipsResponse | null>(() =>
    getCachedPortalData<DriverMyPayslipsResponse>("myPayslips", {}, token)
  );
  const [loading, setLoading] = useState(() => !data);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (wk?: string) => {
      const payload = wk ? { weekKey: wk } : {};
      const cached = getCachedPortalData<DriverMyPayslipsResponse>("myPayslips", payload, token);
      if (cached) {
        setData(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await callPortalApi<DriverMyPayslipsResponse>("myPayslips", payload, { token });
        if (res.data) {
          setData(res.data);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load your payslips.");
      } finally {
        setLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    void load(selectedWeek || undefined);
  }, [load, selectedWeek, refreshKey]);

  const sortedWeeks = useMemo(() => {
    if (!data?.weeks?.length) return [];
    return [...data.weeks].sort((a, b) => extractWeekSortDate(b).localeCompare(extractWeekSortDate(a)));
  }, [data?.weeks]);

  const activeWeekKey = selectedWeek || data?.selectedPayslip?.week.weekKey || "";
  const activeIdx = sortedWeeks.findIndex((w) => w.weekKey === activeWeekKey);
  const canGoNewer = activeIdx > 0;
  const canGoOlder = activeIdx >= 0 && activeIdx < sortedWeeks.length - 1;

  if (loading && !data) return <PageSkeleton />;
  if (error && !data) return <ErrorBanner message={error} onRetry={() => load(selectedWeek)} />;

  const activeLoans = data?.activeLoans || [];
  const promo = data?.promo || null;

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--ink-primary)]">
            My Weekly Payslips
          </h1>
          <p className="text-xs sm:text-sm text-[var(--ink-muted)] mt-0.5">
            Personal earnings, loan progress &amp; rate status for {data?.driverName || user?.driverName || user?.displayName}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-1">
            <button
              type="button"
              aria-label="Previous Pay Period"
              disabled={!canGoOlder}
              onClick={() => {
                if (canGoOlder) setSelectedWeek(sortedWeeks[activeIdx + 1].weekKey);
              }}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--ink-primary)] disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <select
              aria-label="Select pay period"
              value={activeWeekKey}
              onChange={(e) => setSelectedWeek(e.target.value)}
              className="rounded-lg bg-transparent px-2.5 py-1.5 text-xs font-semibold text-[var(--ink-primary)] min-h-[34px]"
            >
              {sortedWeeks.map((w) => (
                <option key={w.weekKey} value={w.weekKey}>
                  {formatWeekDisplayLabel(w)}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label="Next Pay Period"
              disabled={!canGoNewer}
              onClick={() => {
                if (canGoNewer) setSelectedWeek(sortedWeeks[activeIdx - 1].weekKey);
              }}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--ink-primary)] disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {data?.selectedPayslip && (
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#D4AF37] hover:bg-[#E5C558] px-4 py-2 text-xs font-semibold text-[#2C333B] min-h-[40px]"
            >
              <Printer className="h-4 w-4" />
              Print / Save PDF
            </button>
          )}
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => load(selectedWeek)} />}

      {/* Driver-Scoped Active Loan & 95% Promo Cards */}
      <div className="no-print grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="portal-card p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              <CreditCard className="h-4 w-4 text-[#D4AF37]" />
              My Active Loan
            </div>
            <StatusBadge tone={activeLoans.length > 0 ? "amber" : "emerald"}>
              {activeLoans.length > 0 ? `${activeLoans.length} Active` : "Paid / Clear"}
            </StatusBadge>
          </div>

          {activeLoans.length === 0 ? (
            <p className="text-xs text-[var(--ink-muted)]">
              You currently have no active loan balance or weekly installment deductions.
            </p>
          ) : (
            <div className="space-y-3">
              {activeLoans.map((loan) => (
                <div key={loan.loanId} className="portal-inset rounded-xl p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--ink-primary)]">
                      Loan {formatCurrency(loan.totalLoan)} ({formatIsoShort(loan.loanDate)})
                    </span>
                    <span className="font-mono font-bold text-amber-600 dark:text-amber-300 tabular-nums">
                      {formatCurrency(loan.remainingBalance)} remaining
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[var(--surface-card)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#D4AF37]"
                      style={{ width: `${Math.min(100, loan.repaymentPct)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-[var(--ink-muted)]">
                    <span>Paid: {formatCurrency(loan.paidSoFar)} ({loan.repaymentPct.toFixed(0)}%)</span>
                    <span>Weekly Installment: {formatCurrency(loan.weeklyInstallment)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="portal-card p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              <Award className="h-4 w-4 text-[#D4AF37]" />
              My Payout Rate &amp; 95% Promo Status
            </div>
            {promo && (
              <StatusBadge
                tone={
                  promo.promoStatus === "ACTIVE_PROMO_95"
                    ? "emerald"
                    : promo.promoStatus === "TIERED_80_90"
                    ? "blue"
                    : "slate"
                }
              >
                {promo.isTiered
                  ? "Tiered 80/90%"
                  : promo.promoStatus === "ACTIVE_PROMO_95"
                  ? `95% Promo (${promo.paymentsUsed}/4)`
                  : `Standard ${formatPercent(promo.activeRate, 0)}`}
              </StatusBadge>
            )}
          </div>

          {promo ? (
            <div className="portal-inset rounded-xl p-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--ink-muted)]">Start Date</span>
                <span className="font-semibold text-[var(--ink-primary)]">
                  {promo.startDate ? formatIsoShort(promo.startDate) : "Pending"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--ink-muted)]">4-Week 95% Promo Slots</span>
                <div className="flex items-center gap-1.5">
                  {promo.payments.map((dt, idx) => (
                    <span
                      key={idx}
                      title={dt ? `Week ${idx + 1}: ${dt}` : `Week ${idx + 1}: Available`}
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
          ) : (
            <p className="text-xs text-[var(--ink-muted)]">
              Current payout rate:{" "}
              <strong className="text-[var(--ink-primary)]">
                {data?.selectedPayslip ? formatPercent(data.selectedPayslip.activeRate, 1) : "Standard"}
              </strong>
            </p>
          )}
        </div>
      </div>

      <div className="portal-card overflow-hidden">
        {data?.selectedPayslip ? (
          <DriverPayslipBody payslip={data.selectedPayslip} />
        ) : (
          <div className="p-8 text-center text-sm text-[var(--ink-muted)]">
            No synced weekly statements found yet for your driver profile.
          </div>
        )}
      </div>
    </div>
  );
}
