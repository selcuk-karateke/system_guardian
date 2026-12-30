/** SSE helpers for monitor live vitals. */

export const LIVE_STREAM_MIN_MS = 2_000;
export const LIVE_STREAM_MAX_MS = 300_000;
export const LIVE_STREAM_DEFAULT_MS = 5_000;
export const LIVE_STREAM_POWER_SAVE_MIN_MS = 15_000;

export function clampLiveStreamIntervalMs(
  raw: string | number | null | undefined,
  fallback = LIVE_STREAM_DEFAULT_MS,
): number {
  const n = typeof raw === "number" ? raw : Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(LIVE_STREAM_MAX_MS, Math.max(LIVE_STREAM_MIN_MS, Math.round(n)));
}

export function liveStreamIntervalForClient(
  egressMs: number,
  powerSave: boolean,
): number {
  const base = clampLiveStreamIntervalMs(egressMs);
  if (!powerSave) return base;
  return Math.max(base, LIVE_STREAM_POWER_SAVE_MIN_MS);
}

export function encodeSseData(payload: unknown): string {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

export function encodeSseComment(comment: string): string {
  return `: ${comment.replace(/\n/g, " ")}\n\n`;
}
