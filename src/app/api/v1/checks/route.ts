import { NextRequest, NextResponse } from "next/server";
import { jsonError, withMachineApi } from "@/lib/api/v1/http";
import { parseFlag, parseModuleId, parseUuid } from "@/lib/api/v1/ids";
import { readMachineChecks } from "@/lib/api/v1/read";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withMachineApi(request, async () => {
    const serverRaw = request.nextUrl.searchParams.get("serverId");
    const serverId = serverRaw ? parseUuid(serverRaw) : undefined;
    if (serverRaw && !serverId) return jsonError("Invalid serverId", 400);

    const moduleRaw = request.nextUrl.searchParams.get("module");
    const moduleId = moduleRaw ? parseModuleId(moduleRaw) : undefined;
    if (moduleRaw && !moduleId) return jsonError("Invalid module", 400);

    const payload = await readMachineChecks({
      serverId: serverId ?? undefined,
      module: moduleId ?? undefined,
      full: parseFlag(request.nextUrl.searchParams.get("full")),
    });
    return NextResponse.json(payload);
  });
}
