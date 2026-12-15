import type { DriverPayslipDetail, SharedDriverPayslipView } from "@shared/types/api";
import { AyoahLogo } from "../brand/AyoahLogo";
import { StatusBadge } from "../ui/StatusBadge";
import { formatCurrency, formatIsoShort, formatPercent, formatWeekDisplayLabel } from "../../utils/format";

export function DriverPayslipBody({
  payslip
}: {
  payslip: DriverPayslipDetail | SharedDriverPayslipView;
}) {
  return (
    <div id="printable-payslip-area" className="p-5 sm:p-7 space-y-6">
      <div className="flex flex-col sm:flex-row print:flex-row sm:items-start print:items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <AyoahLogo compact />
            <span className="text-xs font-bold uppercase tracking-widest text-[var(--brand-gold-text)]">
              Driver Statement
            </span>
            {payslip.week.isLiveEstimate && <StatusBadge tone="amber">LIVE ESTIMATE</StatusBadge>}
          </div>
          <h2 className="text-2xl font-bold text-[var(--ink-primary)] mt-1">{payslip.driverName}</h2>
          <p className="text-xs text-[var(--ink-muted)] mt-1">
            Pay Period: {formatWeekDisplayLabel(payslip.week)}
          </p>
        </div>
        <div className="sm:text-right print:text-right space-y-1 text-xs">
          <div className="text-[var(--ink-muted)]">
            Active Payout Rate:{" "}
            <span className="font-mono font-semibold text-[var(--ink-primary)]">
              {formatPercent(payslip.activeRate, 2)}
            </span>
            {payslip.isOverride ? " (Override)" : ""}
          </div>
          <div className="text-[var(--ink-muted)]">Promo Status: {payslip.promoPaymentsTaken || "Standard"}</div>
          <div className="text-[var(--ink-muted)]">Settlement Date: {formatIsoShort(payslip.week.saturdayStamp)}</div>
        </div>
      </div>

      <div>
        <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-2">
          Daily Activity Breakdown
        </h4>
        <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-[var(--surface-inset)] text-[var(--ink-muted)] border-b border-[var(--border-subtle)]">
                <th className="px-3 py-2 text-left">Date</th>
                <th className="px-3 py-2 text-right">Trips</th>
                <th className="px-3 py-2 text-right">Gross Fare</th>
                <th className="px-3 py-2 text-right">Tolls</th>
                <th className="px-3 py-2 text-right">Price No Toll</th>
                <th className="px-3 py-2 text-right">Driver Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums font-mono">
              {payslip.dailyItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-4 text-center font-sans text-[var(--ink-muted)]">
                    Summary-only week (daily breakdown rows not found for this pay period).
                  </td>
                </tr>
              ) : (
                payslip.dailyItems.map((item) => (
                  <tr key={item.isoDate}>
                    <td className="px-3 py-2 font-sans text-[var(--ink-primary)]">{formatIsoShort(item.isoDate)}</td>
                    <td className="px-3 py-2 text-right">{item.trips}</td>
                    <td className="px-3 py-2 text-right">{formatCurrency(item.grossFare)}</td>
                    <td className="px-3 py-2 text-right">{formatCurrency(item.tolls)}</td>
                    <td className="px-3 py-2 text-right">{formatCurrency(item.priceNoToll)}</td>
                    <td className="px-3 py-2 text-right font-semibold">{formatCurrency(item.driverTotal)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-4">
        <div className="portal-inset rounded-xl p-4 space-y-2 text-xs">
          <div className="font-semibold uppercase tracking-wider text-[var(--ink-muted)]">Earnings Summary</div>
          <div className="flex justify-between">
            <span>Gross Fare</span>
            <span className="font-mono tabular-nums">{formatCurrency(payslip.summary.grossFare)}</span>
          </div>
          <div className="flex justify-between">
            <span>Less Tolls (100% Pass-Through)</span>
            <span className="font-mono tabular-nums">{formatCurrency(payslip.summary.tolls)}</span>
          </div>
          <div className="flex justify-between">
            <span>Price No Toll</span>
            <span className="font-mono tabular-nums">{formatCurrency(payslip.summary.priceNoToll)}</span>
          </div>
          <div className="flex justify-between">
            <span>Driver Pay ({formatPercent(payslip.activeRate, 2)})</span>
            <span className="font-mono tabular-nums">{formatCurrency(payslip.summary.driverPay)}</span>
          </div>
          <div className="flex justify-between border-t border-[var(--border-subtle)] pt-2 font-semibold">
            <span>Driver Total (Pay + Tolls)</span>
            <span className="font-mono tabular-nums">{formatCurrency(payslip.summary.driverTotal)}</span>
          </div>
        </div>

        <div className="portal-inset rounded-xl p-4 space-y-2 text-xs">
          <div className="font-semibold uppercase tracking-wider text-[var(--ink-muted)]">Adjustments & Deductions</div>
          {payslip.deductions.length === 0 ? (
            <div className="text-[var(--ink-muted)]">No deductions or additions this period.</div>
          ) : (
            payslip.deductions.map((ded, idx) => (
              <div key={idx} className="flex justify-between">
                <span>{ded.label}</span>
                <span
                  className={`font-mono tabular-nums ${
                    ded.amount < 0 ? "text-rose-600 dark:text-rose-400 payslip-amount-neg" : "text-emerald-600 dark:text-emerald-400 payslip-amount-pos"
                  }`}
                >
                  {formatCurrency(ded.amount)}
                </span>
              </div>
            ))
          )}
          <div className="flex justify-between border-t-2 border-[#D4AF37]/50 pt-2.5 text-sm font-bold">
            <span>Final Driver Balance</span>
            <span className="font-mono tabular-nums text-[var(--brand-gold-text)]">
              {formatCurrency(payslip.summary.driverBalance)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
