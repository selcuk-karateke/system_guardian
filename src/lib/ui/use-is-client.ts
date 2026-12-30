"use client";

import { useSyncExternalStore } from "react";

function subscribe() {
  return () => {};
}

/** True after hydration; false during SSR. */
export function useIsClient(): boolean {
  return useSyncExternalStore(subscribe, () => true, () => false);
}
