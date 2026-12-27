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
    <div className="min-h-full flex items-center justify-center p-6 bg-zinc-950">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center">
          <p className="text-xs uppercase tracking-widest text-zinc-500">
            System Guardian
          </p>
          <h1 className="text-2xl font-bold text-zinc-100 mt-1">Sign in</h1>
        </div>
        <LoginForm next={next} initialState={initialState} />
      </div>
    </div>
  );
}
