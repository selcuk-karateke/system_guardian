"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { LoginFlowResult } from "@/lib/auth/login-types";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/lib/ui/field";
import { cn } from "@/lib/utils";

export function LoginForm({
  next,
  initialState = null,
}: {
  next?: string;
  initialState?: LoginFlowResult | null;
}) {
  const router = useRouter();
  const [state, setState] = useState<LoginFlowResult | null>(initialState);
  const [pending, setPending] = useState(false);

  const mfa = Boolean(state?.mfaRequired);
  const enroll = Boolean(state?.mfaSetupRequired);
  const step = enroll ? "enroll-confirm" : mfa ? "totp" : "password";

  async function postLogin(body: Record<string, string>) {
    setPending(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...body, next: next ?? "/" }),
      });
      const data = (await res.json()) as LoginFlowResult;
      if (data.ok) {
        router.replace(data.next || next || "/");
        router.refresh();
        return;
      }
      setState(data);
    } catch {
      setState({ error: "Login fehlgeschlagen" });
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      method="post"
      action="/api/auth/login"
      className="sg-glass-card rounded-xl border border-zinc-800 p-6 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        if (enroll) {
          void postLogin({
            step: "enroll-confirm",
            totp: String(fd.get("totp") ?? ""),
          });
          return;
        }
        if (mfa) {
          void postLogin({
            step: "totp",
            totp: String(fd.get("totp") ?? ""),
          });
          return;
        }
        void postLogin({
          step: "password",
          username: String(fd.get("username") ?? ""),
          password: String(fd.get("password") ?? ""),
        });
      }}
    >
      <input type="hidden" name="next" value={next ?? "/"} />
      <input type="hidden" name="step" value={step} />
      {!mfa && !enroll ? (
        <>
          <div>
            <label htmlFor="username" className="text-sm text-zinc-400">
              Username
            </label>
            <input
              id="username"
              name="username"
              autoComplete="username"
              required
              className={cn(fieldClass, "mt-1 bg-zinc-900")}
            />
          </div>
          <div>
            <label htmlFor="password" className="text-sm text-zinc-400">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              className={cn(fieldClass, "mt-1 bg-zinc-900")}
            />
          </div>
        </>
      ) : enroll ? (
        <div className="space-y-3">
          <p className="text-sm text-zinc-300">
            2FA ist Pflicht. Authenticator für{" "}
            <span className="font-mono text-zinc-100">{state?.username}</span>{" "}
            einrichten.
          </p>
          {state?.qrDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={state.qrDataUrl}
              alt="TOTP QR Code"
              className="mx-auto rounded-md border border-zinc-700"
              width={240}
              height={240}
            />
          ) : null}
          {state?.secret ? (
            <p className="text-[11px] font-mono text-zinc-500 break-all text-center">
              Manual: {state.secret}
            </p>
          ) : null}
          <label htmlFor="totp" className="text-sm text-zinc-400">
            Authenticator-Code
          </label>
          <input
            id="totp"
            name="totp"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]{6,8}"
            placeholder="6-stelliger Code"
            required
            autoFocus
            className={cn(
              fieldClass,
              "mt-1 bg-zinc-900 font-mono tracking-widest",
            )}
          />
        </div>
      ) : (
        <div>
          <p className="text-sm text-zinc-300 mb-3">
            2FA für <span className="font-mono text-zinc-100">{state?.username}</span>
          </p>
          <label htmlFor="totp" className="text-sm text-zinc-400">
            Authenticator-Code
          </label>
          <input
            id="totp"
            name="totp"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]{6,8}"
            placeholder="6-stelliger Code"
            required
            autoFocus
            className={cn(
              fieldClass,
              "mt-1 bg-zinc-900 font-mono tracking-widest",
            )}
          />
        </div>
      )}

      {state?.error && (
        <p className="text-sm text-amber-400">{state.error}</p>
      )}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "…" : enroll ? "2FA aktivieren" : mfa ? "Code bestätigen" : "Sign in"}
      </Button>
    </form>
  );
}
