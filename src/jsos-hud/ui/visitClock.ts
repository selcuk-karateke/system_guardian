import { advanceVisit, readVisit, VISIT_KEY, VISIT_PAUSE, type Visit } from '../data/visits';

type State = { visit: Visit | null; stored: boolean };
let state: State = { visit: null, stored: true };
const listeners = new Set<() => void>();
export const visitSnapshot = () => state;
export const subscribeVisit = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

function publish(visit: Visit | null, stored: boolean) {
  state = { visit, stored };
  for (const listener of listeners) listener();
}

async function record(hiding: boolean, seenThrough?: number) {
  const update = () => {
    if (!hiding && document.visibilityState !== 'visible') return;
    let old = state.visit;
    let stored = true;
    try {
      const saved = readVisit(localStorage.getItem(VISIT_KEY));
      if (state.stored || (saved && (!old || saved.lastSeen > old.lastSeen))) old = saved;
    } catch { stored = false; }
    const now = Date.now();
    // Resuming a suspended background tab must not manufacture a new visible visit.
    if (hiding && (!old || now - old.lastSeen >= VISIT_PAUSE)) return;
    const next = advanceVisit(old, now, seenThrough);
    if (stored) {
      try { localStorage.setItem(VISIT_KEY, JSON.stringify(next)); }
      catch { stored = false; }
    }
    publish(next, stored);
  };
  if (navigator.locks) {
    try { await navigator.locks.request(VISIT_KEY, update); return; } catch { /* private/restricted browser */ }
  }
  update();
}

export const markVisitSeen = (asOf: number) => record(false, asOf);

export function trackVisits() {
  let wasVisible = false;
  const visible = () => {
    const showing = document.visibilityState === 'visible';
    if (showing || wasVisible) void record(!showing);
    wasVisible = showing;
  };
  const storage = (e: StorageEvent) => {
    if (e.key !== VISIT_KEY && e.key !== null) return;
    // Read the latest record, as another tab may already have advanced the watermark.
    try {
      const latest = readVisit(localStorage.getItem(VISIT_KEY));
      publish(latest, true);
      if (!latest && document.visibilityState === 'visible') void record(false);
    } catch { publish(state.visit, false); }
  };
  visible();
  const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void record(false); }, 60_000);
  document.addEventListener('visibilitychange', visible);
  window.addEventListener('storage', storage);
  window.addEventListener('pageshow', visible);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', visible);
    window.removeEventListener('storage', storage);
    window.removeEventListener('pageshow', visible);
  };
}
