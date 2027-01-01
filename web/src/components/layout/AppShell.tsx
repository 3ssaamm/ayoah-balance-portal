import React, { useEffect, useState } from "react";
import { NavLink as RouterNavLink } from "react-router-dom";
import { ActionIcon, Alert, Burger, Button, Drawer, Group, Kbd, Text, Tooltip } from "@mantine/core";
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
  PanelLeftClose,
  RefreshCw,
  Search,
  Sun
} from "lucide-react";
import type { PortalRole } from "@shared/types/api";
import ayoahMark from "../../assets/brand/ayoah-mark-64.png";
import { PORTAL_ENV } from "../../config/env";
import { useAuth } from "../../context/AuthContext";
import { useTheme, type ThemePreference } from "../../context/ThemeContext";
import { AyoahLogo } from "../brand/AyoahLogo";
import { ChangePasswordModal } from "../auth/ChangePasswordModal";
import { CommandPaletteModal } from "../ui/CommandPaletteModal";
import { DriverProfileDrawer } from "../drivers/DriverProfileDrawer";
import { toUserFriendlyError } from "../../utils/errorMessages";

interface NavItem {
  to: string;
  label: string;
  shortLabel: string;
  icon: React.ReactNode;
  roles: PortalRole[];
}

const SIDEBAR_STORAGE_KEY = "ayoah-sidebar-collapsed";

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
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const canSearch = hasRole(["owner", "admin", "ops", "dispatcher"]);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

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

  const syncedRelativeLabel = formatRelativeSynced(lastSyncedAt, nowMs);
  const syncedTooltip = lastSyncedAt ? `Last synced: ${new Date(lastSyncedAt).toLocaleString()}` : "Sync sheets";
  const visibleNav = NAV_ITEMS.filter((item) => hasRole(item.roles));

  const themeOptions: { id: ThemePreference; label: string; icon: React.ReactNode }[] = [
    { id: "system", label: "System", icon: <Monitor className="h-3.5 w-3.5" /> },
    { id: "light", label: "Light", icon: <Sun className="h-3.5 w-3.5" /> },
    { id: "dark", label: "Dark", icon: <Moon className="h-3.5 w-3.5" /> }
  ];

  const cycleTheme = () => {
    const order: ThemePreference[] = ["system", "light", "dark"];
    const next = order[(order.indexOf(preference) + 1) % order.length];
    setPreference(next);
  };

  const renderSidebar = (opts?: { onNavigate?: () => void; mini?: boolean }) => {
    const isMini = Boolean(opts?.mini);
    const onNavigate = opts?.onNavigate;

    return (
      <div className={`flex h-full flex-col justify-between ${isMini ? "px-1.5 py-3 items-center" : "px-2.5 py-3"} select-none`}>
        <div className={`space-y-3 ${isMini ? "w-full flex flex-col items-center" : ""}`}>
          {/* Top brand + minimize toggle (shows AYOAH "A" mark when minimized; whole bar clickable to expand) */}
          {isMini ? (
            <Tooltip label="Click anywhere on bar to expand" position="right">
              <button
                type="button"
                aria-label="Expand sidebar"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleCollapsed();
                }}
                className="h-9 w-9 rounded-lg bg-[#2C333B] dark:bg-[var(--surface-card)] border border-[var(--border-subtle)] flex items-center justify-center hover:bg-[var(--surface-hover)] hover:border-[var(--border-accent)] transition-colors"
              >
                <img
                  src={ayoahMark}
                  alt="AYOAH"
                  width={24}
                  height={24}
                  decoding="sync"
                  loading="eager"
                  className="h-6 w-6 object-contain shrink-0"
                />
              </button>
            </Tooltip>
          ) : (
            <div className="flex items-center justify-between gap-1.5 px-1.5">
              <AyoahLogo compact />
              {!onNavigate && (
                <Tooltip label="Minimize sidebar">
                  <ActionIcon
                    type="button"
                    size="sm"
                    variant="subtle"
                    color="gray"
                    aria-label="Minimize sidebar"
                    onClick={toggleCollapsed}
                  >
                    <PanelLeftClose className="h-3.5 w-3.5" />
                  </ActionIcon>
                </Tooltip>
              )}
            </div>
          )}

          {/* Command Search Trigger */}
          {canSearch &&
            (isMini ? (
              <Tooltip label="Quick Search (Ctrl+K)" position="right">
                <ActionIcon
                  type="button"
                  size="md"
                  variant="subtle"
                  color="gray"
                  aria-label="Quick search"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPaletteOpen(true);
                  }}
                >
                  <Search className="h-4 w-4" />
                </ActionIcon>
              </Tooltip>
            ) : (
              <button
                type="button"
                aria-label="Quick search"
                onClick={() => {
                  onNavigate?.();
                  setPaletteOpen(true);
                }}
                className="w-full h-7 px-2.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-card)] hover:bg-[var(--surface-hover)] flex items-center justify-between text-xs text-[var(--ink-muted)] transition-colors"
              >
                <span className="inline-flex items-center gap-1.5 truncate">
                  <Search className="h-3 w-3 opacity-75 shrink-0" />
                  <span className="truncate">Jump to...</span>
                </span>
                <Kbd size="xs" className="text-[10px] py-0 px-1">
                  Ctrl K
                </Kbd>
              </button>
            ))}

          {/* Primary Navigation — clean left bar accent, zero notification dots */}
          <nav aria-label="Primary Navigation" className={`space-y-0.5 pt-1 ${isMini ? "w-full flex flex-col items-center" : ""}`}>
            {visibleNav.map((item) => {
              const link = (
                <RouterNavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === "/"}
                  onClick={(e) => {
                    if (isMini) e.stopPropagation();
                    onNavigate?.();
                  }}
                  aria-label={isMini ? item.label : undefined}
                  className={({ isActive }) =>
                    isMini
                      ? `flex items-center justify-center h-8 w-9 rounded-md border-l-2 transition-colors ${
                          isActive
                            ? "bg-[var(--surface-hover)] text-[var(--ink-primary)] border-[#D4AF37]"
                            : "border-transparent text-[var(--ink-muted)] hover:bg-[var(--surface-hover)]/60 hover:text-[var(--ink-primary)]"
                        }`
                      : `group flex items-center gap-2.5 h-[31px] px-2.5 rounded-md border-l-2 text-[13px] transition-colors ${
                          isActive
                            ? "bg-[var(--surface-hover)] text-[var(--ink-primary)] font-medium border-[#D4AF37]"
                            : "border-transparent text-[var(--ink-muted)] hover:bg-[var(--surface-hover)]/60 hover:text-[var(--ink-primary)]"
                        }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span className={isActive ? "text-[var(--ink-primary)] shrink-0" : "opacity-75 group-hover:opacity-100 shrink-0"}>
                        {item.icon}
                      </span>
                      {!isMini && <span className="truncate">{item.label}</span>}
                    </>
                  )}
                </RouterNavLink>
              );

              return isMini ? (
                <Tooltip key={item.to} label={item.label} position="right">
                  {link}
                </Tooltip>
              ) : (
                link
              );
            })}
          </nav>
        </div>

        {/* Bottom Utility Dock */}
        {isMini ? (
          <div className="space-y-1.5 pt-3 border-t border-[var(--border-subtle)] w-full flex flex-col items-center">
            {onForceRefresh && (
              <Tooltip label={`${syncedRelativeLabel || "Sync"} · Refresh`} position="right">
                <ActionIcon
                  type="button"
                  size="md"
                  variant="subtle"
                  color="gray"
                  aria-label="Refresh"
                  onClick={(e) => {
                    e.stopPropagation();
                    onForceRefresh();
                  }}
                  disabled={isRefreshing}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin text-[#D4AF37]" : ""}`} />
                </ActionIcon>
              </Tooltip>
            )}
            <Tooltip label={`Theme: ${preference} (click to switch)`} position="right">
              <ActionIcon
                type="button"
                size="md"
                variant="subtle"
                color="gray"
                aria-label="Switch theme"
                onClick={(e) => {
                  e.stopPropagation();
                  cycleTheme();
                }}
              >
                {preference === "light" ? (
                  <Sun className="h-3.5 w-3.5" />
                ) : preference === "dark" ? (
                  <Moon className="h-3.5 w-3.5" />
                ) : (
                  <Monitor className="h-3.5 w-3.5" />
                )}
              </ActionIcon>
            </Tooltip>
            {PORTAL_ENV.environmentMode === "production" && (
              <Tooltip label="Change password" position="right">
                <ActionIcon
                  type="button"
                  size="md"
                  variant="subtle"
                  color="gray"
                  aria-label="Change password"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPasswordModalOpen(true);
                  }}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                </ActionIcon>
              </Tooltip>
            )}
            <Tooltip label={`Sign out (${user?.displayName || ""})`} position="right">
              <ActionIcon
                type="button"
                size="md"
                variant="subtle"
                color="gray"
                aria-label="Sign out"
                onClick={(e) => {
                  e.stopPropagation();
                  logout();
                }}
              >
                <LogOut className="h-3.5 w-3.5" />
              </ActionIcon>
            </Tooltip>
          </div>
        ) : (
          <div className="space-y-2 pt-3 border-t border-[var(--border-subtle)]">
            <div className="flex items-center justify-between gap-2 px-1.5">
              <Tooltip label={syncedTooltip}>
                <div className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ink-muted)] min-w-0">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                  <span className="truncate">{syncedRelativeLabel || "Live"}</span>
                </div>
              </Tooltip>
              {onForceRefresh && (
                <Tooltip label="Sync Sheets now">
                  <button
                    type="button"
                    onClick={onForceRefresh}
                    disabled={isRefreshing}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50 transition-colors"
                  >
                    <RefreshCw className={`h-3 w-3 ${isRefreshing ? "animate-spin text-[#D4AF37]" : ""}`} />
                    <span>{isRefreshing ? "Syncing" : "Refresh"}</span>
                  </button>
                </Tooltip>
              )}
            </div>

            <div
              role="group"
              aria-label="Theme preference"
              className="grid grid-cols-3 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-card)] p-0.5"
            >
              {themeOptions.map((opt) => {
                const active = preference === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPreference(opt.id)}
                    title={`Theme: ${opt.label}`}
                    aria-pressed={active}
                    className={`inline-flex items-center justify-center gap-1 rounded py-1 text-[11px] font-medium transition-colors ${
                      active
                        ? "bg-[var(--surface-hover)] text-[var(--ink-primary)]"
                        : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    {opt.icon}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-2 px-1.5 pt-1">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--ink-primary)] truncate">{user?.displayName}</div>
                <div className="text-[10px] uppercase tracking-wider text-[var(--ink-muted)] truncate">{user?.role}</div>
              </div>
              <Group gap={4} wrap="nowrap">
                {PORTAL_ENV.environmentMode === "production" && (
                  <Tooltip label="Change password">
                    <ActionIcon
                      type="button"
                      size="sm"
                      variant="subtle"
                      color="gray"
                      aria-label="Change password"
                      onClick={() => {
                        onNavigate?.();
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
                    variant="subtle"
                    color="gray"
                    aria-label="Sign out"
                    onClick={logout}
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </ActionIcon>
                </Tooltip>
              </Group>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[var(--bg-chrome)] text-[var(--ink-primary)]">
      {/* Desktop Full-Height Collapsible Sidebar Rail */}
      <aside
        onClick={() => {
          if (collapsed) toggleCollapsed();
        }}
        title={collapsed ? "Click to expand sidebar" : undefined}
        className={`hidden lg:block shrink-0 h-screen sticky top-0 transition-[width] duration-150 ${
          collapsed ? "w-[60px] cursor-pointer" : "w-[220px]"
        }`}
      >
        {renderSidebar({ mini: collapsed })}
      </aside>

      {/* Mobile Compact Header */}
      <header className="lg:hidden sticky top-0 z-30 h-12 px-3 border-b border-[var(--border-subtle)] bg-[var(--bg-chrome)] flex items-center justify-between gap-2">
        <Group gap="xs" wrap="nowrap">
          <Burger
            opened={mobileOpen}
            onClick={() => setMobileOpen((v) => !v)}
            size="sm"
            aria-label="Open navigation menu"
          />
          <AyoahLogo compact />
        </Group>
        <Group gap={6} wrap="nowrap">
          {canSearch && (
            <ActionIcon
              type="button"
              size="sm"
              variant="subtle"
              color="gray"
              aria-label="Search portal"
              onClick={() => setPaletteOpen(true)}
            >
              <Search className="h-4 w-4" />
            </ActionIcon>
          )}
          {onForceRefresh && (
            <ActionIcon
              type="button"
              size="sm"
              variant="subtle"
              color="gray"
              aria-label="Refresh data"
              onClick={onForceRefresh}
              disabled={isRefreshing}
            >
              <RefreshCw className={`h-4 w-4 ${isRefreshing ? "animate-spin text-[#D4AF37]" : ""}`} />
            </ActionIcon>
          )}
        </Group>
      </header>

      <Drawer
        opened={mobileOpen}
        onClose={() => setMobileOpen(false)}
        position="left"
        size={250}
        hiddenFrom="lg"
        padding={0}
        closeButtonProps={{ "aria-label": "Close navigation menu" }}
        styles={{
          content: { backgroundColor: "var(--bg-chrome)" },
          header: { backgroundColor: "var(--bg-chrome)" }
        }}
      >
        <div className="h-[calc(100vh-52px)]">{renderSidebar({ onNavigate: () => setMobileOpen(false) })}</div>
      </Drawer>

      {/* Inset Workspace Canvas */}
      <main className="flex-1 min-w-0 lg:p-2 lg:pl-0 flex flex-col">
        <div className="flex-1 flex flex-col bg-[var(--bg-canvas)] lg:rounded-lg lg:border border-[var(--border-subtle)] pb-20 lg:pb-6 overflow-x-clip">
          {syncError && (
            <div className="px-5 pt-4">
              <Alert
                color="red"
                variant="light"
                radius="sm"
                title="Refresh could not finish"
                withCloseButton={Boolean(onDismissSyncError)}
                onClose={onDismissSyncError}
                closeButtonLabel="Dismiss sync error"
                icon={<AlertCircle className="h-4 w-4" />}
                role="alert"
              >
                <Group justify="space-between" align="center" gap="sm" wrap="wrap">
                  <Text size="xs">{toUserFriendlyError(syncError, "sync")}</Text>
                  {onForceRefresh && (
                    <Button
                      type="button"
                      size="xs"
                      variant="light"
                      color="red"
                      onClick={onForceRefresh}
                      disabled={isRefreshing}
                      leftSection={<RefreshCw className={`h-3 w-3 ${isRefreshing ? "animate-spin" : ""}`} />}
                    >
                      {isRefreshing ? "Retrying..." : "Retry"}
                    </Button>
                  )}
                </Group>
              </Alert>
            </div>
          )}
          {children}
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[var(--border-subtle)] bg-[var(--bg-chrome)] px-1 py-1 flex items-center justify-around"
      >
        {visibleNav.slice(0, 5).map((item) => (
          <RouterNavLink
            key={item.to}
            to={item.to}
            end={item.to === "/"}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 rounded-md px-2 py-1.5 text-[11px] font-medium min-h-[42px] min-w-[54px] ${
                isActive ? "text-[var(--ink-primary)] font-semibold" : "text-[var(--ink-muted)]"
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
    </div>
  );
}
