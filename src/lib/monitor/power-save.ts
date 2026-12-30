/** Monitor wall power-save preference (per browser). */

export const MONITOR_POWER_SAVE_STORAGE_KEY = "sg-monitor-power-save";
export const MONITOR_POWER_SAVE_EVENT = "sg-monitor-power-save";

let memory: boolean | null = null;

export function parseMonitorPowerSave(
  raw: string | null | undefined,
): boolean {
  const v = (raw ?? "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "on";
}

export function readMonitorPowerSave(): boolean {
  if (memory != null) return memory;
  if (typeof window === "undefined") return false;
  try {
    memory = parseMonitorPowerSave(
      window.localStorage.getItem(MONITOR_POWER_SAVE_STORAGE_KEY),
    );
    return memory;
  } catch {
    memory = false;
    return memory;
  }
}

export function writeMonitorPowerSave(enabled: boolean): void {
  memory = enabled;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      MONITOR_POWER_SAVE_STORAGE_KEY,
      enabled ? "1" : "0",
    );
  } catch {
    /* private mode */
  }
  window.dispatchEvent(
    new CustomEvent(MONITOR_POWER_SAVE_EVENT, { detail: { enabled } }),
  );
}

export function subscribeMonitorPowerSave(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = () => onChange();
  window.addEventListener(MONITOR_POWER_SAVE_EVENT, handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener(MONITOR_POWER_SAVE_EVENT, handler);
    window.removeEventListener("storage", handler);
  };
}
