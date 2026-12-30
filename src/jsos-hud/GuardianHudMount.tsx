"use client";

import { useEffect } from "react";
import "@fontsource/inter/300.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "./styles.css";
import "./compact.css";
import "./visits.css";
import "../app/kibo-hud.css";
import { App } from "./App";
import { trackVisits } from "./ui/visitClock";

/** Mounts the HUD with K.I.B.O. identity on top of the JSOS command-centre layout. */
export function GuardianHudMount() {
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("mock")) return;
    return trackVisits();
  }, []);

  return (
    <div id="root" className="jsos-hud-root">
      <App />
    </div>
  );
}
