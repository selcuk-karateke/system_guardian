import { NextRequest, NextResponse } from "next/server";
import {
  completeTotpLogin,
  confirmPendingTotpSetup,
  startPasswordLogin,
  startPendingTotpSetup,
} from "@/lib/auth/login-flow";

export const runtime = "nodejs";

type Body = {
  step?: string;
  username?: string;
  password?: string;
  totp?: string;
  next?: string;
};

export async function POST(request: NextRequest) {
  let body: Body = {};
  const contentType = request.headers.get("content-type") ?? "";
  try {
    if (contentType.includes("application/json")) {
      body = (await request.json()) as Body;
    } else {
      const form = await request.formData();
      body = {
        step: String(form.get("step") ?? ""),
        username: String(form.get("username") ?? ""),
        password: String(form.get("password") ?? ""),
        totp: String(form.get("totp") ?? ""),
        next: String(form.get("next") ?? "/"),
      };
    }
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const step = (body.step ?? "password").trim() || "password";
  const next = String(body.next ?? "/");
  const wantsJson = contentType.includes("application/json");

  const respond = (result: Awaited<ReturnType<typeof startPasswordLogin>>, failStatus: number) => {
    if (wantsJson) {
      return NextResponse.json(result, {
        status: result.ok ? 200 : result.error ? failStatus : 200,
      });
    }
    if (result.ok) {
      const dest = result.next && result.next.startsWith("/") ? result.next : "/";
      return NextResponse.redirect(new URL(dest, request.url), 303);
    }
    return NextResponse.redirect(new URL("/login", request.url), 303);
  };

  if (step === "totp") {
    const result = await completeTotpLogin({
      code: String(body.totp ?? ""),
      next,
    });
    return respond(result, 401);
  }

  if (step === "enroll") {
    const result = await startPendingTotpSetup();
    return respond(result, 401);
  }

  if (step === "enroll-confirm") {
    const result = await confirmPendingTotpSetup({
      code: String(body.totp ?? ""),
      next,
    });
    return respond(result, 401);
  }

  const result = await startPasswordLogin({
    username: String(body.username ?? ""),
    password: String(body.password ?? ""),
    next,
  });
  return respond(result, 401);
}
