/**
 * Auth.js
 * Salted iterated HMAC-SHA-256 password hashing, constant-time comparison,
 * stateless HMAC-SHA-256 signed session tokens, and strict RBAC enforcement.
 * Works identically in Google Apps Script V8 and Node.js Vitest suites.
 */

var ALLOWED_PORTAL_ROLES = ["owner", "admin", "ops", "dispatcher", "driver"];
var PASSWORD_HASH_ITERATIONS = 10000;
var SESSION_TTL_SECONDS = 8 * 60 * 60; // 8 hours

function _utf8Bytes(str) {
  if (typeof Utilities !== "undefined" && Utilities.newBlob) {
    return Utilities.newBlob(String(str)).getBytes();
  }
  return Array.from(Buffer.from(String(str), "utf8"));
}

function _bytesToHex(bytes) {
  var hex = [];
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i] & 0xff;
    hex.push((b < 16 ? "0" : "") + b.toString(16));
  }
  return hex.join("");
}

function _hexToBytes(hexStr) {
  var clean = String(hexStr || "").trim();
  var out = [];
  for (var i = 0; i < clean.length; i += 2) {
    out.push(parseInt(clean.slice(i, i + 2), 16) & 0xff);
  }
  return out;
}

function _base64UrlEncodeBytes(bytes) {
  if (typeof Utilities !== "undefined" && Utilities.base64EncodeWebSafe) {
    return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, "");
  }
  var buf = Buffer.from(bytes.map(function (b) { return b & 0xff; }));
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function _base64UrlEncodeStr(str) {
  return _base64UrlEncodeBytes(_utf8Bytes(str));
}

function _base64UrlDecodeStr(b64u) {
  var norm = String(b64u || "").replace(/-/g, "+").replace(/_/g, "/");
  while (norm.length % 4 !== 0) {
    norm += "=";
  }
  if (typeof Utilities !== "undefined" && Utilities.base64Decode) {
    var bytes = Utilities.base64Decode(norm);
    return Utilities.newBlob(bytes).getDataAsString();
  }
  return Buffer.from(norm, "base64").toString("utf8");
}

/**
 * Computes HMAC-SHA-256 over byte arrays using GAS Utilities or Node crypto.
 * @param {number[]} messageBytes
 * @param {number[]} keyBytes
 * @returns {number[]} Unsigned byte array (0..255)
 */
function hmacSha256Bytes(messageBytes, keyBytes) {
  if (typeof Utilities !== "undefined" && Utilities.computeHmacSha256Signature) {
    var signed = Utilities.computeHmacSha256Signature(messageBytes, keyBytes);
    var unsigned = new Array(signed.length);
    for (var i = 0; i < signed.length; i++) {
      unsigned[i] = signed[i] & 0xff;
    }
    return unsigned;
  }
  var nodeCrypto = require("crypto");
  var msgBuf = Buffer.from(messageBytes.map(function (b) { return b & 0xff; }));
  var keyBuf = Buffer.from(keyBytes.map(function (b) { return b & 0xff; }));
  return Array.from(nodeCrypto.createHmac("sha256", keyBuf).update(msgBuf).digest());
}

/**
 * Generates cryptographically random hex bytes.
 * @param {number=} numBytes Default 16 bytes (32 hex chars).
 * @returns {string}
 */
function generateRandomHex(numBytes) {
  var len = typeof numBytes === "number" ? numBytes : 16;
  if (typeof Utilities !== "undefined" && Utilities.getUuid && Utilities.computeDigest) {
    var seed = Utilities.getUuid() + "|" + Date.now() + "|" + Math.random();
    var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, seed);
    return _bytesToHex(digest).slice(0, len * 2);
  }
  var nodeCrypto = require("crypto");
  return nodeCrypto.randomBytes(len).toString("hex");
}

/**
 * Constant-time string comparison to defeat timing side-channel attacks.
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
function constantTimeEqual(a, b) {
  var strA = String(a || "");
  var strB = String(b || "");
  if (strA.length === 0 || strA.length !== strB.length) {
    return false;
  }
  var diff = 0;
  for (var i = 0; i < strA.length; i++) {
    diff |= strA.charCodeAt(i) ^ strB.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Computes a salted iterated HMAC-SHA-256 password hash (PBKDF2-HMAC-SHA256 1-block equivalent).
 * @param {string} password Plaintext password.
 * @param {string} saltHex Random per-user salt in hex.
 * @param {number=} iterations Default 10000 rounds.
 * @returns {string} Hex digest.
 */
