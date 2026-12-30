import {
  getAlertById,
  getAllModuleStatuses,
  getGlobalCrisisStage,
  getGlobalStatus,
  getLastCheckTime,
  getLatestCheckByModule,
  getRecentAlerts,
  getServerOverview,
  getServersWithStatus,
} from "@/lib/dashboard-data";
import { getServerById } from "@/lib/servers";
import {
  getFreshAgentLive,
  toMonitorLivePayload,
} from "@/lib/agent/ingest";
import { AGENT_FRESH_MS } from "@/lib/agent/types";
import { buildDockerInventoryGroups } from "@/lib/docker/inventory";
import {
  getAlertsInRange,
  getChangeEventsInRange,
  getCheckRunsInRange,
  getPointInTimeChecks,
} from "@/lib/history/timeline";
import { hasActiveJobs, listJobs } from "@/lib/jobs/store";
import {
  toPublicAlert,
  toPublicCheck,
  toPublicServerIdentity,
  toPublicServerSummary,
} from "@/lib/api/v1/dto";

type DockerContainer = {
  Names: string;
  Image?: string;
  Status: string;
  State: string;
  displayName?: string;
  coolify?: {
    projectName?: string;
    environmentName?: string;
    fqdn?: string;
    type?: string;
  };
};

export async function readMachineStatus() {
  const [status, lastCheck, crisisStage, servers] = await Promise.all([
    getGlobalStatus(),
    getLastCheckTime(),
    getGlobalCrisisStage(),
    getServersWithStatus(),
  ]);
  return {
    ok: true as const,
    status,
    crisisStage,
    lastCheck: lastCheck?.toISOString() ?? null,
    checkMode: process.env.CHECK_MODE ?? "mock",
    servers: servers.map(toPublicServerSummary),
  };
}

export async function readMachineServers() {
  const servers = await getServersWithStatus();
  return { ok: true as const, servers: servers.map(toPublicServerSummary) };
}

export async function readMachineServer(id: string) {
  const server = await getServerById(id);
  if (!server || !server.isActive) return null;

  const [overview, modules] = await Promise.all([
    getServerOverview(id),
    getAllModuleStatuses(id),
  ]);

  const metrics = overview.metrics
    ? {
        cpuPercent: overview.metrics.cpuPercent,
        ramPercent: overview.metrics.ramPercent,
        diskPercent: overview.metrics.diskPercent,
        loadAvg1: overview.metrics.loadAvg1,
        uptimeSeconds: overview.metrics.uptimeSeconds,
        createdAt: overview.metrics.createdAt.toISOString(),
      }
    : null;

  return {
    ok: true as const,
    server: toPublicServerIdentity(server),
    status: overview.status,
    checkMode: overview.checkMode,
    moduleStatus: overview.moduleStatus,
    docker: overview.docker,
    coolify: overview.coolify,
    backups: overview.backups,
    ssl: overview.ssl,
    metrics,
    modules: modules.map((row) => ({
      module: row.module,
      status: row.status,
      at: row.at?.toISOString() ?? null,
    })),
  };
}

export async function readMachineAlerts(opts: {
  serverId?: string;
  includeInfo: boolean;
  open: boolean;
  limit: number;
}) {
  if (opts.open) {
    const rows = await getRecentAlerts(opts.limit, {
      includeInfo: opts.includeInfo,
      serverId: opts.serverId,
    });
    return { ok: true as const, alerts: rows.map(toPublicAlert) };
  }

  const to = new Date();
  const from = new Date(to.getTime() - 7 * 86400000);
  const rows = await getAlertsInRange({
    from,
    to,
    serverId: opts.serverId,
  });
  const filtered = opts.includeInfo
    ? rows
    : rows.filter((row) => row.level !== "info");
  return {
    ok: true as const,
    alerts: filtered.slice(0, opts.limit).map(toPublicAlert),
  };
}

export async function readMachineAlert(id: string) {
  const row = await getAlertById(id);
  if (!row) return null;
  return { ok: true as const, alert: toPublicAlert(row) };
}

export async function readMachineChecks(opts: {
  serverId?: string;
  module?: string;
  full: boolean;
}) {
  if (opts.module) {
    const row = await getLatestCheckByModule(opts.module, opts.serverId);
    return {
      ok: true as const,
      checks: row ? [toPublicCheck(row, opts.full)] : [],
    };
  }

  const modules = await getAllModuleStatuses(opts.serverId);
  if (!opts.full) {
    return {
      ok: true as const,
      checks: modules.map((row) => ({
        module: row.module,
        status: row.status,
        at: row.at?.toISOString() ?? null,
      })),
    };
  }

  const checks = [];
  for (const row of modules) {
    const latest = await getLatestCheckByModule(row.module, opts.serverId);
    if (latest) checks.push(toPublicCheck(latest, true));
  }
  return { ok: true as const, checks };
}

export async function readMachineDocker(serverId: string) {
  const server = await getServerById(serverId);
  if (!server || !server.isActive) return null;

  const docker = await getLatestCheckByModule("docker", serverId);
  const containers =
    (docker?.data as { containers?: DockerContainer[] } | undefined)
      ?.containers ?? [];
  const groups = buildDockerInventoryGroups(containers);

  return {
    ok: true as const,
    serverId,
    checkedAt: docker?.createdAt.toISOString() ?? null,
    status: docker?.status ?? "unknown",
    groups,
  };
}

export async function readMachineLive(serverId: string) {
  const server = await getServerById(serverId);
  if (!server || !server.isActive) return null;
  const live = await getFreshAgentLive(serverId, AGENT_FRESH_MS);
  return { serverId, ...toMonitorLivePayload(live) };
}

export function readMachineJobs() {
  return {
    ok: true as const,
    active: hasActiveJobs(),
    jobs: listJobs(),
  };
}

export async function readMachineHistory(opts: {
  from: Date;
  to: Date;
  module?: string;
  serverId?: string;
  mode: "range" | "point";
  full: boolean;
}) {
  const filters = {
    from: opts.from,
    to: opts.to,
    module: opts.module,
    serverId: opts.serverId,
  };

  if (opts.mode === "point") {
    const point = await getPointInTimeChecks(opts.to, opts.serverId);
    return {
      ok: true as const,
      mode: "point" as const,
      at: opts.to.toISOString(),
      checks: point.map((row) => toPublicCheck(row, opts.full)),
    };
  }

  const [checks, changes, alerts] = await Promise.all([
    getCheckRunsInRange(filters),
    getChangeEventsInRange(filters),
    getAlertsInRange(filters),
  ]);

  return {
    ok: true as const,
    mode: "range" as const,
    from: opts.from.toISOString(),
    to: opts.to.toISOString(),
    module: opts.module ?? null,
    server: opts.serverId ?? null,
    checks: checks.map((row) => toPublicCheck(row, opts.full)),
    changes: changes.map((row) => ({
      id: row.id,
      serverId: row.serverId,
      category: row.category,
      changeType: row.changeType,
      entityKey: row.entityKey,
      previousValue: row.previousValue,
      newValue: row.newValue,
      createdAt: row.createdAt.toISOString(),
    })),
    alerts: alerts.map(toPublicAlert),
  };
}
