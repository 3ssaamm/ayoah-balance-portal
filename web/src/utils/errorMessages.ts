export type ErrorContext =
  | "sync"
  | "auth"
  | "load"
  | "invite"
  | "share"
  | "password"
  | "generic";

const NETWORK_ERROR_MSG =
  "We couldn't reach the portal server. Please check your internet connection and try again.";
const TIMEOUT_ERROR_MSG =
  "The request took too long to respond. Please try again in a moment.";
const SYNC_CONFLICT_OR_SERVER_MSG =
  "Sync couldn't finish right now. Please try refreshing again in a moment. Your existing data is safe.";
const SESSION_EXPIRED_MSG = "Your session expired. Please sign in again.";
const INVALID_CREDENTIALS_MSG = "Incorrect email or password. Please try again.";
const INCORRECT_CURRENT_PASSWORD_MSG =
  "Your current password is incorrect. Please try again.";
const RATE_LIMITED_MSG = "Too many attempts. Please wait a minute and try again.";
const FORBIDDEN_MSG = "You don't have permission to perform this action.";
const EXPIRED_LINK_MSG =
  "This link is no longer valid or has expired. Please request a new one.";

const CONTEXT_FALLBACKS: Record<ErrorContext, string> = {
  sync: "We couldn't refresh the latest data right now. Please try again shortly.",
  auth: "We couldn't sign you in right now. Please check your details and try again.",
  load: "We couldn't load this page right now. Please try again.",
  invite: "We couldn't process this invitation right now. Please try again.",
  share: "We couldn't process this share link right now. Please try again.",
  password: "We couldn't update your password right now. Please try again.",
  generic: "Something went wrong. Please try again in a moment."
};

const KNOWN_FRIENDLY_MESSAGES = new Set<string>([
  NETWORK_ERROR_MSG,
  TIMEOUT_ERROR_MSG,
  SYNC_CONFLICT_OR_SERVER_MSG,
  SESSION_EXPIRED_MSG,
  INVALID_CREDENTIALS_MSG,
  INCORRECT_CURRENT_PASSWORD_MSG,
  RATE_LIMITED_MSG,
  FORBIDDEN_MSG,
  EXPIRED_LINK_MSG,
  ...Object.values(CONTEXT_FALLBACKS)
]);

interface ExtractedError {
  message: string;
  code: string;
  name: string;
  isTypeError: boolean;
}

function extractErrorDetails(err: unknown): ExtractedError {
  if (typeof err === "string") {
    return { message: err.trim(), code: "", name: "", isTypeError: false };
  }

  if (err instanceof Error) {
    const maybeCode = (err as { code?: unknown }).code;
    return {
      message: (err.message || "").trim(),
      code: typeof maybeCode === "string" ? maybeCode.trim().toUpperCase() : "",
      name: (err.name || "").trim(),
      isTypeError: err instanceof TypeError || err.name === "TypeError"
    };
  }

  if (err && typeof err === "object") {
    const obj = err as Record<string, unknown>;
    const nested =
      obj.error && typeof obj.error === "object"
        ? (obj.error as Record<string, unknown>)
        : null;
    const rawMsg =
      typeof obj.message === "string"
        ? obj.message
        : nested && typeof nested.message === "string"
          ? nested.message
          : "";
    const rawCode =
      typeof obj.code === "string"
        ? obj.code
        : nested && typeof nested.code === "string"
          ? nested.code
          : "";
    const rawName = typeof obj.name === "string" ? obj.name : "";
    return {
      message: rawMsg.trim(),
      code: rawCode.trim().toUpperCase(),
      name: rawName.trim(),
      isTypeError: rawName === "TypeError"
    };
  }

  return { message: "", code: "", name: "", isTypeError: false };
}

const NETWORK_PATTERN =
  /failed to fetch|networkerror|network request failed|load failed|net::err_|err_network|internet disconnected|offline|econnrefused|enotfound|fetch failed/i;

