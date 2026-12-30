import { PORTABLE_HUD } from './hudIdentity';
import { useEffect, useSyncExternalStore } from 'react';
import { bridgeDraftKey } from './composerDraft';
import type { CommandItem } from '../ui/Composer';
import { tr } from '../ui/settings';
import { IS_DEMO } from './api';
import { appendTextPart, type TextParts } from './bridgeText';

// Codex and Claude through the JSOS bridge (`/codex-cli` on the same tailnet host as the HUD).
// The HUD talks in its own conversation per agent (a context id of its own), so the phone apps'
// chats stay untouched. One WebSocket per agent, opened only while its view is in use.
// The bridge answers with frames tagged by our request id; everything else (other devices'
// turns, history replays) is ignored.

export interface BridgeMessage {
  id?: string;
  channel?: string;
  incomplete?: boolean;
  revision?: string;
  role: 'user' | 'agent' | 'note';
  text: string;
  at: number;
}

export interface BridgeSession {
  id: string;
  label: string;
  subtitle?: string;
  updatedAt?: number;
  source?: string;
  isCurrent?: boolean;
}

export interface BridgeModel {
  id: string;
  label: string;
}

export interface BridgeModels {
  models: BridgeModel[];
  currentModelId?: string | null;
  effectiveModelId?: string;
  reasoningOptions: string[];
  currentReasoningEffort?: string;
}

/** A step Codex or Claude wants to take in the War Room, waiting for Operator's answer. */
export interface BridgeApproval {
  id: string;
  kind: 'command' | 'fileChange' | 'tool';
  command?: string;
  cwd?: string;
  reason?: string;
  files?: { path: string; kind: string }[];
  diff?: string;
  tool?: string;
  input?: string;
  /** Codex can remember "yes" for similar steps in this conversation. */
  canAlwaysAllow: boolean;
  at: number;
}

export type ApprovalDecision = 'accept' | 'acceptForSession' | 'decline';

/** How a turn ended, for callers that wait for it (the War Room). */
export interface BridgeReply {
  text: string;
  /** In German: the War Room posts it where the agents read it. */
  error?: string;
  /** The same error in English, for Operator's view. */
  errorEn?: string;
  threadId?: string;
}

export interface SlotState {
  connected: boolean;
  resumeState?: 'pending' | 'failed';
  running: boolean;
  cancelPending?: boolean;
  /** Live text of the answer being written. */
  draft: string;
  messages: BridgeMessage[];
  contextId: string;
  threadId?: string;
  sessions: BridgeSession[];
  /** Archived sessions (Codex), or the ones hidden from the lists (Claude); loaded on demand. */
  archived: BridgeSession[];
  models?: BridgeModels;
  cwd?: string;
  error?: string;
  /** Slash commands the bridge reports for this agent (Codex: carried out by the bridge, Claude: by Claude Code). */
  commands: CommandItem[];
  /** Open questions of this conversation (War Room turns ask before commands and file changes). */
  approvals: BridgeApproval[];
}

/** The two agents the bridge offers; ADMIN is Codex. */
export const BRIDGE_AGENTS = [
  { slot: 'ADMIN', name: 'Codex', emoji: '🧠', engine: 'Codex' },
  { slot: 'CLAUDE', name: 'Claude', emoji: '✳️', engine: 'Claude Code' },
] as const;

export const bridgeAgent = (slot: string) => BRIDGE_AGENTS.find((a) => a.slot === slot);

// Browser persistence is a cache; full history lives in the bridge.
const KEEP = 200;
const store = new Map<string, SlotState>();
const listeners = new Set<() => void>();
const sockets = new Map<string, WebSocket>();
const pendingSend = new Map<string, object[]>();
const activeRequest = new Map<string, string>();
const sentRequests = new Set<string>();
const textParts = new Map<string, Map<string, TextParts>>();
const typedTurns = new Map<string, string[]>();
const typedCompletion = new Map<string, string>();
const typedClients = new Set<string>();
const textTimers = new Map<string, number>();
const acceptedCallbacks = new Map<string, () => void>();
const users = new Map<string, number>();
const closeTimers = new Map<string, number>();
const expectHistory = new Set<string>();
/** Waiting for the answer of a bridge command (/status, /model), which carries no request id. */
const pendingCommand = new Map<string, number>();
/** A rename waiting for the bridge's confirmation. */
const pendingRename = new Map<string, { resolve: () => void; reject: (e: Error) => void; timer: number }>();
/** Archive and delete calls waiting for the bridge's answer, by "slot:action". */
const pendingOps = new Map<string, { resolve: () => void; reject: (e: Error) => void; timer: number }>();

function settleOp(slot: string, action: 'archive' | 'delete', error?: string) {
  const key = `${slot}:${action}`;
  const p = pendingOps.get(key);
  if (!p) return;
  window.clearTimeout(p.timer);
  pendingOps.delete(key);
  if (error) p.reject(new Error(error));
  else p.resolve();
}

function sessionOp(slot: string, action: 'archive' | 'delete', payload: object): Promise<void> {
  settleOp(slot, action, tr('abgelöst', 'superseded'));
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => settleOp(slot, action, tr('Keine Antwort von der Brücke', 'No answer from the bridge')), 30_000);
    pendingOps.set(`${slot}:${action}`, { resolve, reject, timer });
    send(slot, { ...payload, slotId: slotIdOf(slot), contextId: get(slot).contextId });
  });
}

