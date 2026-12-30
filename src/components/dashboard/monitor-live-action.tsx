"use client";

import { useEffect, useState } from "react";
import type { CrisisStage } from "@/lib/crisis/stages";
import type { BackgroundJob, JobKind } from "@/lib/jobs/types";
import {
  GLOBE_HUD_STATE_LABEL,
  resolveGlobeHudState,
} from "@/lib/monitor/globe-state";
import { useMonitorPowerSave } from "./monitor-power-save";

function actionWord(kind: JobKind): string {
  if (kind === "trivy_scan" || kind === "trivy_batch") return "SCAN";
  if (kind === "backup") return "BACKUP";
  if (kind === "redeploy") return "DEPLOY";
  if (kind === "docker_refresh") return "INVENTORY";
  return "CHECK";
}

function useLiveGlobeJob(): BackgroundJob | null {
  const [job, setJob] = useState<BackgroundJob | null>(null);
  const powerSave = useMonitorPowerSave();

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      let delay = powerSave ? 15_000 : 12_000;
      try {
        const res = await fetch("/api/jobs", { cache: "no-store" });
        if (res.ok && !cancelled) {
          const data = (await res.json()) as {
            ok: boolean;
            jobs: BackgroundJob[];
          };
          if (data.ok) {
            const live = data.jobs.find(
              (j) => j.status === "queued" || j.status === "running",
            );
            setJob(live ?? null);
            if (live) delay = powerSave ? 15_000 : 2000;
          }
        }
      } catch {
        /* ignore */
      }
      if (!cancelled) timer = setTimeout(tick, delay);
    };
    void tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [powerSave]);

  return job;
}

/** Compact globe HUD state: IDLE / CHECKING / INCIDENT, plus job action. */
export function MonitorGlobeHudState({
  crisisStage,
}: {
  crisisStage: CrisisStage | null;
}) {
  const job = useLiveGlobeJob();
  const state = resolveGlobeHudState({
    crisisStage,
    jobActive: job != null,
  });

  return (
    <>
      <span
        className={`monitor-globe-state monitor-globe-state--${state}`}
        title={
          state === "incident" && crisisStage != null
            ? `Crisis S${crisisStage}`
            : GLOBE_HUD_STATE_LABEL[state]
        }
      >
        {" "}
        · {GLOBE_HUD_STATE_LABEL[state]}
      </span>
      {job ? (
        <span className="monitor-live-action" title={job.label}>
          {" "}
          · {actionWord(job.kind)}
        </span>
      ) : null}
    </>
  );
}