function hashPassword(password, saltHex, iterations) {
  var rounds = typeof iterations === "number" ? iterations : PASSWORD_HASH_ITERATIONS;
  var passBytes = _utf8Bytes(String(password || ""));
  var saltBytes = _hexToBytes(saltHex);
  // Block index 1 (0x00000001) appended to salt per RFC 2898
  var initialInput = saltBytes.concat([0, 0, 0, 1]);
  var u = hmacSha256Bytes(initialInput, passBytes);
  var accum = u.slice();

  for (var i = 1; i < rounds; i++) {
    u = hmacSha256Bytes(u, passBytes);
    for (var j = 0; j < accum.length; j++) {
      accum[j] ^= u[j];
    }
  }
  return _bytesToHex(accum);
}

/**
 * Verifies a plaintext password against a stored salt + hash using constant-time equality.
 */
function verifyPassword(password, saltHex, expectedHashHex, iterations) {
  if (!password || !saltHex || !expectedHashHex) return false;
  var computed = hashPassword(password, saltHex, iterations);
  return constantTimeEqual(computed, String(expectedHashHex).trim().toLowerCase());
}

/**
 * Signs a stateless HMAC-SHA-256 session token.
 * @param {Object} user { userId, email, displayName, role, env }
 * @param {string} secret HMAC secret from ScriptProperties
 * @param {number=} ttlSeconds Default 28800 (8h)
 * @param {number=} nowSec Optional epoch seconds for deterministic testing
 * @returns {{ token: string, expiresAt: string }}
 */
function signSessionToken(user, secret, ttlSeconds, nowSec) {
  if (!secret) {
    var err = new Error("HMAC_SECRET is required to sign session tokens.");
    err.code = "CONFIG_INCOMPLETE";
    throw err;
  }
  var now = typeof nowSec === "number" ? nowSec : Math.floor(Date.now() / 1000);
  var ttl = typeof ttlSeconds === "number" ? ttlSeconds : SESSION_TTL_SECONDS;
  var exp = now + ttl;

  var header = _base64UrlEncodeStr(JSON.stringify({ alg: "HS256", typ: "AYOAH" }));
  var payload = _base64UrlEncodeStr(JSON.stringify({
    sub: String(user.userId),
    email: String(user.email).toLowerCase(),
    name: String(user.displayName),
    role: String(user.role),
    env: String(user.env || "production"),
    iat: now,
    exp: exp
  }));
  var signingInput = header + "." + payload;
  var sigBytes = hmacSha256Bytes(_utf8Bytes(signingInput), _utf8Bytes(secret));
  var sig = _base64UrlEncodeBytes(sigBytes);

  return {
    token: signingInput + "." + sig,
    expiresAt: new Date(exp * 1000).toISOString()
  };
}

/**
 * Verifies a signed session token, checking format, signature, and expiration.
 * @param {string} token
 * @param {string} secret
 * @param {number=} nowSec Optional epoch seconds for deterministic testing
 * @returns {Object} Verified session payload
 */
function verifySessionToken(token, secret, nowSec) {
  var err;
  if (!token || typeof token !== "string") {
    err = new Error("Missing authentication token.");
    err.code = "UNAUTHORIZED";
    throw err;
  }
  var parts = token.split(".");
  if (parts.length !== 3) {
    err = new Error("Malformed authentication token.");
    err.code = "UNAUTHORIZED";
    throw err;
  }
  var signingInput = parts[0] + "." + parts[1];
  var expectedSigBytes = hmacSha256Bytes(_utf8Bytes(signingInput), _utf8Bytes(secret));
  var expectedSig = _base64UrlEncodeBytes(expectedSigBytes);

  if (!constantTimeEqual(parts[2], expectedSig)) {
    err = new Error("Invalid session signature.");
    err.code = "UNAUTHORIZED";
    throw err;
  }

  var payload;
  try {
    payload = JSON.parse(_base64UrlDecodeStr(parts[1]));
  } catch (e) {
    err = new Error("Corrupted session payload.");
    err.code = "UNAUTHORIZED";
    throw err;
  }

  var now = typeof nowSec === "number" ? nowSec : Math.floor(Date.now() / 1000);
  if (!payload.exp || now >= Number(payload.exp)) {
    err = new Error("Session has expired. Please sign in again.");
    err.code = "UNAUTHORIZED";
    throw err;
  }

  if (ALLOWED_PORTAL_ROLES.indexOf(payload.role) === -1) {
    err = new Error("Session contains an unrecognized role.");
    err.code = "UNAUTHORIZED";
    throw err;
  }

  return payload;
}

