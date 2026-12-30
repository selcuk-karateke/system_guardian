import { useSyncExternalStore } from 'react';
import { apiGet, apiPost, IS_DEMO } from '../data/api';
import type { GreetingResponse } from '../data/apiTypes';
import { loadWeather } from '../data/weather';
import { PORTABLE_HUD } from '../data/hudIdentity';
import { getSettings, setSetting, tr } from '../ui/settings';
import { greetingBrief, greetingRest } from './greeting';
import { toast } from '../ui/toast';
import { listenForWakeWord, type WakeListener } from './wakeword';

// Voice with KIBO: the talk session (live, over OpenClaw Talk) and the "Hey KIBO" wake word.
// The ring reads `voiceFrame()` every animation frame, so the audio level never re-renders React.

export type TalkMode = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'error';

export interface Caption {
  who: 'user' | 'jarvis';
  text: string;
}

export interface VoiceState {
  mode: TalkMode;
  /** The wake word listens (only while no talk runs). */
  wake: 'off' | 'listening' | 'error';
  /** Why the wake word is not listening. */
  wakeError?: string;
  /** Strongest wake word score of the last seconds (0…1), for the meter. */
  wakePeak: number;
  /** Microphone loudness while the wake word listens (0…1), for the meter. */
  micLevel: number;
  caption: Caption | null;
  error?: string;
  /** Operator's microphone is muted in the running call. */
  muted: boolean;
  /** The call is about to end for silence (the last seconds before KIBO hangs up). */
  endingSoon: boolean;
}

/** A running talk session (see talk.ts). */
export interface TalkSession {
  close(): void;
  setMuted(on: boolean): void;
  /** Hands KIBO something more to say (the rest of the greeting, once KIBO has prepared it). */
  say(text: string): void;
  /** How long the call may stay silent before it ends by itself. */
  setIdle(ms: number): void;
}

export interface TalkTarget {
  agentId: string;
  sessionKey: string;
}

interface DisplayedTalkChat {
  agentId: string;
  canWrite: boolean;
  currentKey(): string | undefined;
  prepareKey(signal: AbortSignal): Promise<string>;
}

/** Starts a talk session; reports its state through the callbacks. */
export type TalkStarter = (
  events: {
    mode(mode: TalkMode): void;
    level(level: number): void;
    caption(caption: Caption): void;
    ended(error?: string): void;
    /** The call is about to end for silence (true), or goes on after all (false). */
    ending(soon: boolean): void;
  },
  /** `opening`: something for KIBO to say before Operator speaks (the greeting); `idleMs`: see setIdle. */
  opts?: { opening?: string; idleMs?: number; signal?: AbortSignal; target?: TalkTarget },
) => Promise<TalkSession>;

let state: VoiceState = { mode: 'idle', wake: 'off', wakePeak: 0, micLevel: 0, caption: null, muted: false, endingSoon: false };
const listeners = new Set<() => void>();
const frame = { level: 0, mode: 'idle' as TalkMode };

function set(patch: Partial<VoiceState>) {
  state = { ...state, ...patch };
  frame.mode = state.mode;
  listeners.forEach((l) => l());
}

/** For the ring, read every frame: the current loudness (0…1) and what the talk is doing. */
export const voiceFrame = () => frame;

export function useVoice(): VoiceState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => state,
  );
}

// ---------- talk ----------

let starter: TalkStarter | null = null;
let session: TalkSession | null = null;
let captionTimer = 0;
let talkStart: AbortController | null = null;
let talkConnectTimer = 0;
let talkGeneration = 0;
let talkResumeTimer = 0;
const TALK_CONNECT_TIMEOUT_MS = 30_000;
/** Whether this page has greeted yet (?nogreet skips the greeting, for tests). */
const noGreet = new URLSearchParams(window.location.search).has('nogreet');
let greeted = noGreet;
/** After a break this long, opening the HUD greets again ("nach Pause" in the settings). */
const GREET_BREAK_MS = 4 * 3_600_000;

