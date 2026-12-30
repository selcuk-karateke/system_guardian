import type { servers } from "@/db/schema";
import { resolveCrisisStage } from "@/lib/crisis/stages";
import { serverHasStoredSshSecret } from "@/lib/ssh/target";

export const SERVER_SECRET_FIELDS = [
  "sshPrivateKeyEnc",
  "sshPasswordEnc",
  "coolifyApiTokenEnc",
  "agentTokenHash",
  "backupTriggerCommand",
] as const;

type ServerRow = typeof servers.$inferSelect;

export type PublicServerConfig = {
  sshConfigured: boolean;
  coolifyConfigured: boolean;
  backupConfigured: boolean;
  sshUser: string | null;
  sshPort: number | null;
  coolifyApiUrl: string | null;
  backupPaths: string | null;
  backupMonitoringDir: string | null;
  agentLastSeenAt: string | null;
  agentVersion: string | null;
  hasAgentToken: boolean;
};

export type PublicServerSummary = {
  id: string;
  name: string;
  host: string;
  ipv4: string | null;
  monitorProfile: string;
  status: string;
  crisisStage: number | null;
  cpuPercent: number | null;
  ramPercent: number | null;
  diskPercent: number | null;
  lastCheckAt: string | null;
  openAlertCount: number;
};

export type PublicAlert = {
  id: string;
  serverId: string | null;
  module: string;
  level: string;
  message: string;
  recommendation: string | null;
  crisisStage: number;
  lastSeenAt: string;
  createdAt: string;
  resolvedAt: string | null;
};

export type PublicCheckSummary = {
  id: string;
  serverId: string;
  module: string;
  status: string;
  durationMs: number | null;
  createdAt: string;
  data?: Record<string, unknown>;
};

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function serverConfigFlags(server: ServerRow): PublicServerConfig {
  return {
    sshConfigured: serverHasStoredSshSecret(server),
    coolifyConfigured: Boolean(
      server.coolifyApiUrl?.trim() && server.coolifyApiTokenEnc,
    ),
    backupConfigured: Boolean(
      server.backupPaths?.trim() || server.backupMonitoringDir?.trim(),
    ),
    sshUser: server.sshUser,
    sshPort: server.sshPort,
    coolifyApiUrl: server.coolifyApiUrl,
    backupPaths: server.backupPaths,
    backupMonitoringDir: server.backupMonitoringDir,
    agentLastSeenAt: iso(server.agentLastSeenAt),
    agentVersion: server.agentVersion,
    hasAgentToken: Boolean(server.agentTokenHash),
  };
}

export function toPublicServerIdentity(server: ServerRow) {
  return {
    id: server.id,
    name: server.name,
    host: server.host,
    ipv4: server.ipv4,
    ipv6: server.ipv6,
    monitorProfile: server.monitorProfile,
    isActive: server.isActive,
    createdAt: iso(server.createdAt),
    ...serverConfigFlags(server),
  };
}

export function toPublicServerSummary(row: {
  id: string;
  name: string;
  host: string;
  ipv4: string | null;
  monitorProfile: string;
  status: string;
  crisisStage: number | null;
  cpuPercent: number | null;
  ramPercent: number | null;
  diskPercent: number | null;
  lastCheckAt: Date | null;
  openAlertCount: number;
}): PublicServerSummary {
  return {
    id: row.id,
    name: row.name,
    host: row.host,
    ipv4: row.ipv4,
    monitorProfile: row.monitorProfile,
    status: row.status,
    crisisStage: row.crisisStage,
    cpuPercent: row.cpuPercent,
    ramPercent: row.ramPercent,
    diskPercent: row.diskPercent,
    lastCheckAt: iso(row.lastCheckAt),
    openAlertCount: row.openAlertCount,
  };
}

export function toPublicAlert(row: {
  id: string;
  serverId: string | null;
  module: string;
  level: string;
  message: string;
  recommendation: string | null;
  lastSeenAt: Date;
  createdAt: Date;
  resolvedAt: Date | null;
}): PublicAlert {
  return {
    id: row.id,
    serverId: row.serverId,
    module: row.module,
    level: row.level,
    message: row.message,
    recommendation: row.recommendation,
    crisisStage: resolveCrisisStage(row),
    lastSeenAt: row.lastSeenAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    resolvedAt: iso(row.resolvedAt),
  };
}

export function toPublicCheck(
  row: {
    id: string;
    serverId: string;
    module: string;
    status: string;
    durationMs: number | null;
    createdAt: Date;
    data: Record<string, unknown>;
  },
  full: boolean,
): PublicCheckSummary {
  const summary: PublicCheckSummary = {
    id: row.id,
    serverId: row.serverId,
    module: row.module,
    status: row.status,
    durationMs: row.durationMs,
    createdAt: row.createdAt.toISOString(),
  };
  if (full) summary.data = row.data;
  return summary;
}

export function jsonContainsServerSecrets(payload: unknown): boolean {
  const json = JSON.stringify(payload);
  return SERVER_SECRET_FIELDS.some((field) => json.includes(field));
}
