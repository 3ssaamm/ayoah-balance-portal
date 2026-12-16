import React, { useEffect, useState } from "react";
import { NavLink as RouterNavLink, useLocation } from "react-router-dom";
import {
  ActionIcon,
  Alert,
  AppShell as MantineAppShell,
  Burger,
  Button,
  Divider,
  Drawer,
  Group,
  Kbd,
  NavLink as MantineNavLink,
  SegmentedControl,
  Stack,
  Text,
  Tooltip
} from "@mantine/core";
import {
  Activity,
  AlertCircle,
  CalendarDays,
  Coins,
  FileSpreadsheet,
  FileText,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Monitor,
  Moon,
  RefreshCw,
  Search,
  Sun
} from "lucide-react";
import type { PortalRole } from "@shared/types/api";
import { PORTAL_ENV } from "../../config/env";
import { useAuth } from "../../context/AuthContext";
import { useTheme, type ThemePreference } from "../../context/ThemeContext";
import { AyoahLogo } from "../brand/AyoahLogo";
import { ChangePasswordModal } from "../auth/ChangePasswordModal";
import { CommandPaletteModal } from "../ui/CommandPaletteModal";
import { DriverProfileDrawer } from "../drivers/DriverProfileDrawer";

interface NavItem {
  to: string;
  label: string;
  shortLabel: string;
  icon: React.ReactNode;
  roles: PortalRole[];
}

const NAV_ITEMS: NavItem[] = [
  { to: "/", label: "Fleet Overview", shortLabel: "Overview", icon: <LayoutDashboard className="h-4 w-4" />, roles: ["owner", "admin", "ops", "dispatcher"] },
  { to: "/daily-balances", label: "Daily Balances", shortLabel: "Daily", icon: <CalendarDays className="h-4 w-4" />, roles: ["owner", "admin", "ops", "dispatcher"] },
  { to: "/payroll", label: "Weekly Payroll", shortLabel: "Payroll", icon: <FileSpreadsheet className="h-4 w-4" />, roles: ["owner", "admin", "ops"] },
  { to: "/dispatch", label: "Dispatch", shortLabel: "Dispatch", icon: <Coins className="h-4 w-4" />, roles: ["owner", "admin", "ops", "dispatcher"] },
  { to: "/my-payslips", label: "My Payslips", shortLabel: "Payslips", icon: <FileText className="h-4 w-4" />, roles: ["driver"] },
  { to: "/system", label: "System Health", shortLabel: "System", icon: <Activity className="h-4 w-4" />, roles: ["owner", "admin"] }
];

function formatRelativeSynced(iso: string | null | undefined, nowMs: number): string {
  if (!iso) return "";
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return "";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 45) return "Synced just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `Synced ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Synced ${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `Synced ${days}d ago`;
}