/** Someone waiting for the end of the running turn (see askBridge). */
const waiters = new Map<string, (reply: BridgeReply) => void>();
const cancelWaiters = new Map<string, { slot: string; resolve: () => void; reject: (error: Error) => void; timer: number; promise: Promise<void> }>();
const cancelRequests = new Map<string, string>();

function settleCancel(requestId: string, error?: string) {
  const pending = cancelWaiters.get(requestId);
  if (!pending) return;
  window.clearTimeout(pending.timer);
  cancelWaiters.delete(requestId);
  if (error) pending.reject(new Error(error));
  else pending.resolve();
}

function persistSlot(slot: string) {
  if (PORTABLE_HUD) return;
  const s = get(slot);
  const id = activeRequest.get(slot);
  try {
    localStorage.setItem(storageKey(slot), JSON.stringify({
      messages: s.messages.slice(-KEEP), contextId: s.contextId, threadId: s.threadId,
      resumeState: s.resumeState, error: s.resumeState === 'failed' ? s.error : undefined,
      request: id ? { id, sent: sentRequests.has(id), cancelPending: cancelRequests.get(slot) === id } : undefined,
    }));
  } catch { /* private mode: current page still owns its request */ }
}

function settleWaiter(slot: string, reply: BridgeReply) {
  const w = waiters.get(slot);
  waiters.delete(slot);
  w?.(reply);
}

function settleRename(slot: string, error?: string) {
  const p = pendingRename.get(slot);
  if (!p) return;
  window.clearTimeout(p.timer);
  pendingRename.delete(slot);
  if (error) p.reject(new Error(error));
  else p.resolve();
}

const storageKey = (slot: string) => `jarvis.bridge.${slot}`;
/**
 * A store key is the bridge slot, optionally with a channel of its own: "ADMIN" is the HUD chat
 * with Codex, "ADMIN@room" its War Room conversation. Each key has its own context and thread.
 */
const slotIdOf = (key: string) => key.split('@')[0];

function load(slot: string): SlotState {
  let saved: Partial<SlotState> & { request?: { id?: string; sent?: boolean; cancelPending?: boolean } } = {};
  try {
    if (!PORTABLE_HUD) saved = JSON.parse(localStorage.getItem(storageKey(slot)) ?? '{}') as Partial<SlotState>;
  } catch {
    saved = {};
  }
  const recovered = typeof saved.request?.id === 'string' && saved.request.sent === true;
  if (recovered) {
    activeRequest.set(slot, saved.request!.id!);
    sentRequests.add(saved.request!.id!);
    if (saved.request!.cancelPending) cancelRequests.set(slot, saved.request!.id!);
  }
  return {
    connected: false,
    running: recovered,
    cancelPending: recovered && saved.request?.cancelPending === true,
    resumeState: saved.resumeState,
    error: saved.resumeState === 'failed' ? saved.error : saved.request?.id && !recovered ? tr('Vor dem Neuladen nicht gesendet. Bitte die erhaltene Nachricht erneut senden.', 'Not sent before reload. Please resend the retained message.') : undefined,
    draft: '',
    messages: Array.isArray(saved.messages) ? saved.messages.slice(-KEEP) : [],
    contextId: typeof saved.contextId === 'string' && saved.contextId ? saved.contextId : newContextId(),
    threadId: typeof saved.threadId === 'string' ? saved.threadId : undefined,
    sessions: [],
    archived: [],
    commands: [],
    approvals: [],
  };
}

function newContextId() {
  return 'hud-' + crypto.randomUUID();
}

function get(slot: string): SlotState {
  let s = store.get(slot);
  if (!s) {
    s = load(slot);
    store.set(slot, s);
  }
  return s;
}

function update(slot: string, patch: Partial<SlotState>, persist = false) {
  const next = { ...get(slot), ...patch };
  store.set(slot, next);
  if (persist) {
    try {
      persistSlot(slot);
    } catch {
      /* private mode: keep it for this visit only */
    }
  }
  listeners.forEach((l) => l());
}

function push(slot: string, msg: BridgeMessage, patch: Partial<SlotState> = {}) {
  update(slot, { ...patch, messages: [...get(slot).messages, msg] }, true);
}

function url() {
  return `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/codex-cli`;
}

function send(slot: string, payload: object) {
  if (PORTABLE_HUD) return;
  payload = { ...payload, hudFullText: true };
  const ws = sockets.get(slot);
  if (ws && ws.readyState === WebSocket.OPEN) {
    const request = payload as { type?: string; requestId?: string };
    if (request.type === 'input' && request.requestId) { sentRequests.add(request.requestId); persistSlot(slot); }
    ws.send(JSON.stringify(payload));
  }
  else {
    pendingSend.set(slot, [...(pendingSend.get(slot) ?? []), payload]);
    connect(slot);
  }
}

/** History of a resumed session: "> " lines are the user, the rest is the agent. */
function parseHistory(text: string): BridgeMessage[] {
  const out: BridgeMessage[] = [];
  for (const line of text.split('\n')) {
    const user = line.startsWith('> ');
    const role = user ? 'user' : 'agent';
    const body = user ? line.slice(2) : line;
    const last = out[out.length - 1];
    if (last && last.role === role) last.text += `\n${body}`;
    else out.push({ role, text: body, at: 0 });
  }
  return out.map((m) => ({ ...m, text: m.text.trim() })).filter((m) => m.text);
}

