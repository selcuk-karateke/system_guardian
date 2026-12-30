/** Paths that stay reachable without a dashboard session. */
export const PUBLIC_PREFIXES = [
  "/login",
  "/api/cron/",
  "/api/health",
  "/api/agent/",
  "/api/auth/",
] as const;

export function isPublicPath(pathname: string): boolean {
  if (pathname.startsWith("/_next")) return true;
  if (pathname === "/favicon.ico") return true;
  return PUBLIC_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(p),
  );
}

export function isAuthApiPath(pathname: string): boolean {
  return pathname === "/api/auth" || pathname.startsWith("/api/auth/");
}

export function isHealthPath(pathname: string): boolean {
  return pathname === "/api/health" || pathname.startsWith("/api/health/");
}

/** Admin machine API: no dashboard session; handler checks Bearer API_SECRET. */
export function isMachineApiPath(pathname: string): boolean {
  return pathname === "/api/v1" || pathname.startsWith("/api/v1/");
}

export type GateDecision =
  | { type: "allow" }
  | { type: "unauthorized" }
  | { type: "login"; next: string }
  | { type: "misconfigured" };

/**
 * Request gate used by proxy. Server Actions (Next-Action) always need a
 * session when auth is on — including POST /login.
 */
export function decideRequestGate(input: {
  pathname: string;
  hasNextAction: boolean;
  hasSession: boolean;
  authEnabled: boolean;
  production: boolean;
}): GateDecision {
  const { pathname, hasNextAction, hasSession, authEnabled, production } =
    input;

  if (production && !authEnabled) {
    if (isHealthPath(pathname)) return { type: "allow" };
    return { type: "misconfigured" };
  }

  if (!authEnabled) return { type: "allow" };

  if (hasNextAction && !hasSession) {
    return { type: "unauthorized" };
  }

  if (
    isPublicPath(pathname) ||
    pathname.startsWith("/api/status") ||
    isMachineApiPath(pathname)
  ) {
    return { type: "allow" };
  }

  if (hasSession) return { type: "allow" };

  if (pathname.startsWith("/api/")) return { type: "unauthorized" };

  return { type: "login", next: pathname };
}

/** Username for the TOTP step comes only from the pending-login cookie. */
export function totpUsernameFromPending(
  pendingUser: string | null | undefined,
): string | null {
  const username = pendingUser?.trim() ?? "";
  return username || null;
}
