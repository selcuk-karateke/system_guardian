"use server";

import { redirect } from "next/navigation";
import {
  isAuthEnabled,
  isProductionAuthMisconfigured,
} from "@/lib/auth/config";
import { clearAuthCookies } from "@/lib/auth/login-flow";
import { requireSessionUser } from "@/lib/auth/require-role";
import {
  enableTotp,
  getTotpSecretPlain,
  isTotpRequired,
  setTotpPendingSecret,
} from "@/lib/auth/users";
import {
  generateTotpSecret,
  totpQrDataUrl,
  totpUri,
  verifyTotpCode,
} from "@/lib/auth/totp";
import {
  completeTotpLogin,
  confirmPendingTotpSetup,
  startPasswordLogin,
} from "@/lib/auth/login-flow";
import type { LoginFlowResult } from "@/lib/auth/login-types";

export type LoginState = LoginFlowResult;

function safeNext(raw: string): string {
  const next = raw.trim();
  return next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

/**
 * Kept for defense in depth. Proxy rejects unauthenticated Next-Action
 * requests; the login UI posts to /api/auth/login instead.
 */
export async function loginAction(
  _prev: LoginState | null,
  formData: FormData,
): Promise<LoginState> {
  if (isProductionAuthMisconfigured() || !isAuthEnabled()) {
    return { error: "Auth not configured (AUTH_SECRET required)" };
  }

  const step = String(formData.get("step") ?? "password");
  const next = safeNext(String(formData.get("next") ?? "/"));

  if (step === "totp") {
    const result = await completeTotpLogin({
      code: String(formData.get("totp") ?? ""),
      next,
    });
    if (result.ok) redirect(next);
    return result;
  }

  if (step === "enroll-confirm") {
    const result = await confirmPendingTotpSetup({
      code: String(formData.get("totp") ?? ""),
      next,
    });
    if (result.ok) redirect(next);
    return result;
  }

  return startPasswordLogin({
    username: String(formData.get("username") ?? ""),
    password: String(formData.get("password") ?? ""),
    next,
  });
}

export async function logoutAction(): Promise<void> {
  await clearAuthCookies();
  redirect("/login");
}

export type TotpSetupState = {
  error?: string;
  ok?: string;
  qrDataUrl?: string;
  secret?: string;
  otpauthUrl?: string;
};

/** Start 2FA enrollment — returns QR; not enabled until confirm. */
export async function startTotpSetupAction(): Promise<TotpSetupState> {
  const gate = await requireSessionUser();
  if (!gate.ok) return { error: gate.message };
  const user = gate.username;
  if (await isTotpRequired(user)) {
    return { error: "2FA ist bereits aktiv" };
  }
  const secret = generateTotpSecret();
  await setTotpPendingSecret(user, secret);
  const qrDataUrl = await totpQrDataUrl(secret, user);
  return {
    qrDataUrl,
    secret,
    otpauthUrl: totpUri(secret, user),
    ok: "QR mit Authenticator scannen, dann Code bestätigen",
  };
}

export async function confirmTotpSetupAction(
  formData: FormData,
): Promise<TotpSetupState> {
  const gate = await requireSessionUser();
  if (!gate.ok) return { error: gate.message };
  const user = gate.username;
  const code = String(formData.get("totp") ?? "").trim();
  const secret = await getTotpSecretPlain(user);
  if (!secret) {
    return { error: "Kein Setup gestartet — zuerst QR erzeugen" };
  }
  if (!verifyTotpCode(secret, user, code)) {
    const qrDataUrl = await totpQrDataUrl(secret, user);
    return {
      error: "Code ungültig — erneut versuchen",
      qrDataUrl,
      secret,
      otpauthUrl: totpUri(secret, user),
    };
  }
  await enableTotp(user);
  return { ok: "2FA aktiv — Login verlangt ab jetzt den Code" };
}

export async function disableTotpAction(): Promise<TotpSetupState> {
  const gate = await requireSessionUser();
  if (!gate.ok) return { error: gate.message };
  return { error: "2FA ist Pflicht und kann nicht deaktiviert werden" };
}
