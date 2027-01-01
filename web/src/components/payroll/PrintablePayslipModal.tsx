import { useEffect, useState } from "react";
import { Alert, Button, Group, Modal, Stack, Text } from "@mantine/core";
import { Check, Link2, MessageCircle, Printer } from "lucide-react";
import type { DriverPayslipDetail, PayslipShareLinkResponse } from "@shared/types/api";
import { callPortalApi } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { formatCurrency, formatIsoShort } from "../../utils/format";
import { toUserFriendlyError } from "../../utils/errorMessages";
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

  useEffect(() => {
    setCopiedUrl(null);
    setShareError(null);
    setSharing(false);
  }, [payslip?.week.weekKey, payslip?.driverName]);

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
      setShareError(toUserFriendlyError(err, "share"));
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
    <Modal
      opened={isOpen}
      onClose={onClose}
      size="xl"
      centered
      zIndex={300}
      padding={0}
      closeButtonProps={{ "aria-label": "Close payslip" }}
      title={
        <div>
          <Text size="sm" fw={600} c="var(--ink-primary)">
            Driver Payslip Preview
          </Text>
          <Text size="xs" c="dimmed">
            Print PDF or share a signed 7-day driver statement link
          </Text>
        </div>
      }
      styles={{
        content: { backgroundColor: "var(--surface-card)" },
        header: {
          backgroundColor: "var(--surface-card)",
          borderBottom: "1px solid var(--border-subtle)",
          padding: "12px 18px"
        }
      }}
    >
      <div className="no-print border-b border-[var(--border-subtle)] bg-[var(--surface-inset)] px-5 py-2.5">
        <Group gap="xs" wrap="wrap">
          {payslip && (
            <>
              {!payslip.week.isLiveEstimate && (
                <>
                  <Button
                    type="button"
                    size="xs"
                    variant="default"
                    onClick={handleCopyShareLink}
                    disabled={sharing}
                    leftSection={
                      copiedUrl ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Link2 className="h-3.5 w-3.5 text-[#9A7B1C] dark:text-[#D4AF37]" />
                      )
                    }
                  >
                    {copiedUrl ? "Link Copied" : "7-Day Share Link"}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="light"
                    color="teal"
                    onClick={handleWhatsAppShare}
                    disabled={sharing}
                    leftSection={<MessageCircle className="h-3.5 w-3.5" />}
                  >
                    WhatsApp
                  </Button>
                </>
              )}
              <Button
                type="button"
                size="xs"
                color="ayoahGold"
                c="#171C24"
                onClick={() => window.print()}
                leftSection={<Printer className="h-3.5 w-3.5" />}
              >
                Print / PDF
              </Button>
            </>
          )}
        </Group>

        {(copiedUrl || shareError) && (
          <Stack mt="xs" gap="xs">
            {shareError ? (
              <Alert color="red" variant="light" radius="sm" p="xs">
                <Text size="xs">{shareError}</Text>
              </Alert>
            ) : (
              <Alert color="teal" variant="light" radius="sm" p="xs">
                <Text size="xs" className="break-all">
                  7-day read-only link copied: <span className="font-mono">{copiedUrl}</span>
                </Text>
              </Alert>
            )}
          </Stack>
        )}
      </div>

      {loading || !payslip ? (
        <div className="py-12 text-center text-sm text-[var(--ink-muted)]">Loading itemized payslip...</div>
      ) : (
        <DriverPayslipBody payslip={payslip} />
      )}
    </Modal>
  );
}