/** How long a talk may stay silent before KIBO hangs up (settings; 0: never). */
const talkIdle = () => getSettings().talkIdle;
/** After the greeting a short silence is enough (unless hanging up is switched off). */
const afterGreeting = () => (talkIdle() === 0 ? 0 : Math.min(talkIdle(), 30_000));

/** Whether KIBO should greet now (settings: never, after a break, every time). */
export function greetingDue(): boolean {
  const s = getSettings();
  if (greeted || IS_DEMO || s.micOff || s.greetMode === 'off') return false;
  return s.greetMode === 'always' || Date.now() - (s.lastGreetAt || 0) > GREET_BREAK_MS;
}

/** As soon as the HUD opens: KIBO starts looking up what only he knows, while the boot animation runs. */
export function prepareGreeting() {
  if (greetingDue() && (!PORTABLE_HUD || getSettings().personalBrief)) {
    void apiPost('greeting/prepare', PORTABLE_HUD ? {lang:getSettings().lang} : {}).catch(() => undefined);
  }
}

/** The greeting started before KIBO had prepared everything: hand him the rest once it is there. */
async function greetLater(current: TalkSession, generation: number) {
  const active = () => session === current && talkGeneration === generation;
  const until = Date.now() + 240_000;
  while (Date.now() < until) {
    await new Promise((r) => window.setTimeout(r, 4000));
    if (!active()) return;
    const g = await apiGet<GreetingResponse>('greeting').catch(() => null);
    if (!active()) return;
    if (g?.fresh && !g.preparing && g.spoken.trim()) {
      current.say(greetingRest(g));
      current.setIdle(afterGreeting());
      return;
    }
  }
  if (active()) current.setIdle(afterGreeting());
}

/** talk.ts registers how a session starts (kept apart so the wake word works without it). */
export function registerTalk(start: TalkStarter) {
  starter = start;
}

export const talking = () => state.mode !== 'idle' && state.mode !== 'error';

/**
 * `greet`: KIBO opens the call with the greeting when one is due (see greetingDue); `force`
 * greets anyway (the test button in the settings).
 */
let nativeTarget: TalkTarget | undefined;
let displayedTalkChat: DisplayedTalkChat | undefined;
let activeDisplayedChat: DisplayedTalkChat | undefined;

/** The visible HUD composer owns which agent and session a microphone click can use. */
export function bindDisplayedTalkChat(chat: DisplayedTalkChat): () => void {
  if (!PORTABLE_HUD) return () => {};
  if (activeDisplayedChat && activeDisplayedChat !== chat) stopTalk();
  displayedTalkChat = chat;
  return () => {
    if (displayedTalkChat !== chat) return;
    displayedTalkChat = undefined;
    if (activeDisplayedChat === chat) stopTalk();
  };
}

function settleTalk(error?: string, failedToStart = false) {
  const generation = ++talkGeneration;
  const pending = talkStart;
  talkStart = null;
  session = null;
  nativeTarget = undefined;
  activeDisplayedChat = undefined;
  pending?.abort();
  window.clearTimeout(talkConnectTimer);
  window.clearTimeout(captionTimer);
  window.clearTimeout(talkResumeTimer);
  frame.level = 0;
  set({ mode: error ? 'error' : 'idle', error, caption: null, muted: false, endingSoon: false });
  // The packaged composer exposes a persistent status directly beside the input.
  if (error && (!PORTABLE_HUD || !displayedTalkChat)) {
    const label = failedToStart ? tr('Gespräch nicht gestartet', 'Conversation not started') : tr('Gespräch beendet', 'Conversation ended');
    toast(/^(Gespräch beendet|Conversation ended)/.test(error) ? error : label + ': ' + error);
  }
  talkResumeTimer = window.setTimeout(() => {
    if (talkGeneration !== generation) return;
    if (state.mode === 'error') set({ mode: 'idle' });
    resumeWake();
  }, error ? 3000 : 400);
}

