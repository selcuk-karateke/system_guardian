/** Local uptime interpolation for the monitor wall. */

export function interpolateUptimeSec(
  baseSec: number,
  sampledAtMs: number,
  nowMs: number,
): number {
  if (!Number.isFinite(baseSec) || baseSec < 0) return 0;
  const elapsedSec = Math.max(0, (nowMs - sampledAtMs) / 1000);
  return baseSec + elapsedSec;
}

/**
 * Wall format with enough precision that local ticks are visible.
 * Days keep minutes; under one hour also shows seconds.
 */
export function formatMonitorUptime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}
