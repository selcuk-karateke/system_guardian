import { DEFAULT_OPERATOR, ROOM_OPERATOR_ID } from './hudIdentity';
import { useEffect, useSyncExternalStore } from 'react';
import { apiGet, apiPost, IS_DEMO } from './api';
import type { AgentInfo } from './apiTypes';
import { BRIDGE_AGENTS, setBridgeConversation } from './codexBridge';
import { tr } from '../ui/settings';

// The War Room: Operator, KIBO (lead), the other OpenClaw agents, Codex and Claude in one room.
// The timeline lives on the VPS (HUD bridge), so every device shows the same room. The page
// delegates durable jobs to the HUD bridge. Browsers display shared progress and can
// cancel the same immutable request from any device.

export type RoomMode = 'mention' | 'all' | 'council';

export interface RoomMessage {
  seq: number;
  id: string;
  at: number;
  /** "operator" or a participant id. */
  from: string;
  text: string;
  /** "reset": agents started over here (a divider line). */
  kind: 'msg' | 'note' | 'summary' | 'reset';
  /** The same text in English for Operator's view (notes, or an answer with an error); agents read `text`. */
  en?: string;
  to?: string[];
  job?: string;
  round?: number;
}

export interface RoomSettings {
  members: string[];
  mode: RoomMode;
  maxRounds: number;
  /** Per Codex/Claude slot: asks before commands and file changes (off unless switched on). */
  approvals?: Record<string, boolean>;
}

export interface RoomData {
  gen: number;
  seq: number;
  settings: RoomSettings;
  contexts: Record<string, { contextId: string; threadId?: string }>;
  seen: Record<string, number>;
  /** After a reset an agent no longer reads what came before this message number. */
  floor: Record<string, number>;
  /** How often an agent was reset (each reset: a new conversation). */
  epoch: Record<string, number>;
  /** "Leeren": the timeline shows only messages after this number. */
  viewFrom: number;
  activity: Record<string, { state: Activity; since: number }>;
  messages: RoomMessage[];
  updatedAt: number;
  jobs?: { id: string; state: string; held: { targets: string[]; round: number }[]; turns: { requestId: string; agentId: string; state: string }[] }[];
  hasOlder?: boolean;
  nextBefore?: number;
  hasNewer?: boolean;
  nextSince?: number;
}

export interface Participant {
  /** OpenClaw agent id ("main") or bridge slot ("ADMIN"). */
  id: string;
  kind: 'openclaw' | 'bridge';
  name: string;
  emoji: string;
  color: string;
  /** Lower-case @names, the first one shown. */
  aliases: string[];
  lead: boolean;
}

export type Activity = 'working' | 'approval' | 'cancel_pending' | 'unknown';

export interface WarRoomState {
  loaded: boolean;
  error?: string;
  savingSettings?: boolean;
  settingsError?: string;
  room: RoomData;
  participants: Participant[];
  /** Agents working for a job run on this page. */
  working: Record<string, Activity>;
  /** A job runs on this page. */
  busy: boolean;
  /** @names the round limit held back; "Weiter" passes them on. */
  held: { job: string; targets: string[]; round: number } | null;
}

/** Mode names; the agents always read the German one. */
export const MODE_LABEL: Record<RoomMode, { de: string; en: string }> = {
  mention: { de: 'Ansprache', en: 'Direct' },
  all: { de: 'Rundfrage', en: 'Ask all' },
  council: { de: 'Rat', en: 'Council' },
};

const EMPTY_ROOM: RoomData = {
  gen: 0,
  seq: 0,
  settings: { members: [], mode: 'mention', maxRounds: 3 },
  contexts: {},
  seen: {},
  floor: {},
  epoch: {},
  viewFrom: 0,
  activity: {},
  messages: [],
  updatedAt: 0,
};

