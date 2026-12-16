import React, { useEffect, useState } from "react";
import { Alert, Anchor, Button, Group, Loader, Paper, PasswordInput, Stack, Text } from "@mantine/core";
import { ArrowRight, CheckCircle2, KeyRound, ShieldCheck } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import type { LoginResponse, VerifyInviteResponse } from "@shared/types/api";
import { callPortalApi } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { AyoahLogo } from "../components/brand/AyoahLogo";
import { StatusBadge } from "../components/ui/StatusBadge";

interface AcceptInvitePageProps {
  supabaseAccessToken: string | null;
  mode?: "invite" | "recovery";
  onConsumed: () => void;
}

export function AcceptInvitePage({ supabaseAccessToken, mode = "invite", onConsumed }: AcceptInvitePageProps) {
  const isRecovery = mode === "recovery";
  const location = useLocation();
  const navigate = useNavigate();
  const { completeSession } = useAuth();
  const params = new URLSearchParams(location.search);
  const inviteToken = params.get("token") || "";

  const [inviteInfo, setInviteInfo] = useState<VerifyInviteResponse | null>(null);
  const [verifying, setVerifying] = useState(true);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      setVerifying(true);
      setVerifyError(null);
      if (!inviteToken && !supabaseAccessToken) {
        if (active) {
          setVerifyError("Missing invitation token. Please open the full invite link sent to you.");
          setVerifying(false);
        }
        return;
      }
      try {
        const res = await callPortalApi<VerifyInviteResponse>("verifyInviteToken", {
          ...(inviteToken ? { token: inviteToken } : {}),
          ...(supabaseAccessToken ? { supabaseAccessToken } : {})
        });
        if (active && res.data) {
          setInviteInfo(res.data);
        }
      } catch (err) {
        if (active) {
          setVerifyError(err instanceof Error ? err.message : "This invitation link is invalid or expired.");
        }
      } finally {
        if (active) setVerifying(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [inviteToken, supabaseAccessToken]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (password.length < 10) {
      setSubmitError("Password must be at least 10 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setSubmitError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await callPortalApi<LoginResponse>("completeInvite", {
        ...(inviteToken ? { inviteToken } : {}),
        ...(supabaseAccessToken ? { supabaseAccessToken } : {}),
        password
      });
      if (res.data) {
        onConsumed();
        completeSession(res.data);
        navigate(res.data.user.role === "driver" ? "/my-payslips" : "/", { replace: true });
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to activate your account.");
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
        <Anchor
          component="button"
          type="button"
          size="xs"
          fw={600}
          c="#D4AF37"
          onClick={() => {
            onConsumed();
            navigate("/", { replace: true });
          }}
        >
          Back to Sign In
        </Anchor>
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
          {verifying ? (
            <Stack align="center" gap="sm" py="lg">
              <Loader size="sm" color="ayoahGold" />
              <Text size="xs" c="dimmed">
                Verifying your portal invitation...
              </Text>
            </Stack>
          ) : verifyError ? (
            <Stack gap="md">
              <div>
                <StatusBadge tone="rose">INVITATION UNAVAILABLE</StatusBadge>
              </div>
              <h1 className="text-xl font-bold text-[var(--ink-primary)]">Invite Link Expired or Revoked</h1>
              <Text size="xs" c="dimmed" lh={1.5}>
                {verifyError}
              </Text>
              <Button
                type="button"
                fullWidth
                color="ayoahGold"
                c="#171C24"
                onClick={() => {
                  onConsumed();
                  navigate("/", { replace: true });
                }}
              >
                Go to Sign In
              </Button>
            </Stack>
          ) : (
            inviteInfo && (
              <Stack gap="lg">
                <Stack gap={6}>
                  <Group justify="space-between" gap="xs">
                    <StatusBadge tone="gold">{isRecovery ? "PASSWORD RESET" : "TEAM INVITATION"}</StatusBadge>
                    <StatusBadge tone="slate">{inviteInfo.role}</StatusBadge>
                  </Group>
                  <h1 className="text-2xl font-bold tracking-tight text-[var(--ink-primary)] pt-0.5">
                    {isRecovery ? (
                      <>
                        Reset Password, <span className="text-[#856814] dark:text-[#D4AF37]">{inviteInfo.displayName}</span>
                      </>
                    ) : (
                      <>
                        Welcome, <span className="text-[#856814] dark:text-[#D4AF37]">{inviteInfo.displayName}</span>
                      </>
                    )}
                  </h1>
                  <Text size="xs" c="dimmed" lh={1.5}>
                    {isRecovery ? "Set a new password for " : "Create your personal password for "}
                    <strong className="text-[var(--ink-primary)]">{inviteInfo.email}</strong> to access AYOAH Balance Portal.
                  </Text>
                </Stack>

                {submitError && (
                  <Alert color="red" variant="light" radius="sm" role="alert">
                    <Text size="xs">{submitError}</Text>
                  </Alert>
                )}

                <form onSubmit={handleSubmit}>
                  <Stack gap="md">
                    <PasswordInput
                      id="invite-password"
                      label="Create Password (min 10 chars)"
                      required
                      minLength={10}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.currentTarget.value)}
                      placeholder="At least 10 characters"
                      leftSection={<KeyRound className="h-3.5 w-3.5" />}
                      size="sm"
                    />

                    <PasswordInput
                      id="invite-confirm"
                      label="Confirm Password"
                      required
                      minLength={10}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.currentTarget.value)}
                      placeholder="Re-enter password"
                      size="sm"
                    />

                    <Button
                      type="submit"
                      fullWidth
                      size="sm"
                      color="ayoahGold"
                      c="#171C24"
                      loading={submitting}
                      leftSection={<CheckCircle2 className="h-4 w-4" />}
                      rightSection={<ArrowRight className="h-4 w-4" />}
                    >
                      {submitting ? "Activating Account..." : "Set Password & Sign In"}
                    </Button>
                  </Stack>
                </form>
              </Stack>
            )
          )}
        </Paper>
      </main>

      <footer className="text-center text-xs text-[var(--ink-muted)] flex items-center justify-center gap-1.5">
        <ShieldCheck className="h-3.5 w-3.5 text-[#9A7B1C] dark:text-[#D4AF37]" />
        AYOAH Go Transportation · Drive with Purpose. Earn with Prestige.
      </footer>
    </div>
  );
}
