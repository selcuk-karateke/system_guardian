import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/require-role";
import {
  getGlobalCrisisStage,
  getRecentAlerts,
  getServersWithStatus,
} from "@/lib/dashboard-data";
import { hudRuntimeStatus } from "@/lib/hud/proxy";

/** Guardian ops snapshot for the command centre. Session only; no gateway call. */
export async function GET() {
  const session = await requireApiSession();
  if (!session.ok) return session.response;

  try {
    const [servers, alerts, crisisStage] = await Promise.all([
      getServersWithStatus(),
      getRecentAlerts(12),
      getGlobalCrisisStage(),
    ]);
    return NextResponse.json({
      ok: true,
      crisisStage,
      gatewayConfigured: hudRuntimeStatus().gatewayConfigured,
      servers: servers.map((server) => ({
        id: server.id,
        name: server.name,
        host: server.host,
        status: server.status,
        crisisStage: server.crisisStage,
        openAlertCount: server.openAlertCount,
        cpuPercent: server.cpuPercent,
        ramPercent: server.ramPercent,
      })),
      alerts: alerts.map((alert) => ({
        id: alert.id,
        level: alert.level,
        module: alert.module,
        message: alert.message,
        createdAt: alert.createdAt.toISOString(),
      })),
    });
  } catch {
    return NextResponse.json(
      { error: "Lage nicht erreichbar" },
      { status: 503 },
    );
  }
}
