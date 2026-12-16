import { useSearchParams } from "react-router-dom";
import { Button, Stack } from "@mantine/core";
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
    <Stack gap="md">
      {canViewPayroll && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
          <div className="inline-flex rounded-sm border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-0.5 gap-1">
            <Button
              type="button"
              size="xs"
              variant={activeTab === "payroll" ? "default" : "subtle"}
              color="gray"
              onClick={() => handleSelectTab("payroll")}
              leftSection={<Coins className="h-3.5 w-3.5" />}
              styles={
                activeTab === "payroll"
                  ? {
                      root: {
                        backgroundColor: "var(--surface-card)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--ink-primary)",
                        borderBottom: "2px solid #D4AF37",
                        fontWeight: 600
                      }
                    }
                  : { root: { color: "var(--ink-muted)" } }
              }
            >
              Payroll &amp; Bonus
            </Button>
            <Button
              type="button"
              size="xs"
              variant={activeTab === "efficiency" ? "default" : "subtle"}
              color="gray"
              onClick={() => handleSelectTab("efficiency")}
              leftSection={<Gauge className="h-3.5 w-3.5" />}
              styles={
                activeTab === "efficiency"
                  ? {
                      root: {
                        backgroundColor: "var(--surface-card)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--ink-primary)",
                        borderBottom: "2px solid #D4AF37",
                        fontWeight: 600
                      }
                    }
                  : { root: { color: "var(--ink-muted)" } }
              }
            >
              Efficiency
            </Button>
          </div>
        </div>
      )}

      {activeTab === "payroll" ? (
        <DispatchPayrollPage refreshKey={refreshKey} />
      ) : (
        <DispatchEfficiencyPage refreshKey={refreshKey} />
      )}
    </Stack>
  );
}
