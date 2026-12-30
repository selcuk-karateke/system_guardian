import { NextRequest, NextResponse } from "next/server";
import { withHudGateway } from "@/lib/hud/proxy";
import { normalizeHudSessions } from "@/lib/openclaw/messages";

export async function GET(request: NextRequest) {
  return withHudGateway(request, async ({ identityEmail, rpc }) => {
    const payload = await rpc("sessions.list", {
      limit: 60,
      ownerFirst: true,
    });
    return NextResponse.json({
      ok: true,
      identity: identityEmail,
      sessions: normalizeHudSessions(payload),
    });
  });
}
