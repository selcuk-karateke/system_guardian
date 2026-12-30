const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const MODULE_RE = /^[a-z0-9_]{1,64}$/;

export function parseUuid(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return UUID_RE.test(trimmed) ? trimmed : null;
}

export function parseModuleId(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return MODULE_RE.test(trimmed) ? trimmed : null;
}

export function parseLimit(
  raw: string | null | undefined,
  fallback: number,
  max: number,
): number {
  if (raw == null || raw.trim() === "") return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(n, max);
}

export function parseFlag(
  raw: string | null | undefined,
  fallback = false,
): boolean {
  if (raw == null || raw.trim() === "") return fallback;
  const v = raw.trim().toLowerCase();
  if (v === "1" || v === "true" || v === "yes") return true;
  if (v === "0" || v === "false" || v === "no") return false;
  return fallback;
}