/**
 * Enforces RBAC role membership for an endpoint.
 * @param {Object} session Verified session payload
 * @param {string[]} allowedRoles
 */
function requireRole(session, allowedRoles) {
  if (!session || allowedRoles.indexOf(session.role) === -1) {
    var err = new Error("You do not have permission to access this resource.");
    err.code = "FORBIDDEN";
    throw err;
  }
}

/**
 * Parses rows from _Portal_Admin -> Users into normalized user records.
 * Columns: user_id | email | display_name | role | password_salt | password_hash | is_active | created_at | last_login_at
 */
function parseUsersGrid(grid) {
  if (!grid || grid.length < 2) return [];
  var users = [];
  for (var i = 1; i < grid.length; i++) {
    var r = grid[i];
    var email = String(r[1] || "").trim().toLowerCase();
    if (!email) continue;
    var activeVal = r[6];
    var isActive = activeVal === true || String(activeVal).trim().toLowerCase() === "true" || activeVal === 1;
    users.push({
      rowIndex: i + 1,
      userId: String(r[0] || ("usr_" + i)).trim(),
      email: email,
      displayName: String(r[2] || email).trim(),
      role: String(r[3] || "ops").trim().toLowerCase(),
      passwordSalt: String(r[4] || "").trim(),
      passwordHash: String(r[5] || "").trim(),
      isActive: isActive
    });
  }
  return users;
}

/**
 * Authenticates an email + password against parsed Users rows and issues a signed session token.
 */
function authenticateCredentials(email, password, usersList, config, nowSec) {
  var normEmail = String(email || "").trim().toLowerCase();
  var found = null;
  for (var i = 0; i < usersList.length; i++) {
    if (usersList[i].email === normEmail) {
      found = usersList[i];
      break;
    }
  }
  if (!found || !found.isActive) {
    var err = new Error("Invalid email or password.");
    err.code = "INVALID_CREDENTIALS";
    throw err;
  }
  if (ALLOWED_PORTAL_ROLES.indexOf(found.role) === -1) {
    var rErr = new Error("Account role is not permitted on this portal.");
    rErr.code = "FORBIDDEN";
    throw rErr;
  }
  if (!verifyPassword(password, found.passwordSalt, found.passwordHash)) {
    var pErr = new Error("Invalid email or password.");
    pErr.code = "INVALID_CREDENTIALS";
    throw pErr;
  }

  var issued = signSessionToken({
    userId: found.userId,
    email: found.email,
    displayName: found.displayName,
    role: found.role,
    env: config.environmentMode
  }, config.hmacSecret, SESSION_TTL_SECONDS, nowSec);

  return {
    token: issued.token,
    expiresAt: issued.expiresAt,
    rowIndex: found.rowIndex,
    user: {
      userId: found.userId,
      email: found.email,
      displayName: found.displayName,
      role: found.role
    }
  };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    ALLOWED_PORTAL_ROLES: ALLOWED_PORTAL_ROLES,
    PASSWORD_HASH_ITERATIONS: PASSWORD_HASH_ITERATIONS,
    SESSION_TTL_SECONDS: SESSION_TTL_SECONDS,
    hmacSha256Bytes: hmacSha256Bytes,
    generateRandomHex: generateRandomHex,
    constantTimeEqual: constantTimeEqual,
    hashPassword: hashPassword,
    verifyPassword: verifyPassword,
    signSessionToken: signSessionToken,
    verifySessionToken: verifySessionToken,
    requireRole: requireRole,
    parseUsersGrid: parseUsersGrid,
    authenticateCredentials: authenticateCredentials
  };
}
