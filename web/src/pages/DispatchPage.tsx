import { useSearchParams } from "react-router-dom";
import { Coins, Gauge } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { DispatchPayrollPage } from "./DispatchPayrollPage";
import { DispatchEfficiencyPage } from "./DispatchEfficiencyPage";

type DispatchSubTab = "payroll" | "efficiency";

export function DispatchPage({ refreshKey }: { refreshKey: number }) {
  const { hasRole } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const canViewPayroll = hasRole(["owner", "admin"]);

  const rawTab = searchParams.get("tab");
  const activeTab: DispatchSubTab = !canViewPayroll
    ? "efficiency"
    : rawTab === "efficiency"
    ? "efficiency"
    : "payroll";

  const handleSelectTab = (next: DispatchSubTab) => {
    setSearchParams({ tab: next }, { replace: true });
  };

  return (
    <div className="space-y-5">
      {canViewPayroll && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
          <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-1">
            <button
              type="button"
              onClick={() => handleSelectTab("payroll")}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold min-h-[38px] transition-colors ${
                activeTab === "payroll"
                  ? "bg-[#D4AF37] text-[#2C333B] shadow-xs"
                  : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              }`}
            >
              <Coins className="h-3.5 w-3.5" />
              Payroll &amp; Bonus
            </button>
            <button
              type="button"
              onClick={() => handleSelectTab("efficiency")}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold min-h-[38px] transition-colors ${
                activeTab === "efficiency"
                  ? "bg-[#D4AF37] text-[#2C333B] shadow-xs"
                  : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              }`}
            >
              <Gauge className="h-3.5 w-3.5" />
              Efficiency
            </button>
          </div>
        </div>
      )}

      {activeTab === "payroll" ? (
        <DispatchPayrollPage refreshKey={refreshKey} />
      ) : (
        <DispatchEfficiencyPage refreshKey={refreshKey} />
      )}
    </div>
  );
}