function watchText(slot: string) {
  window.clearTimeout(textTimers.get(slot)); textTimers.delete(slot);
  if (textParts.get(slot)?.size) textTimers.set(slot, window.setTimeout(() => finishWithNote(slot, 'Volltext konnte nicht vollständig geladen werden; bitte erneut öffnen.'), 60_000));
}
function chunkRequestId(id: string, revision: string) { return 'hud-text:' + id + ':' + revision; }
function upsertTyped(slot: string, raw: Record<string, unknown>, currentTurn = false) {
  if (typeof raw.id !== 'string' || typeof raw.revision !== 'string' || typeof raw.textLength !== 'number') throw new Error('Ungültige Volltext-Nachricht.');
  const id = raw.id;
  const role = raw.role === 'user' ? 'user' : 'agent';
  const previous = get(slot).messages.find((m) => m.id === id);
  const msg: BridgeMessage = { id, role, text: typeof raw.text === 'string' ? raw.text : '', at: previous?.at ?? Date.now(), channel: String(raw.channel ?? ''), incomplete: raw.complete !== true, revision: raw.revision };
  const existingParts = textParts.get(slot)?.get(id);
  const sameRevision = previous?.revision === raw.revision;
  if (sameRevision && (existingParts || previous?.incomplete === false)) {
    update(slot, { messages: get(slot).messages.map((m) => m.id === id ? { ...m, channel: msg.channel } : m) }, true);
    if (role === 'agent' && currentTurn) { const ids = typedTurns.get(slot) ?? []; if (!ids.includes(id)) ids.push(id); typedTurns.set(slot, ids); }
    return;
  }
  const messages = get(slot).messages.filter((m) => m.id !== raw.replacesId);
  // Replace the locally shown pending user prompt exactly once.
  if (role === 'user' && currentTurn) {
    const pending = messages.findIndex((m) => m.role === 'user' && m.id === 'pending:' + activeRequest.get(slot));
    if (pending >= 0) messages.splice(pending, 1);
  }
  const at = messages.findIndex((m) => m.id === id);
  if (at >= 0) messages[at] = msg; else messages.push(msg);
  update(slot, { messages }, true);
  if (role === 'agent' && currentTurn) {
    const ids = typedTurns.get(slot) ?? [];
    if (!ids.includes(id)) ids.push(id);
    typedTurns.set(slot, ids);
  }
  let parts = textParts.get(slot);
  if (!parts) { parts = new Map(); textParts.set(slot, parts); }
  if (raw.complete === true) {
    if (Array.from(msg.text).length !== raw.textLength) throw new Error('Volltextlänge stimmt nicht.');
    parts.delete(id);
  } else {
    parts.set(id, { id, revision: raw.revision, offset: 0, text: '', length: raw.textLength });
    send(slot, { type: 'conversation_message.get', hudFullText: true, slotId: slotIdOf(slot), contextId: get(slot).contextId,
      sessionId: get(slot).threadId, messageId: id, revision: raw.revision, offset: 0, requestId: chunkRequestId(id, raw.revision) });
  }
}
function finishTypedTurn(slot: string) {
  if (!typedCompletion.has(slot)) return;
  const ids = typedTurns.get(slot) ?? [];
  if (ids.some((id) => textParts.get(slot)?.has(id) || !get(slot).messages.some((m) => m.id === id && !m.incomplete))) return;
  const final = typedCompletion.get(slot) ?? '';
  typedCompletion.delete(slot);
  const messages = get(slot).messages.filter((m) => m.id && ids.includes(m.id) && m.role === 'agent');
  const finished = activeRequest.get(slot);
  if (finished) settleCancel(finished);
  cancelRequests.delete(slot);
  sentRequests.delete(finished ?? '');
  activeRequest.delete(slot); acceptedCallbacks.delete(slot);
  if (!messages.length && final) push(slot, { role: 'agent', text: final, at: Date.now() });
  update(slot, { running: false, cancelPending: false, draft: '', error: undefined }, true);
  settleWaiter(slot, { text: messages.length ? messages.map((m) => m.text).join('\n\n') : final, threadId: get(slot).threadId });
  typedTurns.delete(slot);
  send(slot, { type: 'codex_sessions.list', slotId: slotIdOf(slot), contextId: get(slot).contextId });
}
function typedFrame(slot: string, data: Record<string, unknown>): boolean {
  const kind = String(data.type ?? '');
  if (!kind.startsWith('conversation_')) return false;
  if (data.contextId !== get(slot).contextId || (data.slotId && data.slotId !== slotIdOf(slot))) return true;
  if (get(slot).threadId && data.sessionId && get(slot).threadId !== data.sessionId) return true;
  if (kind === 'conversation_state') {
    if (data.requestId !== activeRequest.get(slot)) return true;
    if (data.state === 'completed') {
      acceptedCallbacks.get(slot)?.(); acceptedCallbacks.delete(slot);
      typedTurns.set(slot, Array.isArray(data.messageIds) ? data.messageIds.filter((id): id is string => typeof id === 'string') : []);
      typedCompletion.set(slot, ''); finishTypedTurn(slot);
    } else if (data.state === 'running') {
      acceptedCallbacks.get(slot)?.(); acceptedCallbacks.delete(slot);
    } else {
      if (data.state === 'interrupted') settleCancel(String(data.requestId));
      finishWithNote(slot, String(data.message ?? (data.state === 'interrupted' ? 'Gestoppt.' : 'Auftragsstatus nicht wiederherstellbar; nichts erneut gesendet.')));
    }
    return true;
  }
  if (kind === 'conversation_error') {
    if (data.requestId && data.requestId !== activeRequest.get(slot) && data.requestId !== 'hud-history' &&
        ![...(textParts.get(slot)?.values() ?? [])].some((p) => data.requestId === chunkRequestId(p.id, p.revision))) return true;
    if (!data.requestId && activeRequest.has(slot)) update(slot, { error: 'Verlauf nicht verfügbar: ' + String(data.message ?? 'Fehler') });
    else finishWithNote(slot, 'Volltext nicht verfügbar: ' + String(data.message ?? 'Fehler'));
    return true;
  }
  if (typeof data.sessionId === 'string' && data.sessionId) {
    if (get(slot).threadId && get(slot).threadId !== data.sessionId && activeRequest.has(slot)) return true;
    update(slot, { threadId: data.sessionId }, true);
  }
  typedClients.add(slot);
  try {
    if (kind === 'conversation_history') {
      if (data.cursor === 0) { update(slot, { messages: [] }); textParts.delete(slot); }
      for (const raw of (Array.isArray(data.messages) ? data.messages : [])) upsertTyped(slot, raw as Record<string, unknown>);
      if (typeof data.nextCursor === 'number') send(slot, { type: 'conversation_history.list', hudFullText: true, slotId: slotIdOf(slot), contextId: get(slot).contextId, sessionId: get(slot).threadId, cursor: data.nextCursor, requestId: 'hud-history' });
    } else if (data.mode === 'upsert' && data.message) {
      upsertTyped(slot, data.message as Record<string, unknown>, data.requestId === activeRequest.get(slot));
    } else if (data.mode === 'chunk' && typeof data.messageId === 'string') {
      const current = textParts.get(slot)?.get(data.messageId);
      if (!current || current.revision !== data.revision) return true; // Superseded revision.
      const next = appendTextPart(current, { offset: Number(data.offset), text: String(data.text ?? ''), revision: String(data.revision), textLength: Number(data.textLength), nextOffset: typeof data.nextOffset === 'number' ? data.nextOffset : null, complete: data.complete === true });
      if (data.complete === true) {
        textParts.get(slot)?.delete(data.messageId);
        update(slot, { messages: get(slot).messages.map((m) => m.id === data.messageId ? { ...m, text: next.text, incomplete: false } : m) }, true);
      } else {
        textParts.get(slot)?.set(data.messageId, next);
        send(slot, { type: 'conversation_message.get', hudFullText: true, slotId: slotIdOf(slot), contextId: get(slot).contextId, sessionId: get(slot).threadId, messageId: data.messageId, revision: next.revision, offset: next.offset, requestId: chunkRequestId(data.messageId, next.revision) });
      }
    }
    watchText(slot);
    finishTypedTurn(slot);
  } catch (e) { finishWithNote(slot, 'Volltextfehler: ' + (e as Error).message); }
  return true;
}

