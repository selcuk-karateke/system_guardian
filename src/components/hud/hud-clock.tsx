"use client";

import { useLiveClockSeconds } from "@/lib/ui/use-live-clock";

const dateFmt = new Intl.DateTimeFormat("de-DE", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const timeFmt = new Intl.DateTimeFormat("de-DE", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

export function HudClock() {
  const seconds = useLiveClockSeconds();
  const now = seconds ? new Date(seconds * 1000) : null;

  return (
    <div className="sg-clock" aria-live="off">
      <div className="sg-clock-date">{now ? dateFmt.format(now) : "\u00a0"}</div>
      <div className="sg-clock-time">{now ? timeFmt.format(now) : "--:--:--"}</div>
    </div>
  );
}
