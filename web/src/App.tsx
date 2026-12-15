import { useCallback, useEffect, useState } from "react";
import { HashRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import type { PortalRole } from "@shared/types/api";
import { callPortalApi, registerSyncedAtHandler } from "./api/client";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";
import { AppShell } from "./components/layout/AppShell";
import { LoginPage } from "./pages/LoginPage";
import { OverviewPage } from "./pages/OverviewPage";
import { DailyBalancesPage } from "./pages/DailyBalancesPage";
import { PayrollPage } from "./pages/PayrollPage";
import { LedgersPage } from "./pages/LedgersPage";
import { SystemHealthPage } from "./pages/SystemHealthPage";
import { DispatchEfficiencyPage } from "./pages/DispatchEfficiencyPage";
import { DispatchPayrollPage } from "./pages/DispatchPayrollPage";
import { MyPayslipsPage } from "./pages/MyPayslipsPage";
import { SharedPayslipViewPage } from "./pages/SharedPayslipViewPage";

function RoleGate({ allowed, children }: { allowed: PortalRole[]; children: JSX.Element }) {
  const { hasRole, user } = useAuth();
  if (!hasRole(allowed)) {
    return <Navigate to={user?.role === "driver" ? "/my-payslips" : "/"} replace />;
  }
  return children;
}

function AuthenticatedPortal() {
  const { isAuthenticated, token, user } = useAuth();
  const location = useLocation();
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
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : "Failed to sync Google Sheets.");
    } finally {
      setRefreshKey((k) => k + 1);
      setIsRefreshing(false);
    }
  }, [isRefreshing, token]);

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
          element={
            <RoleGate allowed={["owner", "admin", "ops"]}>
              <LedgersPage refreshKey={refreshKey} />
            </RoleGate>
          }
        />
        <Route
          path="/dispatch-efficiency"
          element={
            <RoleGate allowed={["owner", "admin", "ops", "dispatcher"]}>
              <DispatchEfficiencyPage refreshKey={refreshKey} />
            </RoleGate>
          }
        />
        <Route
          path="/dispatch-payroll"
          element={
            <RoleGate allowed={["owner", "admin"]}>
              <DispatchPayrollPage refreshKey={refreshKey} />
            </RoleGate>
          }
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
    </AppShell>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <AuthenticatedPortal />
        </HashRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