const TIMEOUT_PATTERN =
  /\b(504|408)\b|timed?\s*out|gateway timeout|request timeout|deadline exceeded|aborterror/i;

const FORBIDDEN_PATTERN =
  /\b403\b|\bforbidden\b|insufficient permissions?|access denied|permission denied|not authorized to/i;

const SESSION_EXPIRED_PATTERN =
  /session.*(expired|invalid|missing)|jwt.*(expired|invalid)|token.*(expired|revoked)|refresh token/i;

const INVALID_CREDENTIALS_PATTERN =
  /invalid.*(login|credentials|email|password)|incorrect.*(email|password)|wrong password|email not confirmed|invalid grant/i;

const CURRENT_PASSWORD_PATTERN =
  /current password.*(incorrect|wrong|invalid)|incorrect current password|invalid current password/i;

const RATE_LIMIT_PATTERN =
  /\b429\b|too many (requests|attempts)|rate limit/i;

const LINK_EXPIRED_PATTERN =
  /(link|token|invite|invitation|share|statement).*(invalid|expired|revoked|not found|missing|used|accepted|unavailable)|(invalid|expired|revoked|missing).*(link|token|invite|invitation|share)|\b(404|410)\b|\bnot found\b/i;

const SYNC_CONFLICT_OR_5XX_PATTERN =
  /on conflict|do update|\b21000\b|\b23505\b|duplicate (key|constrained|row)|upsert|pgrst|postgres|\b5\d\d\b|failed\s*\(\s*5\d\d\s*\)|internal server error|bad gateway|service unavailable/i;

