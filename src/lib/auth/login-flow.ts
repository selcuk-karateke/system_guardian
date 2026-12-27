import { cookies } from "next/headers";
import {
  isAuthEnabled,
  isProductionAuthMisconfigured,
} from "@/lib/auth/config";
import { totpUsernameFromPending } from "@/lib/auth/gate";
import type { LoginFlowResult } from "@/lib/auth/login-types";
import {
  createMfaPendingToken,
  MFA_PENDING_COOKIE,
  mfaPendingCookieOptions,
  verifyMfaPendingToken,
} from "@/lib/auth/mfa-pending";
import {
  createSessionToken,
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/lib/auth/session";
import {
  generateTotpSecret,
  totpQrDataUrl,
  totpUri,
  verifyTotpCode,
} from "@/lib/auth/totp";
import {
  enableTotp,
  ensureAuthUserRow,
  getTotpSecretPlain,
  isTotpRequired,
  setTotpPendingSecret,
  verifyUserPassword,
} from "@/lib/auth/users";

export type { LoginFlowResult };

export function safeNextPath(raw: string): string {
  const next = raw.trim();
  return next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

async function setPendingCookie(username: string) {
  const pending = await createMfaPendingToken(username);
  const jar = await cookies();
  const opts = mfaPendingCookieOptions(pending);
  jar.set(opts.name, opts.value, {
    httpOnly: opts.httpOnly,
    secure: opts.secure,
    sameSite: opts.sameSite,
    path: opts.path,
    maxAge: opts.maxAge,
  });
}

async function setSessionCookie(username: string) {
  const token = await createSessionToken(username);
  const jar = await cookies();
  const opts = sessionCookieOptions(token);
  jar.set(opts.name, opts.value, {
    httpOnly: opts.httpOnly,
    secure: opts.secure,
    sameSite: opts.sameSite,
    path: opts.path,
    maxAge: opts.maxAge,
  });
  jar.delete(MFA_PENDING_COOKIE);
}

async function pendingUsername(): Promise<string | null> {
  const jar = await cookies();
  return totpUsernameFromPending(
    await verifyMfaPendingToken(jar.get(MFA_PENDING_COOKIE)?.value),
  );
}

async function beginTotpSetup(username: string): Promise<LoginFlowResult> {
  const existing = await getTotpSecretPlain(username);
  const secret = existing && !(await isTotpRequired(username))
    ? existing
    : generateTotpSecret();
  if (!existing || (await isTotpRequired(username))) {
    await setTotpPendingSecret(username, secret);
  }
  return {
    mfaSetupRequired: true,
    username,
    secret,
    otpauthUrl: totpUri(secret, username),
    qrDataUrl: await totpQrDataUrl(secret, username),
  };
}

export async function startPasswordLogin(input: {
  username: string;
  password: string;
  next: string;
}): Promise<LoginFlowResult> {
  if (isProductionAuthMisconfigured() || !isAuthEnabled()) {
    return { error: "Auth not configured (AUTH_SECRET required)" };
  }

  const username = input.username.trim();
  const next = safeNextPath(input.next);

  if (!(await verifyUserPassword(username, input.password))) {
    return { error: "Invalid username or password" };
  }

  await ensureAuthUserRow(username);
  await setPendingCookie(username);

  if (await isTotpRequired(username)) {
    return { mfaRequired: true, username, next };
  }

  return { ...(await beginTotpSetup(username)), next };
}

export async function completeTotpLogin(input: {
  code: string;
  next: string;
}): Promise<LoginFlowResult> {
  if (isProductionAuthMisconfigured() || !isAuthEnabled()) {
    return { error: "Auth not configured (AUTH_SECRET required)" };
  }

  const username = await pendingUsername();
  if (!username) {
    return { error: "Session abgelaufen — erneut anmelden", mfaRequired: false };
  }

  const secret = await getTotpSecretPlain(username);
  if (!secret || !(await isTotpRequired(username))) {
    return { error: "2FA nicht aktiv — erneut anmelden" };
  }
  if (!verifyTotpCode(secret, username, input.code.trim())) {
    return {
      error: "Ungültiger Authenticator-Code",
      mfaRequired: true,
      username,
    };
  }

  await setSessionCookie(username);
  return { ok: true, next: safeNextPath(input.next) };
}

export async function startPendingTotpSetup(): Promise<LoginFlowResult> {
  if (isProductionAuthMisconfigured() || !isAuthEnabled()) {
    return { error: "Auth not configured (AUTH_SECRET required)" };
  }
  const username = await pendingUsername();
  if (!username) {
    return { error: "Session abgelaufen — erneut anmelden" };
  }
  if (await isTotpRequired(username)) {
    return { error: "2FA ist bereits aktiv", mfaRequired: true, username };
  }
  return beginTotpSetup(username);
}

export async function confirmPendingTotpSetup(input: {
  code: string;
  next: string;
}): Promise<LoginFlowResult> {
  if (isProductionAuthMisconfigured() || !isAuthEnabled()) {
    return { error: "Auth not configured (AUTH_SECRET required)" };
  }
  const username = await pendingUsername();
  if (!username) {
    return { error: "Session abgelaufen — erneut anmelden" };
  }
  const secret = await getTotpSecretPlain(username);
  if (!secret) {
    return { error: "Kein Setup gestartet — zuerst QR erzeugen" };
  }
  if (!verifyTotpCode(secret, username, input.code.trim())) {
    return {
      error: "Code ungültig — erneut versuchen",
      mfaSetupRequired: true,
      username,
      secret,
      otpauthUrl: totpUri(secret, username),
      qrDataUrl: await totpQrDataUrl(secret, username),
    };
  }
  await enableTotp(username);
  await setSessionCookie(username);
  return { ok: true, next: safeNextPath(input.next) };
}

export async function clearAuthCookies(): Promise<void> {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  jar.delete(MFA_PENDING_COOKIE);
}
