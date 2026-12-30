import { NextRequest, NextResponse } from "next/server";
import { jsonError, withMachineApi } from "@/lib/api/v1/http";
import { parseFlag, parseLimit, parseUuid } from "@/lib/api/v1/ids";
import { readMachineAlerts } from "@/lib/api/v1/read";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withMachineApi(request, async () => {
    const serverRaw = request.nextUrl.searchParams.get("serverId");
    const serverId = serverRaw ? parseUuid(serverRaw) : undefined;
    if (serverRaw && !serverId) return jsonError("Invalid serverId", 400);

    const payload = await readMachineAlerts({
      serverId: serverId ?? undefined,
      includeInfo: parseFlag(request.nextUrl.searchParams.get("includeInfo")),
      open: parseFlag(request.nextUrl.searchParams.get("open"), true),
      limit: parseLimit(request.nextUrl.searchParams.get("limit"), 50, 100),
    });
    return NextResponse.json(payload);
  });
}
