"use client";

import { useLiveClockSeconds } from "@/lib/ui/use-live-clock";

const PLACEHOLDER = "--:--:-- --";

export function MonitorClock() {
  const seconds = useLiveClockSeconds();
  if (!seconds) {
    return <time className="monitor-clock">{PLACEHOLDER}</time>;
  }

  const now = new Date(seconds * 1000);
  return (
    <time className="monitor-clock" dateTime={now.toISOString()}>
      {now.toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })}
    </time>
  );
}
