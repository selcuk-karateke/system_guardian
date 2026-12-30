import { useApi } from '../data/api';
import type { AgentInfo } from '../data/apiTypes';
import { tr } from './settings';

// Technical names from OpenClaw in the words a person uses: models, schedules, effort, states,
// tools and platforms. Anything unknown is shown as it comes.

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** "openai/gpt-6-sol" → "GPT-6-Sol", "claude-opus-5-5" → "Claude Opus 5.5", "glm-5.3:cloud" → "GLM-5.3 (Cloud)". */
export function modelName(id?: string): string {
  if (!id) return '—';
  let m = id.includes('/') ? id.slice(id.indexOf('/') + 1) : id;
  let tail = '';
  const colon = m.indexOf(':');
  if (colon > 0) {
    tail = ` (${cap(m.slice(colon + 1))})`;
    m = m.slice(0, colon);
  }
  const claude = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/i.exec(m);
  if (claude) return `Claude ${cap(claude[1])} ${claude[2]}${claude[3] ? `.${claude[3]}` : ''}${tail}`;
  if (/^(opus|sonnet|haiku|fable)$/i.test(m)) return `Claude ${cap(m)}${tail}`;
  const parts = m.split('-');
  const head = /^(gpt|glm|llm)$/i.test(parts[0]) ? parts[0].toUpperCase() : cap(parts[0]);
  return [head, ...parts.slice(1).map(cap)].join('-') + tail;
}

const PROVIDERS: Record<string, string> = { anthropic: 'Anthropic', openai: 'OpenAI', google: 'Google', ollama: 'Ollama', 'openai-codex': 'OpenAI' };
export const providerName = (id?: string) => (id ? (PROVIDERS[id] ?? cap(id)) : '');

const LEVELS: Record<string, [string, string]> = {
  off: ['Aus', 'Off'],
  minimal: ['Minimal', 'Minimal'],
  low: ['Niedrig', 'Low'],
  medium: ['Mittel', 'Medium'],
  high: ['Hoch', 'High'],
  xhigh: ['Sehr hoch', 'Extra high'],
  max: ['Max', 'Max'],
  ultra: ['Ultra', 'Ultra'],
  adaptive: ['Automatisch', 'Automatic'],
};
/** How hard a model thinks: "high" → "Hoch". */
export const levelName = (id?: string) => (id ? (LEVELS[id] ? tr(...LEVELS[id]) : id) : '—');

/** A usage window like "5h" or "168h": "5-Stunden-Limit", "Wochenlimit". */
export function windowName(label?: string): string {
  const hours = Number(/^(\d+)\s*h$/i.exec(label ?? '')?.[1]);
  if (hours === 168) return tr('Wochenlimit', 'Weekly limit');
  if (hours === 24) return tr('Tageslimit', 'Daily limit');
  if (hours) return tr(`${hours}-Stunden-Limit`, `${hours}-hour limit`);
  return label ?? tr('Limit', 'Limit');
}

const DAYS: [string, string][] = [
  ['sonntags', 'on Sundays'],
  ['montags', 'on Mondays'],
  ['dienstags', 'on Tuesdays'],
  ['mittwochs', 'on Wednesdays'],
  ['donnerstags', 'on Thursdays'],
  ['freitags', 'on Fridays'],
  ['samstags', 'on Saturdays'],
];

