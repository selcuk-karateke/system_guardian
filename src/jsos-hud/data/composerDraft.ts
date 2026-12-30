import type { Attachment } from './hud';

export interface Draft {
  text: string;
  files: Attachment[];
  goal: boolean;
}
interface Entry { draft: Draft; sending: boolean; adding: number; failed: Draft[] }
const blank: Draft = { text: '', files: [], goal: false };
const empty: Entry = { draft: blank, sending: false, adding: 0, failed: [] };
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_DRAFT_LENGTH = 8_000;
const MAX_ALL_BYTES = 20 * 1024 * 1024;
const MAX_FILES = 6;
const entries = new Map<string, Entry>();
const sessionKeys = new Map<string, string>();
export function sessionDraftKey(sessionKey: string) {
  return sessionKeys.get(sessionKey) ?? `session:${sessionKey}`;
}
export function recipientDraftKey(agent: string, sessionKey?: string) {
  const provisional = `recipient:${agent}`;
  if (!sessionKey) return provisional;
  if (entries.has(provisional) && !sessionKeys.has(sessionKey)) sessionKeys.set(sessionKey, provisional);
  return sessionDraftKey(sessionKey);
}
const bridgeKeys = new Map<string, string>();
export function bridgeDraftKey(slot: string, contextId: string, threadId?: string) {
  const context = `bridge:${slot}:context:${contextId}`;
  const thread = threadId && `bridge:${slot}:thread:${threadId}`;
  const key = bridgeKeys.get(context) ?? (thread && bridgeKeys.get(thread)) ?? context;
  bridgeKeys.set(context, key);
  if (thread && !bridgeKeys.has(thread)) bridgeKeys.set(thread, key);
  return key;
}
const listeners = new Set<() => void>();
const hasContent = (draft: Draft) => !!(draft.text || draft.files.length || draft.goal);

// Text and attachment bytes live only in this tab. The large and small inputs
// can observe the same conversation without sharing drafts with another one.
export const getEntry = (key: string): Entry => entries.get(key) ?? empty;
export function watchDraft(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function update(key: string, change: Partial<Entry>) {
  const next = { ...getEntry(key), ...change };
  if (next.sending || next.adding || next.failed.length || hasContent(next.draft)) entries.set(key, next);
  else entries.delete(key);
  listeners.forEach((listener) => listener());
}
export function editDraft(key: string, change: Partial<Draft>) {
  update(key, { draft: { ...getEntry(key).draft, ...change } });
}
/** Append only to the current tab's draft. Always recheck its latest contents. */
export function appendHandoff(key: string, block: string): boolean {
  if (!block.trim()) return false;
  const previous = getEntry(key).draft.text;
  const text = previous ? previous + '\n\n' + block : block;
  if (text.length > MAX_DRAFT_LENGTH) return false;
  editDraft(key, { text });
  return true;
}
export async function addDraftFiles(key: string, reads: (() => Attachment | Promise<Attachment>)[]) {
  update(key, { adding: getEntry(key).adding + 1 });
  try {
    for (const read of reads) {
      if (getEntry(key).draft.files.length >= MAX_FILES) return 'count' as const;
      const file = await read();
      const current = getEntry(key).draft.files;
      if (current.length >= MAX_FILES) return 'count' as const;
      if (file.size > MAX_FILE_BYTES) return 'file' as const;
      if (current.reduce((sum, item) => sum + item.size, file.size) > MAX_ALL_BYTES) return 'total' as const;
      editDraft(key, { files: [...current, file] });
    }
  } finally {
    update(key, { adding: getEntry(key).adding - 1 });
  }
}
export async function submitDraft(key: string, send: (text: string, files: Attachment[], goal: boolean) => Promise<void>) {
  const entry = getEntry(key);
  const current = entry.draft;
  const msg = current.text.trim();
  if (entry.sending || entry.adding || (!msg && !current.files.length)) return;
  update(key, { draft: blank, sending: true });
  try {
    await send(msg, current.files, current.goal && !!msg);
  } catch (error) {
    const latest = getEntry(key);
    if (latest.adding || hasContent(latest.draft)) update(key, { failed: [...latest.failed, current] });
    else update(key, { draft: current });
    throw error;
  } finally {
    update(key, { sending: false });
  }
}
export function recoverDraft(key: string) {
  const { draft, failed } = getEntry(key);
  if (!failed.length || getEntry(key).adding) return;
  const [first, ...rest] = failed;
  // Keep the text the operator is currently working on for the next switch.
  update(key, { draft: first, failed: hasContent(draft) ? [...rest, draft] : rest });
}
