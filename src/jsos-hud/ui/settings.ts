import { PORTABLE_HUD } from '../data/hudIdentity';
import { useSyncExternalStore } from 'react';

export interface HudSettings {
  boot: boolean;
  /** Music or power-up sound while the HUD starts. */
  sound: boolean;
  scanline: boolean;
  focus: boolean;
  /** Hints Operator clicked away (see Hint). */
  hiddenHints: string[];
  /** Listen for "Hey KIBO" (microphone stays on while the HUD is open). */
  wake: boolean;
  /** Master switch: the HUD does not listen at all (no wake word, no talk until switched on). */
  micOff: boolean;
  /** Start page as glass panels around KIBO (default) instead of the classic grid. */
  holo: boolean;
  /** Fewer background and ring animations, slower HUD motion. */
  powerSave: boolean;
  /** Language of the HUD's own labels and buttons (not of what the agents write). */
  lang: Lang;
  /** How easily "Hey KIBO" wakes him: 1 (only when said clearly) to 5 (reacts easily). */
  wakeLevel: number;
  /** KIBO greets by himself when the HUD opens: never, after a break of some hours, or every time. */
  greetMode: GreetMode;
  personalBrief: boolean;
  /** When he last did (so a reload does not greet again). */
  lastGreetAt: number;
  /** Where the big chat opens: folding up out of the input, or beside the command center. */
  chatPlace: ChatPlace;
  /** The place for the weather (chosen in the bottom bar, by search or GPS); none means no chosen place. */
  place?: Place;
  /** The start waits for "power up" (music and all begin with that click; alone after 10 s). */
  bootGate: boolean;
  /** How long a talk may stay silent before KIBO hangs up (ms); 0: never. */
  talkIdle: number;
  /** Who the input in the bottom bar writes to: an OpenClaw agent id, "room" (War Room) or a bridge slot. */
  chatTarget: string;
}

export interface Place {
  name: string;
  /** Country code, e.g. "DE". */
  country?: string;
  region?: string;
  lat: number;
  lon: number;
  /** Found by the device's location (GPS). */
  gps?: boolean;
}

export type ChatPlace = 'bottom' | 'side';

export type GreetMode = 'off' | 'pause' | 'always';

export type Lang = 'de' | 'en';

const KEY = PORTABLE_HUD ? 'jsos-hud.appearance.v1' : 'jarvis-hud-settings';
const appearanceKeys = ['boot', 'sound', 'bootGate', 'scanline', 'focus', 'holo', 'powerSave', 'lang', 'chatPlace', 'micOff', 'talkIdle', 'greetMode', 'lastGreetAt', 'personalBrief', 'wakeLevel'] as const;
function appearance(input: Partial<HudSettings>) {
  return Object.fromEntries(appearanceKeys.flatMap(key => {
    const value = input[key];
    if (typeof value !== typeof DEFAULTS[key]) return [];
    if (key === 'wakeLevel' && ![1,2,3,4,5].includes(Number(value))) return [];
    if (key === 'greetMode' && !['off', 'pause', 'always'].includes(String(value))) return [];
    if (key === 'lang' && value !== 'de' && value !== 'en') return [];
    if (key === 'chatPlace' && value !== 'side' && value !== 'bottom') return [];
    if (key === 'talkIdle' && ![0, 30000, 60000, 120000].includes(Number(value))) return [];
    return [[key, value]];
  }));
}
const DEFAULTS: HudSettings = { boot: !PORTABLE_HUD, sound: !PORTABLE_HUD, scanline: true, focus: false, hiddenHints: [], wake: false, micOff: false, holo: true, powerSave: false, lang: 'de', wakeLevel: 3, greetMode: PORTABLE_HUD ? 'off' : 'pause', lastGreetAt: 0, personalBrief: false, chatPlace: 'bottom', bootGate: true, talkIdle: 60_000, chatTarget: 'main' };
const listeners = new Set<() => void>();

function load(): HudSettings {
  // The desktop shortcut opens the HUD with ?wake=1: there the wake word is on unless switched off.
  if (PORTABLE_HUD) {
    try { return { ...DEFAULTS, ...appearance(JSON.parse(localStorage.getItem(KEY) ?? '{}')) }; }
    catch { return DEFAULTS; }
  }
  const defaults = new URLSearchParams(window.location.search).has('wake') ? { ...DEFAULTS, wake: true } : DEFAULTS;
  try {
    return { ...defaults, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<HudSettings>) };
  } catch {
    return defaults;
  }
}

let current = load();

export function setSetting<K extends keyof HudSettings>(key: K, value: HudSettings[K]): void {
  current = { ...current, [key]: value };
  try {
    localStorage.setItem(KEY, JSON.stringify(PORTABLE_HUD ? appearance(current) : current));
  } catch {
    /* private mode: keep it for this visit only */
  }
  listeners.forEach((l) => l());
}

export function useSettings(): HudSettings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

export const getSettings = () => current;

/** Score a "Hey KIBO" needs for each sensitivity level (the model says 0..1 how sure it is). */
export const WAKE_THRESHOLDS = [0.7, 0.6, 0.5, 0.4, 0.3];
export const wakeThreshold = (level = current.wakeLevel) => WAKE_THRESHOLDS[Math.min(5, Math.max(1, Math.round(level || 3))) - 1];

/**
 * Picks the German or English text, following the language switch in the settings. Works
 * anywhere (toasts, formatting); the whole HUD renders again when the language changes.
 */
export const tr = (de: string, en: string): string => (current.lang === 'en' ? en : de);

/** Locale for numbers and dates in the chosen language. */
export const locale = (): string => (current.lang === 'en' ? 'en-GB' : 'de-DE');

/** Like tr, but also subscribes a component to the language switch. */
export function useT(): (de: string, en: string) => string {
  const { lang } = useSettings();
  return (de, en) => (lang === 'en' ? en : de);
}

export function hideHint(id: string): void {
  if (!current.hiddenHints.includes(id)) setSetting('hiddenHints', [...current.hiddenHints, id]);
}

export function showAllHints(): void {
  setSetting('hiddenHints', []);
}

/** False once the hint was clicked away; a hint without id always shows. */
export function useHintVisible(id?: string): boolean {
  const s = useSettings();
  return !id || !s.hiddenHints.includes(id);
}