export function AppShell({
  children,
  onForceRefresh,
  isRefreshing = false,
  lastSyncedAt = null,
  syncError = null,
  onDismissSyncError
}: {
  children: React.ReactNode;
  onForceRefresh?: () => void;
  isRefreshing?: boolean;
  lastSyncedAt?: string | null;
  syncError?: string | null;
  onDismissSyncError?: () => void;
}) {
  const { user, logout, hasRole } = useAuth();
  const { preference, setPreference } = useTheme();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const canSearch = hasRole(["owner", "admin", "ops", "dispatcher"]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!canSearch) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canSearch]);

  const currentSectionLabel =
    NAV_ITEMS.find((item) =>
      item.to === "/" ? location.pathname === "/" : location.pathname.startsWith(item.to)
    )?.label || "Operations";

  const syncedRelativeLabel = formatRelativeSynced(lastSyncedAt, nowMs);
  const syncedTooltip = lastSyncedAt ? `Last synced: ${new Date(lastSyncedAt).toLocaleString()}` : "Sync sheets";
  const visibleNav = NAV_ITEMS.filter((item) => hasRole(item.roles));

  const renderSidebarBody = (onNavigate?: () => void) => (
    <Stack h="100%" justify="space-between" gap="md">
      <Stack gap="lg">
        <div className="px-1 pt-0.5 space-y-1">
          <AyoahLogo compact />
          <Text size="11px" fw={500} c="dimmed" px={2}>
            Balance Portal · Internal Ops
          </Text>
        </div>

        <nav aria-label="Primary Navigation" className="space-y-0.5">
          {visibleNav.map((item) => {
            const active = item.to === "/" ? location.pathname === "/" : location.pathname.startsWith(item.to);
            return (
              <MantineNavLink
                key={item.to}
                component={RouterNavLink}
                to={item.to}
                end={item.to === "/"}
                label={item.label}
                leftSection={item.icon}
                active={active}
                color="ayoahGold"
                variant="light"
                onClick={onNavigate}
                styles={{
                  root: {
                    borderRadius: "var(--mantine-radius-sm)",
                    padding: "7px 10px",
                    fontWeight: active ? 600 : 500,
                    fontSize: "0.8125rem",
                    borderLeft: active ? "2px solid #D4AF37" : "2px solid transparent"
                  }
                }}
              />
            );
          })}
        </nav>
      </Stack>

      <Stack gap="xs">
        <Divider color="var(--border-subtle)" />
        <Group justify="space-between" align="center" gap="xs" wrap="nowrap" px={4}>
          <div className="min-w-0">
            <Text size="xs" fw={600} c="var(--ink-primary)" truncate>
              {user?.displayName}
            </Text>
            <Text size="10px" fw={600} tt="uppercase" c="dimmed" truncate>
              {user?.role}
            </Text>
          </div>
          <Group gap={4} wrap="nowrap">
            {PORTAL_ENV.environmentMode === "production" && (
              <Tooltip label="Change password">
                <ActionIcon
                  type="button"
                  size="sm"
                  variant="default"
                  aria-label="Change password"
                  onClick={() => {
                    setMobileOpen(false);
                    setPasswordModalOpen(true);
                  }}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                </ActionIcon>
              </Tooltip>
            )}
            <Tooltip label="Sign out">
              <ActionIcon
                type="button"
                size="sm"
                variant="default"
                aria-label="Sign out"
                onClick={logout}
              >
                <LogOut className="h-3.5 w-3.5" />
              </ActionIcon>
            </Tooltip>
          </Group>
        </Group>
      </Stack>
    </Stack>
  );

  return (
    <MantineAppShell
      header={{ height: 46 }}
      navbar={{ width: 224, breakpoint: "lg", collapsed: { mobile: true } }}
      padding={0}
      styles={{
        root: { backgroundColor: "var(--bg-chrome)" },
        header: {
          backgroundColor: "var(--bg-chrome)",
          borderColor: "var(--border-subtle)"
        },
        navbar: {
          backgroundColor: "var(--bg-chrome)",
          borderColor: "var(--border-subtle)"
        },
        main: {
          backgroundColor: "var(--bg-chrome)",
          minHeight: "100vh"
        }
      }}
    >
      <MantineAppShell.Header px="md">
        <Group h="100%" justify="space-between" wrap="nowrap" gap="sm">
          <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
            <Burger
              opened={mobileOpen}
              onClick={() => setMobileOpen((v) => !v)}
              hiddenFrom="lg"
              size="sm"
              aria-label="Open navigation menu"
            />
            <Group gap={6} wrap="nowrap" visibleFrom="lg">
              <Text size="xs" c="dimmed" fw={500}>
                AYOAH Go
              </Text>
              <Text size="xs" c="dimmed" opacity={0.5}>
                /
              </Text>
              <Text size="xs" fw={600} c="var(--ink-primary)" truncate>
                {currentSectionLabel}
              </Text>
            </Group>

            {canSearch && (
              <Button
                type="button"
                variant="default"
                size="xs"
                aria-label="Quick search"
                onClick={() => setPaletteOpen(true)}
                leftSection={<Search className="h-3.5 w-3.5 text-[#9A7B1C] dark:text-[#D4AF37]" />}
                rightSection={
                  <span className="hidden md:inline-flex items-center gap-0.5 ml-1">
                    <Kbd size="xs">Ctrl</Kbd>
                    <Kbd size="xs">K</Kbd>
                  </span>
                }
                styles={{
                  root: {
                    backgroundColor: "var(--surface-inset)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--ink-muted)",
                    fontWeight: 500
                  }
                }}
              >
                <span className="hidden sm:inline">Search drivers, weeks...</span>
                <span className="sm:hidden">Search</span>
              </Button>
            )}
          </Group>

          <Group gap="xs" wrap="nowrap">
            {syncedRelativeLabel && (
              <Tooltip label={syncedTooltip}>
                <div className="hidden md:inline-flex items-center gap-1.5 rounded-sm border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 py-1 text-[11px] font-medium text-[var(--ink-muted)] tabular-nums">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  {syncedRelativeLabel}
                </div>
              </Tooltip>
            )}

            {onForceRefresh && (
              <Tooltip label={syncedTooltip}>
                <Button
                  type="button"
                  size="xs"
                  variant="default"
                  onClick={onForceRefresh}
                  disabled={isRefreshing}
                  leftSection={
                    <RefreshCw className={`h-3.5 w-3.5 text-[#9A7B1C] dark:text-[#D4AF37] ${isRefreshing ? "animate-spin" : ""}`} />
                  }
                >
                  <span className={isRefreshing ? "inline" : "hidden sm:inline"}>
                    {isRefreshing ? "Syncing..." : "Refresh"}
                  </span>
                </Button>
              </Tooltip>
            )}

            <SegmentedControl
              size="xs"
              aria-label="Theme preference"
              value={preference}
              onChange={(val) => setPreference(val as ThemePreference)}
              data={[
                {
                  value: "system",
                  label: (
                    <span className="inline-flex items-center gap-1">
                      <Monitor className="h-3.5 w-3.5" />
                      <span className="hidden md:inline">System</span>
                    </span>
                  )
                },
                {
                  value: "light",
                  label: (
                    <span className="inline-flex items-center gap-1">
                      <Sun className="h-3.5 w-3.5" />
                      <span className="hidden md:inline">Light</span>
                    </span>
                  )
                },
                {
                  value: "dark",
                  label: (
                    <span className="inline-flex items-center gap-1">
                      <Moon className="h-3.5 w-3.5" />
                      <span className="hidden md:inline">Dark</span>
                    </span>
                  )
                }
              ]}
            />
          </Group>
        </Group>
      </MantineAppShell.Header>

      <MantineAppShell.Navbar p="sm">
        {renderSidebarBody()}
      </MantineAppShell.Navbar>

      <Drawer
        opened={mobileOpen}
        onClose={() => setMobileOpen(false)}
        position="left"
        size={260}
        hiddenFrom="lg"
        closeButtonProps={{ "aria-label": "Close navigation menu" }}
        styles={{
          content: { backgroundColor: "var(--surface-header)" },
          header: { backgroundColor: "var(--surface-header)" }
        }}
      >
        {renderSidebarBody(() => setMobileOpen(false))}
      </Drawer>

      <MantineAppShell.Main>
        <div
          className="min-h-[calc(100vh-46px)] lg:border-t lg:border-l border-[var(--border-subtle)] lg:rounded-tl-lg"
          style={{ backgroundColor: "var(--bg-canvas)" }}
        >
          <div className="px-4 sm:px-6 pt-5 sm:pt-6 pb-28 lg:pb-8 max-w-[1440px] w-full mx-auto">
            {syncError && (
              <Alert
                color="red"
                variant="light"
                radius="md"
                mb="md"
                withCloseButton={Boolean(onDismissSyncError)}
                onClose={onDismissSyncError}
                closeButtonLabel="Dismiss sync error"
                icon={<AlertCircle className="h-4 w-4" />}
                role="alert"
              >
                <Text size="xs">{syncError}</Text>
              </Alert>
            )}
            {children}
          </div>
        </div>
      </MantineAppShell.Main>

      {/* Mobile Bottom Nav */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[var(--border-subtle)] bg-[var(--surface-header)] px-1 py-1 flex items-center justify-around"
      >
        {visibleNav.slice(0, 5).map((item) => (
          <RouterNavLink
            key={item.to}
            to={item.to}
            end={item.to === "/"}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 rounded-md px-2 py-1.5 text-[11px] font-medium min-h-[44px] min-w-[54px] ${
                isActive ? "text-[#856814] dark:text-[#F0DC82] font-semibold" : "text-[var(--ink-muted)]"
              }`
            }
          >
            {item.icon}
            <span>{item.shortLabel}</span>
          </RouterNavLink>
        ))}
      </nav>

      <ChangePasswordModal open={passwordModalOpen} onClose={() => setPasswordModalOpen(false)} />
      {canSearch && <CommandPaletteModal open={paletteOpen} onClose={() => setPaletteOpen(false)} />}
      {canSearch && <DriverProfileDrawer />}
    </MantineAppShell>
  );
}