const BRIDGE_LOOK: Record<string, { color: string; aliases: string[] }> = {
  ADMIN: { color: '#4dffa6', aliases: ['codex', 'admin'] },
  CLAUDE: { color: '#ffae57', aliases: ['claude'] },
};
const COLORS = ['#ffbe5a', '#ff7ad9', '#b18cff', '#ffd84d', '#7dffea', '#ff8a6b'];
/** OpenClaw takes up to 8000 characters per message; Codex and Claude read more. */

let state: WarRoomState = { loaded: false, room: EMPTY_ROOM, participants: [], working: {}, busy: false, held: null };
const listeners = new Set<() => void>();
let operator = DEFAULT_OPERATOR;

function set(patch: Partial<WarRoomState>) {
  state = { ...state, ...patch };
  if (patch.room) {
    const jobs = patch.room.jobs ?? [];
    state.busy = jobs.some((j) => ['queued','running','cancel_pending','unknown'].includes(j.state));
    state.working = Object.fromEntries(Object.entries(patch.room.activity).map(([id, a]) => [id, a.state]));
    const held = jobs.find((j) => j.held?.length);
    state.held = held ? { job:held.id, targets:[...new Set(held.held.flatMap((h) => h.targets))], round:Math.max(...held.held.map((h) => h.round)) } : null;
  }
  listeners.forEach((l) => l());
}

function setRoom(patch: Partial<RoomData>) {
  set({ room: { ...state.room, ...patch } });
}

const slug = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9-]/g, '');

export const participant = (id: string) => state.participants.find((p) => p.id === id);
export const leadOf = () => state.participants.find((p) => p.lead) ?? state.participants[0];
export const nameOf = (id: string) => (id === ROOM_OPERATOR_ID ? operator : (participant(id)?.name ?? id));

export function setRoomOperator(name: string) {
  operator = name || DEFAULT_OPERATOR;
}

/** Who is in the room right now: the chosen members (all when none were chosen), the lead always. */
export function members(): string[] {
  const all = state.participants.map((p) => p.id);
  const chosen = state.room.settings.members.filter((id) => all.includes(id));
  const lead = leadOf()?.id;
  const list = chosen.length ? chosen : all;
  return lead && !list.includes(lead) ? [lead, ...list] : list;
}

// ---------- loading and syncing ----------

function mergeMessages(list: RoomMessage[], replace = false) {
  const bySeq = new Map((replace ? [] : state.room.messages).map((m) => [m.seq, m]));
  for (const m of list) bySeq.set(m.seq, m);
  const messages = [...bySeq.values()].sort((a, b) => a.seq - b.seq);
  return messages;
}

async function loadParticipants(): Promise<Participant[]> {
  const { agents } = await apiGet<{ agents: AgentInfo[] }>('agents');
  const sorted = [...agents].sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  const taken = new Set<string>();
  const own = (list: string[]) => list.filter((a) => a && !taken.has(a) && (taken.add(a), true));
  const openclaw = sorted.map((a, i) => ({
    id: a.id,
    kind: 'openclaw' as const,
    name: a.name,
    emoji: a.emoji ?? '🤖',
    color: COLORS[i % COLORS.length],
    aliases: own([slug(a.name), a.id.toLowerCase()]),
    lead: a.isDefault,
  }));
  const bridge = BRIDGE_AGENTS.map((b) => ({
    id: b.slot,
    kind: 'bridge' as const,
    name: b.name,
    emoji: b.emoji,
    color: BRIDGE_LOOK[b.slot]?.color ?? '#9fb7ff',
    aliases: own(BRIDGE_LOOK[b.slot]?.aliases ?? [slug(b.name)]),
    lead: false,
  }));
  return [...openclaw, ...bridge];
}

let loading: Promise<void> | null = null;

export function ensureRoom(): Promise<void> {
  if (IS_DEMO) {
    set({ loaded: true, error: tr('Im Demo-Modus nicht verfügbar.', 'Not available in demo mode.') });
    return Promise.resolve();
  }
  if (state.loaded && state.participants.length) return Promise.resolve();
  loading ??= (async () => {
    try {
      const [participants, room] = await Promise.all([loadParticipants(), apiGet<RoomData>('room')]);
      set({ participants, room: { ...EMPTY_ROOM, ...room, messages: mergeMessages(room.messages, true) }, loaded: true, error: undefined });
    } catch (e) {
      set({ loaded: true, error: (e as Error).message });
    } finally {
      loading = null;
    }
  })();
  return loading;
}

