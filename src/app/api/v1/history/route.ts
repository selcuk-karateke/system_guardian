import { NextRequest, NextResponse } from "next/server";
import { jsonError, withMachineApi } from "@/lib/api/v1/http";
import { parseFlag, parseModuleId, parseUuid } from "@/lib/api/v1/ids";
import { readMachineHistory } from "@/lib/api/v1/read";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withMachineApi(request, async () => {
    const params = request.nextUrl.searchParams;
    const toParam = params.get("to");
    const fromParam = params.get("from");
    const to = toParam ? new Date(toParam) : new Date();
    const from = fromParam
      ? new Date(fromParam)
      : new Date(to.getTime() - 7 * 86400000);

    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      return jsonError("Invalid from/to", 400);
    }

    const serverRaw = params.get("serverId") ?? params.get("server");
    const serverId = serverRaw ? parseUuid(serverRaw) : undefined;
    if (serverRaw && !serverId) return jsonError("Invalid serverId", 400);

    const moduleRaw = params.get("module");
    const moduleId = moduleRaw ? parseModuleId(moduleRaw) : undefined;
    if (moduleRaw && !moduleId) return jsonError("Invalid module", 400);

    const mode = params.get("mode") === "point" ? "point" : "range";

    const payload = await readMachineHistory({
      from,
      to,
      module: moduleId ?? undefined,
      serverId: serverId ?? undefined,
      mode,
      full: parseFlag(params.get("full")),
    });
    return NextResponse.json(payload);
  });
}