function onFrame(slot: string, data: Record<string, unknown>) {
  if (typedFrame(slot, data)) return;
  const type = String(data.type ?? '');
  const mine = typeof data.requestId === 'string' && data.requestId === activeRequest.get(slot);
  const text = typeof data.text === 'string' ? data.text : '';
  const scoped = !data.contextId || data.contextId === get(slot).contextId;
  if (!scoped) return;
  if (type === 'cancel_ack' && typeof data.requestId === 'string') {
    if (data.state === 'finished') {
      if (cancelRequests.get(slot) === data.requestId) { cancelRequests.delete(slot); update(slot, { cancelPending: false, error: undefined }, true); }
      settleCancel(data.requestId);
      if (mine) send(slot, { type: 'codex_context.attach', slotId: slotIdOf(slot), contextId: get(slot).contextId, sessionId: get(slot).threadId, recoverRequestId: data.requestId, approvals: true });
    } else if (data.state === 'rejected') {
      if (cancelRequests.get(slot) === data.requestId) { cancelRequests.delete(slot); update(slot, { cancelPending: false }, true); }
      settleCancel(data.requestId, String(data.message ?? 'Abbruch nicht bestätigt.'));
      if (mine) { cancelRequests.delete(slot); update(slot, { cancelPending: false, error: String(data.message ?? 'Abbruch nicht bestätigt.') }, true); }
    }
    return;
  }
  if (type === 'turn_completed' && typeof data.requestId === 'string') {
    if (cancelRequests.get(slot) === data.requestId) { cancelRequests.delete(slot); update(slot, { cancelPending: false }, true); }
    settleCancel(data.requestId);
  }
  switch (type) {
    case 'status':
      if (typeof data.slotCwd === 'string') update(slot, { cwd: data.slotCwd });
      if (mine && data.state === 'error') finishWithNote(slot, String(data.message ?? 'Fehler'), String(data.message ?? 'Error'));
      break;
    case 'accepted':
      if (mine) { acceptedCallbacks.get(slot)?.(); acceptedCallbacks.delete(slot); }
      if (mine) update(slot, { threadId: typeof data.sessionId === 'string' && data.sessionId ? data.sessionId : get(slot).threadId }, true);
      break;
    case 'busy':
      if (mine)
        finishWithNote(
          slot,
          'Ist gerade in einem anderen Gespräch beschäftigt (z. B. in deiner App). Versuch es gleich nochmal.',
          'Busy in another conversation right now (e.g. in your app). Try again in a moment.',
        );
      break;
    case 'error':
      if (get(slot).resumeState === 'pending' && !data.action && !data.requestId) {
        update(slot, { resumeState: 'failed', error: String(data.message ?? tr('Sitzungswechsel fehlgeschlagen.', 'Session switch failed.')) }, true);
        break;
      }
      if (data.action === 'rename') {
        settleRename(slot, String(data.message ?? tr('Umbenennen fehlgeschlagen', 'Renaming failed')));
        break;
      }
      if (data.action === 'archive' || data.action === 'delete') {
        settleOp(slot, data.action, String(data.message ?? tr('fehlgeschlagen', 'failed')));
        break;
      }
      if (mine || (!data.requestId && get(slot).running && data.contextId === get(slot).contextId))
        finishWithNote(slot, String(data.message ?? 'Fehler'), String(data.message ?? 'Error'));
      break;
    case 'output':
      // Replayed transcript frames are history, never deltas of the recovered active request.
      if (data.replay === true) break;
      if (mine) update(slot, { draft: data.append === false ? text : get(slot).draft + text });
      else if (!data.requestId && pendingCommand.has(slot)) {
        window.clearTimeout(pendingCommand.get(slot));
        pendingCommand.delete(slot);
        push(slot, { role: 'agent', text: '```\n' + text.trim() + '\n```', at: Date.now() });
      } else if (!typedClients.has(slot) && !data.requestId && expectHistory.has(slot)) {
        expectHistory.delete(slot);
        update(slot, { messages: parseHistory(text), draft: '' }, true);
      }
      break;
    case 'turn_completed':
      if (mine && typeof data.outcome === 'string' && data.outcome !== 'completed') {
        if (typeof data.finalText === 'string' && data.finalText && !get(slot).messages.some((m) => m.role === 'agent' && m.text === data.finalText))
          push(slot, { role: 'agent', text: data.finalText, at: Date.now() });
        finishWithNote(slot, String(data.error || (data.outcome === 'interrupted' ? 'Gestoppt.' : 'Auftrag fehlgeschlagen.')));
        break;
      }
      if (mine && data.hudFullText === true && typedClients.has(slot)) {
        typedCompletion.set(slot, typeof data.finalText === 'string' ? data.finalText : '');
        finishTypedTurn(slot);
        break;
      }
      if (mine) {
        const id = activeRequest.get(slot);
        if (id) { sentRequests.delete(id); settleCancel(id); }
        activeRequest.delete(slot); cancelRequests.delete(slot);
        const final = typeof data.finalText === 'string' && data.finalText.trim() ? data.finalText : get(slot).draft;
        push(slot, { role: 'agent', text: final || tr('(keine Antwort)', '(no answer)'), at: Date.now() }, { running: false, cancelPending: false, draft: '' });
        send(slot, { type: 'codex_sessions.list', slotId: slotIdOf(slot), contextId: get(slot).contextId });
        settleWaiter(slot, { text: final, threadId: get(slot).threadId });
      }
      break;
    case 'approval_request':
      // Every conversation of this agent hears the question; only the one it belongs to shows it.
      if (typeof data.approvalId === 'string' && (!data.contextId || data.contextId === get(slot).contextId)) {
        const kind = data.kind === 'fileChange' || data.kind === 'tool' ? data.kind : 'command';
        const a: BridgeApproval = {
          id: data.approvalId,
          kind,
          command: typeof data.command === 'string' ? data.command : undefined,
          cwd: typeof data.cwd === 'string' ? data.cwd : undefined,
          reason: typeof data.reason === 'string' && data.reason ? data.reason : undefined,
          files: Array.isArray(data.files)
            ? (data.files as Record<string, unknown>[]).map((f) => ({ path: String(f.path ?? ''), kind: String(f.kind ?? '') }))
            : undefined,
          diff: typeof data.diff === 'string' && data.diff.trim() ? data.diff : undefined,
          tool: typeof data.tool === 'string' ? data.tool : undefined,
          input: typeof data.input === 'string' ? data.input : undefined,
          canAlwaysAllow: data.canAlwaysAllow === true,
          at: Date.now(),
        };
        update(slot, { approvals: [...get(slot).approvals.filter((x) => x.id !== a.id), a] });
      }
      break;
    case 'approval_resolved':
      if (get(slot).approvals.some((x) => x.id === data.approvalId)) {
        update(slot, { approvals: get(slot).approvals.filter((x) => x.id !== data.approvalId) });
      }
      break;
    case 'codex_session_archived':
      settleOp(slot, 'archive');
      break;
    case 'codex_session_deleted':
      if (data.deleted === false) settleOp(slot, 'delete', String(data.message ?? tr('Löschen nicht möglich', 'Cannot delete')));
      else {
        settleOp(slot, 'delete');
        // A deleted session cannot be continued; the HUD starts a new conversation.
        if (data.sessionId && data.sessionId === get(slot).threadId && !get(slot).running) newBridgeConversation(slot);
        send(slot, { type: 'codex_sessions.list', archived: true, slotId: slotIdOf(slot), contextId: get(slot).contextId });
      }
      break;
    case 'codex_sessions':
      if (Array.isArray(data.sessions)) {
        update(slot, {
          [data.archived === true ? 'archived' : 'sessions']: (data.sessions as Record<string, unknown>[])
            .filter((s) => typeof s.id === 'string')
            .map((s) => ({
              id: String(s.id),
              // Codex sends label/updatedAt, the Claude engine title (first prompt)/updatedAtMs.
              label: String(s.label ?? s.title ?? String(s.id).slice(0, 8)),
              subtitle: typeof s.subtitle === 'string' ? s.subtitle : undefined,
              updatedAt: typeof s.updatedAt === 'number' && s.updatedAt > 0 ? s.updatedAt : typeof s.updatedAtMs === 'number' ? s.updatedAtMs : undefined,
              source: typeof s.source === 'string' ? s.source : undefined,
              isCurrent: s.id === get(slot).threadId,
            }))
            .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)),
        });
      }
      break;
    case 'codex_models': {
      const models = Array.isArray(data.models)
        ? (data.models as Record<string, unknown>[]).filter((m) => typeof m.id === 'string').map((m) => ({ id: String(m.id), label: String(m.label ?? m.displayName ?? m.id) }))
        : [];
      update(slot, {
        models: {
          models,
          currentModelId: (data.currentModelId as string | null) ?? null,
          effectiveModelId: typeof data.effectiveModelId === 'string' ? data.effectiveModelId : undefined,
          reasoningOptions: Array.isArray(data.reasoningOptions) ? (data.reasoningOptions as unknown[]).map((r) => String((r as { id?: string })?.id ?? r)) : [],
          currentReasoningEffort: typeof data.currentReasoningEffort === 'string' ? data.currentReasoningEffort : undefined,
        },
      });
      break;
    }
    case 'codex_session_renamed':
      settleRename(slot);
      break;
    case 'codex_commands':
      if (Array.isArray(data.commands)) {
        update(slot, {
          commands: (data.commands as Record<string, unknown>[])
            .filter((c) => typeof c.name === 'string')
            .map((c) => ({
              name: String(c.name),
              args: typeof c.args === 'string' && c.args ? c.args : undefined,
              description: String(c.description ?? ''),
            })),
        });
      }
      break;
    case 'codex_resumed':
      if (get(slot).resumeState === 'pending' && data.sessionId === get(slot).threadId) {
        expectHistory.add(slot);
        update(slot, { resumeState: undefined, error: undefined, messages: [] }, true);
      }
      break;
  }
}

