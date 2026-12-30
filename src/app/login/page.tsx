import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/login-form";
import { isAuthEnabled } from "@/lib/auth/config";
import type { LoginFlowResult } from "@/lib/auth/login-types";
import { startPendingTotpSetup } from "@/lib/auth/login-flow";
import {
  MFA_PENDING_COOKIE,
  verifyMfaPendingToken,
} from "@/lib/auth/mfa-pending";
import { getSessionUser } from "@/lib/auth/session";
import { isTotpRequired } from "@/lib/auth/users";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;

  if (!isAuthEnabled()) {
    if (process.env.NODE_ENV === "production") {
      return (
        <div className="min-h-full flex items-center justify-center p-6 bg-zinc-950">
          <p className="text-amber-400">Auth not configured (AUTH_SECRET required)</p>
        </div>
      );
    }
    redirect(next && next.startsWith("/") ? next : "/");
  }

  const user = await getSessionUser();
  if (user) {
    const totpOn = await isTotpRequired(user).catch(() => false);
    if (!totpOn) redirect("/settings");
    redirect(next && next.startsWith("/") ? next : "/");
  }

  let initialState: LoginFlowResult | null = null;
  const pendingUser = await verifyMfaPendingToken(
    (await cookies()).get(MFA_PENDING_COOKIE)?.value,
  );
  if (pendingUser) {
    if (await isTotpRequired(pendingUser).catch(() => false)) {
      initialState = { mfaRequired: true, username: pendingUser };
    } else {
      initialState = await startPendingTotpSetup();
    }
  }

  return (
    <div className="sg-login">
      <div className="sg-login-card hud-panel space-y-6">
        <span className="hud-corner tl" />
        <span className="hud-corner tr" />
        <span className="hud-corner bl" />
        <span className="hud-corner br" />
        <div className="text-center">
          <p className="text-xs uppercase tracking-[0.22em] text-[rgba(230,235,255,0.55)]">
            Kontroll-Intelligenz
          </p>
          <h1 className="mt-1 font-[family-name:var(--font-inter)] text-3xl font-light tracking-[-0.04em] text-[#fff5e1]">
            K.I.B.O.
          </h1>
          <p className="mt-2 text-xs text-[rgba(230,235,255,0.55)]">
            Betrieb und Observability
          </p>
        </div>
        <LoginForm next={next} initialState={initialState} />
      </div>
    </div>
  );
}
