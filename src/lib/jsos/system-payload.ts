import type { DiskUsageSnapshot, DfMount } from "@/lib/checks/disk-storage";
import { rootMountUsage } from "@/lib/checks/disk-storage";

export type HudPoint = { at: number; value: number };

export type HudSystemSummary = {
  cores: number;
  memory: { total?: number; used?: number };
  disk: {
    mount: string;
    total: number;
    free: number;
    used: number;
    usedDeltaBytes?: number | null;
  } | null;
  uptimeSec: number;
  cpu: HudPoint[];
  ram: HudPoint[];
  diskUsed: HudPoint[];
};

export type HudDiskRow = {
  mount: string;
  fs: string;
  total: number;
  free: number;
  used: number;
  usedDeltaBytes?: number | null;
};

export type HudTopPath = {
  path: string;
  bytes: number;
  deltaBytes: number | null;
};

export type HudSystemPart = {
  host: string;
  uptimeSec: number;
  cpu: { pct?: number; cores: number; model?: string; load: number[] };
  memory: {
    total?: number;
    used?: number;
    available?: number;
    cache?: number;
    free?: number;
    swapTotal?: number;
    swapUsed?: number;
  };
  disks: HudDiskRow[];
  diskHistory: { at: number; used: Record<string, number> }[];
  topPaths: HudTopPath[];
};

export type HudHealthData = {
  cpuPercent?: number;
  cpuCores?: number;
  ramPercent?: number;
  ramTotalBytes?: number;
  ramUsedBytes?: number;
  ramAvailableBytes?: number;
  diskPercent?: number;
  uptimeSeconds?: number;
  hostname?: string | null;
  cpuModel?: string | null;
  loadAvg?: Array<string | number | null | undefined>;
  filesystems?: DfMount[];
  diskUsage?: DiskUsageSnapshot | null;
};

export type HudMetricsRow = {
  cpuPercent?: number | null;
  ramPercent?: number | null;
  diskPercent?: number | null;
  cpuCores?: number | null;
  uptimeSeconds?: number | null;
  loadAvg1?: string | null;
  loadAvg5?: string | null;
  loadAvg15?: string | null;
  swapPercent?: number | null;
  createdAt?: Date | string | null;
};

function asNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function loadTriple(health: HudHealthData | null, metrics: HudMetricsRow | null): number[] {
  const fromHealth = (health?.loadAvg ?? []).map((v) => asNumber(v) ?? 0);
  if (fromHealth.length >= 3) return fromHealth.slice(0, 3);
  return [
    asNumber(metrics?.loadAvg1) ?? 0,
    asNumber(metrics?.loadAvg5) ?? 0,
    asNumber(metrics?.loadAvg15) ?? 0,
  ];
}

function mountsFromHealth(health: HudHealthData | null): HudDiskRow[] {
  const usage = health?.diskUsage?.mounts;
  if (usage?.length) {
    return usage.map((m) => ({
      mount: m.mountedOn,
      fs: m.filesystem,
      total: m.sizeBytes,
      free: m.availBytes,
      used: m.usedBytes,
      usedDeltaBytes: m.usedDeltaBytes,
    }));
  }
  return (health?.filesystems ?? [])
    .filter((m) => m.sizeBytes != null && m.usedBytes != null && m.availBytes != null)
    .map((m) => ({
      mount: m.mountedOn,
      fs: m.filesystem,
      total: m.sizeBytes!,
      free: m.availBytes!,
      used: m.usedBytes!,
      usedDeltaBytes: m.usedDeltaBytes,
    }));
}