const TECHNICAL_PATTERNS: RegExp[] = [
  /[{}]/,
  /\[object\s/i,
  /\r|\n/,
  /https?:\/\//i,
  /\b(on conflict|do update|insert into|delete from|upsert|select\s+\S+\s+from|pgrst\d*|postgrest|postgres|postgresql|supabase|row level security|\brls\b|unique constraint|foreign key|null value in column|syntax error at or near|duplicate key|relation\s+")\b/i,
  /\b(21000|23505|23503|23502|22P02|42P01|42501|42601|57014|08006|08001)\b/,
  /\b(portal_[a-z0-9_]+|VITE_[A-Z0-9_]+|gas\b|apps\s*script|edge\s*function|cloudflare|worker[-_\s]?proxy|driveindex|app_metadata|service_role|anon_key|\bjwt\b|\bbearer\b|\bcors\b|\bhmac\b)\b/i,
  /\bHTTP\s*\d{3}\b|\(\s*[45]\d{2}\s*\)|\bstatus\s*(code\s*)?[45]\d{2}\b|\b50[0234]\b|\b500\b/i,
  /\b(TypeError|ReferenceError|SyntaxError|RangeError|URIError|EvalError|Exception:|Error:|Unexpected token|is not valid JSON|Cannot read propert|undefined is not|null is not|ECONN\w*|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ERR_[A-Z_]+)\b/i,
  /\bat\s+\S+\s*\(/,
  /\b[a-z]+_[a-z0-9_]+\b/,
  /\b(unknown action|portal api request failed|request failed\.?|api_error|config_error|internal_error)\b/i,
  /<\/?[a-z][^>]*>/i
];

function looksTechnical(message: string, code: string): boolean {
  if (!message) return true;
  if (message.length > 180) return true;
  if (
    code === "CONFIG_ERROR" ||
    code === "INTERNAL_ERROR" ||
    code === "SERVER_ERROR" ||
    code === "DB_ERROR" ||
    /^HTTP_5\d\d$/.test(code)
  ) {
    return true;
  }
  return TECHNICAL_PATTERNS.some((pattern) => pattern.test(message));
}

function isCleanHumanSentence(message: string): boolean {
  if (message.length < 4 || message.length > 180) return false;
  if (!/\s/.test(message)) return false;
  if (/^[A-Z0-9_:\-\s]+$/.test(message)) return false;
  return true;
}

export function toUserFriendlyError(
  err: unknown,
  context: ErrorContext = "generic"
): string {
  const { message, code, name, isTypeError } = extractErrorDetails(err);

  if (message && KNOWN_FRIENDLY_MESSAGES.has(message)) {
    return message;
  }

  // 1. Network / offline errors
  if (
    NETWORK_PATTERN.test(message) ||
    (isTypeError && (!message || /fetch|network|load|connect/i.test(message)))
  ) {
    return NETWORK_ERROR_MSG;
  }

  // 2. Timeouts
  if (
    code === "TIMEOUT" ||
    code === "GATEWAY_TIMEOUT" ||
    code === "HTTP_504" ||
    code === "HTTP_408" ||
    name === "AbortError" ||
    TIMEOUT_PATTERN.test(message)
  ) {
    return TIMEOUT_ERROR_MSG;
  }

  // 3. Rate limiting
  if (code === "RATE_LIMITED" || code === "HTTP_429" || RATE_LIMIT_PATTERN.test(message)) {
    return RATE_LIMITED_MSG;
  }

  // 4. Expired / invalid share or invite links (check before generic UNAUTHORIZED)
  if (context === "share" || context === "invite") {
    if (
      code === "NOT_FOUND" ||
      code === "EXPIRED" ||
      code === "INVALID_TOKEN" ||
      code === "INVALID_INVITE" ||
      code === "HTTP_404" ||
      code === "HTTP_410" ||
      LINK_EXPIRED_PATTERN.test(message)
    ) {
      return EXPIRED_LINK_MSG;
    }
  }

  // 5. Forbidden / permissions
  if (
    code === "FORBIDDEN" ||
    code === "HTTP_403" ||
    FORBIDDEN_PATTERN.test(message)
  ) {
    return FORBIDDEN_MSG;
  }

  // 6. Password-specific auth errors
  if (context === "password") {
    if (CURRENT_PASSWORD_PATTERN.test(message)) {
      return INCORRECT_CURRENT_PASSWORD_MSG;
    }
    if (INVALID_CREDENTIALS_PATTERN.test(message) || code === "INVALID_CREDENTIALS") {
      return INCORRECT_CURRENT_PASSWORD_MSG;
    }
  }

  // 7. Authentication / unauthorized / session expiration
  if (
    code === "SESSION_EXPIRED" ||
    SESSION_EXPIRED_PATTERN.test(message)
  ) {
    return SESSION_EXPIRED_MSG;
  }

  if (
    code === "INVALID_CREDENTIALS" ||
    INVALID_CREDENTIALS_PATTERN.test(message)
  ) {
    if (message && /^enter\s+/i.test(message) && !looksTechnical(message, "")) {
      return message;
    }
    return INVALID_CREDENTIALS_MSG;
  }

  if (
    code === "UNAUTHORIZED" ||
    code === "HTTP_401" ||
    /\b401\b|\bunauthorized\b/i.test(message)
  ) {
    return context === "auth" ? INVALID_CREDENTIALS_MSG : SESSION_EXPIRED_MSG;
  }

  // 8. Sync database conflict or 5xx failure
  if (
    context === "sync" &&
    (SYNC_CONFLICT_OR_5XX_PATTERN.test(message) ||
      /^HTTP_5\d\d$|CONFLICT|DB_ERROR|SYNC_ERROR|INTERNAL_ERROR/i.test(code))
  ) {
    return SYNC_CONFLICT_OR_SERVER_MSG;
  }

  // 9. Block any technical or internal error details
  if (looksTechnical(message, code)) {
    return CONTEXT_FALLBACKS[context];
  }

  // 10. Pass through short, clean human validation messages untouched
  if (isCleanHumanSentence(message)) {
    return message;
  }

  return CONTEXT_FALLBACKS[context];
}
