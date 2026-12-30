import { NextRequest, NextResponse } from "next/server";
import { requireGatewayIdentity } from "@/lib/access/identity";
import { requireApiSession } from "@/lib/auth/require-role";
import { hudRuntimeStatus } from "@/lib/hud/proxy";

/** Local HUD readiness. Does not open a Gateway connection. */
export async function GET(request: NextRequest) {
  const session = await requireApiSession();
  if (!session.ok) return session.response;

  const identity = await requireGatewayIdentity(request.headers);
  const runtime = hudRuntimeStatus();
  return NextResponse.json({
    ok: identity.ok && runtime.gatewayConfigured,
    gatewayConfigured: runtime.gatewayConfigured,
    identity: identity.ok ? identity.identity.email : null,
    error: identity.ok ? null : identity.error,
  });
}
