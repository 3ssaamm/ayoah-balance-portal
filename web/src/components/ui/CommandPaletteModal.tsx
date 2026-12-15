import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarDays, FileSpreadsheet, Search, User, X } from "lucide-react";
import type { SearchIndexResponse } from "@shared/types/api";
import { callPortalApi } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { useDriverDrawer } from "../../context/DriverDrawerContext";
import { formatWeekDisplayLabel } from "../../utils/format";
import { useBodyScrollLock } from "../../hooks/useBodyScrollLock";

export function CommandPaletteModal({
  open,
  onClose
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { token, hasRole } = useAuth();
  const { openDriverProfile } = useDriverDrawer();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [indexData, setIndexData] = useState<SearchIndexResponse | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    setTimeout(() => inputRef.current?.focus(), 20);
    if (!indexData) {
      void callPortalApi<SearchIndexResponse>("searchIndex", {}, { token })
        .then((res) => {
          if (res.data) setIndexData(res.data);
        })
        .catch(() => {
          // Non-blocking quick search fallback
        });
    }
  }, [open, indexData, token]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const q = query.trim().toLowerCase();
  const canSeePayroll = hasRole(["owner", "admin", "ops"]);

  const matchedDrivers = useMemo(() => {
    const list = indexData?.drivers || [];
    return (q ? list.filter((d) => d.toLowerCase().includes(q)) : list).slice(0, 6);
  }, [indexData, q]);

  const matchedMonths = useMemo(() => {
    const list = indexData?.months || [];
    return (q ? list.filter((m) => m.label.toLowerCase().includes(q) || m.monthKey.includes(q)) : list).slice(0, 4);
  }, [indexData, q]);

  const matchedWeeks = useMemo(() => {
    if (!canSeePayroll) return [];
    const list = indexData?.weeks || [];
    return (
      q
        ? list.filter(
            (w) =>
              formatWeekDisplayLabel(w).toLowerCase().includes(q) ||
              w.label.toLowerCase().includes(q) ||
              w.weekKey.toLowerCase().includes(q)
          )
        : list
    ).slice(0, 5);
  }, [indexData, q, canSeePayroll]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick Search"
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 sm:pt-24 px-4 bg-black/60 backdrop-blur-xs overflow-hidden"
      onClick={onClose}
    >
      <div
        className="portal-card w-full max-w-lg shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 py-3">
          <Search className="h-4 w-4 text-[#D4AF37] shrink-0" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a driver, monthly sheet, or payroll week..."
            className="flex-1 bg-transparent text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-3 space-y-4">
          {matchedDrivers.length > 0 && (
            <div className="space-y-1">
              <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                Drivers (360° Profile)
              </div>
              {matchedDrivers.map((drv) => (
                <button
                  key={drv}
                  type="button"
                  onClick={() => {
                    onClose();
                    openDriverProfile(drv);
                  }}
                  className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-[var(--ink-primary)] hover:bg-[#D4AF37]/12 transition-colors"
                >
                  <User className="h-3.5 w-3.5 text-[#D4AF37]" />
                  <span>{drv}</span>
                </button>
              ))}
            </div>
          )}

          {matchedWeeks.length > 0 && (
            <div className="space-y-1">
              <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                Weekly Payrolls
              </div>
              {matchedWeeks.map((w) => (
                <button
                  key={w.weekKey}
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate(`/payroll?week=${encodeURIComponent(w.weekKey)}`);
                  }}
                  className="w-full flex items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[var(--ink-primary)] hover:bg-[#D4AF37]/12 transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    <FileSpreadsheet className="h-3.5 w-3.5 text-[#D4AF37]" />
                    <span>{formatWeekDisplayLabel(w)}</span>
                  </span>
                  {w.isLiveEstimate && (
                    <span className="rounded-full bg-[#D4AF37]/20 px-2 py-0.5 text-[10px] font-semibold text-[#856814] dark:text-[#F0DC82]">
                      Live
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          {matchedMonths.length > 0 && (
            <div className="space-y-1">
              <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                Daily Balance Months
              </div>
              {matchedMonths.map((m) => (
                <button
                  key={m.monthKey}
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate(`/daily-balances?month=${encodeURIComponent(m.monthKey)}`);
                  }}
                  className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[var(--ink-primary)] hover:bg-[#D4AF37]/12 transition-colors"
                >
                  <CalendarDays className="h-3.5 w-3.5 text-[#D4AF37]" />
                  <span>{m.label}</span>
                </button>
              ))}
            </div>
          )}

          {matchedDrivers.length === 0 && matchedMonths.length === 0 && matchedWeeks.length === 0 && (
            <div className="py-6 text-center text-xs text-[var(--ink-muted)]">
              No matching drivers, weeks, or months found.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
