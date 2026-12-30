import { useCallback, useEffect, useRef, useState } from 'react';
import { getSettings, tr } from '../ui/settings';
import { createRequestQueue, type RequestQueue } from './requestQueue';
import { PORTABLE_HUD } from './hudIdentity';
import { isEmbeddedHud, requestHud } from './hudTransport';

/** Where the HUD bridge lives; same origin when the bridge serves the HUD, proxied in dev. */
export const BRIDGE_BASE = ((import.meta as ImportMeta & { env?: { VITE_BRIDGE_BASE?: string } }).env?.VITE_BRIDGE_BASE) ?? '/jarvis-hud';
export const IS_DEMO = !PORTABLE_HUD && !isEmbeddedHud && new URLSearchParams(window.location.search).has('mock');

/** The bridge's error message, in English when the HUD is (and the bridge has one). */
export const bridgeError = (body: { error?: string; error_en?: string }, status: number): string =>
  (getSettings().lang === 'en' ? body.error_en : undefined) ?? body.error ?? `HTTP ${status}`;

export async function apiGet<T>(path: string, params?: Record<string, string | undefined>, signal?: AbortSignal): Promise<T> {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v) query.set(k, v);
  const qs = query.toString();
  const requestSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000);
  if (PORTABLE_HUD || isEmbeddedHud) return requestHud<T>('GET', path, params, requestSignal);
  const res = await fetch(`${BRIDGE_BASE}/api/${path}${qs ? `?${qs}` : ''}`, { cache: 'no-store', signal: requestSignal });
  const body = (await res.json().catch((error: unknown) => {
    if (requestSignal.aborted || res.ok) throw error;
    return {};
  })) as T & { error?: string; error_en?: string };
  if (!res.ok) throw new Error(bridgeError(body, res.status));
  return body;
}

/** Write call to the bridge; the custom header proves it comes from the HUD page itself. */
export async function apiPost<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  if (IS_DEMO) throw new Error(tr('Im Demo-Modus nicht verfügbar.', 'Not available in demo mode.'));
  if (PORTABLE_HUD || isEmbeddedHud) return requestHud<T>('POST', path, body ?? {}, signal);
  const res = await fetch(`${BRIDGE_BASE}/api/${path}`, {
    method: 'POST',
    signal,
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-Jarvis-Hud': '1' },
    body: JSON.stringify(body ?? {}),
  });
  const out = (await res.json().catch(() => ({}))) as T & { error?: string; error_en?: string; code?: string };
  if (!res.ok) throw Object.assign(new Error(bridgeError(out, res.status)), { code: out.code });
  return out;
}

export interface ApiState<T> {
  data: T | undefined;
  error: string | undefined;
  loading: boolean;
  /** When the last successful answer arrived. */
  updatedAt: number | undefined;
  /** Manual refresh: bypasses the bridge's short cache. */
  reload: () => void;
}

/**
 * Fetches a bridge endpoint, optionally refreshing it; ignores late answers after the params changed.
 * `live` makes the refresh skip the bridge cache (e.g. while an agent is answering).
 */
export function useApi<T>(path: string, params?: Record<string, string | undefined>, refreshMs = 0, live = false): ApiState<T> {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<number>();
  const key = `${path}?${JSON.stringify(params ?? {})}`;
  const [dataKey, setDataKey] = useState(key);
  const queue = useRef<RequestQueue<boolean> | undefined>(undefined);

  useEffect(() => {
    setDataKey(key);
    setData(undefined); setError(undefined); setUpdatedAt(undefined);
    if (!path || IS_DEMO) {
      setLoading(false);
      if (path && IS_DEMO) setError(tr('Im Demo-Modus nicht verfügbar. Öffne den HUD ohne ?mock für Live-Daten.', 'Not available in demo mode. Open the HUD without ?mock for live data.'));
      return;
    }
    const own = createRequestQueue<boolean, T>(
      (fresh, signal) => apiGet<T>(path, fresh ? { ...params, fresh: '1' } : params, signal),
      {
        start: () => setLoading(true),
        idle: () => setLoading(false),
        value: (value) => { setData(value); setError(undefined); setUpdatedAt(Date.now()); },
        error: (e) => setError(e.message),
      },
    );
    queue.current = own;
    own.request(false);
    return () => {
      own.close();
      if (queue.current === own) queue.current = undefined;
    };
    // The serialized key owns the request scope; equivalent params objects must not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    if (!refreshMs) return;
    const timer = window.setInterval(() => queue.current?.request(live, false), refreshMs);
    return () => window.clearInterval(timer);
  }, [refreshMs, live]);
  // A manual refresh during a request is kept once; automatic polls never displace it.
  const reload = useCallback(() => queue.current?.request(true), []);
  // React renders a new selection before its effect resets the old request.
  // Keep values and failures from the previous query out of that first render.
  if (dataKey !== key) return { data: undefined, error: undefined, loading: Boolean(path), updatedAt: undefined, reload };
  return { data, error, loading, updatedAt, reload };
}
