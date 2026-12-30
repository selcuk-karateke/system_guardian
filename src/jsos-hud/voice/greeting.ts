import { DEFAULT_OPERATOR } from '../data/hudIdentity';
import { apiGet } from '../data/api';
import type { CoreResponse, GreetingResponse } from '../data/apiTypes';
import { bridgeSource } from '../data/bridgeSource';
import { bridgeSnapshot } from '../data/codexBridge';
import { roomSnapshot } from '../data/warRoom';
import { loadWeather, weatherSentence } from '../data/weather';
import { txtDe } from '../ui/format';

// What KIBO says when he greets Operator: facts gathered right now (weather, how the system is, the
// War Room) plus what KIBO prepared himself (appointments, follow-ups, GitHub, news). Facts and a
// few rules only; KIBO puts them into his own words, in the manner of the KIBO from the films.

const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([p.catch(() => null), new Promise<null>((r) => window.setTimeout(() => r(null), ms))]);

const clock = (ms: number) => new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const DAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

// Everything below reaches KIBO already in everyday words, so he has nothing technical to repeat.

/** When something happened, as one would say it: "heute Morgen", "gestern Abend". */
function when(ms: number): string {
  const d = new Date(ms);
  const today = new Date().toDateString() === d.toDateString();
  const h = d.getHours();
  const part = h < 5 ? 'in der Nacht' : h < 11 ? 'am Morgen' : h < 14 ? 'am Mittag' : h < 18 ? 'am Nachmittag' : 'am Abend';
  if (today) return h < 5 ? 'heute Nacht' : h < 11 ? 'heute Morgen' : `heute ${part.replace('am ', '')}`;
  return h < 5 ? 'letzte Nacht' : `gestern ${part.replace('am ', '')}`;
}

/** "dein Rechner", "dein Handy" or the device's own name. */
function deviceName(name: string, detail: string): string {
  if (/android|iphone|ios|pixel|phone/i.test(`${name} ${detail}`)) return 'dein Handy';
  if (/desktop|windows|linux|mac|\bpc\b/i.test(`${name} ${detail}`)) return 'dein Rechner';
  return name;
}

/** Whatever is wrong right now, most important first; empty when all is well. */
function problems(core: CoreResponse | null): string[] {
  const s = bridgeSource.getSnapshot();
  const out: string[] = [];
  const gateway = s.core.find((c) => c.id === 'gateway');
  if (s.connection === 'offline') out.push('Ich komme gerade nicht an OpenClaw heran.');
  else if (gateway && gateway.tone === 'red') out.push(`Mit OpenClaw stimmt gerade etwas nicht (${txtDe(gateway.status)}).`);
  const down = (core?.system?.failedUnits ?? []).map((u) => u.replace(/\.service$/, ''));
  if (down.length) out.push(`${down.length > 1 ? 'Diese Hintergrunddienste laufen' : 'Dieser Hintergrunddienst läuft'} nicht: ${down.join(', ')}.`);
  const day = Date.now() - 24 * 3_600_000;
  const failed = (s.automations ?? []).filter((a) => /error|fail/i.test(a.lastStatus ?? '') && (a.lastRunAt ?? 0) > day);
  if (failed.length) out.push(`Seit gestern ist ${failed.length > 1 ? 'Folgendes' : 'das hier'} schiefgegangen: ${failed.map((a) => a.name).join(', ')}.`);
  if (s.alert) out.push(`Es gibt ${s.alerts ?? 'ein paar'} Warnungen.`);
  return out;
}

/** How things stand, in a few plain sentences; only what is worth saying. */
function system(core: CoreResponse | null): string[] {
  const s = bridgeSource.getSnapshot();
  const out: string[] = [];
  if (s.system.available !== false) {
    const cpu = s.system.cpu;
    out.push(cpu < 30 ? 'Der Server hat kaum zu tun.' : cpu < 75 ? 'Der Server hat gut zu tun.' : 'Der Server ist gerade stark ausgelastet.');
    if (s.system.ram > 85) out.push('Der Arbeitsspeicher wird knapp.');
    if (s.system.disk > 85) out.push('Auf der Festplatte wird der Platz knapp.');
  }
  const index = core?.system?.memoryIndex;
  if (index && typeof index.total === 'number' && index.total > 0 && typeof index.indexed === 'number' && index.indexed / index.total < 0.8) out.push('Ein Teil deiner Notizen ist noch nicht in meinem Gedächtnis angekommen.');
  const last = core?.history?.[0];
  if (last && Date.now() - last.backAt < 24 * 3_600_000) {
    out.push(last.from ? `OpenClaw hat ${when(last.backAt)} ein Update bekommen und läuft seitdem.` : `OpenClaw wurde ${when(last.backAt)} neu gestartet und läuft seitdem.`);
  }
  const online = s.nodes.filter((n) => n.status === 'online' && n.id !== 'vps').map((n) => deviceName(n.name, txtDe(n.detail)));
  if (online.length) out.push(`Verbunden ${online.length > 1 ? 'sind' : 'ist'} ${[...new Set(online)].join(' und ')}.`);
  const off = (core?.channels ?? []).filter((c) => c.configured && !c.connected).map((c) => c.id[0].toUpperCase() + c.id.slice(1));
  if (off.length) out.push(`${off.join(' und ')} ${off.length > 1 ? 'sind' : 'ist'} gerade nicht verbunden.`);
  return out;
}