async function beginTalk(
  opts: { greet?: boolean; force?: boolean; fromWake?: boolean; target?: TalkTarget },
  chat?: DisplayedTalkChat,
): Promise<void> {
  if (talking() || (opts.fromWake && getSettings().micOff)) return;
  if (PORTABLE_HUD && !opts.target && !chat) {
    settleTalk(tr(
      'Öffne zuerst einen Chat im HUD und nutze dort das Mikrofon.',
      'Open a HUD conversation first, then use its microphone.',
    ), true);
    return;
  }
  if (chat && !chat.canWrite) {
    settleTalk(tr(
      'Dein OpenClaw-Zugang hat hier keine Schreibrechte für den Sprachchat.',
      'Your OpenClaw connection does not have write access for voice chat.',
    ), true);
    return;
  }
  if (!starter) {
    const message = tr('Sprechen ist noch nicht eingerichtet.', 'Talking is not set up yet.');
    if (PORTABLE_HUD) settleTalk(message, true);
    else toast(message);
    return;
  }
  // Only an explicit request to talk may switch the microphone back on.
  if (!opts.fromWake && getSettings().micOff) setSetting('micOff', false);
  stopWake();
  window.clearTimeout(talkResumeTimer);
  const controller = new AbortController();
  const generation = ++talkGeneration;
  talkStart = controller;
  nativeTarget = PORTABLE_HUD ? opts.target : undefined;
  activeDisplayedChat = chat;
  const active = () => generation === talkGeneration && !controller.signal.aborted &&
    (!chat || displayedTalkChat === chat) && !getSettings().micOff;
  talkConnectTimer = window.setTimeout(() => {
    if (generation !== talkGeneration || state.mode !== 'connecting') return;
    const current = session;
    const message = chat && !nativeTarget
      ? tr('Das Öffnen des HUD-Chats hat zu lange gedauert. Prüfe die OpenClaw-Verbindung und versuche es erneut.',
          'Opening the HUD conversation took too long. Check your OpenClaw connection and try again.')
      : tr('Die Verbindung zum Sprachchat hat zu lange gedauert. Versuche es erneut.',
          'Connecting to voice chat took too long. Try again.');
    settleTalk(message, true);
    current?.close();
  }, TALK_CONNECT_TIMEOUT_MS);
  set({ mode: 'connecting', caption: null, error: undefined, muted: false });
  try {
    if (chat && !nativeTarget) {
      try {
        const key = chat.currentKey() ?? await chat.prepareKey(controller.signal);
        if (!active()) return;
        if (!key) throw new Error('Empty HUD chat key');
        const displayedKey = chat.currentKey();
        if (displayedKey && displayedKey !== key) {
          stopTalk();
          return;
        }
        nativeTarget = { agentId: chat.agentId, sessionKey: key };
      } catch {
        if (active()) settleTalk(tr(
          'Der HUD-Chat konnte nicht geöffnet werden. Prüfe die OpenClaw-Verbindung und versuche es erneut.',
          'The HUD conversation could not be opened. Check your OpenClaw connection and try again.',
        ), true);
        return;
      }
    }
    const greet = !PORTABLE_HUD && !!opts.greet && (opts.force || greetingDue());
    const prepared = greet ? await apiGet<GreetingResponse>('greeting').catch(() => null) : null;
    if (!active()) return;
    if (greet && !prepared?.fresh && !prepared?.preparing) void apiPost('greeting/prepare', {}).catch(() => undefined);
    const opening = greet ? await greetingBrief(prepared).catch(() => undefined) : undefined;
    if (!active()) return;
    const idleMs = !opening ? talkIdle() : prepared?.fresh ? afterGreeting() : talkIdle() === 0 ? 0 : 240_000;
    const started = await starter({
      mode: (mode) => {
        if (!active()) return;
        if (mode === 'listening' || mode === 'thinking' || mode === 'speaking') {
          window.clearTimeout(talkConnectTimer);
        }
        set({ mode });
      },
      level: (level) => { if (active()) frame.level = level; },
      caption: (caption) => {
        if (!active()) return;
        window.clearTimeout(captionTimer);
        set({ caption });
        captionTimer = window.setTimeout(() => { if (active()) set({ caption: null }); }, 8000);
      },
      ending: (soon) => { if (active()) set({ endingSoon: soon }); },
      ended: (error) => { if (active()) settleTalk(error); },
    }, { opening, idleMs, signal: controller.signal, ...(nativeTarget ? { target: nativeTarget } : {}) });
    if (!active()) {
      started.close();
      return;
    }
    session = started;
    talkStart = null;
    if (opening) {
      greeted = true;
      setSetting('lastGreetAt', Date.now());
      if (!prepared?.fresh) void greetLater(started, generation);
    }
  } catch (e) {
    if (active()) settleTalk((e as Error).message, true);
  } finally {
    if (talkStart === controller) talkStart = null;
  }
}