/** New messages and state from the VPS (other devices take part too). */
let refreshing: Promise<void> | null = null;
export function refreshRoom(): Promise<void> {
  return refreshing ??= doRefreshRoom().finally(() => { refreshing = null; });
}
async function doRefreshRoom(): Promise<void> {
  if (IS_DEMO) return;
  if (!state.loaded || !state.participants.length) return ensureRoom();
  const revision = settingsRevision;
  try {
    const since = state.room.seq;
    let r = await apiGet<RoomData>('room', since ? { since: String(since) } : undefined);
    const history = [...r.messages];
    while (r.hasNewer) {
      if (!Number.isSafeInteger(r.nextSince) || r.nextSince! <= (history.at(-1)?.seq ?? since) - 1 || r.nextSince! <= since) throw new Error('Ungültige Fortsetzung des Raumverlaufs.');
      const page = await apiGet<RoomData>('room', { since: String(r.nextSince!) });
      if (page.gen !== r.gen) { r = page; break; }
      if (page.nextSince === r.nextSince) throw new Error('Raumverlauf konnte nicht weitergeladen werden.');
      history.push(...page.messages); r = page;
    }
    r = { ...r, messages: history, hasOlder: since > 0 ? state.room.hasOlder : r.hasOlder, nextBefore: since > 0 ? state.room.nextBefore : r.nextBefore };
    if (r.gen !== state.room.gen) {
      // Someone started a new room.
      const full = await apiGet<RoomData>('room');
      set({ room: { ...EMPTY_ROOM, ...full, messages: mergeMessages(full.messages, true) }, held: null, error: undefined });
      return;
    }
    // What this page just changed wins over an answer that may predate it; a reset done
    // elsewhere (a new epoch) wins over what this page remembers about that agent.
    const fresh = (t: number) => Date.now() - t < 4000;
    const seen = { ...(r.seen ?? {}) };
    for (const [id, seq] of Object.entries(state.room.seen)) {
      if ((r.epoch?.[id] ?? 0) === (state.room.epoch[id] ?? 0)) seen[id] = Math.max(seen[id] ?? 0, seq);
    }
    const contexts = { ...(r.contexts ?? {}) };
    for (const [slot, c] of Object.entries(state.room.contexts)) if (fresh(contextTouched.get(slot) ?? 0)) contexts[slot] = c;
    set({
      room: {
        ...EMPTY_ROOM,
        ...r,
        settings: pendingSettings || revision !== settingsRevision ? state.room.settings : r.settings,
        viewFrom: fresh(viewTouched) ? state.room.viewFrom : (r.viewFrom ?? 0),
        contexts,
        seen,
        messages: mergeMessages(r.messages),
      },
      error: undefined,
    });
  } catch (e) {
    set({ error: (e as Error).message });
  }
}

export async function loadOlderRoom(): Promise<void> {
  if (!state.room.hasOlder || state.room.nextBefore === undefined) return;
  const gen = state.room.gen;
  try {
    const page = await apiGet<RoomData>('room', { before: String(state.room.nextBefore) });
    if (gen !== state.room.gen || page.gen !== gen) return;
    setRoom({ messages: mergeMessages(page.messages), hasOlder: page.hasOlder, nextBefore: page.nextBefore });
  } catch (e) { set({ error: (e as Error).message }); }
}

async function post(msg: Omit<RoomMessage, 'seq' | 'id' | 'at' | 'kind'> & { kind?: RoomMessage['kind'] }): Promise<RoomMessage> {
  const { message } = await apiPost<{ message: RoomMessage }>('room/post', msg);
  setRoom({ messages: mergeMessages([message]), seq: Math.max(state.room.seq, message.seq) });
  return message;
}

