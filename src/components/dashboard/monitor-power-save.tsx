"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  readMonitorPowerSave,
  subscribeMonitorPowerSave,
  writeMonitorPowerSave,
} from "@/lib/monitor/power-save";

function applyPowerSaveDom(enabled: boolean) {
  if (typeof document === "undefined") return;
  if (enabled) document.documentElement.dataset.monitorPowerSave = "1";
  else delete document.documentElement.dataset.monitorPowerSave;
}

export function useMonitorPowerSave(): boolean {
  const enabled = useSyncExternalStore(
    subscribeMonitorPowerSave,
    readMonitorPowerSave,
    () => false,
  );

  useEffect(() => {
    applyPowerSaveDom(enabled);
  }, [enabled]);

  return enabled;
}

export function MonitorPowerSaveToggle({ className }: { className?: string }) {
  const enabled = useMonitorPowerSave();

  return (
    <button
      type="button"
      className={className}
      aria-pressed={enabled}
      title="Stromsparmodus: weniger Animation, langsamere Live-Updates"
      onClick={() => writeMonitorPowerSave(!enabled)}
    >
      {enabled ? "Spar an" : "Spar"}
    </button>
  );
}
