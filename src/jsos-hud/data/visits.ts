import type { FeedItem } from './types';

export const VISIT_KEY = 'jarvis.hud.visits.v1';
export const VISIT_PAUSE = 30 * 60_000;
export interface Visit { started: number; lastSeen: number; since: number | null }
export interface VisitReport {
  approvalsUnknown?: boolean;
  asOf: number; gatewayConnected: boolean; startedAt: number; droppedThrough: number; jobLimitAt: number | null;
  items: FeedItem[]; approvals: { agent: string; since: number }[];
  completed: { id: string; at: number; title?: string }[];
}

export function readVisit(json: string | null): Visit | null {
  try {
    const r = JSON.parse(json ?? 'null');
    if (r && Number.isSafeInteger(r.started) && r.started > 0 && Number.isSafeInteger(r.lastSeen) && r.lastSeen >= r.started
      && (r.since === null || (Number.isSafeInteger(r.since) && r.since > 0 && r.since <= r.lastSeen))) return r;
  } catch { /* Browser data can be cleared or edited outside the HUD. */ }
  return null;
}

export function advanceVisit(old: Visit | null, now: number, seenThrough?: number): Visit {
  const r = !old || old.lastSeen > now ? { started: now, lastSeen: now, since: null }
    : now - old.lastSeen >= VISIT_PAUSE ? { started: now, lastSeen: now, since: old.lastSeen }
    : { ...old, lastSeen: now };
  if (seenThrough !== undefined && Number.isFinite(seenThrough))
    r.since = Math.max(r.since ?? r.started, Math.min(now, seenThrough));
  return r;
}

/** Errors and completed conversations stay individual. Only routine events with the same target and title fold together. */
export function visitEvents(items: FeedItem[], since: number) {
  const rows: { item: FeedItem; count: number }[] = [];
  const grouped = new Map<string, { item: FeedItem; count: number }>();
  for (const item of items.filter(f => f.at > since).sort((a, b) => b.at - a.at)) {
    const title = typeof item.title === 'string' ? item.title : item.title.de;
    const key = JSON.stringify([item.target?.view, item.target?.id, item.tag, title]);
    const previous = item.routine && grouped.get(key);
    if (previous) previous.count++;
    else {
      const row = { item, count: 1 };
      rows.push(row);
      if (item.routine) grouped.set(key, row);
    }
  }
  return rows;
}