/** Who a message addresses (those in the room), for the "who asked whom" list. */
export const mentionsOf = (text: string): string[] => mentionInfo(text).ids;

function saveRoom(patch: { settings?: Partial<RoomSettings>; contexts?: RoomData['contexts']; seen?: Record<string, number>; viewFrom?: number }) {
  return apiPost<RoomData>('room/update', patch).catch(() => undefined);
}

/** Immediate local approval display; the next shared snapshot remains authoritative. */
export function markApproval(id: string, waiting: boolean) {
  const current = state.room.activity[id];
  if (!current || current.state === 'cancel_pending') return;
  setRoom({ activity:{...state.room.activity,[id]:{...current,state:waiting?'approval':'working'}} });
}

// ---------- settings ----------

let settingsRevision = 0;
let pendingSettings = 0;
let settingsGeneration = 0;
let settingsQueue = Promise.resolve();
let viewTouched = 0;
/** Codex/Claude conversations this page just set up (their save may still be on its way). */
const contextTouched = new Map<string, number>();

export function setRoomSettings(patch: Partial<RoomSettings>) {
  const previous = state.room.settings;
  const group = settingsGeneration;
  settingsRevision++;
  pendingSettings++;
  set({ room: { ...state.room, settings: { ...previous, ...patch } }, settingsError: undefined, savingSettings: true });
  settingsQueue = settingsQueue.then(async () => {
    // A later optimistic change depends on its predecessors being accepted.
    if (group !== settingsGeneration) return;
    try {
      const saved = await apiPost<RoomData>('room/update', { settings: patch, expectedSettings: previous });
      if (pendingSettings === 1) setRoom({ settings: saved.settings });
    } catch (e) {
      settingsGeneration++;
      set({ settingsError: tr('Raumeinstellungen nicht bestätigt. ', 'Room settings were not confirmed. ') + (e as Error).message });
      let settings = previous;
      try { settings = (await apiGet<RoomData>('room')).settings; } catch { /* retain last confirmed values */ }
      setRoom({ settings });
    }
  }).finally(() => {
    pendingSettings--;
    settingsRevision++;
    if (!pendingSettings) set({ savingSettings: false });
  });
}

export function acceptConfirmedSettings() {
  if (!pendingSettings) set({ settingsError: undefined });
}

export function toggleMember(id: string) {
  const lead = leadOf()?.id;
  if (id === lead) return;
  const now = members();
  setRoomSettings({ members: now.includes(id) ? now.filter((x) => x !== id) : [...now, id] });
}

// ---------- @names ----------

/** Participants named with @name (or "Frag <Name> …"), in the room, in order; `all` when @all was used. */
function mentionInfo(text: string): { ids: string[]; all: boolean } {
  const clean = text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ');
  const inRoom = members();
  const ids: string[] = [];
  let all = false;
  const add = (id?: string) => id && !ids.includes(id) && ids.push(id);
  const byName = (name: string) => state.participants.find((p) => p.aliases.includes(slug(name)))?.id;
  for (const m of clean.matchAll(/(^|[^\w@.])@([\p{L}\w-]+)/gu)) {
    const h = m[2].toLowerCase();
    if (h === 'all' || h === 'alle') {
      all = true;
      inRoom.forEach(add);
    } else add(byName(h));
  }
  const ask = /^\s*frag(?:e)?\s+(\p{L}[\p{L}\w-]*)/iu.exec(clean);
  if (ask) add(byName(ask[1]));
  return { ids: ids.filter((id) => inRoom.includes(id)), all };
}

export const parseMentions = (text: string): string[] => mentionInfo(text).ids;

/** Names for the @ menu of the composer. */
export function mentionItems() {
  const inRoom = members();
  return [
    ...state.participants
      .filter((p) => inRoom.includes(p.id))
      .map((p) => ({ name: `@${p.aliases[0]}`, description: p.lead ? `${p.name} · ${tr('Leitung', 'Lead')}` : p.name })),
    { name: '@all', description: tr('Alle im Raum', 'Everyone in the room') },
  ];
}

