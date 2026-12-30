import { NextRequest, NextResponse } from "next/server";
import {
  getFreshAgentLive,
  toMonitorLivePayload,
} from "@/lib/agent/ingest";
import { AGENT_FRESH_MS } from "@/lib/agent/types";
import { requireApiSession } from "@/lib/auth/require-role";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Fresh agent snapshot for monitor Load/RAM/Disk + egress/talker.
 * Short-lived JSON snapshot. Monitor wall prefers `/api/monitor/live/stream`.
 */
export async function GET(req: NextRequest) {
  const gate = await requireApiSession();
  if (!gate.ok) return gate.response;

  const serverId = req.nextUrl.searchParams.get("serverId")?.trim();
  if (!serverId) {
    return NextResponse.json(
      { ok: false, error: "serverId required" },
      { status: 400 },
    );
  }

  const live = await getFreshAgentLive(serverId, AGENT_FRESH_MS);
  return NextResponse.json(toMonitorLivePayload(live));
}
