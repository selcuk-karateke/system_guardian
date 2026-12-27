import { NextRequest, NextResponse } from "next/server";
import { isAuthEnabled, isProductionRuntime } from "@/lib/auth/config";
import { decideRequestGate } from "@/lib/auth/gate";
import { verifySessionToken, SESSION_COOKIE } from "@/lib/auth/session";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hasNextAction = request.headers.has("next-action");
  const user = await verifySessionToken(
    request.cookies.get(SESSION_COOKIE)?.value,
  );

  const decision = decideRequestGate({
    pathname,
    hasNextAction,
    hasSession: Boolean(user),
    authEnabled: isAuthEnabled(),
    production: isProductionRuntime(),
  });

  if (decision.type === "allow") {
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-sg-pathname", pathname);
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  if (decision.type === "misconfigured") {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Auth not configured" },
        { status: 503 },
      );
    }
    return new NextResponse("Auth not configured", { status: 503 });
  }

  if (decision.type === "unauthorized") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const login = new URL("/login", request.url);
  login.searchParams.set("next", decision.next);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