function historyFromMetrics(
  rows: HudMetricsRow[],
): { cpu: HudPoint[]; ram: HudPoint[]; diskUsed: HudPoint[] } {
  const ordered = [...rows].reverse();
  const cpu: HudPoint[] = [];
  const ram: HudPoint[] = [];
  const diskUsed: HudPoint[] = [];
  for (const row of ordered) {
    const at =
      row.createdAt instanceof Date
        ? row.createdAt.getTime()
        : row.createdAt
          ? Date.parse(String(row.createdAt))
          : Date.now();
    if (row.cpuPercent != null) cpu.push({ at, value: row.cpuPercent });
    if (row.ramPercent != null) ram.push({ at, value: row.ramPercent });
    if (row.diskPercent != null) diskUsed.push({ at, value: row.diskPercent });
  }
  return { cpu, ram, diskUsed };
}

function previousDiskHistory(
  health: HudHealthData | null,
): { at: number; used: Record<string, number> }[] {
  const usage = health?.diskUsage;
  if (!usage?.previousAt || !usage.mounts.length) return [];
  const at = Date.parse(usage.previousAt);
  if (!Number.isFinite(at)) return [];
  const used: Record<string, number> = {};
  for (const m of usage.mounts) {
    if (m.usedDeltaBytes == null) continue;
    used[m.mountedOn] = m.usedBytes - m.usedDeltaBytes;
  }
  if (!Object.keys(used).length) return [];
  return [{ at, used }];
}

export function buildHudSystemPayload(input: {
  host: string;
  health: HudHealthData | null;
  metrics: HudMetricsRow | null;
  history?: HudMetricsRow[];
}): { summary: HudSystemSummary; part: HudSystemPart } {
  const { host, health, metrics } = input;
  const disks = mountsFromHealth(health);
  const root = rootMountUsage(
    disks.map((d) => ({
      mountedOn: d.mount,
      sizeBytes: d.total,
      usedBytes: d.used,
      availBytes: d.free,
    })),
  );
  const curves = historyFromMetrics(input.history ?? []);
  const cores =
    asNumber(health?.cpuCores) ?? asNumber(metrics?.cpuCores) ?? 0;
  const ramTotal = asNumber(health?.ramTotalBytes);
  const ramUsed = asNumber(health?.ramUsedBytes);
  const ramAvailable = asNumber(health?.ramAvailableBytes);
  const topPaths = (health?.diskUsage?.topBySize ?? [])
    .filter((p) => p.bytes != null)
    .slice(0, 8)
    .map((p) => ({
      path: p.path,
      bytes: p.bytes!,
      deltaBytes: p.deltaBytes,
    }));

  const rootDelta =
    disks.find((d) => d.mount === (root?.mount ?? "/"))?.usedDeltaBytes ?? null;

  const summary: HudSystemSummary = {
    cores,
    memory: {
      ...(ramTotal != null ? { total: ramTotal } : {}),
      ...(ramUsed != null ? { used: ramUsed } : {}),
    },
    disk: root ? { ...root, usedDeltaBytes: rootDelta } : null,
    uptimeSec:
      asNumber(health?.uptimeSeconds) ?? asNumber(metrics?.uptimeSeconds) ?? 0,
    cpu: curves.cpu,
    ram: curves.ram,
    diskUsed: curves.diskUsed,
  };

  const part: HudSystemPart = {
    host: health?.hostname || host,
    uptimeSec:
      asNumber(health?.uptimeSeconds) ?? asNumber(metrics?.uptimeSeconds) ?? 0,
    cpu: {
      pct: asNumber(health?.cpuPercent) ?? asNumber(metrics?.cpuPercent),
      cores,
      model: health?.cpuModel ?? undefined,
      load: loadTriple(health, metrics),
    },
    memory: {
      ...(ramTotal != null ? { total: ramTotal } : {}),
      ...(ramUsed != null ? { used: ramUsed } : {}),
      ...(ramAvailable != null
        ? { available: ramAvailable }
        : ramTotal != null && ramUsed != null
          ? { available: Math.max(0, ramTotal - ramUsed) }
          : {}),
      ...(ramTotal != null && ramUsed != null
        ? { free: Math.max(0, ramTotal - ramUsed) }
        : {}),
    },
    disks,
    diskHistory: previousDiskHistory(health),
    topPaths,
  };

  return { summary, part };
}
