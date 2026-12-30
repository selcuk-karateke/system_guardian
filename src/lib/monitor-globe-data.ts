import {
  getGlobalCrisisStage,
  getServerOverview,
} from "@/lib/dashboard-data";
import {
  crisisStageToWallTone,
  type CrisisStage,
} from "@/lib/crisis/stages";
import { buildGlobeTints } from "@/lib/geo/attack-markers";
import { getLatestCheckDataByModule } from "@/lib/monitor-details";
import { displayHostFromServer } from "@/lib/server-scope";
import { listActiveServers } from "@/lib/servers";

export async function loadMonitorGlobeView(serverParam?: string) {
  const serverRows = await listActiveServers().catch(() => []);
  const selectedServerId =
    serverRows.find((s) => s.id === serverParam)?.id ??
    serverRows[0]?.id ??
    "";

  let globalStatus: "healthy" | "warning" | "critical" = "healthy";
  let crisisStage: CrisisStage | null = null;
  let overview: Awaited<ReturnType<typeof getServerOverview>> | null = null;
  let checkData: Record<string, Record<string, unknown>> = {};

  try {
    const [stage, ov, data] = await Promise.all([
      getGlobalCrisisStage(selectedServerId || undefined),
      getServerOverview(selectedServerId || undefined),
      getLatestCheckDataByModule(selectedServerId || undefined),
    ]);
    crisisStage = stage;
    globalStatus = crisisStageToWallTone(crisisStage);
    overview = ov;
    checkData = data;
  } catch {
    /* empty */
  }

  const { hostLabel, hostIp, homeIp } = displayHostFromServer(
    overview?.server,
  );

  const tints = await buildGlobeTints(checkData, { homeIp });

  return {
    serverRows,
    selectedServerId,
    globalStatus,
    crisisStage,
    hostLabel,
    hostIp,
    checkMode: overview?.checkMode ?? "mock",
    ...tints,
  };
}