// ---------- server-owned jobs ----------
/** Attach to shared bridge conversations so approval cards remain available on every device. */
export function attachBridgeConversations() {
  for (const [slot, c] of Object.entries(state.room.contexts)) setBridgeConversation(slot + '@room', c.contextId, c.threadId);
}
export const approvalsOn = (id: string) => state.room.settings.approvals?.[id] === true;
export function toggleApprovals(id: string) {
  setRoomSettings({ approvals: { ...(state.room.settings.approvals ?? {}), [id]: !approvalsOn(id) } });
}
let submission: { text: string; id: string } | null = null;
export async function sendToRoom(text: string): Promise<void> {
  await ensureRoom();
  if (state.error && !state.participants.length) throw new Error(state.error);
  do { await settingsQueue; } while (pendingSettings);
  if (state.settingsError) throw new Error(state.settingsError);
  if (!submission || submission.text !== text) submission = { text, id: 'j' + crypto.randomUUID().replaceAll('-', '') };
  const current = submission;
  try {
    await apiPost('room/run', { text, id: current.id, expectedSettings: state.room.settings });
  } catch (error) {
    if (submission === current && (error as { code?: string }).code === 'ROOM_NOT_ADMITTED') submission = null;
    throw error;
  }
  if (submission === current) submission = null;
  await refreshRoom();
}
export async function continueHeld() {
  const held = state.held;
  if (!held) return;
  try { await apiPost('room/continue', { id: held.job }); await refreshRoom(); }
  catch (e) { set({ error: (e as Error).message }); }
}
export async function stopAgent(id: string) {
  try { await apiPost('room/stop', { ids: [id] }); await refreshRoom(); }
  catch (e) { set({ error: (e as Error).message }); }
}
export async function stopAll() {
  try { await apiPost('room/stop', {}); await refreshRoom(); }
  catch (e) { set({ error: (e as Error).message }); }
}

/** "Leeren": the timeline starts empty on every device; the agents keep everything they know. */
export function clearView() {
  viewTouched = Date.now();
  setRoom({ viewFrom: state.room.seq });
  void saveRoom({ viewFrom: state.room.seq });
}

/** Shows the whole timeline again. */
export function showWholeView() {
  viewTouched = Date.now();
  setRoom({ viewFrom: 0 });
  void saveRoom({ viewFrom: 0 });
}

/** The chosen agents start over: their work stops, they get new conversations and read nothing from before. */
export async function resetAgents(ids: string[]): Promise<void> {
  if (!ids.length) return;
  // The server cancels and confirms active turns before resetting contexts.
  const room = await apiPost<RoomData>('room/reset', { ids });
  const working = { ...state.working };
  for (const id of ids) {
    delete working[id];
    contextTouched.delete(id);
  }
  set({ room: { ...EMPTY_ROOM, ...room, messages: mergeMessages(room.messages, true) }, working });
  const names = ids.map(nameOf);
  const who = (and: string) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} ${and} ${names[names.length - 1]}` : names[0]);
  await post({
    from: ROOM_OPERATOR_ID,
    text: `Reset – ${who('und')} ${names.length > 1 ? 'beginnen' : 'beginnt'} neu`,
    en: `Reset – ${who('and')} ${names.length > 1 ? 'start' : 'starts'} over`,
    kind: 'reset',
  }).catch(() => undefined);
}

/** The room as this page knows it right now. */
export const roomSnapshot = (): WarRoomState => state;

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** The room, kept up to date while the view is open. */
export function useWarRoom(): WarRoomState {
  useEffect(() => {
    void ensureRoom();
    const t = window.setInterval(() => void refreshRoom(), 2000);
    return () => window.clearInterval(t);
  }, []);
  return useSyncExternalStore(subscribe, roomSnapshot);
}

/** The room as far as this page knows it, without loading it (e.g. for the sidebar). */
export function useWarRoomState(): WarRoomState {
  return useSyncExternalStore(subscribe, roomSnapshot);
}
