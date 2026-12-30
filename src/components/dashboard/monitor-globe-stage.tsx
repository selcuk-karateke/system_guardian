"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { MonitorGlobe, type MonitorGlobeHandle } from "./monitor-globe";
import { MonitorGlobeHudState } from "./monitor-live-action";
import type { CrisisStage } from "@/lib/crisis/stages";
import { MonitorMatrixRain } from "./monitor-matrix-rain";
import { MonitorModeSwitch } from "./monitor-mode-switch";
import { MonitorPowerSaveToggle } from "./monitor-power-save";
import {
  MonitorRingEq,
  type MonitorRingEqHandle,
} from "./monitor-ring-eq";
import type { GlobeTint } from "@/lib/geo/attack-markers";
import type { LiveSkyPayload } from "@/lib/geo/live-sky";
import { GlobeAudioTap } from "@/lib/audio/globe-audio";

/** Half-circle spectrum; draw mirrors left/right (~3° visual steps). */
const EQ_BARS = 60;

type Props = {
  globalStatus: "healthy" | "warning" | "critical";
  crisisStage: CrisisStage | null;
  hostLabel: string;
  hostIp: string;
  checkMode: string;
  attackMarkers?: GlobeTint[];
  sessionMarkers?: GlobeTint[];
  webMarkers?: GlobeTint[];
  homeMarker?: GlobeTint | null;
};

/** Client poll — sats re-propagate locally; OpenSky is server-cached/backed-off. */
const SKY_POLL_MS = 30_000;

const LAYERS = [
  { id: "cable", label: "Kabel", title: "Seekabel", key: "cables" as const },
  { id: "pipe", label: "Pipelines", title: "Öl/Gas", key: "pipelines" as const },
  {
    id: "plate",
    label: "Platten",
    title: "Tektonik · Grenzen",
    key: "plates" as const,
  },
  {
    id: "flight",
    label: "Flieger",
    title: "~10 km",
    key: "flights" as const,
  },
  {
    id: "sat",
    label: "Orbit",
    title: "LEO · MEO · GEO",
    key: "sats" as const,
  },
  {
    id: "astro",
    label: "Sonne",
    title: "Sonne/Mond · Richtung",
    key: "astro" as const,
  },
] as const;

