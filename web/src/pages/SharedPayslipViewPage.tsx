import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button, Group, Paper, Stack, Text } from "@mantine/core";
import { Printer, ShieldCheck } from "lucide-react";
import type { SharedDriverPayslipView } from "@shared/types/api";
import { callPortalApi } from "../api/client";
import { DriverPayslipBody } from "../components/payroll/DriverPayslipBody";
import { PageSkeleton } from "../components/ui/Skeleton";
import { StatusBadge } from "../components/ui/StatusBadge";
import { formatIsoShort } from "../utils/format";
import { toUserFriendlyError } from "../utils/errorMessages";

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
        setError("This link is no longer valid or has expired. Please request a new one.");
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
          setError(toUserFriendlyError(err, "share"));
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
    <div className="min-h-screen bg-[var(--bg-chrome)] py-6 px-3 sm:px-6">
      <Stack maw={768} mx="auto" gap="md">
        <Group justify="space-between" gap="sm" wrap="wrap" className="no-print">
          <StatusBadge tone="emerald">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5" />
              Verified Private Statement
              {payslip?.expiresAt ? ` · Expires ${formatIsoShort(payslip.expiresAt.slice(0, 10))}` : ""}
            </span>
          </StatusBadge>
          {payslip && (
            <Button
              type="button"
              size="xs"
              color="ayoahGold"
              c="#0F1011"
              onClick={() => window.print()}
              leftSection={<Printer className="h-3.5 w-3.5" />}
            >
              Print / Save PDF
            </Button>
          )}
        </Group>

        <Paper
          withBorder
          radius="md"
          style={{
            backgroundColor: "var(--bg-canvas)",
            borderColor: "var(--border-subtle)",
            overflow: "hidden"
          }}
        >
          {loading ? (
            <div className="p-6">
              <PageSkeleton />
            </div>
          ) : error || !payslip ? (
            <Stack align="center" gap="xs" p="xl" ta="center">
              <h1 className="text-lg font-semibold text-[var(--ink-primary)]">Statement Unavailable</h1>
              <Text size="sm" c="dimmed">
                {error || "This signed driver statement link is invalid or has expired. Ask Ops for a fresh link."}
              </Text>
            </Stack>
          ) : (
            <DriverPayslipBody payslip={payslip} />
          )}
        </Paper>
      </Stack>
    </div>
  );
}
