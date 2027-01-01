import { useCallback, useEffect, useState } from "react";
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { MantineProvider } from "@mantine/core";
import type { PortalRole } from "@shared/types/api";
import { callPortalApi, invalidatePortalCache, registerSyncedAtHandler } from "./api/client";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { DriverDrawerProvider } from "./context/DriverDrawerContext";
import { ThemeProvider, useTheme } from "./context/ThemeContext";
import { ayoahMantineTheme } from "./theme/mantineTheme";
import { AppShell } from "./components/layout/AppShell";
import { LoginPage } from "./pages/LoginPage";
import { OverviewPage } from "./pages/OverviewPage";
import { DailyBalancesPage } from "./pages/DailyBalancesPage";
import { PayrollPage } from "./pages/PayrollPage";
import { SystemHealthPage } from "./pages/SystemHealthPage";
import { DispatchPage } from "./pages/DispatchPage";
import { MyPayslipsPage } from "./pages/MyPayslipsPage";
import { SharedPayslipViewPage } from "./pages/SharedPayslipViewPage";
import { AcceptInvitePage } from "./pages/AcceptInvitePage";
import { ErrorBoundary } from "./components/ui/ErrorBoundary";
import { toUserFriendlyError } from "./utils/errorMessages";

function extractSupabaseHashInviteToken(): { token: string; mode: "invite" | "recovery" } | null {
  if (typeof window === "undefined") return null;
  const rawHash = window.location.hash || "";
  if (!rawHash.includes("access_token=")) return null;
  const trimmed = rawHash.replace(/^#/, "");
  const queryPart = trimmed.includes("?") ? trimmed.split("?")[1] : trimmed;
  const params = new URLSearchParams(queryPart);
  const token = params.get("access_token");
  const type = params.get("type");
  if (token && (type === "invite" || type === "recovery" || type === "signup")) {
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#/accept-invite`);
    return { token, mode: type === "recovery" ? "recovery" : "invite" };
  }
  return null;
}

function RoleGate({ allowed, children }: { allowed: PortalRole[]; children: JSX.Element }) {
  const { hasRole, user } = useAuth();
  if (!hasRole(allowed)) {
    return <Navigate to={user?.role === "driver" ? "/my-payslips" : "/"} replace />;
  }
  return children;
}

function AuthenticatedPortal({
  inviteAccessToken,
  inviteMode,
  onClearInviteToken
}: {
  inviteAccessToken: string | null;
  inviteMode: "invite" | "recovery";
  onClearInviteToken: () => void;
}) {
  const { isAuthenticated, token, user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [refreshKey, setRefreshKey] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  useEffect(() => {
    registerSyncedAtHandler((iso) => setLastSyncedAt(iso));
  }, []);

  const handleForceRefresh = useCallback(async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    setSyncError(null);
    try {
      await callPortalApi("syncSupabase", {}, { token });
      invalidatePortalCache();
    } catch (err) {
      setSyncError(toUserFriendlyError(err, "sync"));
    } finally {
      setRefreshKey((k) => k + 1);
      setIsRefreshing(false);
    }
  }, [isRefreshing, token]);

  // Public invite / password recovery setup route bypasses login cleanly
  if (location.pathname.startsWith("/accept-invite")) {
    return (
      <AcceptInvitePage
        supabaseAccessToken={inviteAccessToken}
        mode={inviteMode}
        onConsumed={onClearInviteToken}
      />
    );
  }

  // Public signed share link bypasses login cleanly (single driver + single week only)
  if (location.pathname.startsWith("/payslip-share")) {
    return <SharedPayslipViewPage />;
  }

  if (!isAuthenticated) {
    return <LoginPage />;
  }

  const isDriver = user?.role === "driver";

  return (
    <AppShell
      onForceRefresh={handleForceRefresh}
      isRefreshing={isRefreshing}
      lastSyncedAt={lastSyncedAt}
      syncError={syncError}
      onDismissSyncError={() => setSyncError(null)}
    >
      <ErrorBoundary
        resetKey={`${location.pathname}${location.search}`}
        onGoHome={() => navigate(isDriver ? "/my-payslips" : "/")}
      >
        <Routes>
          <Route
            path="/"
            element={isDriver ? <Navigate to="/my-payslips" replace /> : <OverviewPage refreshKey={refreshKey} />}
          />
          <Route
            path="/daily-balances"
            element={
              <RoleGate allowed={["owner", "admin", "ops", "dispatcher"]}>
                <DailyBalancesPage refreshKey={refreshKey} />
              </RoleGate>
            }
          />
          <Route
            path="/payroll"
            element={
              <RoleGate allowed={["owner", "admin", "ops"]}>
                <PayrollPage refreshKey={refreshKey} />
              </RoleGate>
            }
          />
          <Route
            path="/ledgers"
            element={<Navigate to="/payroll?tab=ledgers" replace />}
          />
          <Route
            path="/dispatch"
            element={
              <RoleGate allowed={["owner", "admin", "ops", "dispatcher"]}>
                <DispatchPage refreshKey={refreshKey} />
              </RoleGate>
            }
          />
          <Route
            path="/dispatch-efficiency"
            element={<Navigate to="/dispatch?tab=efficiency" replace />}
          />
          <Route
            path="/dispatch-payroll"
            element={<Navigate to="/dispatch?tab=payroll" replace />}
          />
          <Route
            path="/my-payslips"
            element={
              <RoleGate allowed={["driver", "owner", "admin", "ops"]}>
                <MyPayslipsPage refreshKey={refreshKey} />
              </RoleGate>
            }
          />
          <Route
            path="/system"
            element={
              <RoleGate allowed={["owner", "admin"]}>
                <SystemHealthPage onGlobalRefresh={() => setRefreshKey((k) => k + 1)} />
              </RoleGate>
            }
          />
          <Route path="*" element={<Navigate to={isDriver ? "/my-payslips" : "/"} replace />} />
        </Routes>
      </ErrorBoundary>
    </AppShell>
  );
}

function MantineBridge({ children }: { children: React.ReactNode }) {
  const { resolved } = useTheme();
  return (
    <MantineProvider theme={ayoahMantineTheme} forceColorScheme={resolved}>
      {children}
    </MantineProvider>
  );
}

export function App() {
  const [inviteInfo, setInviteInfo] = useState<{ token: string; mode: "invite" | "recovery" } | null>(() =>
    extractSupabaseHashInviteToken()
  );

  return (
    <ThemeProvider>
      <MantineBridge>
        <AuthProvider>
          <DriverDrawerProvider>
            <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
              <ErrorBoundary>
                <AuthenticatedPortal
                  inviteAccessToken={inviteInfo?.token ?? null}
                  inviteMode={inviteInfo?.mode ?? "invite"}
                  onClearInviteToken={() => setInviteInfo(null)}
                />
              </ErrorBoundary>
            </HashRouter>
          </DriverDrawerProvider>
        </AuthProvider>
      </MantineBridge>
    </ThemeProvider>
  );
}

export default App;
