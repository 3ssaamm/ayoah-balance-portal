import { useState } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import type { PortalRole } from "@shared/types/api";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";
import { AppShell } from "./components/layout/AppShell";
import { LoginPage } from "./pages/LoginPage";
import { OverviewPage } from "./pages/OverviewPage";
import { DailyBalancesPage } from "./pages/DailyBalancesPage";
import { PayrollPage } from "./pages/PayrollPage";
import { LedgersPage } from "./pages/LedgersPage";
import { SystemHealthPage } from "./pages/SystemHealthPage";

function RoleGate({ allowed, children }: { allowed: PortalRole[]; children: JSX.Element }) {
  const { hasRole } = useAuth();
  if (!hasRole(allowed)) return <Navigate to="/" replace />;
  return children;
}

function AuthenticatedPortal() {
  const { isAuthenticated } = useAuth();
  const [refreshKey, setRefreshKey] = useState(0);

  if (!isAuthenticated) {
    return <LoginPage />;
  }

  return (
    <AppShell onForceRefresh={() => setRefreshKey((k) => k + 1)}>
      <Routes>
        <Route path="/" element={<OverviewPage refreshKey={refreshKey} />} />
        <Route path="/daily-balances" element={<DailyBalancesPage refreshKey={refreshKey} />} />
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
          path="/system"
          element={
            <RoleGate allowed={["owner", "admin"]}>
              <SystemHealthPage onGlobalRefresh={() => setRefreshKey((k) => k + 1)} />
            </RoleGate>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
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
