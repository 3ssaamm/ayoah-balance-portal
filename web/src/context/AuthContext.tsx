import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { AuthUser, LoginResponse, PortalRole } from "@shared/types/api";
import { callPortalApi, registerUnauthorizedHandler } from "../api/client";

interface AuthSessionState {
  token: string;
  expiresAt: string;
  user: AuthUser;
}

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  demoLogin: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  completeSession: (res: LoginResponse) => void;
  logout: () => void;
  hasRole: (allowed: PortalRole[]) => boolean;
}

const SESSION_KEY = "ayoah_portal_session_v1";
const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function loadStoredSession(): AuthSessionState | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSessionState;
    if (!parsed?.token || !parsed?.user || !parsed?.expiresAt) return null;
    if (new Date(parsed.expiresAt).getTime() <= Date.now()) {
      sessionStorage.removeItem(SESSION_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<AuthSessionState | null>(() => loadStoredSession());

  const logout = useCallback(() => {
    setSession(null);
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler(logout);
  }, [logout]);

  const persistSession = (res: LoginResponse) => {
    const next: AuthSessionState = {
      token: res.token,
      expiresAt: res.expiresAt,
      user: res.user
    };
    setSession(next);
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  };

  const login = async (email: string, password: string) => {
    const env = await callPortalApi<LoginResponse>("login", { email, password });
    if (env.data) persistSession(env.data);
  };

  const demoLogin = async () => {
    const env = await callPortalApi<LoginResponse>("demoLogin", {});
    if (env.data) persistSession(env.data);
  };

  const changePassword = async (currentPassword: string, newPassword: string) => {
    const env = await callPortalApi<LoginResponse>(
      "changePassword",
      { currentPassword, newPassword },
      { token: session?.token ?? null }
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