function warRoom(): string[] {
  const room = roomSnapshot();
  const name = (id: string) => room.participants.find((p) => p.id === id)?.name ?? id;
  const asks = ['ADMIN', 'CLAUDE'].filter((slot) => bridgeSnapshot(`${slot}@room`).approvals.length).map(name);
  const busy = [...new Set([...Object.keys(room.working), ...Object.keys(room.room.activity)])].map(name);
  const out: string[] = [];
  if (asks.length) out.push(`${asks.join(' und ')} ${asks.length > 1 ? 'warten' : 'wartet'} darauf, dass du etwas freigibst.`);
  if (busy.length) out.push(`${busy.join(', ')} ${busy.length > 1 ? 'arbeiten' : 'arbeitet'} gerade an etwas.`);
  if (room.held) out.push('Im War Room ist eine Aufgabe stehen geblieben und wartet auf dich.');
  return out;
}

/** How KIBO talks, for every text he is asked to say (greeting and what follows). */
const HOW_YOU_TALK = [
  'Rede wie ein Mensch, nicht wie ein Programm: kurze, normale Sätze, so wie man einem Freund etwas erzählt.',
  'Keine Fachwörter, keine Aufzählungen, keine Prozentzahlen, keine Uhrzeiten, wenn „heute Morgen“ auch reicht.',
  'Keine Floskeln wie „Gerne“, „Natürlich“, „Hier ist“, „Zusammengefasst“ oder „Lass mich wissen“.',
  'Sag nie, woher du etwas weißt, dass du etwas vorliest oder dass dir etwas gegeben wurde.',
].join(' ');

/** Everything KIBO gets for the greeting; `prepared` is what he looked up himself, if ready. */
export async function greetingBrief(prepared?: GreetingResponse | null): Promise<string> {
  const s = bridgeSource.getSnapshot();
  const name = s.operator?.name || DEFAULT_OPERATOR;
  const now = new Date();
  const [weather, core] = await Promise.all([
    withTimeout(loadWeather(), 2500).then(weatherSentence),
    withTimeout(apiGet<CoreResponse>('core'), 2500),
  ]);
  const trouble = problems(core);
  const room = warRoom();
  const ready = prepared?.fresh && prepared.spoken.trim();
  return [
    `${name} hat gerade das HUD aufgemacht. Begrüß ihn von dir aus. Es ist ${DAYS[now.getDay()]}, ${clock(now.getTime())} Uhr.`,
    'Du bist K.I.B.O., die Kontroll-Intelligenz für Betrieb und Observability: ruhig, präzise, knapp, immer einen Schritt voraus.',
    HOW_YOU_TALK,
    `Fang mit einem Gruß an, der zur Tageszeit passt und jedes Mal etwas anders klingt, und sprich ihn mit ${name} an.`,
    'Dann das Wetter in einem Satz. Danach, falls es eins gibt, jedes Problem klar und mit einem Vorschlag, was du tun kannst. Dann kurz, wie es sonst steht, und was im War Room wartet. Zum Schluss sein Tag.',
    'Lass weg, was nicht wichtig ist. Höchstens eine trockene Bemerkung, und keine, wenn etwas schiefläuft. Alles zusammen höchstens etwa 40 Sekunden.',
    'Frag am Ende kurz, womit ihr anfangt.',
    '',
    'Was du gerade weißt:',
    weather ? `Wetter: ${weather}` : '',
    trouble.length ? `Probleme: ${trouble.join(' ')}` : 'Probleme: keine.',
    `Sonst: ${system(core).join(' ')}`,
    room.length ? `War Room: ${room.join(' ')}` : '',
    ready
      ? `Sein Tag: ${prepared.spoken}`
      : 'Sein Tag: Das schaust du gerade noch nach. Sag nur kurz und nebenbei, dass du gleich noch etwas zu seinem Tag hast, etwa „Zu deinem Tag gleich mehr.“ Sag nie „nachreichen“ oder „nachgereicht“.',
  ]
    .filter(Boolean)
    .join(' ');
}

/** The rest of the greeting, once KIBO has prepared it while he was already talking. */
export function greetingRest(prepared: GreetingResponse): string {
  return [
    'Du hast jetzt nachgesehen, was bei ihm heute ansteht. Erzähl es einfach weiter, wie ein Gespräch weitergeht.',
    'Nicht noch einmal grüßen, und nie sagen, dass du etwas nachreichst, nachgereicht hast oder dass das jetzt „der Rest“ ist.',
    'Steig natürlich ein, etwa mit „So, zu deinem Tag:“ oder „Kurz noch zu heute:“.',
    HOW_YOU_TALK,
    'Wenn der Nutzer gerade spricht oder mitten in einem Thema ist, warte, bis es passt.',
    `Was bei ihm ansteht: ${prepared.spoken}`,
  ].join(' ');
}

/** The voice takes context in pieces of at most 500 bytes; split at sentence ends (long sentences at words). */
export function chunks(text: string, maxBytes = 480): string[] {
  const enc = new TextEncoder();
  const size = (t: string) => enc.encode(t).length;
  const out: string[] = [];
  let cur = '';
  const pieces = (text.match(/[^.!?]+[.!?]*\s*/g) ?? [text]).flatMap((sentence) => {
    if (size(sentence) <= maxBytes) return [sentence];
    const words: string[] = [];
    let part = '';
    for (const word of sentence.split(/(\s+)/)) {
      if (size(part + word) > maxBytes && part) {
        words.push(part);
        part = '';
      }
      part += word;
    }
    return part ? [...words, part] : words;
  });
  for (const piece of pieces) {
    if (size(cur + piece) > maxBytes && cur) {
      out.push(cur.trim());
      cur = '';
    }
    cur += piece;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
