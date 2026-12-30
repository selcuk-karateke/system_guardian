import type { Text } from '../data/types';
import { locale, tr } from './settings';

/** A text from the bridge in the chosen language. */
export const txt = (v?: Text): string => (v === undefined ? '' : typeof v === 'string' ? v : tr(v.de, v.en));

/** The German side of a text, for what KIBO is told (he speaks German). */
export const txtDe = (v?: Text): string => (v === undefined ? '' : typeof v === 'string' ? v : v.de);

const fmt = (opts: Intl.DateTimeFormatOptions) => (ms: number) => new Intl.DateTimeFormat(locale(), opts).format(ms);

export function ago(ms?: number, now = Date.now()): string {
  if (!ms) return '—';
  const min = Math.round((now - ms) / 60_000);
  if (min < 1) return tr('gerade eben', 'just now');
  if (min < 60) return tr(`vor ${min} min`, `${min} min ago`);
  const h = Math.floor(min / 60);
  if (h < 24) return tr(`vor ${h} h`, `${h} h ago`);
  const d = Math.floor(h / 24);
  return tr(`vor ${d} d`, `${d} d ago`);
}

export function inTime(ms?: number, now = Date.now()): string {
  if (!ms) return '—';
  const min = Math.round((ms - now) / 60_000);
  if (min <= 0) return tr('jetzt', 'now');
  if (min < 60) return `in ${min} min`;
  const h = Math.floor(min / 60);
  return h < 24 ? `in ${h} h ${min % 60} min` : `in ${Math.floor(h / 24)} d`;
}

/** "läuft seit 4 min" / "running for 4 min". */
export function runningFor(since?: number, now = Date.now()): string {
  if (!since) return tr('läuft', 'running');
  const min = Math.max(0, Math.round((now - since) / 60_000));
  const span = min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
  return tr(`läuft seit ${span}`, `running for ${span}`);
}

export const dateTime = (ms?: number) => (ms ? fmt({ day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })(ms) : '—');
export const clock = (ms?: number) => (ms ? fmt({ hour: '2-digit', minute: '2-digit' })(ms) : '—');
/** A number in the chosen language (1.234 or 1,234). */
export const num = (v: number, digits?: number) =>
  v.toLocaleString(locale(), digits === undefined ? undefined : { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const usd = (v?: number) => (v === undefined ? '—' : tr(`${num(v, 2)} $`, `$${num(v, 2)}`));
export const tokens = (v?: number) =>
  v === undefined ? '—' : v >= 1e6 ? `${num(v / 1e6, 1)} M` : v >= 1e3 ? `${num(v / 1e3, 1)} k` : String(v);
export function duration(ms?: number): string {
  if (ms === undefined) return '—';
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${num(ms / 1000, 1)} s`;
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;
}
export function every(ms?: number): string {
  if (!ms) return '';
  const [n, unit] = ms % 86_400_000 === 0 ? [ms / 86_400_000, 'd'] : ms % 3_600_000 === 0 ? [ms / 3_600_000, 'h'] : [Math.round(ms / 60_000), 'min'];
  return tr(`alle ${n} ${unit}`, `every ${n} ${unit}`);
}
export const statusTone = (s?: string) =>
  !s ? 'blue' : /error|fail/i.test(s) ? 'red' : /skip|warn|interrupt/i.test(s) ? 'amber' : /ok|done|success/i.test(s) ? 'green' : 'cyan';

/** Parts of technical session keys, in words; empty means "leave out". */
const KEY_WORDS: Record<string, [string, string]> = {
  harness: ['', ''],
  supervision: ['Aufsicht', 'supervision'],
  plugin: ['Plugin', 'plugin'],
  'catalog-adopt': ['Katalog-Übernahme', 'catalog adoption'],
  cron: ['Automation', 'cron job'],
  run: ['Lauf', 'run'],
  subagent: ['Unteragent', 'subagent'],
  hud: ['HUD', 'HUD'],
  anthropic: ['Anthropic', 'Anthropic'],
  openai: ['OpenAI', 'OpenAI'],
};
const ID_LIKE = /^[0-9a-f-]{12,}$/i;

/**
 * A readable name for a session: its own label, or, when it only has its technical key
 * ("agent:main:harness:codex:supervision:74da…"), the words of that key without ids
 * ("Codex · Aufsicht"). The full key stays available as a tooltip.
 */
export function sessionTitle(label: string | undefined, key: string): string {
  if (label && label !== key && !label.startsWith('agent:')) return label;
  const parts = key.split(':');
  const rest = parts[0] === 'agent' ? parts.slice(2) : parts;
  if (rest.length === 1 && rest[0] === 'main') return tr('Hauptsitzung', 'Main session');
  const words = rest
    .filter((p) => p && !ID_LIKE.test(p))
    .map((p) => (KEY_WORDS[p] ? tr(...KEY_WORDS[p]) : p[0].toUpperCase() + p.slice(1).replace(/-/g, ' ')))
    .filter(Boolean);
  return words.join(' · ') || key;
}
