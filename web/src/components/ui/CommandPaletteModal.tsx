import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Badge, Modal, Stack, Text, TextInput, UnstyledButton } from "@mantine/core";
import { CalendarDays, FileSpreadsheet, Search, User } from "lucide-react";
import type { SearchIndexResponse } from "@shared/types/api";
import { callPortalApi } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { useDriverDrawer } from "../../context/DriverDrawerContext";
import { formatWeekDisplayLabel } from "../../utils/format";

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

  return (
    <Modal
      opened={open}
      onClose={onClose}
      withCloseButton={false}
      padding={0}
      size="lg"
      zIndex={320}
      aria-label="Quick Search"
      styles={{
        content: {
          backgroundColor: "var(--surface-card)",
          border: "1px solid var(--border-subtle)"
        }
      }}
    >
      <div className="border-b border-[var(--border-subtle)] px-3 py-2">
        <TextInput
          ref={inputRef}
          variant="unstyled"
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          placeholder="Jump to a driver, monthly sheet, or payroll week..."
          leftSection={<Search className="h-4 w-4 text-[#D4AF37]" />}
        />
      </div>

      <div className="max-h-96 overflow-y-auto p-3 space-y-4">
        {matchedDrivers.length > 0 && (
          <Stack gap={4}>
            <Text size="10px" fw={600} tt="uppercase" c="dimmed" px={8} style={{ letterSpacing: "0.06em" }}>
              Drivers (360° Profile)
            </Text>
            {matchedDrivers.map((drv) => (
              <UnstyledButton
                key={drv}
                type="button"
                onClick={() => {
                  onClose();
                  openDriverProfile(drv);
                }}
                className="w-full flex items-center gap-2.5 rounded-sm px-2.5 py-2 text-left text-xs font-semibold text-[var(--ink-primary)] hover:bg-[#D4AF37]/12 transition-colors"
              >
                <User className="h-3.5 w-3.5 text-[#D4AF37]" />
                <span>{drv}</span>
              </UnstyledButton>
            ))}
          </Stack>
        )}

        {matchedWeeks.length > 0 && (
          <Stack gap={4}>
            <Text size="10px" fw={600} tt="uppercase" c="dimmed" px={8} style={{ letterSpacing: "0.06em" }}>
              Weekly Payrolls
            </Text>
            {matchedWeeks.map((w) => (
              <UnstyledButton
                key={w.weekKey}
                type="button"
                onClick={() => {
                  onClose();
                  navigate(`/payroll?week=${encodeURIComponent(w.weekKey)}`);
                }}
                className="w-full flex items-center justify-between gap-2.5 rounded-sm px-2.5 py-2 text-left text-xs font-medium text-[var(--ink-primary)] hover:bg-[#D4AF37]/12 transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <FileSpreadsheet className="h-3.5 w-3.5 text-[#D4AF37]" />
                  <span>{formatWeekDisplayLabel(w)}</span>
                </span>
                {w.isLiveEstimate && (
                  <Badge size="xs" color="ayoahGold" variant="light">
                    Live
                  </Badge>
                )}
              </UnstyledButton>
            ))}
          </Stack>
        )}

        {matchedMonths.length > 0 && (
          <Stack gap={4}>
            <Text size="10px" fw={600} tt="uppercase" c="dimmed" px={8} style={{ letterSpacing: "0.06em" }}>
              Daily Balance Months
            </Text>
            {matchedMonths.map((m) => (
              <UnstyledButton
                key={m.monthKey}
                type="button"
                onClick={() => {
                  onClose();
                  navigate(`/daily-balances?month=${encodeURIComponent(m.monthKey)}`);
                }}
                className="w-full flex items-center gap-2.5 rounded-sm px-2.5 py-2 text-left text-xs font-medium text-[var(--ink-primary)] hover:bg-[#D4AF37]/12 transition-colors"
              >
                <CalendarDays className="h-3.5 w-3.5 text-[#D4AF37]" />
                <span>{m.label}</span>
              </UnstyledButton>
            ))}
          </Stack>
        )}

        {matchedDrivers.length === 0 && matchedMonths.length === 0 && matchedWeeks.length === 0 && (
          <Text size="xs" c="dimmed" ta="center" py="lg">
            No matching drivers, weeks, or months found.
          </Text>
        )}
      </div>
    </Modal>
  );
}
