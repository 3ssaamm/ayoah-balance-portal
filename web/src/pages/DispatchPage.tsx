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
    <div className="flex flex-col">
      {canViewPayroll && (
        <div className="border-b border-[var(--border-subtle)] px-5 sm:px-6 py-1.5 flex items-center gap-1 bg-[var(--surface-card)]/50">
          <button
            type="button"
            onClick={() => handleSelectTab("payroll")}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded text-xs font-medium transition-colors ${
              activeTab === "payroll"
                ? "bg-[var(--surface-hover)] text-[var(--ink-primary)] border-b border-[#D4AF37]"
                : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
            }`}
          >
            <Coins className="h-3.5 w-3.5" />
            Payroll &amp; Bonus
          </button>
          <button
            type="button"
            onClick={() => handleSelectTab("efficiency")}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded text-xs font-medium transition-colors ${
              activeTab === "efficiency"
                ? "bg-[var(--surface-hover)] text-[var(--ink-primary)] border-b border-[#D4AF37]"
                : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
            }`}
          >
            <Gauge className="h-3.5 w-3.5" />
            Efficiency
          </button>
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
