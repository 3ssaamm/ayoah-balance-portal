import React, { useEffect, useRef, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Info } from "lucide-react";

interface KpiCardProps {
  label: string;
  value: string;
  sublabel?: string;
  deltaPct?: number | null;
  icon?: React.ReactNode;
  accent?: boolean;
  info?: string;
}

export function KpiCard({ label, value, sublabel, deltaPct, icon, accent = false, info }: KpiCardProps) {
  const hasDelta = deltaPct !== null && deltaPct !== undefined && !isNaN(deltaPct);
  const isPositive = hasDelta && deltaPct >= 0;
  const [infoOpen, setInfoOpen] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!infoOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) {
        setInfoOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setInfoOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKey);
    };
  }, [infoOpen]);

  return (
    <div ref={cardRef} className="portal-card portal-card-interactive relative p-4 sm:p-5 flex flex-col justify-between gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            {label}
          </span>
          {info && (
            <button
              type="button"
              aria-label={`Explain ${label}`}
              aria-expanded={infoOpen}
              onClick={(e) => {
                e.stopPropagation();
                setInfoOpen((v) => !v);
              }}
              className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                infoOpen
                  ? "border-[#D4AF37] bg-[#D4AF37]/20 text-[#856814] dark:text-[#F0DC82]"
                  : "border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--ink-muted)] hover:border-[#D4AF37]/60 hover:text-[#856814] dark:hover:text-[#F0DC82]"
              }`}
            >
              <Info className="h-3 w-3" />
            </button>
          )}
        </div>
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

      {info && infoOpen && (
        <div
          role="tooltip"
          className="absolute left-3 right-3 top-12 z-30 rounded-xl border border-[#D4AF37]/50 bg-[var(--surface-card)] p-3 text-xs leading-relaxed text-[var(--ink-primary)] shadow-xl"
        >
          {info}
        </div>
      )}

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