export function MonitorGlobeStage({
  globalStatus,
  crisisStage,
  hostLabel,
  hostIp,
  checkMode,
  attackMarkers = [],
  sessionMarkers = [],
  webMarkers = [],
  homeMarker = null,
}: Props) {
  const globeRef = useRef<MonitorGlobeHandle>(null);
  const eqRef = useRef<MonitorRingEqHandle>(null);
  const spectrumRef = useRef(new Float32Array(EQ_BARS));
  const [viewportLabel, setViewportLabel] = useState("");
  const [showCables, setShowCables] = useState(true);
  const [showPipelines, setShowPipelines] = useState(true);
  const [showPlates, setShowPlates] = useState(true);
  const [showSats, setShowSats] = useState(true);
  const [showFlights, setShowFlights] = useState(true);
  const [showAstro, setShowAstro] = useState(true);
  const [audioOn, setAudioOn] = useState(false);
  const [audioErr, setAudioErr] = useState<string | null>(null);
  const [sky, setSky] = useState<LiveSkyPayload | null>(null);
  const audioTapRef = useRef<GlobeAudioTap | null>(null);

  useEffect(() => {
    let dead = false;
    const pull = async () => {
      try {
        const res = await fetch("/api/monitor/sky", { cache: "no-store" });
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

  useEffect(() => {
    const update = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const dpr = Math.round((window.devicePixelRatio || 1) * 100) / 100;
      setViewportLabel(
        dpr === 1 ? `${w}×${h}` : `${w}×${h} · ${dpr}×`,
      );
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  useEffect(() => {
    if (!audioOn) {
      audioTapRef.current?.stop();
      audioTapRef.current = null;
      eqRef.current?.clear();
      return;
    }

    let dead = false;
    let raf = 0;
    const tap = new GlobeAudioTap();
    const eq = eqRef.current;
    audioTapRef.current = tap;
    const spectrum = spectrumRef.current;

    void (async () => {
      try {
        await tap.start();
        if (dead) {
          tap.stop();
          return;
        }
        const loop = () => {
          if (dead) return;
          tap.tick();
          tap.fillSpectrum(spectrum);
          eq?.draw(spectrum);
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch {
        if (!dead) {
          setAudioErr("Mikro-Zugriff verweigert");
          setAudioOn(false);
        }
      }
    })();

    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      tap.stop();
      if (audioTapRef.current === tap) audioTapRef.current = null;
      eq?.clear();
    };
  }, [audioOn]);

  const liveFlights =
    sky?.flightsSource === "live" && sky.flights.length > 0
      ? sky.flights
      : null;
  const liveSatellites =
    sky?.satellitesSource === "live" && sky.satellites.length > 0
      ? sky.satellites
      : null;
  const skyLive =
    liveFlights != null && liveSatellites != null
      ? " · SKY"
      : liveFlights != null
        ? " · AIR"
        : liveSatellites != null
          ? " · SAT"
          : sky
            ? " · …"
            : "";
  const openskyCredits =
    sky?.openskyRemaining != null
      ? ` · OS ${sky.openskyRemaining}`
      : sky?.flightsSource === "unavailable" && sky.error
        ? " · OS—"
        : "";

  const layerOn = {
    cables: showCables,
    pipelines: showPipelines,
    plates: showPlates,
    flights: showFlights,
    sats: showSats,
    astro: showAstro,
  };
  const toggleLayer = {
    cables: () => setShowCables((v) => !v),
    pipelines: () => setShowPipelines((v) => !v),
    plates: () => setShowPlates((v) => !v),
    flights: () => setShowFlights((v) => !v),
    sats: () => setShowSats((v) => !v),
    astro: () => setShowAstro((v) => !v),
  };

  return (
    <div className="monitor-wall monitor-wall--globe" data-status={globalStatus}>
      {/* BG wash only — globe outside so .monitor-bg opacity cannot dim it */}
      <div className="monitor-bg" aria-hidden>
        <div className="monitor-aurora" />
      </div>
      <div className="monitor-hud">
        <MonitorMatrixRain status={globalStatus} />
        <div className="monitor-hud-grid" />
        <div
          className="monitor-hud-rings monitor-hud-rings--focus"
          data-audio={audioOn ? "1" : "0"}
        >
          {/* EQ behind globe — Ampel color, bars only outside the rim */}
          <MonitorRingEq ref={eqRef} status={globalStatus} />
          <MonitorGlobe
            ref={globeRef}
            status={globalStatus}
            interactive
            showCables={showCables}
            showPipelines={showPipelines}
            showPlates={showPlates}
            showSats={showSats}
            showFlights={showFlights}
            showAstro={showAstro}
            liveFlights={liveFlights}
            liveFlightsAt={liveFlights ? sky?.at ?? null : null}
            liveSatellites={liveSatellites}
            attackMarkers={attackMarkers}
            sessionMarkers={sessionMarkers}
            webMarkers={webMarkers}
            homeMarker={homeMarker}
          />
          <div className="monitor-hud-ring monitor-hud-ring--1" />
          <div className="monitor-hud-ring monitor-hud-ring--2" />
          <div className="monitor-hud-ring monitor-hud-ring--3" />
        </div>
        <div className="monitor-hud-scan" />
      </div>

      <div className="monitor-content monitor-content--globe">
        <header className="monitor-top monitor-top--globe">
          <div className="monitor-globe-head">
            <div className="monitor-brand">
              <strong>Globus</strong>
              {checkMode === "ssh" ? " · LIVE" : ""}
              {skyLive}
              {openskyCredits}
              {audioOn ? " · MUSIK" : ""}
              <MonitorGlobeHudState crisisStage={crisisStage} />
            </div>
            <div className="monitor-host">
              {hostLabel} — {hostIp}
              {audioErr ? ` · ${audioErr}` : ""}
            </div>
            <div className="monitor-globe-layers" role="group" aria-label="Layer">
              {LAYERS.map((layer) => (
                <button
                  key={layer.id}
                  type="button"
                  className={`monitor-globe-layer monitor-globe-layer--${layer.id}`}
                  data-on={layerOn[layer.key] ? "1" : "0"}
                  aria-pressed={layerOn[layer.key]}
                  title={layer.title}
                  onClick={toggleLayer[layer.key]}
                >
                  <span className="monitor-globe-layer-dot" aria-hidden />
                  {layer.label}
                </button>
              ))}
              <button
                type="button"
                className="monitor-globe-layer monitor-globe-layer--audio"
                data-on={audioOn ? "1" : "0"}
                aria-pressed={audioOn}
                title="Musik · Mikrofon → Equalizer auf den drei Ringen"
                onClick={() => {
                  setAudioErr(null);
                  setAudioOn((v) => !v);
                }}
              >
                <span className="monitor-globe-layer-dot" aria-hidden />
                Musik
              </button>
            </div>
          </div>
          <div className="monitor-top-right">
            <button
              type="button"
              className="monitor-globe-reset"
              onClick={() => globeRef.current?.resetView()}
            >
              Reset
            </button>
            <MonitorPowerSaveToggle className="monitor-globe-reset" />
            <MonitorModeSwitch compact />
            <Link href="/" className="monitor-top-link">
              Dashboard
            </Link>
          </div>
        </header>
        {viewportLabel ? (
          <div className="monitor-globe-res" aria-hidden>
            {viewportLabel}
          </div>
        ) : null}
      </div>
    </div>
  );
}
