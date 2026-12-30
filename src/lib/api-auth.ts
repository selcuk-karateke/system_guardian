import { NextRequest, NextResponse } from "next/server";
import { getApiSecret, isApiEnabled } from "@/lib/auth/config";

export function verifyApiAuth(request: NextRequest): boolean {
  const secret = getApiSecret();
  if (!secret) return false;
  const auth = request.headers.get("authorization");
  return auth === `Bearer ${secret}`;
}

/** 503 if API_SECRET missing, 401 if Bearer is wrong. Null = allowed. */
export function denyUnlessApiSecret(
  request: NextRequest,
): NextResponse | null {
  if (!isApiEnabled()) {
    return NextResponse.json({ error: "API not configured" }, { status: 503 });
  }
  if (!verifyApiAuth(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}
