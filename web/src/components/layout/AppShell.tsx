import React, { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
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
  Menu,
  Monitor,
  Moon,
  RefreshCw,
  Search,
  Sun,
  X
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

const THEME_OPTIONS: { id: ThemePreference; label: string; icon: React.ReactNode }[] = [
  { id: "system", label: "System", icon: <Monitor className="h-3.5 w-3.5" /> },
  { id: "light", label: "Light", icon: <Sun className="h-3.5 w-3.5" /> },
  { id: "dark", label: "Dark", icon: <Moon className="h-3.5 w-3.5" /> }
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

  const renderSidebarContent = (onNavigate?: () => void) => (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6">
        <div className="px-1 pt-1 space-y-1.5">
          <AyoahLogo compact />
          <div className="px-1 text-[11px] font-medium tracking-wide text-[var(--ink-muted)]">
            Balance Portal · Internal Ops
          </div>
        </div>

        <nav aria-label="Primary Navigation" className="space-y-1">
          {visibleNav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              onClick={onNavigate}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors min-h-[44px] ${
                  isActive
                    ? "bg-[#D4AF37]/15 text-[#856814] dark:text-[#F0DC82] border border-[#D4AF37]/45"
                    : "text-[var(--ink-secondary)] hover:bg-[#D4AF37]/[0.07] hover:text-[var(--ink-primary)] border border-transparent"
                }`
              }
            >
              {item.icon}
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-[var(--ink-primary)]">{user?.displayName}</div>
            <div className="truncate text-[11px] text-[var(--ink-muted)] uppercase">{user?.role}</div>
          </div>
          <div className="flex items-center gap-1.5">
            {PORTAL_ENV.environmentMode === "production" && (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  setPasswordModalOpen(true);
                }}
                title="Change password"
                aria-label="Change password"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--ink-secondary)] hover:border-[#D4AF37]/50 hover:text-[#856814] dark:hover:text-[#F0DC82]"
              >
                <KeyRound className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={logout}
              title="Sign out"
              aria-label="Sign out"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--ink-secondary)] hover:border-rose-500/40 hover:text-rose-500"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex portal-ambient-stage">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-[var(--border-subtle)] bg-[var(--surface-header)]/95 backdrop-blur-md sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-xs" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full bg-[var(--surface-header)] border-r border-[var(--border-subtle)]">
            <button
              type="button"
              aria-label="Close navigation menu"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3 inline-flex h-10 w-10 items-center justify-center rounded-lg text-[var(--ink-secondary)]"
            >
              <X className="h-5 w-5" />
            </button>
            {renderSidebarContent(() => setMobileOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--surface-header)]/92 backdrop-blur-md px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--ink-primary)]"
            >
              <Menu className="h-5 w-5" />
            </button>

            <span className="hidden lg:inline text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)] truncate">
              {currentSectionLabel}
            </span>

            {canSearch && (
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                aria-label="Quick search"
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] hover:border-[#D4AF37]/60 px-2.5 sm:px-3 py-1.5 text-xs text-[var(--ink-muted)] hover:text-[var(--ink-primary)] min-h-[36px] transition-colors"
              >
                <Search className="h-3.5 w-3.5 text-[#9A7B1C] dark:text-[#D4AF37]" />
                <span className="hidden sm:inline">Search drivers, weeks...</span>
                <kbd className="hidden md:inline-flex items-center rounded border border-[var(--border-subtle)] bg-[var(--surface-card)] px-1.5 py-0.5 text-[10px] font-mono text-[var(--ink-muted)]">
                  Ctrl K
                </kbd>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {syncedRelativeLabel && (
              <span
                title={syncedTooltip}
                className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-muted)] tabular-nums"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {syncedRelativeLabel}
              </span>
            )}
            {onForceRefresh && (
              <button
                type="button"
                onClick={onForceRefresh}
                disabled={isRefreshing}
                title={syncedTooltip}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-1.5 text-xs font-semibold text-[var(--ink-primary)] hover:border-[#D4AF37]/60 disabled:opacity-60 min-h-[38px]"
              >
                <RefreshCw className={`h-3.5 w-3.5 text-[#9A7B1C] dark:text-[#D4AF37] ${isRefreshing ? "animate-spin" : ""}`} />
                <span className={isRefreshing ? "inline" : "hidden sm:inline"}>{isRefreshing ? "Syncing..." : "Refresh"}</span>
              </button>
            )}

            {/* 3-State Theme Selector: System / Light / Dark */}
            <div
              role="group"
              aria-label="Theme preference"
              className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-0.5"
            >
              {THEME_OPTIONS.map((opt) => {
                const active = preference === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPreference(opt.id)}
                    title={`Theme: ${opt.label}`}
                    aria-pressed={active}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-semibold transition-colors min-h-[32px] ${
                      active
                        ? "bg-[#D4AF37] text-[#2C333B] shadow-xs"
                        : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    {opt.icon}
                    <span className="hidden md:inline">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 pt-5 sm:pt-6 pb-28 lg:pb-8 max-w-[1440px] w-full mx-auto">
          {syncError && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 flex items-center justify-between gap-3 text-xs font-medium text-rose-700 dark:text-rose-200"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <AlertCircle className="h-4 w-4 text-rose-500 shrink-0" />
                <span className="truncate sm:whitespace-normal">{syncError}</span>
              </div>
              {onDismissSyncError && (
                <button
                  type="button"
                  onClick={onDismissSyncError}
                  aria-label="Dismiss sync error"
                  className="rounded-lg border border-rose-500/30 px-2.5 py-1 text-[11px] font-semibold hover:bg-rose-500/15 shrink-0"
                >
                  Dismiss
                </button>
              )}
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[var(--border-subtle)] bg-[var(--surface-header)]/95 backdrop-blur-md px-1 py-1 flex items-center justify-around"
      >
        {visibleNav.slice(0, 5).map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === "/"}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 rounded-lg px-2 py-1.5 text-[11px] font-medium min-h-[44px] min-w-[54px] ${
                isActive ? "text-[#856814] dark:text-[#F0DC82] font-semibold" : "text-[var(--ink-muted)]"
              }`
            }
          >
            {item.icon}
            <span>{item.shortLabel}</span>
          </NavLink>
        ))}
      </nav>

      <ChangePasswordModal open={passwordModalOpen} onClose={() => setPasswordModalOpen(false)} />
      {canSearch && <CommandPaletteModal open={paletteOpen} onClose={() => setPaletteOpen(false)} />}
      {canSearch && <DriverProfileDrawer />}
    </div>
  );
}