export function startTalk(opts: { greet?: boolean; force?: boolean; fromWake?: boolean; target?: TalkTarget } = {}): Promise<void> {
  return beginTalk(opts, PORTABLE_HUD && !opts.target ? displayedTalkChat : undefined);
}

export function stopTalk() {
  const current = session;
  settleTalk();
  current?.close();
}

export function toggleTalk(event?: { isTrusted: boolean }) {
  if (PORTABLE_HUD) {
    if (event?.isTrusted !== true) return;
    if (talking()) stopTalk();
    else void beginTalk({}, displayedTalkChat);
    return;
  }
  if (talking()) stopTalk();
  // The first talk of the day greets, even when it starts with a tap instead of on opening.
  else void startTalk({ greet: true });
}

export function stopTalkForTarget(sessionKey: string | undefined) {
  if (PORTABLE_HUD && sessionKey && nativeTarget?.sessionKey === sessionKey) stopTalk();
}

/** Mutes Operator's microphone in the running call (KIBO keeps talking and waits). */
export function toggleMute() {
  if (!session) return;
  const muted = !state.muted;
  session.setMuted(muted);
  set({ muted });
}

/** Master switch: the HUD stops listening altogether (ends a call, stops the wake word), or listens again. */
export function setMicOff(off: boolean) {
  setSetting('micOff', off);
  if (off) {
    stopTalk();
    stopWake();
  } else resumeWake();
}

// ---------- wake word ----------

let wake: WakeListener | null = null;
let wakeStart: AbortController | null = null;
let wakeGeneration = 0;

/** Short two-tone chime: rising for "I'm listening", falling for "call ended". */
export function chime(rising = true) {
  try {
    const ctx = new AudioContext();
    const t = ctx.currentTime;
    for (const [i, f] of (rising ? [660, 990] : [880, 520]).entries()) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0, t + i * 0.09);
      g.gain.linearRampToValueAtTime(0.12, t + i * 0.09 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.09 + 0.22);
      o.connect(g).connect(ctx.destination);
      o.start(t + i * 0.09);
      o.stop(t + i * 0.09 + 0.25);
    }
    window.setTimeout(() => void ctx.close(), 600);
  } catch {
    /* no audio: the ring still shows it */
  }
}

let peak = 0;
let peakAt = 0;
let peakShown = 0;

/** Keeps the strongest recent score for the meter, updating the view at most four times a second. */
function onScore(score: number) {
  const now = Date.now();
  if (score >= peak || now - peakAt > 2500) {
    peak = score;
    peakAt = now;
  }
  if (now - peakShown > 250 && Math.abs(peak - state.wakePeak) > 0.01) {
    peakShown = now;
    set({ wakePeak: peak });
  }
}

let level = 0;
let levelShown = 0;


/** Microphone loudness for the meter (smoothed, at most four updates a second). */
function onLevel(rms: number) {
  level = Math.max(rms, level * 0.85);
  const now = Date.now();
  if (now - levelShown > 250) {
    levelShown = now;
    set({ micLevel: Math.min(1, level * 8) });
  }
}

