"use client";

import { useSyncExternalStore } from "react";

function subscribe(onStoreChange: () => void) {
  const id = window.setInterval(onStoreChange, 1000);
  return () => window.clearInterval(id);
}

let cachedSecond = 0;

function getSnapshot(): number {
  const next = Math.floor(Date.now() / 1000);
  if (next !== cachedSecond) cachedSecond = next;
  return cachedSecond;
}

function getServerSnapshot(): number {
  return 0;
}

/**
 * Unix seconds on the client; 0 during SSR and hydration so clocks
 * do not stamp a different `Date` into server and client HTML.
 */
export function useLiveClockSeconds(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
