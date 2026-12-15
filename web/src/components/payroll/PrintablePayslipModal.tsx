import { useEffect, useState } from "react";
import { Check, Link2, MessageCircle, Printer, X } from "lucide-react";
import type { DriverPayslipDetail, PayslipShareLinkResponse } from "@shared/types/api";
import { callPortalApi } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { formatCurrency, formatIsoShort } from "../../utils/format";
import { useBodyScrollLock } from "../../hooks/useBodyScrollLock";
import { DriverPayslipBody } from "./DriverPayslipBody";

export function PrintablePayslipModal({
  payslip,
  loading,
  onClose
}: {
  payslip: DriverPayslipDetail | null;
  loading: boolean;
  onClose: () => void;
}) {
  const { token } = useAuth();
  const [sharing, setSharing] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const isOpen = Boolean(payslip || loading);

  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    setCopiedUrl(null);
    setShareError(null);
    setSharing(false);
  }, [payslip?.week.weekKey, payslip?.driverName]);

  if (!isOpen) return null;

  const generateShareUrl = async (): Promise<string | null> => {
    if (!payslip) return null;
    setSharing(true);
    setShareError(null);
    try {
      const res = await callPortalApi<PayslipShareLinkResponse>(
        "createPayslipShareLink",
        { weekKey: payslip.week.weekKey, driverName: payslip.driverName, expiresInDays: 7 },
        { token }
      );
      if (!res.data?.sharePath) return null;
      const baseOrigin = window.location.origin + window.location.pathname;
      return `${baseOrigin}${res.data.sharePath}`;
    } catch (err) {
      setShareError(err instanceof Error ? err.message : "Failed to generate share link.");
      return null;
    } finally {
      setSharing(false);
    }
  };

  const handleCopyShareLink = async () => {
    const url = await generateShareUrl();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(url);
    } catch {
      setCopiedUrl(url);
    }
  };

  const handleWhatsAppShare = async () => {
    if (!payslip) return;
    const url = await generateShareUrl();
    if (!url) return;
    const msg = [
      `AYOAH Go Transportation — Weekly Driver Statement`,
      `Driver: ${payslip.driverName}`,
      `Period: ${formatIsoShort(payslip.week.payPeriodStart)} - ${formatIsoShort(payslip.week.payPeriodEnd)}`,
      `Net Payout: ${formatCurrency(payslip.summary.driverBalance)}`,
      ``,
      `View itemized statement (valid 7 days):`,
      url
    ].join("\n");
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
  };

  return (
    <div
      id="printable-payslip-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Driver Payslip Preview"
      onClick={onClose}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-3 sm:p-6 overflow-hidden"
    >
      <div
        id="printable-payslip-modal-card"
        onClick={(e) => e.stopPropagation()}
        className="portal-card w-full max-w-3xl max-h-[92vh] overflow-y-auto overscroll-contain shadow-2xl"
      >
        <div className="no-print sticky top-0 z-10 border-b border-[var(--border-subtle)] bg-[var(--surface-card)] px-5 py-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-[var(--ink-primary)]">Driver Payslip Preview</h3>
              <p className="text-xs text-[var(--ink-muted)]">Print PDF or share a signed 7-day driver statement link</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close payslip"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {payslip && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {!payslip.week.isLiveEstimate && (
                <>
                  <button
                    type="button"
                    onClick={handleCopyShareLink}
                    disabled={sharing}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-inset)] hover:border-[#D4AF37]/60 px-3.5 py-2 text-xs font-semibold text-[var(--ink-primary)] min-h-[38px] disabled:opacity-60"
                  >
                    {copiedUrl ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Link2 className="h-3.5 w-3.5 text-[#9A7B1C] dark:text-[#D4AF37]" />}
                    {copiedUrl ? "Link Copied" : "7-Day Share Link"}
                  </button>
                  <button
                    type="button"
                    onClick={handleWhatsAppShare}
                    disabled={sharing}
                    className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 min-h-[38px] disabled:opacity-60"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    WhatsApp
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#D4AF37] hover:bg-[#E5C558] px-4 py-2 text-xs font-semibold text-[#2C333B] min-h-[38px] transition-colors"
              >
                <Printer className="h-4 w-4" />
                Print / PDF
              </button>
            </div>
          )}
        </div>

        {(copiedUrl || shareError) && (
          <div className="no-print px-5 pt-3">
            {shareError ? (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                {shareError}
              </div>
            ) : (
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 break-all">
                7-day read-only link copied: <span className="font-mono">{copiedUrl}</span>
              </div>
            )}
          </div>
        )}

        {loading || !payslip ? (
          <div className="py-12 text-center text-sm text-[var(--ink-muted)]">Loading itemized payslip...</div>
        ) : (
          <DriverPayslipBody payslip={payslip} />
        )}
      </div>
    </div>
  );
}
