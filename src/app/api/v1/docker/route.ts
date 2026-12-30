import { NextRequest, NextResponse } from "next/server";
import { jsonError, withMachineApi } from "@/lib/api/v1/http";
import { parseUuid } from "@/lib/api/v1/ids";
import { readMachineDocker } from "@/lib/api/v1/read";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withMachineApi(request, async () => {
    const serverId = parseUuid(request.nextUrl.searchParams.get("serverId"));
    if (!serverId) return jsonError("serverId required", 400);
    const payload = await readMachineDocker(serverId);
    if (!payload) return jsonError("Server not found", 404);
    return NextResponse.json(payload);
  });
}
