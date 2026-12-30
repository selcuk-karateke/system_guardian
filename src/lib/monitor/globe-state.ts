import type { CrisisStage } from "@/lib/crisis/stages";

/** Globe HUD presence, fed by live jobs and crisis stage. */
export type GlobeHudState = "idle" | "checking" | "incident";

export const GLOBE_HUD_STATE_LABEL: Record<GlobeHudState, string> = {
  idle: "IDLE",
  checking: "CHECKING",
  incident: "INCIDENT",
};

/**
 * Checking wins while a job is queued/running.
 * Any open crisis stage is an incident; otherwise idle.
 */
export function resolveGlobeHudState(input: {
  crisisStage: CrisisStage | null;
  jobActive: boolean;
}): GlobeHudState {
  if (input.jobActive) return "checking";
  if (input.crisisStage != null) return "incident";
  return "idle";
}
