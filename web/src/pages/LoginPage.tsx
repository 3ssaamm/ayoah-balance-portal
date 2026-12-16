import React, { useState } from "react";
import {
  Alert,
  Anchor,
  Button,
  Checkbox,
  Divider,
  Group,
  Paper,
  PasswordInput,
  SegmentedControl,
  Stack,
  Text,
  TextInput
} from "@mantine/core";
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

  return (
    <div className="min-h-screen flex flex-col justify-between p-4 sm:p-8 bg-[var(--bg-canvas)]">
      <header className="flex items-center justify-between max-w-5xl w-full mx-auto">
        <Group gap="sm">
          <AyoahLogo compact />
          <Text size="xs" fw={600} tt="uppercase" c="dimmed" visibleFrom="sm" style={{ letterSpacing: "0.06em" }}>
            Balance Portal
          </Text>
        </Group>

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
                  <span className="hidden sm:inline">System</span>
                </span>
              )
            },
            {
              value: "light",
              label: (
                <span className="inline-flex items-center gap-1">
                  <Sun className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Light</span>
                </span>
              )
            },
            {
              value: "dark",
              label: (
                <span className="inline-flex items-center gap-1">
                  <Moon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Dark</span>
                </span>
              )
            }
          ]}
        />
      </header>

      <main className="my-auto py-8 flex items-center justify-center">
        <Paper
          withBorder
          radius="md"
          p={{ base: "lg", sm: "xl" }}
          w="100%"
          maw={420}
          style={{
            backgroundColor: "var(--surface-card)",
            borderColor: "var(--border-subtle)"
          }}
        >
          <Stack gap="lg">
            <Stack gap={8}>
              <div>
                <StatusBadge tone="gold">
                  {PORTAL_ENV.environmentMode === "production" ? "FLEET OPERATIONS PORTAL" : "LIVE SANDBOX · ZERO PII"}
                </StatusBadge>
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-[var(--ink-primary)] pt-0.5">
                {forgotMode ? (
                  <>
                    Reset your <span className="text-[#856814] dark:text-[#D4AF37]">Password</span>
                  </>
                ) : (
                  <>
                    Sign in to <span className="text-[#856814] dark:text-[#D4AF37]">Operations</span>
                  </>
                )}
              </h1>
              <Text size="xs" c="dimmed">
                {forgotMode
                  ? "Enter your work email and we will send a password reset link."
                  : "Authorized AYOAH Go Transportation operations staff and drivers."}
              </Text>
            </Stack>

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
              <Stack gap="md">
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
                />

                {!forgotMode && (
                  <>
                    <div>
                      <Group justify="space-between" mb={4}>
                        <label
                          htmlFor="login-password"
                          className="text-sm font-medium text-[var(--ink-primary)]"
                        >
                          Password
                        </label>
                        <Anchor
                          component="button"
                          type="button"
                          size="xs"
                          fw={600}
                          c="#D4AF37"
                          onClick={() => {
                            setForgotMode(true);
                            setErrorMsg(null);
                            setResetSentMsg(null);
                          }}
                        >
                          Forgot password?
                        </Anchor>
                      </Group>
                      <PasswordInput
                        id="login-password"
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.currentTarget.value)}
                        placeholder="••••••••••••"
                        size="sm"
                      />
                    </div>

                    <Checkbox
                      label="Keep me signed in"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.currentTarget.checked)}
                      color="ayoahGold"
                      size="xs"
                    />
                  </>
                )}

                <Button
                  type="submit"
                  fullWidth
                  size="sm"
                  color="ayoahGold"
                  c="#171C24"
                  loading={submitting}
                  leftSection={forgotMode ? <Mail className="h-4 w-4" /> : undefined}
                  rightSection={!forgotMode ? <ArrowRight className="h-4 w-4" /> : undefined}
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
              <>
                <Divider color="var(--border-subtle)" />
                <Stack gap={6}>
                  <Button
                    type="button"
                    fullWidth
                    size="sm"
                    variant="light"
                    color="ayoahGold"
                    onClick={handleDemo}
                    disabled={submitting}
                    leftSection={<Sparkles className="h-4 w-4" />}
                  >
                    Enter Live Demo (Admin)
                  </Button>
                  <Text size="11px" c="dimmed" ta="center">
                    Synthetic zero-PII dataset modeling AYOAH Go payroll, loans, and daily balances.
                  </Text>
                </Stack>
              </>
            )}
          </Stack>
        </Paper>
      </main>

      <footer className="text-center text-xs text-[var(--ink-muted)] flex items-center justify-center gap-1.5">
        <ShieldCheck className="h-3.5 w-3.5 text-[#9A7B1C] dark:text-[#D4AF37]" />
        AYOAH Go Transportation · Drive with Purpose. Earn with Prestige.
      </footer>
    </div>
  );
}
