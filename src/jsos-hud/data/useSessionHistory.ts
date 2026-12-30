import { useCallback, useEffect, useRef, useState } from 'react';
import { apiGet, useApi } from './api';
import type { ChatMessage, SessionResponse } from './apiTypes';
import { hydrateMessages, mergeHistory, mergeLoadedHistory, messageKey, MessageHydrationCache, readTurnHistory } from './sessionText';
import { createRequestQueue, type RequestQueue } from './requestQueue';

export async function fullMessages(
  key: string, messages: ChatMessage[],
  options: { cache?: MessageHydrationCache; signal?: AbortSignal } = {},
) {
  return hydrateMessages(messages, (id) => apiGet('session/message', { key, id }, options.signal), options);
}
/** Polling queues the latest page without invalidating a useful in-flight hydration. */
export function useSessionHistory(key: string | undefined, refreshMs: number, live: boolean) {
  const base = useApi<SessionResponse>(key ? 'session' : '', { key }, refreshMs, live);
  const [data, setData] = useState<SessionResponse>();
  const loaded = useRef<SessionResponse | undefined>(undefined);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hydrating, setHydrating] = useState(false);
  const olderBusy = useRef(false);
  const olderAbort = useRef<AbortController | undefined>(undefined);
  const [error, setError] = useState<string>();
  const generation = useRef(0);
  const physical = useRef<string | undefined>(undefined);
  const cursor = useRef<{ offset?: number; total: number }>({ total: 0 });
  const cache = useRef(new MessageHydrationCache());
  const queue = useRef<RequestQueue<SessionResponse> | undefined>(undefined);
  const dispose = useCallback(() => {
    generation.current++;
    queue.current?.close(); queue.current = undefined;
    olderAbort.current?.abort(); olderAbort.current = undefined;
    cache.current.clear();
  }, []);
  const reset = useCallback(() => {
    dispose(); physical.current = undefined; loaded.current = undefined;
    cursor.current = { total: 0 }; olderBusy.current = false;
    setData(undefined); setHasOlder(false); setLoadingOlder(false); setHydrating(false); setError(undefined);
  }, [dispose]);
  const startQueue = useCallback(() => {
    if (!key) return;
    const ownCache = cache.current;
    queue.current = createRequestQueue<SessionResponse, { page: SessionResponse; messages: ChatMessage[] }>(
      async (page, signal) => {
        const previous = loaded.current;
        const ids = new Set(previous?.messages.map(messageKey));
        const entries = previous?.messages.length
          ? await readTurnHistory(page, (m) => ids.has(messageKey(m)),
            (offset) => apiGet<SessionResponse>('session', { key, offset: String(offset), fresh: '1' }, signal))
          : page.messages;
        return { page, messages: await fullMessages(key, entries, { cache: ownCache, signal }) };
      },
      {
        start: () => setHydrating(true),
        idle: () => setHydrating(false),
        value: ({ page, messages }) => {
          const current = loaded.current;
          const nextData = { ...page, messages: mergeLoadedHistory(current?.messages ?? [], messages) };
          if (!current) {
            cursor.current = { offset: page.nextOffset, total: page.total };
            setHasOlder(page.hasMore);
          }
          loaded.current = nextData; setData(nextData); setError(undefined);
        },
        error: (e) => setError(e.message),
      },
    );
  }, [key]);
  useEffect(() => {
    reset(); startQueue();
    return dispose;
  }, [key, reset, startQueue, dispose]);
  useEffect(() => {
    if (!key || !base.data || base.data.session.key !== key) return;
    const page = base.data;
    if (physical.current && page.sessionId && physical.current !== page.sessionId) {
      reset(); startQueue();
    }
    physical.current = page.sessionId;
    queue.current?.request(page);
  }, [key, base.data, reset, startQueue]);

  const loadOlder = useCallback(async () => {
    const current = loaded.current;
    if (!key || !current || olderBusy.current || cursor.current.offset === undefined) return;
    const token = generation.current;
    const offset = cursor.current.offset + Math.max(0, current.total - cursor.current.total);
    const controller = new AbortController();
    olderAbort.current = controller;
    olderBusy.current = true; setLoadingOlder(true); setError(undefined);
    try {
      const page = await apiGet<SessionResponse>('session', { key, offset: String(offset), fresh: '1' }, controller.signal);
      const messages = await fullMessages(key, page.messages, { cache: cache.current, signal: controller.signal });
      if (token !== generation.current) return;
      if (current.sessionId && page.sessionId && current.sessionId !== page.sessionId) {
        reset(); startQueue(); throw new Error('Chat wurde zurückgesetzt. Bitte neu laden.');
      }
      const latest = loaded.current ?? current;
      const nextData = { ...latest, messages: mergeHistory(messages, latest.messages) };
      loaded.current = nextData; setData(nextData);
      cursor.current = { offset: page.nextOffset, total: page.total }; setHasOlder(page.hasMore);
    } catch (e) { if (token === generation.current) setError((e as Error).message); }
    finally {
      if (token === generation.current) {
        olderBusy.current = false; olderAbort.current = undefined; setLoadingOlder(false);
      }
    }
  }, [key, reset, startQueue]);
  return { ...base, data: data?.session.key === key ? data : undefined,
    loading: base.loading || hydrating, error: base.error ?? error, loadOlder, loadingOlder, hasOlder };
}
