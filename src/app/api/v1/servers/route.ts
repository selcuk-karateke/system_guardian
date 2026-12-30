import { NextRequest, NextResponse } from "next/server";
import { withMachineApi } from "@/lib/api/v1/http";
import { readMachineServers } from "@/lib/api/v1/read";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withMachineApi(request, async () => {
    return NextResponse.json(await readMachineServers());
  });
}
