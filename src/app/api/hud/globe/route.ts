import { NextRequest, NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/require-role";
import { loadMonitorGlobeView } from "@/lib/monitor-globe-data";

/** Same globe markers as /monitor/globe. Session only; no gateway call. */
export async function GET(request: NextRequest) {
  const session = await requireApiSession();
  if (!session.ok) return session.response;

  try {
    const server = request.nextUrl.searchParams.get("server") ?? undefined;
    const view = await loadMonitorGlobeView(server);
    return NextResponse.json({
      ok: true,
      status: view.globalStatus,
      attacks: view.attacks,
      sessions: view.sessions,
      web: view.web,
      home: view.home,
    });
  } catch {
    return NextResponse.json(
      { error: "Globus nicht erreichbar" },
      { status: 503 },
    );
  }
}
