import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { AuthUser, LoginResponse, PortalRole } from "@shared/types/api";
import {
  callPortalApi,
  invalidatePortalCache,
  registerTokenRefresher,
  registerUnauthorizedHandler
} from "../api/client";
import { PORTAL_ENV } from "../config/env";

interface AuthSessionState {
  token: string;
  refreshToken?: string | null;
  expiresAt: string;
  user: AuthUser;
  remember?: boolean;
}

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  isAuthenticated: boolean;
  login: (email: string, password: string, remember?: boolean) => Promise<void>;
  demoLogin: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  completeSession: (res: LoginResponse, remember?: boolean) => void;
  logout: () => void;
  hasRole: (allowed: PortalRole[]) => boolean;
}

const SESSION_KEY = "ayoah_portal_session_v1";
const REFRESH_THRESHOLD_MS = 5 * 60 * 1000;
const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function parseStoredSession(raw: string | null): AuthSessionState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as AuthSessionState;
    if (!parsed?.token || !parsed?.user || !parsed?.expiresAt) return null;
    const isExpired = new Date(parsed.expiresAt).getTime() <= Date.now();
    // If expired AND no refreshToken exists, treat as logged out
    if (isExpired && !parsed.refreshToken) return null;
    return parsed;
  } catch {
    return null;
  }
}

function loadStoredSession(): AuthSessionState | null {
  try {
    const fromLocal = parseStoredSession(localStorage.getItem(SESSION_KEY));
    if (fromLocal) return { ...fromLocal, remember: true };
    const fromSess = parseStoredSession(sessionStorage.getItem(SESSION_KEY));
    if (fromSess) return { ...fromSess, remember: false };
    return null;
  } catch {
    return null;
  }
}

function writeStoredSession(next: AuthSessionState | null): void {
  try {
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
    if (!next) return;
    const store = next.remember === false ? sessionStorage : localStorage;
    store.setItem(SESSION_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage restriction errors in sandboxed/test contexts
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<AuthSessionState | null>(() => loadStoredSession());
  const sessionRef = useRef<AuthSessionState | null>(session);
  sessionRef.current = session;
  const refreshInFlightRef = useRef<Promise<string | null> | null>(null);

  const logout = useCallback(() => {
    setSession(null);
    writeStoredSession(null);
    invalidatePortalCache();
  }, []);

  const persistSession = useCallback((res: LoginResponse, remember?: boolean) => {
    const shouldRemember = remember !== undefined ? remember : sessionRef.current?.remember ?? true;
    const next: AuthSessionState = {
      token: res.token,
      refreshToken: res.refreshToken ?? sessionRef.current?.refreshToken ?? null,
      expiresAt: res.expiresAt,
      user: res.user,
      remember: shouldRemember
    };
    setSession(next);
    writeStoredSession(next);
  }, []);

  const refreshActiveSession = useCallback(async (): Promise<string | null> => {
    if (refreshInFlightRef.current) return refreshInFlightRef.current;
    const cur = sessionRef.current;
    if (!cur?.refreshToken || PORTAL_ENV.dataMode === "mock") return null;

    const p = (async () => {
      try {
        const env = await callPortalApi<LoginResponse>(
          "refreshSession",
          { refreshToken: cur.refreshToken },
          { skipCache: true }
        );
        if (env.data?.token) {
          persistSession(env.data, cur.remember);
          return env.data.token;
        }
      } catch {
        // Refresh failed; caller handles logout if needed
      } finally {
        refreshInFlightRef.current = null;
      }
      return null;
    })();

    refreshInFlightRef.current = p;
    return p;
  }, [persistSession]);

  useEffect(() => {
    registerUnauthorizedHandler(logout);
    registerTokenRefresher(refreshActiveSession);
    return () => {
      registerTokenRefresher(null);
    };
  }, [logout, refreshActiveSession]);

  // Background silent refresh check every 60s + immediate check on mount if near/past expiry
  useEffect(() => {
    if (PORTAL_ENV.dataMode === "mock") return;
    const maybeRefresh = async () => {
      const cur = sessionRef.current;
      if (!cur?.refreshToken) return;
      const msLeft = new Date(cur.expiresAt).getTime() - Date.now();
      if (msLeft <= REFRESH_THRESHOLD_MS) {
        const nextTok = await refreshActiveSession();
        if (!nextTok && msLeft <= 0) {
          logout();
        }
      }
    };
    void maybeRefresh();
    const timer = window.setInterval(() => void maybeRefresh(), 60_000);
    return () => window.clearInterval(timer);
  }, [logout, refreshActiveSession]);

  const login = async (email: string, password: string, remember = true) => {
    invalidatePortalCache();
    const env = await callPortalApi<LoginResponse>("login", { email, password }, { skipCache: true });
    if (env.data) persistSession(env.data, remember);
  };

  const demoLogin = async () => {
    invalidatePortalCache();
    const env = await callPortalApi<LoginResponse>("demoLogin", {}, { skipCache: true });
    if (env.data) persistSession(env.data, false);
  };

  const changePassword = async (currentPassword: string, newPassword: string) => {
    const env = await callPortalApi<LoginResponse>(
      "changePassword",
      { currentPassword, newPassword },
      { token: session?.token ?? null, skipCache: true }
    );
    if (env.data) persistSession(env.data);
  };

  const hasRole = useCallback(
    (allowed: PortalRole[]) => Boolean(session?.user && allowed.includes(session.user.role)),
    [session]
  );

  return (
    <AuthContext.Provider
      value={{
        user: session?.user ?? null,
        token: session?.token ?? null,
        isAuthenticated: Boolean(session?.token),
        login,
        demoLogin,
        changePassword,
        completeSession: persistSession,
        logout,
        hasRole
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
