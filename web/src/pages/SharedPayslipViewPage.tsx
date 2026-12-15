import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Printer, ShieldCheck } from "lucide-react";
import type { SharedDriverPayslipView } from "@shared/types/api";
import { callPortalApi } from "../api/client";
import { DriverPayslipBody } from "../components/payroll/DriverPayslipBody";
import { PageSkeleton } from "../components/ui/Skeleton";
import { formatIsoShort } from "../utils/format";

/**
 * Standalone public read-only payslip page validated strictly by an HMAC share token.
 * Drivers open this directly from WhatsApp/email without signing in or seeing fleet data.
 */
export function SharedPayslipViewPage() {
  const [searchParams] = useSearchParams();
  const shareToken = searchParams.get("token") || "";
  const [payslip, setPayslip] = useState<SharedDriverPayslipView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!shareToken) {
        setError("Missing payslip share token.");
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await callPortalApi<SharedDriverPayslipView>("getSharedPayslip", { token: shareToken });
        if (active && res.data) {
          setPayslip(res.data);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Share link is invalid or expired.");
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    run();
    return () => {
      active = false;
    };
  }, [shareToken]);

  return (
    <div className="min-h-screen portal-ambient-stage py-6 px-3 sm:px-6">
      <div className="max-w-3xl mx-auto space-y-4">
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            Verified Private Statement
            {payslip?.expiresAt ? ` · Expires ${formatIsoShort(payslip.expiresAt.slice(0, 10))}` : ""}
          </div>
          {payslip && (
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#D4AF37] hover:bg-[#E5C558] px-4 py-2 text-xs font-semibold text-[#2C333B] min-h-[38px]"
            >
              <Printer className="h-4 w-4" />
              Print / Save PDF
            </button>
          )}
        </div>

        <div className="portal-card overflow-hidden shadow-2xl">
          {loading ? (
            <div className="p-6">
              <PageSkeleton />
            </div>
          ) : error || !payslip ? (
            <div className="p-8 text-center space-y-2">
              <h1 className="text-lg font-bold text-[var(--ink-primary)]">Statement Unavailable</h1>
              <p className="text-sm text-[var(--ink-muted)]">
                {error || "This signed driver statement link is invalid or has expired. Ask Ops for a fresh link."}
              </p>
            </div>
          ) : (
            <DriverPayslipBody payslip={payslip} />
          )}
        </div>
      </div>
    </div>
  );
}
