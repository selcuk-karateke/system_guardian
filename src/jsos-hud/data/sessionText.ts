import type { ChatMessage, SessionResponse } from './apiTypes';

export type ReadMessage = (id: string) => Promise<{ ok: boolean; message?: ChatMessage; unavailableReason?: string }>;

/** Export a single complete history snapshot. Never put a partial copy on the clipboard. */
export async function readSessionForCopy(
  first: SessionResponse, readPage: (offset: number) => Promise<SessionResponse>, readMessage: ReadMessage,
): Promise<ChatMessage[]> {
  const pages = [first.messages];
  let page = first;
  let offset = 0;
  while (page.hasMore) {
    const next = page.nextOffset;
    if (next === undefined || !Number.isSafeInteger(next) || next <= offset)
      throw new Error('Der Chatverlauf konnte nicht vollständig geladen werden.');
    offset = next;
    page = await readPage(next);
    if (page.sessionId !== first.sessionId || page.session.key !== first.session.key || page.total !== first.total)
      throw new Error('Der Chat hat sich beim Laden geändert. Bitte erneut kopieren.');
    pages.push(page.messages);
  }
  const ids = new Set<string>();
  const entries = pages.reverse().flat().filter((message) => {
    if (!message.id) return true;
    if (ids.has(message.id)) return false;
    ids.add(message.id);
    return true;
  });
  if (entries.length !== first.total) throw new Error('Der Chatverlauf ist unvollständig.');
  const full = await hydrateMessages(entries, readMessage);
  const incomplete = full.find(m => m.truncated || m.fullTextError);
  if (incomplete) throw new Error(incomplete.fullTextError || 'Ein Nachrichtentext ist unvollständig.');
  return full;
}
type ReadResult = Awaited<ReturnType<ReadMessage>>;

/** Completed entries require a verified full-content revision; unknown revisions only share an in-flight read. */
export class MessageHydrationCache {
  private completed = new Map<string, ChatMessage>();
  private pending = new Map<string, Promise<ReadResult>>();
  private characters = 0;
  private generation = 0;
  private maxEntries: number;
  private maxCharacters: number;
  constructor(maxEntries = 200, maxCharacters = 2_000_000) {
    this.maxEntries = Math.max(0, maxEntries);
    this.maxCharacters = Math.max(0, maxCharacters);
  }
  get size() { return this.completed.size; }
  clear() {
    this.generation++;
    this.completed.clear();
    this.pending.clear();
    this.characters = 0;
  }
  read(message: ChatMessage, read: ReadMessage): Promise<ReadResult> {
    const key = JSON.stringify([message.id, message.revision ?? null, message.role, message.at, message.text, message.toolName]);
    const cached = message.revision ? this.completed.get(key) : undefined;
    if (cached) {
      this.completed.delete(key);
      this.completed.set(key, cached);
      return Promise.resolve({ ok: true, message: cached });
    }
    const existing = this.pending.get(key);
    if (existing) return existing;
    const generation = this.generation;
    const request = Promise.resolve().then(() => read(message.id!)).then((result) => {
      const full = result.message;
      if (generation === this.generation && result.ok && full && !full.truncated
        && message.revision && full.revision === message.revision && (!full.id || full.id === message.id)
        && this.maxEntries > 0 && full.text.length <= this.maxCharacters) {
        const old = this.completed.get(key);
        if (old) this.characters -= old.text.length;
        this.completed.delete(key);
        this.completed.set(key, full);
        this.characters += full.text.length;
        while (this.completed.size > this.maxEntries || this.characters > this.maxCharacters) {
          const oldest = this.completed.keys().next().value!;
          this.characters -= this.completed.get(oldest)!.text.length;
          this.completed.delete(oldest);
        }
      }
      return result;
    }).finally(() => { if (this.pending.get(key) === request) this.pending.delete(key); });
    this.pending.set(key, request);
    return request;
  }
}

function checkAbort(signal?: AbortSignal) {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
}

/** A bounded history preview must never masquerade as a complete message. */
export async function hydrateMessages(
  messages: ChatMessage[], read: ReadMessage,
  options: { cache?: MessageHydrationCache; signal?: AbortSignal } = {},
): Promise<ChatMessage[]> {
  const result = [...messages];
  const cache = options.cache ?? new MessageHydrationCache();
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(3, messages.length) }, async () => {
    for (;;) {
      checkAbort(options.signal);
      const index = next++;
      if (index >= messages.length) return;
      const m = messages[index];
      if (!m.truncated) continue;
      try {
        if (!m.id) throw new Error('Nachrichten-ID fehlt; Volltext nicht abrufbar.');
        const full = await cache.read(m, read);
        checkAbort(options.signal);
        if (!full.ok || !full.message) throw new Error('Volltext nicht verfügbar: ' + (full.unavailableReason ?? 'unbekannt'));
        if (full.message.id && full.message.id !== m.id) throw new Error('Volltext gehört zu einer anderen Nachricht.');
        if (full.message.truncated) throw new Error('Nachricht überschreitet die Volltextgrenze von OpenClaw.');
        result[index] = { ...m, ...full.message, id: m.id, truncated: false, stale: false, fullTextError: undefined };
      } catch (e) {
        checkAbort(options.signal);
        result[index] = { ...m, fullTextError: (e as Error).message };
      }
    }
  }));
  return result;
}
export function messageKey(m: ChatMessage): string {
  return m.id ?? JSON.stringify([m.role, m.at, m.text, m.toolName]);
}
export function mergeHistory(older: ChatMessage[], latest: ChatMessage[]): ChatMessage[] {
  const latestIds = new Set(latest.map(messageKey));
  return [...older.filter((m) => !latestIds.has(messageKey(m))), ...latest];
}
/** Keep a previously complete text on refresh failure, visibly marked as an older, unverified version. */
export function mergeLoadedHistory(previous: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const old = new Map(previous.map((message) => [messageKey(message), message]));
  return mergeHistory(previous, incoming.map((message) => {
    const earlier = old.get(messageKey(message));
    if (!message.truncated || !earlier || (earlier.truncated && !earlier.stale)) return message;
    return {
      ...earlier, truncated: true, stale: true,
      fullTextError: 'Aktualisierung fehlgeschlagen; angezeigt wird der zuletzt vollständig geladene Stand. '
        + (message.fullTextError ?? 'Neuer Volltext noch nicht verfügbar.'),
    };
  }));
}
/** Collect every entry in this turn; do not lose its anchor at the 80-entry tail boundary. */
export async function readTurnHistory(
  first: SessionResponse,
  anchor: (m: ChatMessage) => boolean,
  readPage: (offset: number) => Promise<SessionResponse>,
): Promise<ChatMessage[]> {
  let page = first;
  let messages = [...page.messages];
  const visited = new Set<number>();
  while (!messages.some(anchor) && page.hasMore) {
    const offset = page.nextOffset;
    if (offset === undefined || visited.has(offset)) throw new Error('Verlauf unvollständig: Nachladeposition fehlt.');
    visited.add(offset);
    const older = await readPage(offset);
    if (first.sessionId && older.sessionId && first.sessionId !== older.sessionId) throw new Error('Chat wurde während des Ladens zurückgesetzt.');
    messages = mergeHistory(older.messages, messages);
    page = older;
  }
  return messages;
}
