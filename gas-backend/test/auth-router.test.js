import { describe, it, expect } from "vitest";
import auth from "../src/Auth.js";
import router from "../src/Router.js";

const TEST_CONFIG = {
  portalAdminSheetId: "mock_admin_sheet",
  hmacSecret: "super_secret_hmac_key_32_bytes_min",
  proxySecret: "proxy_secret_value_123456",
  requireProxySecret: true,
  environmentMode: "production",
  tieredDrivers: ["Angel Yoy"],
  timezone: "America/New_York"
};

describe("Auth.js — Salted Iterated HMAC, Signed Tokens & RBAC", () => {
  it("hashes and verifies passwords with constant-time compare", () => {
    const salt = auth.generateRandomHex(16);
    const hash = auth.hashPassword("AYOAH_Ops_2026!", salt, 200);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(auth.verifyPassword("AYOAH_Ops_2026!", salt, hash, 200)).toBe(true);
    expect(auth.verifyPassword("wrong_pass", salt, hash, 200)).toBe(false);
    expect(auth.verifyPassword("AYOAH_Ops_2026!", "deadbeef", hash, 200)).toBe(false);
  });

  it("constantTimeEqual rejects mismatched lengths and content", () => {
    expect(auth.constantTimeEqual("abc123", "abc123")).toBe(true);
    expect(auth.constantTimeEqual("abc123", "abc124")).toBe(false);
    expect(auth.constantTimeEqual("abc", "abcd")).toBe(false);
    expect(auth.constantTimeEqual("", "")).toBe(false);
  });

  it("signs, verifies, and rejects expired or tampered session tokens", () => {
    const now = 1765000000;
    const issued = auth.signSessionToken(
      { userId: "u1", email: "ops@ayoahgo.com", displayName: "Ops Lead", role: "ops", env: "production" },
      TEST_CONFIG.hmacSecret,
      3600,
      now
    );

    const verified = auth.verifySessionToken(issued.token, TEST_CONFIG.hmacSecret, now + 100);
    expect(verified.email).toBe("ops@ayoahgo.com");
    expect(verified.role).toBe("ops");

    // Expired
    expect(() => auth.verifySessionToken(issued.token, TEST_CONFIG.hmacSecret, now + 3601)).toThrow(/expired/i);

    // Tampered payload
    const parts = issued.token.split(".");
    const tamperedPayload = Buffer.from(JSON.stringify({ ...verified, role: "owner" })).toString("base64url");
    expect(() => auth.verifySessionToken(`${parts[0]}.${tamperedPayload}.${parts[2]}`, TEST_CONFIG.hmacSecret, now + 10)).toThrow(/Invalid session signature/i);
  });

  it("enforces RBAC role restrictions cleanly", () => {
    expect(() => auth.requireRole({ role: "ops" }, ["owner", "admin"])).toThrow(/permission/i);
    expect(() => auth.requireRole({ role: "dispatcher" }, ["owner", "admin", "ops"])).toThrow(/permission/i);
    expect(() => auth.requireRole({ role: "admin" }, ["owner", "admin"])).not.toThrow();
  });
});

