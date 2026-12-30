"use client";

import { useEffect, useState } from "react";
import { MonitorGlobe } from "@/components/dashboard/monitor-globe";
import type { GlobeTint } from "@/lib/geo/attack-markers";
import type { LiveSkyPayload } from "@/lib/geo/live-sky";

type GlobeStatus = "healthy" | "warning" | "critical";

type GlobeView = {
  status: GlobeStatus;
  attacks: GlobeTint[];
  sessions: GlobeTint[];
  web: GlobeTint[];
  home: GlobeTint | null;
};

const EMPTY: GlobeView = {
  status: "healthy",
  attacks: [],
  sessions: [],
  web: [],
  home: null,
};

const GLOBE_POLL_MS = 30_000;
const SKY_POLL_MS = 30_000;

/** Guardian globe in the HUD core. Reuses MonitorGlobe; no monitor-wall chrome. */
export function HudGlobe({
  alert,
  powerSave,
}: {
  alert: boolean;
  powerSave: boolean;
}) {
  const [view, setView] = useState<GlobeView>(EMPTY);
  const [sky, setSky] = useState<LiveSkyPayload | null>(null);

  useEffect(() => {
    let dead = false;
    const pull = async () => {
      try {
        const res = await fetch("/api/hud/globe", { cache: "no-store" });
        if (!res.ok) return;
        const json = (await res.json()) as GlobeView & { ok?: boolean };
        if (!dead && json.ok !== false) {
          setView({
            status: json.status ?? "healthy",
            attacks: json.attacks ?? [],
            sessions: json.sessions ?? [],
            web: json.web ?? [],
            home: json.home ?? null,
          });
        }
      } catch {
        /* keep last good view */
      }
    };
    void pull();
    const id = window.setInterval(() => void pull(), GLOBE_POLL_MS);
    return () => {
      dead = true;
      window.clearInterval(id);
    };
  }, []);

  useEffect(() => {
    let dead = false;
    const pull = async () => {
      try {
        const res = await fetch("/api/monitor/sky", { cache: "no-store" });
        if (!res.ok) return;
        const json = (await res.json()) as LiveSkyPayload;
        if (!dead) setSky(json);
      } catch {
        /* keep last good / demo fallback */
      }
    };
    void pull();
    const id = window.setInterval(() => void pull(), SKY_POLL_MS);
    return () => {
      dead = true;
      window.clearInterval(id);
    };
  }, []);

  const liveFlights =
    sky?.flightsSource === "live" && sky.flights.length > 0
      ? sky.flights
      : null;
  const liveSatellites =
    sky?.satellitesSource === "live" && sky.satellites.length > 0
      ? sky.satellites
      : null;

  return (
    <MonitorGlobe
      status={alert ? "critical" : view.status}
      powerSave={powerSave}
      interactive={false}
      attackMarkers={view.attacks}
      sessionMarkers={view.sessions}
      webMarkers={view.web}
      homeMarker={view.home}
      liveFlights={liveFlights}
      liveFlightsAt={liveFlights ? (sky?.at ?? null) : null}
      liveSatellites={liveSatellites}
    />
  );
}
