import { NextRequest, NextResponse } from "next/server";
import { jsonError, withMachineApi } from "@/lib/api/v1/http";
import { parseUuid } from "@/lib/api/v1/ids";
import { readMachineAlert } from "@/lib/api/v1/read";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  return withMachineApi(request, async () => {
    const { id: raw } = await ctx.params;
    const id = parseUuid(raw);
    if (!id) return jsonError("Invalid alert id", 400);
    const payload = await readMachineAlert(id);
    if (!payload) return jsonError("Alert not found", 404);
    return NextResponse.json(payload);
  });
}