/** Shows the note in the HUD's language; a waiting War Room gets the German one (it goes into the room). */
function finishWithNote(slot: string, note: string, noteEn = note) {
  const id = activeRequest.get(slot);
  if (id) settleCancel(id, note === 'Gestoppt.' ? undefined : note);
  cancelRequests.delete(slot);
  sentRequests.delete(activeRequest.get(slot) ?? '');
  activeRequest.delete(slot);
  acceptedCallbacks.delete(slot);
  typedCompletion.delete(slot); typedTurns.delete(slot);
  textParts.delete(slot);
  window.clearTimeout(textTimers.get(slot)); textTimers.delete(slot);
  const shown = tr(note, noteEn);
  push(slot, { role: 'note', text: shown, at: Date.now() }, { running: false, cancelPending: false, draft: '', error: shown, approvals: [] });
  settleWaiter(slot, { text: '', error: note, errorEn: noteEn });
}

function connect(slot: string) {
  if (IS_DEMO || PORTABLE_HUD) return;
  const existing = sockets.get(slot);
  if (existing && (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)) return;
  const ws = new WebSocket(url());
  sockets.set(slot, ws);
  ws.onopen = () => {
    if (sockets.get(slot) !== ws) return;
    update(slot, { connected: true, error: get(slot).resumeState === 'failed' ? get(slot).error : undefined });
    const ctx = get(slot).contextId;
    // Attach to this agent's HUD conversation so its live status reaches us; the HUD also
    // understands War Room questions (approvals), unlike the phone apps.
    ws.send(JSON.stringify({ type: 'codex_context.attach', hudFullText: true, slotId: slotIdOf(slot), contextId: ctx, sessionId: get(slot).threadId, recoverRequestId: sentRequests.has(activeRequest.get(slot) ?? '') ? activeRequest.get(slot) : undefined, approvals: true }));
    if (get(slot).resumeState === 'pending')
      ws.send(JSON.stringify({ type: 'codex_session.resume', hudFullText: true, slotId: slotIdOf(slot), contextId: ctx, sessionId: get(slot).threadId }));
    typedClients.delete(slot);
    ws.send(JSON.stringify({ type: 'codex_sessions.list', slotId: slotIdOf(slot), contextId: ctx }));
    ws.send(JSON.stringify({ type: 'codex_models.list', slotId: slotIdOf(slot), contextId: ctx }));
    ws.send(JSON.stringify({ type: 'codex_commands.list', slotId: slotIdOf(slot), contextId: ctx }));
    for (const p of pendingSend.get(slot) ?? []) {
      const request = p as { type?: string; requestId?: string };
      if (request.type === 'input' && request.requestId) { sentRequests.add(request.requestId); persistSlot(slot); }
      ws.send(JSON.stringify(p));
    }
    const cancellation = cancelRequests.get(slot);
    if (cancellation && !(pendingSend.get(slot) ?? []).some((p) => (p as { type?: string; requestId?: string }).type === 'stop' && (p as { requestId?: string }).requestId === cancellation))
      ws.send(JSON.stringify({ type: 'stop', hudFullText: true, slotId: slotIdOf(slot), contextId: ctx, requestId: cancellation }));
    pendingSend.delete(slot);
  };
  ws.onmessage = (e) => {
    if (sockets.get(slot) !== ws) return;
    try {
      onFrame(slot, JSON.parse(String(e.data)) as Record<string, unknown>);
    } catch {
      /* not JSON: ignore */
    }
  };
  ws.onclose = () => {
    if (sockets.get(slot) !== ws) return;
    sockets.delete(slot);
    update(slot, { connected: false });
    // Stay connected while the view is open or an answer is on its way.
    if ((users.get(slot) ?? 0) > 0 || get(slot).running || get(slot).resumeState === 'pending') window.setTimeout(() => connect(slot), 3000);
  };
}

