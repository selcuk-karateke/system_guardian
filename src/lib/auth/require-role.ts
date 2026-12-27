import { NextResponse } from "next/server";
import {
  isAuthEnabled,
  isProductionAuthMisconfigured,
} from "@/lib/auth/config";
import { getSessionUser } from "@/lib/auth/session";
import {
  authUserExists,
  getUserRole,
  isTotpRequired,
  roleCanManageUsers,
  roleCanWriteSettings,
  type AuthRole,
} from "@/lib/auth/users";

export type SessionGate =
  | { ok: true; username: string; role: AuthRole }
  | { ok: false; message: string };

async function resolveSession(opts: {
  requireTotp: boolean;
}): Promise<SessionGate> {
  if (isProductionAuthMisconfigured()) {
    return { ok: false, message: "Auth not configured" };
  }
  if (!isAuthEnabled()) {
    return { ok: true, username: "dev", role: "admin" };
  }

  const username = await getSessionUser();
  if (!username) return { ok: false, message: "Nicht angemeldet" };
  if (!(await authUserExists(username))) {
    return { ok: false, message: "Nicht angemeldet" };
  }
  if (opts.requireTotp && !(await isTotpRequired(username))) {
    return { ok: false, message: "2FA erforderlich" };
  }
  const role = await getUserRole(username);
  return { ok: true, username, role };
}

/** Signed-in user; TOTP enrollment actions may use this before 2FA is on. */
export async function requireSessionUser(): Promise<SessionGate> {
  return resolveSession({ requireTotp: false });
}

/** Fully authenticated session: user exists and TOTP is enabled. */
export async function requireAuthenticatedUser(): Promise<SessionGate> {
  return resolveSession({ requireTotp: true });
}

export async function requireSettingsWrite(): Promise<SessionGate> {
  const session = await requireAuthenticatedUser();
  if (!session.ok) return session;
  if (!roleCanWriteSettings(session.role)) {
    return { ok: false, message: "Keine Berechtigung (viewer)" };
  }
  return session;
}

export async function requireUserAdmin(): Promise<SessionGate> {
  const session = await requireAuthenticatedUser();
  if (!session.ok) return session;
  if (!roleCanManageUsers(session.role)) {
    return { ok: false, message: "Nur Admins" };
  }
  return session;
}

export async function requireApiSession(): Promise<
  | { ok: true; username: string; role: AuthRole }
  | { ok: false; response: NextResponse }
> {
  if (isProductionAuthMisconfigured()) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Auth not configured" },
        { status: 503 },
      ),
    };
  }
  const session = await requireAuthenticatedUser();
  if (!session.ok) {
    const status = session.message === "2FA erforderlich" ? 403 : 401;
    return {
      ok: false,
      response: NextResponse.json({ error: session.message }, { status }),
    };
  }
  return session;
}
