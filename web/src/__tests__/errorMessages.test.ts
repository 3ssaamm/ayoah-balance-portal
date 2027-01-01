import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { PortalApiError } from "../api/client";
import { ayoahMantineTheme } from "../theme/mantineTheme";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { toUserFriendlyError, type ErrorContext } from "../utils/errorMessages";

const RAW_POSTGRES_UPSERT_ERROR =
  'Upsert portal_daily_months failed (500): {"code":"21000","details":null,"hint":"Ensure that no rows proposed for insertion within the same command have duplicate constrained values.","message":"ON CONFLICT DO UPDATE command cannot affect row a second time"}';

function assertNoTechnicalLeak(output: string) {
  expect(output).not.toMatch(/[{}]/);
  expect(output).not.toMatch(/21000|ON CONFLICT|PGRST|portal_|Supabase|Edge Function|VITE_API_BASE_URL|\(500\)/i);
  expect(output).not.toMatch(/—|–| - /);
}

describe("toUserFriendlyError", () => {
  it("sanitizes raw Postgres 21000 / ON CONFLICT JSON errors in sync, load, and generic contexts", () => {
    const syncMsg = toUserFriendlyError(new Error(RAW_POSTGRES_UPSERT_ERROR), "sync");
    expect(syncMsg).toBe(
      "Sync couldn't finish right now. Please try refreshing again in a moment. Your existing data is safe."
    );
    assertNoTechnicalLeak(syncMsg);

    const loadMsg = toUserFriendlyError(new Error(RAW_POSTGRES_UPSERT_ERROR), "load");
    expect(loadMsg).toBe("We couldn't load this page right now. Please try again.");
    assertNoTechnicalLeak(loadMsg);

    const genericMsg = toUserFriendlyError(RAW_POSTGRES_UPSERT_ERROR);
    expect(genericMsg).toBe("Something went wrong. Please try again in a moment.");
    assertNoTechnicalLeak(genericMsg);
  });

  it("maps network and offline failures to a clear connectivity message", () => {
    const expected =
      "We couldn't reach the portal server. Please check your internet connection and try again.";

    expect(toUserFriendlyError(new TypeError("Failed to fetch"), "load")).toBe(expected);
    expect(toUserFriendlyError(new Error("NetworkError when attempting to fetch resource."), "sync")).toBe(expected);
    expect(toUserFriendlyError(new TypeError("Load failed"), "auth")).toBe(expected);
    expect(toUserFriendlyError(new TypeError(), "generic")).toBe(expected);
    assertNoTechnicalLeak(expected);
  });

  it("maps timeout errors cleanly", () => {
    const expected = "The request took too long to respond. Please try again in a moment.";

    expect(toUserFriendlyError(new PortalApiError("TIMEOUT", "Gateway Timeout (504)"), "sync")).toBe(expected);
    expect(toUserFriendlyError(new Error("Request timed out after 30000ms"), "load")).toBe(expected);
    expect(toUserFriendlyError(new Error("HTTP 504 Gateway Timeout"), "load")).toBe(expected);
    expect(toUserFriendlyError(new DOMException("Aborted", "AbortError"), "load")).toBe(expected);
    assertNoTechnicalLeak(expected);
  });

  it("maps auth, session expiry, password, and permission errors clearly", () => {
    expect(toUserFriendlyError(new PortalApiError("UNAUTHORIZED", "Token expired"), "load")).toBe(
      "Your session expired. Please sign in again."
    );
    expect(toUserFriendlyError(new PortalApiError("UNAUTHORIZED", "Session expired"), "auth")).toBe(
      "Your session expired. Please sign in again."
    );
    expect(toUserFriendlyError(new PortalApiError("UNAUTHORIZED", "Invalid login credentials"), "auth")).toBe(
      "Incorrect email or password. Please try again."
    );
    expect(toUserFriendlyError(new PortalApiError("INVALID_CREDENTIALS", "Invalid credentials"), "auth")).toBe(
      "Incorrect email or password. Please try again."
    );
    expect(toUserFriendlyError(new PortalApiError("INVALID_CREDENTIALS", "Invalid login credentials"), "password")).toBe(
      "Your current password is incorrect. Please try again."
    );
    expect(toUserFriendlyError(new PortalApiError("FORBIDDEN", "Insufficient permissions"), "load")).toBe(
      "You don't have permission to perform this action."
    );
    expect(toUserFriendlyError(new Error("HTTP 403 Forbidden"), "invite")).toBe(
      "You don't have permission to perform this action."
    );
  });

  it("maps expired or invalid share and invite links", () => {
    const expected = "This link is no longer valid or has expired. Please request a new one.";

    expect(toUserFriendlyError(new PortalApiError("INVALID_INVITE", "Invalid or expired invite."), "invite")).toBe(
      expected
    );
    expect(toUserFriendlyError(new PortalApiError("NOT_FOUND", "Share token not found"), "share")).toBe(expected);
    expect(toUserFriendlyError(new PortalApiError("UNAUTHORIZED", "Invalid mock share token."), "share")).toBe(
      expected
    );
    expect(toUserFriendlyError(new Error("Share link expired (410)"), "share")).toBe(expected);
    assertNoTechnicalLeak(expected);
  });

  it("preserves clean, short human validation messages untouched", () => {
    const validationMessages = [
      "Password must be at least 10 characters long.",
      "Passwords do not match.",
      "Enter your current password.",
      "New password and confirmation do not match.",
      "New password must differ from your current password."
    ];

    for (const msg of validationMessages) {
      expect(toUserFriendlyError(msg, "password")).toBe(msg);
      expect(toUserFriendlyError(msg, "invite")).toBe(msg);
      expect(toUserFriendlyError(msg, "generic")).toBe(msg);
    }
  });

  it("hides technical errors from Supabase, GAS, Edge Functions, config, and stack traces", () => {
    const technicalInputs: unknown[] = [
      new PortalApiError("CONFIG_ERROR", "VITE_API_BASE_URL is not configured."),
      new Error("Edge Function returned a non-2xx status code"),
      new Error("PGRST116: JSON object requested, multiple (or no) rows returned"),
      new Error("GAS execution failed: Exception: Service invoked too many times"),
      new SyntaxError("Unexpected token '<', \"<!DOCTYPE html>\" is not valid JSON"),
      new Error('Supabase error: relation "portal_weekly_payroll" does not exist'),
      new Error("Error: Boom\n    at dispatchFetch (client.ts:128:11)"),
      null,
      undefined,
      { error: { code: "INTERNAL_ERROR", message: "portal_sync_log failed (500)" } }
    ];

    const contexts: ErrorContext[] = ["sync", "auth", "load", "invite", "share", "password", "generic"];
    for (const ctx of contexts) {
      for (const input of technicalInputs) {
        const result = toUserFriendlyError(input, ctx);
        expect(result.length).toBeGreaterThan(10);
        assertNoTechnicalLeak(result);
        // Idempotency check
        expect(toUserFriendlyError(result, ctx)).toBe(result);
      }
    }
  });
});

describe("ErrorBanner", () => {
  it("sanitizes raw technical database errors as a safety net and supports Retry and Dismiss", () => {
    const onRetry = vi.fn();
    const onDismiss = vi.fn();

    render(
      React.createElement(
        MantineProvider,
        { theme: ayoahMantineTheme },
        React.createElement(ErrorBanner, {
          message: RAW_POSTGRES_UPSERT_ERROR,
          context: "sync",
          onRetry,
          onDismiss
        })
      )
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(
      "Sync couldn't finish right now. Please try refreshing again in a moment. Your existing data is safe."
    );
    expect(alert.textContent).not.toContain("21000");
    expect(alert.textContent).not.toContain("portal_daily_months");
    expect(alert.textContent).not.toContain("ON CONFLICT");

    fireEvent.click(screen.getByRole("button", { name: /Retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /Dismiss error/i }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("renders clean human messages untouched", () => {
    render(
      React.createElement(
        MantineProvider,
        { theme: ayoahMantineTheme },
        React.createElement(ErrorBanner, {
          message: "Password must be at least 10 characters long."
        })
      )
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Password must be at least 10 characters long.");
  });
});