function subscribeStore(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** The current state of a store key, without opening a connection. */
export const bridgeSnapshot = (slot: string): SlotState => get(slot);

/** Follows a store key without opening a connection (e.g. for a badge). */
export function useBridgeState(slot: string): SlotState {
  return useSyncExternalStore(subscribeStore, () => get(slot));
}

/** Keeps the connection for an agent open while a view uses it. */
export function useBridgeSlot(slot: string): SlotState {
  useEffect(() => {
    users.set(slot, (users.get(slot) ?? 0) + 1);
    window.clearTimeout(closeTimers.get(slot));
    connect(slot);
    return () => {
      users.set(slot, (users.get(slot) ?? 1) - 1);
      closeTimers.set(
        slot,
        window.setTimeout(() => {
          if ((users.get(slot) ?? 0) === 0 && !get(slot).running) sockets.get(slot)?.close();
        }, 60_000),
      );
    };
  }, [slot]);
  return useSyncExternalStore(subscribeStore, () => get(slot));
}

export function sendToBridge(slot: string, text: string, opts: { modelId?: string; reasoningEffort?: string; approvals?: boolean; requestId?: string; onAccepted?: () => void } = {}) {
  const s = get(slot);
  requireConfirmedSession(slot);
  if (s.running) throw new Error(tr('Arbeitet noch. Die Nachricht wurde nicht gesendet.', 'Still working. The message was not sent.'));
  const requestId = opts.requestId ?? crypto.randomUUID();
  activeRequest.set(slot, requestId);
  typedTurns.set(slot, []); typedCompletion.delete(slot);
  if (opts.onAccepted) acceptedCallbacks.set(slot, opts.onAccepted);
  push(slot, { id: 'pending:' + requestId, role: 'user', text, at: Date.now() }, { running: true, draft: '', error: undefined });
  send(slot, {
    type: 'input',
    hudFullText: true,
    text,
    requestId,
    slotId: slotIdOf(slot),
    contextId: s.contextId,
    ...(s.threadId ? { sessionId: s.threadId } : {}),
    ...(opts.modelId ? { modelId: opts.modelId } : {}),
    ...(opts.reasoningEffort ? { reasoningEffort: opts.reasoningEffort } : {}),
    ...(opts.approvals ? { approvals: true } : {}),
  });
}

/** Sends a message and waits for the end of the turn (answer, error, or stop). */
export function askBridge(slot: string, text: string, opts: { approvals?: boolean; requestId?: string; onAccepted?: () => void } = {}): Promise<BridgeReply> {
  // German on purpose: the War Room posts the error into the room, which the agents read.
  if (get(slot).running) return Promise.resolve({ text: '', error: 'Arbeitet noch an etwas anderem.', errorEn: 'Still working on something else.' });
  return new Promise((resolve) => {
    waiters.set(slot, resolve);
    sendToBridge(slot, text, opts);
  });
}

/** Operator's answer to an open question; the bridge tells every client once it is settled. */
export function answerApproval(slot: string, approvalId: string, decision: ApprovalDecision) {
  update(slot, { approvals: get(slot).approvals.filter((x) => x.id !== approvalId) });
  send(slot, { type: 'approval.respond', approvalId, decision, slotId: slotIdOf(slot), contextId: get(slot).contextId });
}

/** Points a store key at a given conversation (the War Room keeps its own on the VPS). */
export function setBridgeConversation(slot: string, contextId: string, threadId?: string) {
  const s = get(slot);
  if (s.contextId === contextId && s.threadId === threadId) return;
  if (s.running) return;
  update(slot, { contextId, threadId, messages: s.contextId === contextId ? s.messages : [], draft: '', approvals: [], error: undefined }, true);
  // Server-owned room jobs do not send input through this browser. Rebind the
  // existing observer explicitly so pending approval cards follow the room.
  if (sockets.get(slot)?.readyState === WebSocket.OPEN)
    send(slot, { type: 'codex_context.attach', slotId: slotIdOf(slot), contextId, sessionId: threadId, approvals: true });
}

/** Commands of the bridge and the HUD itself (in the chosen language); the agent's own come from the bridge (see `commands`). */
export const bridgeCommands = (): CommandItem[] => [
  { name: '/new', description: tr('Neues Gespräch im HUD beginnen', 'Start a new conversation in the HUD') },
  { name: '/stop', description: tr('Laufende Antwort stoppen', 'Stop the current answer') },
  { name: '/status', description: tr('Status: Sitzung, Modell, Denkstufe, beschäftigt oder bereit', 'Status: session, model, reasoning, busy or ready') },
  { name: '/model', args: tr('modell', 'model'), description: tr('Modelle anzeigen oder eines wählen', 'Show models or pick one') },
  { name: '/resume', args: tr('sitzungs-id', 'session-id'), description: tr('Eine vorhandene Sitzung im HUD fortsetzen', 'Continue an existing session in the HUD') },
  { name: '/copy', description: tr('Letzte Antwort kopieren', 'Copy the last answer') },
  { name: '/export', description: tr('Gespräch als Markdown-Datei speichern', 'Save the conversation as a Markdown file') },
];

/** The HUD's own commands plus the agent's, without duplicates. */
export function slotCommands(state: SlotState): CommandItem[] {
  const own = bridgeCommands();
  const seen = new Set(own.map((c) => c.name));
  return [...own, ...state.commands.filter((c) => !seen.has(c.name))];
}

/**
 * Runs a "/" command. /new, /stop and /resume act in the HUD; /status and /model are answered by
 * the bridge right away; anything else (e.g. your own Claude commands) goes out as a normal message.
 */
export function commandToBridge(slot: string, text: string, opts: { modelId?: string; reasoningEffort?: string } = {}) {
  const [cmd, ...rest] = text.trim().split(/\s+/);
  const arg = rest.join(' ');
  if (cmd === '/new') return newBridgeConversation(slot);
  if (cmd === '/stop') return stopBridge(slot);
  if (cmd === '/resume' && arg) return resumeBridgeSession(slot, arg);
  requireConfirmedSession(slot);
  if (cmd === '/status' || cmd === '/model') {
    push(slot, { role: 'user', text, at: Date.now() });
    window.clearTimeout(pendingCommand.get(slot));
    pendingCommand.set(slot, window.setTimeout(() => pendingCommand.delete(slot), 8000));
    send(slot, { type: 'input', text: arg ? `${cmd} ${arg}` : cmd, slotId: slotIdOf(slot), contextId: get(slot).contextId });
    if (cmd === '/model' && arg) send(slot, { type: 'codex_models.list', slotId: slotIdOf(slot), contextId: get(slot).contextId });
    return;
  }
  sendToBridge(slot, text, opts);
}

/** Cancels exactly one request. A timeout means unconfirmed, never "stopped". */
export function cancelBridgeRequest(slot: string, requestId: string): Promise<void> {
  const existing = cancelWaiters.get(requestId);
  if (existing) return existing.promise;
  if (requestId === activeRequest.get(slot) && !sentRequests.has(requestId)) {
    pendingSend.set(slot, (pendingSend.get(slot) ?? []).filter((p) => (p as { requestId?: string }).requestId !== requestId));
    finishWithNote(slot, 'Gestoppt.', 'Stopped.');
    return Promise.resolve();
  }
  cancelRequests.set(slot, requestId);
  update(slot, { cancelPending: true, error: tr('Abbruch ausstehend; warte auf Bestätigung.', 'Cancellation pending; waiting for confirmation.') }, true);
  let resolve!: () => void, reject!: (error: Error) => void;
  const promise = new Promise<void>((ok, fail) => { resolve = ok; reject = fail; });
  const timer = window.setTimeout(() => settleCancel(requestId, tr('Abbruch noch nicht bestätigt. Der Auftrag bleibt sichtbar.', 'Cancellation not confirmed yet. The task remains visible.')), 15_000);
  cancelWaiters.set(requestId, { slot, resolve, reject, timer, promise });
  // Repeated cancellation during an outage does not accumulate stale Stops.
  pendingSend.set(slot, (pendingSend.get(slot) ?? []).filter((p) => !((p as { type?: string }).type === 'stop' && (p as { requestId?: string }).requestId === requestId)));
  send(slot, { type: 'stop', slotId: slotIdOf(slot), contextId: get(slot).contextId, requestId });
  return promise;
}

export function stopBridge(slot: string): Promise<void> {
  const requestId = activeRequest.get(slot);
  if (!requestId) return Promise.resolve();
  return cancelBridgeRequest(slot, requestId);
}

function requireConfirmedSession(slot: string) {
  const s = get(slot);
  if (s.resumeState === 'failed') throw new Error(s.error || tr('Bitte die Sitzung erneut öffnen.', 'Please reopen the session.'));
  if (s.resumeState === 'pending') throw new Error(tr('Der Sitzungswechsel wird noch bestätigt.', 'Waiting for the session switch.'));
}

/** Fresh conversation: a new context id, so the next message starts a new thread. */
export function newBridgeConversation(slot: string) {
  if (get(slot).running) return;
  update(slot, { contextId: newContextId(), threadId: undefined, messages: [], draft: '', error: undefined, resumeState: undefined }, true);
}

/** Continue an existing Codex/Claude session in the HUD; its recent history is loaded. */
export function resumeBridgeSession(slot: string, sessionId: string) {
  if (get(slot).running) return;
  const contextId = newContextId();
  bridgeDraftKey(slot, contextId, sessionId);
  // A resume error has no request or context ID. Use a separate connection for
  // this selection so a late answer for the previous thread cannot settle it.
  const previous = sockets.get(slot);
  sockets.delete(slot);
  previous?.close();
  expectHistory.delete(slot);
  update(slot, { contextId, threadId: sessionId, resumeState: 'pending', messages: [], draft: '', error: undefined, approvals: [], connected: false }, true);
  connect(slot);
}

/** Names a Codex or Claude session where the agent itself keeps names, so every client shows it. */
export function renameBridgeSession(slot: string, sessionId: string, name: string): Promise<void> {
  settleRename(slot, tr('abgelöst', 'superseded'));
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => settleRename(slot, tr('Keine Antwort von der Brücke', 'No answer from the bridge')), 20_000);
    pendingRename.set(slot, { resolve, reject, timer });
    send(slot, { type: 'codex_session.rename', sessionId, name, slotId: slotIdOf(slot), contextId: get(slot).contextId });
  });
}

export function refreshBridgeSessions(slot: string, archived = false) {
  send(slot, { type: 'codex_sessions.list', ...(archived ? { archived: true } : {}), slotId: slotIdOf(slot), contextId: get(slot).contextId });
}

/** Takes a session out of the list or brings it back (Codex archives it, Claude only hides it). */
export function archiveBridgeSession(slot: string, sessionId: string, archived = true): Promise<void> {
  return sessionOp(slot, 'archive', { type: 'codex_session.archive', sessionId, archived });
}

/** Deletes a Codex session for good (Claude sessions can only be hidden). */
export function deleteBridgeSession(slot: string, sessionId: string): Promise<void> {
  return sessionOp(slot, 'delete', { type: 'codex_session.delete', sessionId });
}
