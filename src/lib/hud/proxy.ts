import { NextRequest, NextResponse } from "next/server";
import {
  clientAddressFromHeaders,
  requireGatewayIdentity,
} from "@/lib/access/identity";
import { requireApiSession } from "@/lib/auth/require-role";
import {
  getOpenClawGatewayOrigin,
  getOpenClawGatewayUrl,
} from "@/lib/openclaw/config";
import {
  callOpenClawRpc,
  OpenClawGatewayError,
} from "@/lib/openclaw/gateway";

export async function withHudGateway(
  request: NextRequest,
  run: (ctx: {
    identityEmail: string;
    rpc: (
      method: string,
      params: Record<string, unknown>,
    ) => Promise<unknown>;
  }) => Promise<NextResponse>,
): Promise<NextResponse> {
  const session = await requireApiSession();
  if (!session.ok) return session.response;

  const identity = await requireGatewayIdentity(request.headers);
  if (!identity.ok) {
    return NextResponse.json(
      { error: identity.error },
      { status: identity.status },
    );
  }

  const clientAddress = clientAddressFromHeaders(request.headers);
  if (!clientAddress) {
    return NextResponse.json(
      { error: "Client-Adresse fehlt" },
      { status: 400 },
    );
  }

  try {
    return await run({
      identityEmail: identity.identity.email,
      rpc: (method, params) =>
        callOpenClawRpc({
          identity: identity.identity,
          clientAddress,
          method,
          params,
        }),
    });
  } catch (err) {
    if (err instanceof OpenClawGatewayError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: "Chat-Schnittstelle nicht erreichbar" },
      { status: 502 },
    );
  }
}

export function hudRuntimeStatus() {
  return {
    gatewayConfigured: Boolean(
      getOpenClawGatewayUrl() && getOpenClawGatewayOrigin(),
    ),
  };
}
