import { useSyncExternalStore } from 'react';
import { navigate } from '../ui/router';
import { tr } from '../ui/settings';
import { apiPost } from './api';
import type { ChatMessage, PermissionMode } from './apiTypes';

/** Messages sent from the HUD that the transcript does not show yet. */
export interface PendingMessage {
  id: number;
  text: string;
  sentAt: number;
  /** Names of photos and files sent along. */
  files?: string[];
}

/** A photo or file picked in the chat input, ready to send. */
export interface Attachment {
  id: number;
  name: string;
  mimeType: string;
  size: number;
  /** data: URL with the content (also the preview of a photo). */
  dataUrl: string;
}

const EMPTY: PendingMessage[] = [];
const pending = new Map<string, PendingMessage[]>();
const listeners = new Set<() => void>();
let seq = 0;

function setPending(key: string, list: PendingMessage[]) {
  if (list.length) pending.set(key, list);
  else pending.delete(key);
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function usePending(key: string): PendingMessage[] {
  return useSyncExternalStore(subscribe, () => pending.get(key) ?? EMPTY);
}

const norm = (t: string) => t.replace(/\s+/g, ' ').trim();

/** Drops pending messages once the transcript has them (the gateway may wrap user text, so match by content). */
export function settlePending(key: string, messages: ChatMessage[]) {
  const list = pending.get(key);
  if (!list) return;
  const users = messages.filter((m) => m.role === 'user').slice(-10).map((m) => norm(m.text));
  const left = list.filter((p) => {
    const snippet = norm(p.text).slice(0, 160);
    return !users.some((u) => u.includes(snippet)) && Date.now() - p.sentAt < 120_000;
  });
  if (left.length !== list.length) setPending(key, left);
}

/** Sends a message (with photos and files); `goal` makes it the session's goal, which KIBO then works towards. */
export async function sendChat(sessionKey: string, message: string, files: Attachment[] = [], goal = false): Promise<void> {
  const item: PendingMessage = { id: ++seq, text: message, sentAt: Date.now(), ...(files.length ? { files: files.map((f) => f.name) } : {}) };
  setPending(sessionKey, [...(pending.get(sessionKey) ?? []), item]);
  try {
    await apiPost('chat/send', {
      sessionKey,
      message,
      ...(files.length ? { attachments: files.map((f) => ({ mimeType: f.mimeType, fileName: f.name, content: f.dataUrl.slice(f.dataUrl.indexOf(',') + 1) })) } : {}),
      ...(goal ? { goal: true } : {}),
    });
  } catch (error) {
    setPending(sessionKey, (pending.get(sessionKey) ?? []).filter((p) => p.id !== item.id));
    throw error;
  }
}

/** Archives a session or brings it back; nothing is lost. */
export function archiveSession(sessionKey: string, archived = true) {
  return apiPost<{ ok: boolean }>('session/archive', { sessionKey, archived });
}

/** Deletes a session for good (OpenClaw keeps an agent's main session). */
export function deleteSession(sessionKey: string) {
  return apiPost<{ ok: boolean }>('session/delete', { sessionKey, confirmed: true });
}

/** Asks first; true once the session is gone. */
export async function confirmDeleteSession(sessionKey: string, label: string): Promise<boolean> {
  const question = tr(
    `„${label}“ endgültig löschen?\n\nDer Verlauf ist danach weg. Wenn du ihn vielleicht noch brauchst, archiviere die Sitzung lieber.`,
    `Delete “${label}” for good?\n\nThe history will be gone. If you might still need it, archive the session instead.`,
  );
  if (!window.confirm(question)) return false;
  await deleteSession(sessionKey);
  return true;
}

/** Model, effort, fast mode or rights of one session; null goes back to the agent's own setting. */
export function setSessionSetup(
  sessionKey: string,
  patch: { model?: string | null; runtime?: string; thinkingLevel?: string | null; fastMode?: boolean | null; permissionMode?: PermissionMode | null },
) {
  return apiPost<{ ok: boolean }>('session/setup', { sessionKey, ...patch });
}

export function abortChat(sessionKey: string) {
  return apiPost<{ ok: boolean }>('chat/abort', { sessionKey });
}

/** The HUD's own sessions: the KIBO chat, the briefing, one War Room session per agent; created on first use. */
export async function hudSession(kind: 'chat' | 'briefing' | 'room' = 'chat', agentId?: string, signal?: AbortSignal): Promise<string> {
  const { key } = await apiPost<{ key: string }>('hud-session', { kind, agentId }, signal);
  return key;
}

/** Opens the HUD chat with KIBO, optionally sending a first message. */
export async function talkToJarvis(message?: string): Promise<void> {
  const key = await hudSession('chat');
  if (message) await sendChat(key, message);
  navigate('session', key);
}

/** New task: fresh session for an agent with its first message; opens it. */
export async function startTask(agentId: string, message: string): Promise<void> {
  const { key } = await apiPost<{ key: string }>('task', { agentId, message });
  setPending(key, [{ id: ++seq, text: message, sentAt: Date.now() }]);
  navigate('session', key);
}

/** True while an agent is (probably) still answering: the last user turn has no reply yet. */
export function awaitingReply(messages: ChatMessage[], running: boolean | undefined, hasPending: boolean): boolean {
  if (running || hasPending) return true;
  let lastUser = -1;
  let lastAgent = -1;
  messages.forEach((m, i) => {
    if (m.role === 'user') lastUser = i;
    else if (m.role === 'assistant' && m.text.trim()) lastAgent = i;
  });
  if (lastUser <= lastAgent) return false;
  // Short grace period between "sent" and "run shows up as active".
  const at = messages[lastUser].at;
  return at !== undefined && Math.abs(Date.now() - at) < 20_000;
}
