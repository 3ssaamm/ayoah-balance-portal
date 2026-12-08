import React, { useState } from "react";
import { ArrowRight, Lock, Monitor, Moon, ShieldCheck, Sparkles, Sun } from "lucide-react";
import { PORTAL_ENV } from "../config/env";
import { useAuth } from "../context/AuthContext";
import { useTheme, type ThemePreference } from "../context/ThemeContext";
import { AyoahLogo } from "../components/brand/AyoahLogo";
import { StatusBadge } from "../components/ui/StatusBadge";

export function LoginPage() {
  const { login, demoLogin } = useAuth();
  const { preference, setPreference } = useTheme();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await login(email, password);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Sign in failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemo = async () => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await demoLogin();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Demo login failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const themes: { id: ThemePreference; label: string; icon: React.ReactNode }[] = [
    { id: "system", label: "System", icon: <Monitor className="h-3.5 w-3.5" /> },
    { id: "light", label: "Light", icon: <Sun className="h-3.5 w-3.5" /> },
    { id: "dark", label: "Dark", icon: <Moon className="h-3.5 w-3.5" /> }
  ];

  return (
    <div className="min-h-screen flex flex-col justify-between p-4 sm:p-8 portal-ambient-stage">
      <header className="flex items-center justify-between max-w-5xl w-full mx-auto">
        <div className="flex items-center gap-3">
          <AyoahLogo compact />
          <span className="hidden sm:inline text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Balance Portal
          </span>
        </div>

        <div className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] p-0.5">
          {themes.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setPreference(t.id)}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold min-h-[32px] transition-colors ${
                preference === t.id ? "bg-[#D4AF37] text-[#2C333B]" : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              }`}
            >
              {t.icon}
              <span className="hidden sm:inline">{t.label}</span>
            </button>
          ))}
        </div>
      </header>

      <main className="my-auto py-8 flex items-center justify-center">
        <div className="portal-card w-full max-w-md p-6 sm:p-8 shadow-xl space-y-6">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <StatusBadge tone="gold">
                {PORTAL_ENV.environmentMode === "production" ? "INTERNAL OPS PORTAL" : "LIVE SANDBOX · ZERO PII"}
              </StatusBadge>
              <span className="inline-flex items-center gap-1 text-xs text-[var(--ink-muted)]">
                <Lock className="h-3.5 w-3.5 text-[#9A7B1C] dark:text-[#D4AF37]" />
                Read-Only v1
              </span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--ink-primary)] pt-1">
              Sign in to <span className="text-[#856814] dark:text-[#D4AF37]">Operations</span>
            </h1>
            <p className="text-sm text-[var(--ink-muted)]">
              Authorized AYOAH Go Transportation Owner, Admin, and Ops personnel.
            </p>
          </div>

          {errorMsg && (
            <div role="alert" className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="login-email" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                Work Email
              </label>
              <input
                id="login-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ops@ayoahgo.com"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3.5 py-2.5 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[#D4AF37] min-h-[44px]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="login-password" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3.5 py-2.5 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[#D4AF37] min-h-[44px]"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#D4AF37] hover:bg-[#E5C558] text-[#2C333B] font-semibold text-sm py-3 px-5 transition-colors disabled:opacity-60 min-h-[44px]"
            >
              <span>{submitting ? "Signing in..." : "Sign In"}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          {PORTAL_ENV.isDemoAllowed && (
            <div className="border-t border-[var(--border-subtle)] pt-5 space-y-2.5">
              <button
                type="button"
                onClick={handleDemo}
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-full border border-[#D4AF37]/50 bg-[#D4AF37]/12 hover:bg-[#D4AF37]/22 text-[#856814] dark:text-[#F0DC82] font-semibold text-sm py-3 px-5 transition-colors min-h-[44px]"
              >
                <Sparkles className="h-4 w-4" />
                Enter Live Demo (Admin)
              </button>
              <p className="text-[11px] text-center text-[var(--ink-muted)]">
                Synthetic zero-PII dataset modeling AYOAH Go payroll, loans, and daily balances.
              </p>
            </div>
          )}
        </div>
      </main>

      <footer className="text-center text-xs text-[var(--ink-muted)] flex items-center justify-center gap-1.5">
        <ShieldCheck className="h-3.5 w-3.5 text-[#9A7B1C] dark:text-[#D4AF37]" />
        AYOAH Go Transportation · Drive with Purpose. Earn with Prestige.
      </footer>
    </div>
  );
}
