import React from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";

interface KpiCardProps {
  label: string;
  value: string;
  sublabel?: string;
  deltaPct?: number | null;
  icon?: React.ReactNode;
  accent?: boolean;
}

export function KpiCard({ label, value, sublabel, deltaPct, icon, accent = false }: KpiCardProps) {
  const hasDelta = deltaPct !== null && deltaPct !== undefined && !isNaN(deltaPct);
  const isPositive = hasDelta && deltaPct >= 0;

  return (
    <div className="portal-card portal-card-interactive p-4 sm:p-5 flex flex-col justify-between gap-3">
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
          {label}
        </span>
        {icon && (
          <span
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
              accent
                ? "bg-[#D4AF37]/15 text-[#856814] dark:text-[#F0DC82] border-[#D4AF37]/40"
                : "portal-inset text-[var(--ink-secondary)]"
            }`}
          >
            {icon}
          </span>
        )}
      </div>

      <div className="flex items-baseline justify-between gap-2 flex-wrap">
        <div
          className={`font-mono text-xl sm:text-2xl font-semibold tracking-tight tabular-nums ${
            accent ? "text-[#856814] dark:text-[#F0DC82]" : "text-[var(--ink-primary)]"
          }`}
        >
          {value}
        </div>
        {hasDelta && (
          <span
            className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ${
              isPositive
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                : "bg-rose-500/15 text-rose-700 dark:text-rose-300"
            }`}
          >
            {isPositive ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
            {Math.abs(deltaPct).toFixed(1)}%
          </span>
        )}
      </div>

      {sublabel && <div className="text-xs text-[var(--ink-muted)]">{sublabel}</div>}
    </div>
  );
}
