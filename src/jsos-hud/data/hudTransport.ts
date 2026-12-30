const HUD_PATH = '/jsos-hud/ui/';
const SCOPE = 'jsos-hud';
const MAX_PENDING = 24;
const REQUEST_TIMEOUT = 30_000;

type Pending = {
  method: 'GET' | 'POST';
  path: string;
  input: unknown;
  sent: boolean;
  finish: (ok: boolean, value: unknown) => void;
};

const browser = typeof window === 'undefined' ? undefined : window;
// The native asset route fails closed even when opened outside its parent.
export const isEmbeddedHud = browser?.location.pathname === HUD_PATH;
const pending = new Map<number, Pending>();
let nextId = 0;
let port: MessagePort | undefined;
let closed = false;

function dispatch(id: number, entry: Pending) {
  if (!port || entry.sent) return;
  try {
    port.postMessage({ scope: SCOPE, type: 'request', id, method: entry.method, path: entry.path, input: entry.input });
    entry.sent = true;
  } catch {
    entry.finish(false, new Error('The HUD request could not be sent.'));
  }
}

if (browser && isEmbeddedHud && browser.parent !== browser) {
  const receive = (event: MessageEvent) => {
    if (closed || port || event.source !== browser.parent || event.origin !== browser.location.origin ||
        event.data?.scope !== SCOPE || event.data.type !== 'connect' || event.ports.length !== 1) return;
    port = event.ports[0];
    browser.removeEventListener('message', receive);
    port.onmessage = ({ data }) => {
      if (data?.scope !== SCOPE || data.type !== 'response' || !Number.isSafeInteger(data.id) ||
          typeof data.ok !== 'boolean') return;
      const entry = pending.get(data.id);
      if (!entry?.sent) return;
      const message = typeof data.error === 'string' && data.error.length <= 160
        ? data.error : 'The HUD request failed.';
      entry.finish(data.ok, data.ok ? data.value : new Error(message));
    };
    for (const [id, entry] of pending) dispatch(id, entry);
  };
  browser.addEventListener('message', receive);
  browser.addEventListener('pagehide', (event) => {
    if (event.persisted) return;
    closed = true;
    browser.removeEventListener('message', receive);
    port?.close();
    port = undefined;
    for (const entry of pending.values()) entry.finish(false, new DOMException('The HUD is closing.', 'AbortError'));
  });
}

export function requestHud<T>(
  method: 'GET' | 'POST',
  path: string,
  input?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const abortError = () => new DOMException('The HUD request was cancelled.', 'AbortError');
  if (signal?.aborted) return Promise.reject(abortError());
  if (!browser || !isEmbeddedHud || browser.parent === browser || closed) {
    return Promise.reject(new Error('The HUD is not connected to OpenClaw.'));
  }
  if (pending.size >= MAX_PENDING) return Promise.reject(new Error('Too many HUD requests are pending.'));

  return new Promise<T>((resolve, reject) => {
    const id = ++nextId;
    const finish = (ok: boolean, value: unknown) => {
      if (!pending.delete(id)) return;
      browser.clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      if (ok) resolve(value as T);
      else reject(value);
    };
    const abandon = (error: Error) => {
      if (pending.get(id)?.sent) {
        try {
          port?.postMessage({ scope: SCOPE, type: 'cancel', id });
        } catch { /* The owning frame may already be gone. */ }
      }
      finish(false, error);
    };
    const cancel = () => abandon(abortError());
    const timer = browser.setTimeout(() => {
      abandon(new Error('OpenClaw did not answer the HUD request in time.'));
    }, REQUEST_TIMEOUT);
    const entry = { method, path, input, sent: false, finish };
    pending.set(id, entry);
    signal?.addEventListener('abort', cancel, { once: true });
    dispatch(id, entry);
  });
}