/** A cron schedule in words: "0 12,20 * * *" → "täglich um 12 und 20 Uhr"; anything unusual stays as it is. */
export function cronText(expr?: string): string {
  if (!expr) return '';
  const f = expr.trim().split(/\s+/);
  if (f.length !== 5 || f[2] !== '*' || f[3] !== '*') return expr;
  const [min, hour, , , dow] = f;
  const step = /^\*\/(\d+)$/.exec(min);
  if (step && hour === '*' && dow === '*') return tr(`alle ${step[1]} min`, `every ${step[1]} min`);
  const list = (s: string) => (/^\d+(,\d+)*$/.test(s) ? s.split(',').map(Number) : null);
  const mins = list(min);
  const hours = list(hour);
  if (!mins || !hours) return expr;
  let day: [string, string];
  if (dow === '*') day = ['täglich', 'daily'];
  else if (dow === '1-5') day = ['werktags', 'on weekdays'];
  else if (/^[0-7]$/.test(dow)) day = DAYS[Number(dow) % 7];
  else return expr;
  const times = hours.flatMap((h) => mins.map((m) => [h, m] as const));
  const de = times.map(([h, m]) => (m ? `${h}:${String(m).padStart(2, '0')}` : `${h}`));
  const en = times.map(([h, m]) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  const and = (xs: string[], w: string) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} ${w} ${xs.at(-1)}` : xs[0]);
  return tr(`${day[0]} um ${and(de, 'und')} Uhr`, `${day[1]} at ${and(en, 'and')}`);
}

const STATES: Record<string, [string, string]> = {
  ok: ['ok', 'ok'],
  success: ['ok', 'ok'],
  done: ['fertig', 'done'],
  ready: ['bereit', 'ready'],
  running: ['läuft', 'running'],
  starting: ['startet', 'starting'],
  stopped: ['gestoppt', 'stopped'],
  skipped: ['übersprungen', 'skipped'],
  error: ['Fehler', 'error'],
  failed: ['Fehler', 'failed'],
  timeout: ['Zeit abgelaufen', 'timed out'],
  interrupted: ['abgebrochen', 'interrupted'],
  delivered: ['zugestellt', 'delivered'],
  'not-requested': ['keine', 'none'],
  none: ['keine', 'none'],
  active: ['automatisch', 'automatic'],
  hot: ['automatisch', 'automatic'],
  hybrid: ['automatisch', 'automatic'],
  restart: ['mit Neustart', 'with restart'],
  off: ['aus', 'off'],
  expired: ['abgelaufen', 'expired'],
  missing: ['fehlt', 'missing'],
};
/** A state word from OpenClaw: "skipped" → "übersprungen". */
export const stateWord = (s?: string) => (s ? (STATES[s.toLowerCase()] ? tr(...STATES[s.toLowerCase()]) : s) : '—');

const TAGS: Record<string, [string, string]> = {
  LIVE: ['live', 'live'],
  DONE: ['fertig', 'done'],
  TIP: ['Tipp', 'tip'],
  WARN: ['Warnung', 'warning'],
  ERROR: ['Fehler', 'error'],
};
/** The small label of a feed entry. */
export const tagWord = (tag: string) => (TAGS[tag] ? tr(...TAGS[tag]) : tag);

const TOOLS: Record<string, [string, string]> = {
  exec: ['Befehle ausgeführt', 'ran commands'],
  bash: ['Befehle ausgeführt', 'ran commands'],
  process: ['Programme gesteuert', 'controlled programs'],
  read: ['Dateien gelesen', 'read files'],
  write: ['Dateien geschrieben', 'wrote files'],
  edit: ['Dateien geändert', 'edited files'],
  apply_patch: ['Dateien geändert', 'edited files'],
  wait: ['auf etwas gewartet', 'waited'],
  tool_call: ['Werkzeuge benutzt', 'used tools'],
  tool_search: ['nach Werkzeugen gesucht', 'looked for tools'],
  computer: ['Bildschirm bedient', 'used the screen'],
  browser: ['im Browser gearbeitet', 'used the browser'],
  web_search: ['im Internet gesucht', 'searched the web'],
  web_fetch: ['Webseiten gelesen', 'read web pages'],
  memory_search: ['im Gedächtnis gesucht', 'searched memory'],
  memory_get: ['im Gedächtnis nachgelesen', 'read memory'],
  message: ['Nachrichten geschickt', 'sent messages'],
  cron: ['Automationen verwaltet', 'managed cron jobs'],
  sessions_spawn: ['Helfer gestartet', 'started helpers'],
  sessions_send: ['anderen Sitzungen geschrieben', 'wrote to other sessions'],
  image: ['Bilder angesehen', 'looked at images'],
};
/** What a tool call means for a person: "exec" → "Befehle ausgeführt". */
export const toolWord = (name: string) => (TOOLS[name] ? tr(...TOOLS[name]) : name.replace(/_/g, ' '));

const PLATFORMS: Record<string, string> = { win32: 'Windows', windows: 'Windows', linux: 'Linux', darwin: 'macOS', macos: 'macOS', android: 'Android', ios: 'iOS' };
/** "win32" → "Windows", "linux 6.12.107+deb13-amd64" → "Linux". */
export const platformName = (p?: string) => (p ? (PLATFORMS[p.split(/\s+/)[0].toLowerCase()] ?? p) : '');

/** An agent's name for its id ("main" → "KIBO"), from the agent list. */
export function useAgentName(): (id?: string) => string {
  const agents = useApi<{ agents: AgentInfo[] }>('agents', undefined, 300_000);
  return (id) => (id ? (agents.data?.agents.find((a) => a.id === id)?.name ?? id) : '');
}