describe("Router.js — Proxy Guard, Auth Gate & RBAC Dispatch", () => {
  const salt = "0123456789abcdef0123456789abcdef";
  const passHash = auth.hashPassword("AdminPass!99", salt);
  const usersList = [
    {
      rowIndex: 2,
      userId: "u_ops",
      email: "ops@ayoahgo.com",
      displayName: "Ops Manager",
      role: "ops",
      passwordSalt: salt,
      passwordHash: passHash,
      isActive: true
    },
    {
      rowIndex: 3,
      userId: "u_admin",
      email: "admin@ayoahgo.com",
      displayName: "Admin Lead",
      role: "admin",
      passwordSalt: salt,
      passwordHash: passHash,
      isActive: true
    }
  ];

  it("allows health check without proxy secret, blocks login without proxy secret", () => {
    const health = router.dispatchPortalRequest({ action: "health" }, { config: TEST_CONFIG });
    expect(health.ok).toBe(true);
    expect(health.data.status).toBe("ok");

    const blocked = router.dispatchPortalRequest(
      { action: "login", payload: { email: "ops@ayoahgo.com", password: "AdminPass!99" } },
      { config: TEST_CONFIG }
    );
    expect(blocked.ok).toBe(false);
    expect(blocked.error.code).toBe("PROXY_FORBIDDEN");
  });

  it("authenticates valid user, blocks demoLogin in production, and enforces admin-only systemHealth", () => {
    const now = 1765000000;
    const demoBlocked = router.dispatchPortalRequest(
      { action: "demoLogin", proxySecret: TEST_CONFIG.proxySecret },
      { config: TEST_CONFIG, nowSec: now }
    );
    expect(demoBlocked.ok).toBe(false);
    expect(demoBlocked.error.code).toBe("FORBIDDEN");

    const loginRes = router.dispatchPortalRequest(
      {
        action: "login",
        proxySecret: TEST_CONFIG.proxySecret,
        payload: { email: "ops@ayoahgo.com", password: "AdminPass!99" }
      },
      {
        config: TEST_CONFIG,
        nowSec: now,
        services: { getUsersList: () => usersList, onLoginSuccess: () => {} }
      }
    );
    expect(loginRes.ok).toBe(true);
    expect(loginRes.data.user.role).toBe("ops");

    // Ops user denied systemHealth
    const deniedHealth = router.dispatchPortalRequest(
      { action: "systemHealth", proxySecret: TEST_CONFIG.proxySecret, token: loginRes.data.token },
      { config: TEST_CONFIG, nowSec: now + 5 }
    );
    expect(deniedHealth.ok).toBe(false);
    expect(deniedHealth.error.code).toBe("FORBIDDEN");

    // Ops user allowed overview
    const allowedOverview = router.dispatchPortalRequest(
      { action: "overview", proxySecret: TEST_CONFIG.proxySecret, token: loginRes.data.token },
      {
        config: TEST_CONFIG,
        nowSec: now + 5,
        services: { getFleetOverview: () => ({ data: { kpis: { totalCredit: 1000 } }, cached: true }) }
      }
    );
    expect(allowedOverview.ok).toBe(true);
    expect(allowedOverview.data.kpis.totalCredit).toBe(1000);
    expect(allowedOverview.meta.cached).toBe(true);
  });

  it("permits demoLogin only when ENVIRONMENT_MODE is sandbox", () => {
    const sandboxCfg = { ...TEST_CONFIG, environmentMode: "sandbox" };
    const res = router.dispatchPortalRequest(
      { action: "demoLogin", proxySecret: TEST_CONFIG.proxySecret },
      { config: sandboxCfg, nowSec: 1765000000 }
    );
    expect(res.ok).toBe(true);
    expect(res.data.user.role).toBe("admin");
    expect(res.meta.env).toBe("sandbox");
  });

  it("supports self-service changePassword in production and rejects in sandbox or on bad input", () => {
    const now = 1765000000;
    const mutableUsers = usersList.map((u) => ({ ...u }));
    let updatedCalls = 0;

    const loginRes = router.dispatchPortalRequest(
      {
        action: "login",
        proxySecret: TEST_CONFIG.proxySecret,
        payload: { email: "ops@ayoahgo.com", password: "AdminPass!99" }
      },
      { config: TEST_CONFIG, nowSec: now, services: { getUsersList: () => mutableUsers, onLoginSuccess: () => {} } }
    );
    expect(loginRes.ok).toBe(true);

    // Reject in sandbox
    const sandboxDenied = router.dispatchPortalRequest(
      {
        action: "changePassword",
        proxySecret: TEST_CONFIG.proxySecret,
        token: loginRes.data.token,
        payload: { currentPassword: "AdminPass!99", newPassword: "NewStrongPass!2026" }
      },
      { config: { ...TEST_CONFIG, environmentMode: "sandbox" }, nowSec: now + 5 }
    );
    expect(sandboxDenied.ok).toBe(false);
    expect(sandboxDenied.error.code).toBe("FORBIDDEN");

    // Reject short new password
    const shortErr = router.dispatchPortalRequest(
      {
        action: "changePassword",
        proxySecret: TEST_CONFIG.proxySecret,
        token: loginRes.data.token,
        payload: { currentPassword: "AdminPass!99", newPassword: "short" }
      },
      { config: TEST_CONFIG, nowSec: now + 5, services: { getUsersList: () => mutableUsers } }
    );
    expect(shortErr.ok).toBe(false);
    expect(shortErr.error.code).toBe("BAD_REQUEST");

    // Reject wrong current password
    const wrongCur = router.dispatchPortalRequest(
      {
        action: "changePassword",
        proxySecret: TEST_CONFIG.proxySecret,
        token: loginRes.data.token,
        payload: { currentPassword: "WrongPassword!", newPassword: "NewStrongPass!2026" }
      },
      { config: TEST_CONFIG, nowSec: now + 5, services: { getUsersList: () => mutableUsers } }
    );
    expect(wrongCur.ok).toBe(false);
    expect(wrongCur.error.code).toBe("INVALID_CREDENTIALS");

    // Succeed in production and update stored salt/hash
    const okChange = router.dispatchPortalRequest(
      {
        action: "changePassword",
        proxySecret: TEST_CONFIG.proxySecret,
        token: loginRes.data.token,
        payload: { currentPassword: "AdminPass!99", newPassword: "NewStrongPass!2026" }
      },
      {
        config: TEST_CONFIG,
        nowSec: now + 10,
        services: {
          getUsersList: () => mutableUsers,
          updateUserPassword: (_cfg, rowIndex, newSalt, newHash) => {
            updatedCalls++;
            const target = mutableUsers.find((u) => u.rowIndex === rowIndex);
            target.passwordSalt = newSalt;
            target.passwordHash = newHash;
          }
        }
      }
    );
    expect(okChange.ok).toBe(true);
    expect(updatedCalls).toBe(1);
    expect(okChange.data.token).toBeTruthy();

    // Old password now fails; new password succeeds
    const oldFails = router.dispatchPortalRequest(
      {
        action: "login",
        proxySecret: TEST_CONFIG.proxySecret,
        payload: { email: "ops@ayoahgo.com", password: "AdminPass!99" }
      },
      { config: TEST_CONFIG, nowSec: now + 20, services: { getUsersList: () => mutableUsers, onLoginSuccess: () => {} } }
    );
    expect(oldFails.ok).toBe(false);

    const newWorks = router.dispatchPortalRequest(
      {
        action: "login",
        proxySecret: TEST_CONFIG.proxySecret,
        payload: { email: "ops@ayoahgo.com", password: "NewStrongPass!2026" }
      },
      { config: TEST_CONFIG, nowSec: now + 25, services: { getUsersList: () => mutableUsers, onLoginSuccess: () => {} } }
    );
    expect(newWorks.ok).toBe(true);
  });
});