const MIC_DENIED = /NotAllowed|Permission|denied/i;

async function startWake() {
  if (wake || wakeStart || talking() || !getSettings().wake || getSettings().micOff) return;
  const controller = new AbortController();
  const generation = ++wakeGeneration;
  wakeStart = controller;
  const active = () => generation === wakeGeneration && !controller.signal.aborted
    && getSettings().wake && !getSettings().micOff && !talking();
  try {
    const started = await listenForWakeWord(
      () => {
        if (!active()) return;
        chime();
        void startTalk({ greet: true, fromWake: true });
      },
      (score) => { if (active()) onScore(score); },
      (rms) => { if (active()) onLevel(rms); },
      controller.signal,
    );
    if (!active()) started.stop();
    else {
      wake = started;
      set({ wake: 'listening', wakeError: undefined });
    }
  } catch (e) {
    if (!active()) return;
    wake = null;
    if (PORTABLE_HUD) setSetting('wake', false);
    const message = (e as Error).message || String(e);
    const why = MIC_DENIED.test((e as Error).name + ' ' + message) ? tr('Mikrofon nicht freigegeben', 'Microphone access not allowed') : message;
    set({ wake: 'error', wakeError: why });
    toast(tr('Weckwort nicht aktiv', 'Wake word not active') + ': ' + why);
  } finally {
    if (wakeStart === controller) wakeStart = null;
  }
}

function stopWake() {
  ++wakeGeneration;
  const pending = wakeStart;
  wakeStart = null;
  pending?.abort();
  wake?.stop();
  wake = null;
  if (state.wake !== 'off') set({ wake: 'off', wakePeak: 0, micLevel: 0 });
}

function resumeWake() {
  if (getSettings().wake) void startWake();
}

/** Switches the wake word on or off (remembered on this device). */
export function setWakeWord(on: boolean) {
  setSetting('wake', on);
  // Switching the wake word on means: listen again.
  if (on && getSettings().micOff) setSetting('micOff', false);
  if (on) void startWake();
  else stopWake();
}

export async function speakGreeting() {
  const speech = window.speechSynthesis;
  const lang = getSettings().lang;
  if (speech && !speech.getVoices().length) {
    await new Promise<void>(resolve => {
      const finish = () => { speech.removeEventListener('voiceschanged', finish); clearTimeout(timeout); resolve(); };
      const timeout = setTimeout(finish, 2000);
      speech.addEventListener('voiceschanged', finish);
    });
  }
  const voice = speech?.getVoices().find(v => v.localService && v.lang.startsWith(lang));
  if (!voice) { toast(tr('Keine lokale Stimme verfügbar.', 'No local voice available.')); return; }
  const [data, weather] = await Promise.all([
    apiGet<GreetingResponse>('greeting',{lang}).catch(() => null),
    loadWeather().catch(()=>null),
  ]);
  if (!data || talking() || getSettings().micOff) return;
  const time = new Date().toLocaleTimeString(lang, {hour: '2-digit', minute: '2-digit'});
  const speechText = [tr('Hallo. Es ist ' + time + '.', 'Hello. It is ' + time + '.'),
    weather ? weather.place + ' ' + weather.temp + '°.' : '', data.spoken].filter(Boolean).join(' ');
  const utterance = new SpeechSynthesisUtterance(speechText);
  utterance.voice = voice;
  utterance.onstart = () => { greeted = true; setSetting('lastGreetAt', Date.now()); };
  speech.speak(utterance);
}

/** At start-up: listen again if it was on (browsers may need one click first, see BootSequence). */
export function initVoice() {
  if (PORTABLE_HUD) {
    if (greetingDue()) void speakGreeting();
    return;
  }
  void loadWeather();
  // KIBO greets by himself when the HUD opens (once after a break, see the settings).
  if (greetingDue()) void startTalk({ greet: true });
  else resumeWake();
}
