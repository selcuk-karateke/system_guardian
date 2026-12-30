import { NextRequest, NextResponse } from "next/server";
import { denyUnlessApiSecret } from "@/lib/api-auth";

export async function withMachineApi(
  request: NextRequest,
  handler: () => Promise<NextResponse>,
): Promise<NextResponse> {
  const denied = denyUnlessApiSecret(request);
  if (denied) return denied;
  try {
    return await handler();
  } catch {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}

export function jsonError(message: string, status: number): NextResponse {
  return NextResponse.json({ error: message }, { status });
}
