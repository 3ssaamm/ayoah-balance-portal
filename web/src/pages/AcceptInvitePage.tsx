import React, { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, ShieldCheck } from "lucide-react";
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
  const [showPassword, setShowPassword] = useState(false);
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
    <div className="min-h-screen flex flex-col justify-between p-4 sm:p-8 portal-ambient-stage">
      <header className="flex items-center justify-between max-w-5xl w-full mx-auto">
        <div className="flex items-center gap-3">
          <AyoahLogo compact />
          <span className="hidden sm:inline text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Balance Portal
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            onConsumed();
            navigate("/", { replace: true });
          }}
          className="text-xs font-semibold text-[#856814] dark:text-[#F0DC82] hover:underline"
        >
          Back to Sign In
        </button>
      </header>

      <main className="my-auto py-8 flex items-center justify-center">
        <div className="portal-card w-full max-w-md p-6 sm:p-8 shadow-xl space-y-6">
          {verifying ? (
            <div className="space-y-3 text-center py-6">
              <div className="mx-auto h-10 w-10 rounded-full border-2 border-[#D4AF37] border-t-transparent animate-spin" />
              <p className="text-sm text-[var(--ink-muted)]">Verifying your portal invitation...</p>
            </div>
          ) : verifyError ? (
            <div className="space-y-4">
              <StatusBadge tone="rose">INVITATION UNAVAILABLE</StatusBadge>
              <h1 className="text-xl font-bold text-[var(--ink-primary)]">Invite Link Expired or Revoked</h1>
              <p className="text-xs text-[var(--ink-muted)] leading-relaxed">{verifyError}</p>
              <button
                type="button"
                onClick={() => {
                  onConsumed();
                  navigate("/", { replace: true });
                }}
                className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#D4AF37] hover:bg-[#E5C558] text-[#2C333B] font-semibold text-sm py-3 px-5 min-h-[44px]"
              >
                Go to Sign In
              </button>
            </div>
          ) : (
            inviteInfo && (
              <>
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <StatusBadge tone="gold">{isRecovery ? "PASSWORD RESET" : "TEAM INVITATION"}</StatusBadge>
                    <StatusBadge tone="slate">{inviteInfo.role}</StatusBadge>
                  </div>
                  <h1 className="text-2xl font-bold tracking-tight text-[var(--ink-primary)] pt-1">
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
                  <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                    {isRecovery ? "Set a new password for " : "Create your personal password for "}
                    <strong className="text-[var(--ink-primary)]">{inviteInfo.email}</strong> to access AYOAH Balance Portal.
                  </p>
                </div>

                {submitError && (
                  <div role="alert" className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300">
                    {submitError}
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <label htmlFor="invite-password" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      Create Password (min 10 chars)
                    </label>
                    <div className="relative">
                      <KeyRound className="h-4 w-4 text-[var(--ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="invite-password"
                        type={showPassword ? "text" : "password"}
                        required
                        minLength={10}
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="At least 10 characters"
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] pl-10 pr-10 py-2.5 text-sm text-[var(--ink-primary)] focus:outline-none focus:border-[#D4AF37] min-h-[44px]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="invite-confirm" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      Confirm Password
                    </label>
                    <input
                      id="invite-confirm"
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={10}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3.5 py-2.5 text-sm text-[var(--ink-primary)] focus:outline-none focus:border-[#D4AF37] min-h-[44px]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#D4AF37] hover:bg-[#E5C558] text-[#2C333B] font-semibold text-sm py-3 px-5 transition-colors disabled:opacity-60 min-h-[44px]"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>{submitting ? "Activating Account..." : "Set Password & Sign In"}</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </form>
              </>
            )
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
