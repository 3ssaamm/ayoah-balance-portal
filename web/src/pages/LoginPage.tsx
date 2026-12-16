import React, { useState } from "react";
import { Alert, Anchor, Button, Checkbox, PasswordInput, Stack, Text, TextInput } from "@mantine/core";
import { ArrowRight, CheckCircle2, Mail, Monitor, Moon, ShieldCheck, Sparkles, Sun } from "lucide-react";
import { PORTAL_ENV } from "../config/env";
import { callPortalApi } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useTheme, type ThemePreference } from "../context/ThemeContext";
import { AyoahLogo } from "../components/brand/AyoahLogo";
import { StatusBadge } from "../components/ui/StatusBadge";

export function LoginPage() {
  const { login, demoLogin } = useAuth();
  const { preference, setPreference } = useTheme();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [forgotMode, setForgotMode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resetSentMsg, setResetSentMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setResetSentMsg(null);
    setSubmitting(true);
    try {
      if (forgotMode) {
        const redirectTo =
          typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : "";
        const res = await callPortalApi<{ message?: string }>("requestPasswordReset", {
          email: email.trim().toLowerCase(),
          redirectTo
        });
        setResetSentMsg(
          res.data?.message || "If an account exists for that email, a password reset link has been sent."
        );
      } else {
        await login(email, password, rememberMe);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : forgotMode ? "Failed to send reset link." : "Sign in failed.");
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
    <div className="min-h-screen flex flex-col justify-between p-4 sm:p-6 bg-[var(--bg-chrome)] text-[var(--ink-primary)]">
      <header className="flex items-center justify-between max-w-5xl w-full mx-auto">
        <div className="flex items-center gap-2.5">
          <AyoahLogo compact />
          <span className="hidden sm:inline text-xs font-medium text-[var(--ink-muted)]">
            Balance Portal
          </span>
        </div>

        <div
          role="group"
          aria-label="Theme preference"
          className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--surface-card)] p-0.5"
        >
          {themes.map((t) => {
            const active = preference === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setPreference(t.id)}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                  active ? "bg-[var(--surface-hover)] text-[var(--ink-primary)]" : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                }`}
              >
                {t.icon}
                <span className="hidden sm:inline">{t.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      <main className="my-auto py-8 flex items-center justify-center">
        <div className="w-full max-w-[360px] space-y-6">
          <div className="space-y-2 text-center flex flex-col items-center">
            <StatusBadge tone="gold">
              {PORTAL_ENV.environmentMode === "production" ? "Fleet Operations Portal" : "Live Sandbox · Zero PII"}
            </StatusBadge>
            <h1 className="text-[22px] font-semibold tracking-tight text-[var(--ink-primary)] pt-1">
              {forgotMode ? "Reset your Password" : "Sign in to Operations"}
            </h1>
            <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
              {forgotMode
                ? "Enter your work email and we will send a password reset link."
                : "Authorized AYOAH Go Transportation operations staff and drivers."}
            </p>
          </div>

          {errorMsg && (
            <Alert color="red" variant="light" radius="sm" role="alert">
              <Text size="xs">{errorMsg}</Text>
            </Alert>
          )}

          {resetSentMsg && (
            <Alert color="teal" variant="light" radius="sm" icon={<CheckCircle2 className="h-4 w-4" />} role="status">
              <Text size="xs">{resetSentMsg}</Text>
            </Alert>
          )}

          <form onSubmit={handleSubmit}>
            <Stack gap="sm">
              <TextInput
                id="login-email"
                label="Work Email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.currentTarget.value)}
                placeholder="ops@ayoahgo.com"
                size="sm"
                styles={{
                  input: { backgroundColor: "var(--surface-card)", borderColor: "var(--border-subtle)" }
                }}
              />

              {!forgotMode && (
                <>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="login-password"
                        className="text-xs font-medium text-[var(--ink-secondary)]"
                      >
                        Password
                      </label>
                      <Anchor
                        component="button"
                        type="button"
                        size="xs"
                        c="dimmed"
                        onClick={() => {
                          setForgotMode(true);
                          setErrorMsg(null);
                          setResetSentMsg(null);
                        }}
                      >
                        Forgot password?
                      </Anchor>
                    </div>
                    <PasswordInput
                      id="login-password"
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.currentTarget.value)}
                      placeholder="••••••••••••"
                      size="sm"
                      styles={{
                        input: { backgroundColor: "var(--surface-card)", borderColor: "var(--border-subtle)" }
                      }}
                    />
                  </div>

                  <Checkbox
                    label="Keep me signed in"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.currentTarget.checked)}
                    color="ayoahGold"
                    size="xs"
                    mt={2}
                  />
                </>
              )}

              <Button
                type="submit"
                fullWidth
                size="sm"
                mt="xs"
                color="ayoahGold"
                c="#0F1011"
                loading={submitting}
                leftSection={forgotMode ? <Mail className="h-3.5 w-3.5" /> : undefined}
                rightSection={!forgotMode ? <ArrowRight className="h-3.5 w-3.5" /> : undefined}
              >
                {submitting
                  ? forgotMode
                    ? "Sending reset link..."
                    : "Signing in..."
                  : forgotMode
                  ? "Send Reset Link"
                  : "Sign In"}
              </Button>

              {forgotMode && (
                <Button
                  type="button"
                  variant="subtle"
                  color="gray"
                  size="xs"
                  onClick={() => {
                    setForgotMode(false);
                    setErrorMsg(null);
                    setResetSentMsg(null);
                  }}
                >
                  Back to Sign In
                </Button>
              )}
            </Stack>
          </form>

          {PORTAL_ENV.isDemoAllowed && !forgotMode && (
            <div className="pt-4 border-t border-[var(--border-subtle)] space-y-2">
              <Button
                type="button"
                fullWidth
                size="sm"
                variant="default"
                onClick={handleDemo}
                disabled={submitting}
                leftSection={<Sparkles className="h-3.5 w-3.5 text-[#D4AF37]" />}
                styles={{
                  root: { backgroundColor: "var(--surface-card)", borderColor: "var(--border-subtle)" }
                }}
              >
                Enter Live Demo (Admin)
              </Button>
              <p className="text-[11px] text-center text-[var(--ink-muted)]">
                Synthetic zero-PII dataset modeling AYOAH Go payroll, loans, and daily balances.
              </p>
            </div>
          )}
        </div>
      </main>

      <footer className="text-center text-[11px] text-[var(--ink-muted)] flex items-center justify-center gap-1.5">
        <ShieldCheck className="h-3.5 w-3.5 text-[#8A8F98]" />
        AYOAH Go Transportation · Drive with Purpose. Earn with Prestige.
      </footer>
    </div>
  );
}
