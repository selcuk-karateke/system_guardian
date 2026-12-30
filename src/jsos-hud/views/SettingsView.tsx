import { PORTABLE_HUD } from '../data/hudIdentity';
import { ExternalLink, Settings } from 'lucide-react';
import type { ReactNode } from 'react';
import { IS_DEMO } from '../data/api';
import { dateTime, num } from '../ui/format';
import { setSetting, showAllHints, useSettings, useT, wakeThreshold, type ChatPlace, type GreetMode, type HudSettings } from '../ui/settings';
import { speakGreeting, setMicOff, setWakeWord, startTalk, useVoice } from '../voice/voice';
import { ViewShell } from './ViewShell';

const LINKS = PORTABLE_HUD ? [
  { label: 'OpenClaw Docs', url: 'https://docs.openclaw.ai/' },
] : [
  { label: 'OpenClaw Pull Requests', url: 'https://github.com/openclaw/openclaw/pulls' },
  { label: 'OpenClaw Doku', url: 'https://docs.openclaw.ai/' },
];

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="set-card">
      <h3 className="side-title">{title}</h3>
      {children}
    </section>
  );
}

function Switch({ on, onChange, label, sub }: { on: boolean; onChange: (on: boolean) => void; label: string; sub?: string }) {
  return (
    <label className="set-row">
      <span>
        <strong>{label}</strong>
        {sub && <em>{sub}</em>}
      </span>
      <input type="checkbox" role="switch" className="set-switch" checked={on} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

/** Everything that used to sit in the settings dropdown, plus how easily "Hey KIBO" wakes him. */
export function SettingsView({ onToggleAlert }: { onToggleAlert: () => void }) {
  const t = useT();
  const s = useSettings();
  const v = useVoice();
  const flag = (key: keyof Pick<HudSettings, 'boot' | 'bootGate' | 'sound' | 'scanline' | 'focus' | 'holo' | 'powerSave'>) => (on: boolean) => setSetting(key, on);
  const threshold = wakeThreshold(s.wakeLevel);
  const listening = v.wake === 'listening';
  const levels = [t('niedrig', 'low'), '', t('mittel', 'medium'), '', t('hoch', 'high')];

  return (
    <ViewShell icon={Settings} title={t('Einstellungen', 'Settings')} subtitle={t('Gelten für dieses Gerät und diesen Browser', 'Apply to this device and browser')}>
      <div className="settings-grid">
        <div className="set-col">
          <Block title={t('Stimme', 'Voice')}>
            <Switch
              on={s.wake}
              onChange={setWakeWord}
              label={t('Weckwort „Hey KIBO“', 'Wake word “Hey KIBO”')}
              sub={PORTABLE_HUD ? t('Die Erkennung läuft lokal, auch im Hintergrund, bis du sie ausschaltest oder das HUD schließt.', 'Detection runs locally, including in the background, until you turn it off or close the HUD.') : t('Das Mikrofon bleibt an, solange das HUD offen ist', 'The microphone stays on while the HUD is open')}
            />
            <Switch
              on={!s.micOff}
              onChange={(on) => setMicOff(!on)}
              label={t('Mikrofon', 'Microphone')}
              sub={PORTABLE_HUD ? t('Mikrofon für Live Talk', 'Microphone for Live Talk') : t('Aus: KIBO hört gar nicht zu, weder Weckwort noch Gespräch', 'Off: KIBO does not listen at all, neither wake word nor talk')}
            />

            <div className="set-sense">
              <div className="set-sense-head">
                <strong>{t('Auflegen nach Stille', 'Hang up after silence')}</strong>
              </div>
              <div className="pop-seg set-seg" role="radiogroup" aria-label={t('Auflegen nach Stille', 'Hang up after silence')}>
                {(
                  [
                    [30_000, t('30 Sek', '30 s')],
                    [60_000, t('1 Min', '1 min')],
                    [120_000, t('2 Min', '2 min')],
                    [0, t('Nie', 'Never')],
                  ] as [number, string][]
                ).map(([ms, label]) => (
                  <button key={ms} role="radio" aria-checked={s.talkIdle === ms} className={s.talkIdle === ms ? 'is-on' : ''} onClick={() => setSetting('talkIdle', ms)}>
                    {label}
                  </button>
                ))}
              </div>
              <p className="set-note">
                {t(
                  'Sagt keiner etwas, legt KIBO nach dieser Zeit auf. Kurz vorher steht im Eingabefeld „Gespräch endet gleich“. Mit „Danke KIBO“, „Tschüss“, „Gute Nacht“ oder „Leg auf“ verabschiedest du dich sofort.',
                  'If nobody says anything, KIBO hangs up after this time. Shortly before, the input shows “Ending soon”. Say “Thanks KIBO”, “Bye”, “Good night” or “Hang up” to end right away.',
                )}
              </p>
            </div>

            {PORTABLE_HUD && v.wakeError && <p className="set-note" role="alert">{v.wakeError}</p>}
            <div className="set-sense">
              <div className="set-sense-head">
                <strong>{t('Begrüßung beim Öffnen', 'Greeting on opening')}</strong>
                <em>{s.lastGreetAt ? t(`zuletzt ${dateTime(s.lastGreetAt)}`, `last ${dateTime(s.lastGreetAt)}`) : ''}</em>
              </div>
              <div className="pop-seg set-seg" role="radiogroup" aria-label={t('Begrüßung beim Öffnen', 'Greeting on opening')}>
                {(
                  [
                    ['off', t('Aus', 'Off')],
                    ['pause', t('Nach einer Pause', 'After a break')],
                    ['always', t('Jedes Mal', 'Every time')],
                  ] as [GreetMode, string][]
                ).map(([mode, label]) => (
                  <button key={mode} role="radio" aria-checked={s.greetMode === mode} className={s.greetMode === mode ? 'is-on' : ''} onClick={() => setSetting('greetMode', mode)}>
                    {label}
                  </button>
                ))}
              </div>
              <p className="set-note">
                {PORTABLE_HUD ? t('Die Begrüßung nutzt eine lokale Stimme. Eine Pause zählt ab vier Stunden.', 'A local voice reads the greeting. A break is four hours.') : t(
                  'KIBO spricht dich von selbst an: Wetter, Zustand des Systems, War Room, dazu Termine, Folgepunkte, GitHub und News, die er beim Öffnen nachschaut. „Nach einer Pause“ heißt: wenn die letzte Begrüßung mehr als 4 Stunden her ist.',
                  'KIBO speaks to you by himself: weather, state of the system, War Room, plus appointments, follow-ups, GitHub and news he looks up when the HUD opens. “After a break” means: when the last greeting was more than 4 hours ago.',
                )}
              </p>
              {PORTABLE_HUD && <Switch on={s.personalBrief} onChange={value=>setSetting('personalBrief',value)}
                label={t('Persönlichen Lagebericht vorbereiten','Prepare a personal briefing')}
                sub={t('Zur Begrüßung prüft dein Agent Termine, offene Punkte, GitHub und Nachrichten. Dabei fallen Modellaufrufe an.', 'For your greeting, the agent checks calendar, follow-ups, GitHub and news. This uses model calls.')}/>}
              <div className="set-actions">
                <button className="btn small" disabled={v.mode !== 'idle'} onClick={() => PORTABLE_HUD ? void speakGreeting() : void startTalk({ greet: true, force: true })}>
                  {t('Begrüßung jetzt anhören', 'Hear the greeting now')}
                </button>
              </div>
            </div>

            {<><div className="set-sense">
              <div className="set-sense-head">
                <strong>{t('Empfindlichkeit des Weckworts', 'Wake word sensitivity')}</strong>
                <em>
                  {t(`wacht ab ${num(threshold, 2)} auf`, `wakes from ${num(threshold, 2)}`)}
                </em>
              </div>
              <input
                type="range"
                className="set-range"
                min={1}
                max={5}
                step={1}
                value={s.wakeLevel}
                onChange={(e) => setSetting('wakeLevel', Number(e.target.value))}
                aria-label={t('Empfindlichkeit des Weckworts', 'Wake word sensitivity')}
              />
              <div className="set-range-labels">
                {levels.map((l, i) => (
                  <span key={i}>{l}</span>
                ))}
              </div>
              <p className="set-note">
                {t(
                  'Hoch: wacht schon bei undeutlichem „Hey KIBO“ auf, springt aber auch mal ohne Grund an (Fernseher, Musik). Niedrig: kaum Fehlalarme, dafür deutlich sprechen.',
                  'High: wakes even on an unclear “Hey KIBO” but may also start for no reason (TV, music). Low: hardly any false alarms, but speak clearly.',
                )}
              </p>
            </div>

            <div className="set-meter">
              <div className="set-meter-head">
                <strong>{t('Live: wie sicher er sich ist', 'Live: how sure he is')}</strong>
                <em>
                  {listening
                    ? t(`gerade ${num(v.wakePeak, 2)}`, `now ${num(v.wakePeak, 2)}`)
                    : v.wake === 'error'
                      ? (v.wakeError ?? t('Fehler', 'Error'))
                      : t('Weckwort ist aus', 'Wake word is off')}
                </em>
              </div>
              <div className={`set-bar ${listening && v.wakePeak >= threshold ? 'is-hit' : ''}`}>
                <i style={{ width: `${Math.round((listening ? v.wakePeak : 0) * 100)}%` }} />
                <b style={{ left: `${threshold * 100}%` }} title={t('Hier wacht er auf', 'He wakes here')} />
              </div>
              <div className="set-meter-head">
                <strong>{t('Mikrofon-Pegel', 'Microphone level')}</strong>
              </div>
              <div className="set-bar is-level">
                <i style={{ width: `${Math.round((listening ? v.micLevel : 0) * 100)}%` }} />
              </div>
              <p className="set-note">
                {t(
                  'Sag ein paar Mal „Hey KIBO“ und schau, wo der Balken landet. Liegt er knapp unter der Linie, stell die Empfindlichkeit höher.',
                  'Say “Hey KIBO” a few times and watch where the bar lands. If it stays just below the line, turn the sensitivity up.',
                )}
              </p>
            </div>
            </>}
          </Block>
        </div>
        <div className="set-col">
          <Block title={t('Sprache', 'Language')}>
            <div className="pop-seg set-seg" role="radiogroup" aria-label={t('Sprache', 'Language')}>
              {(['de', 'en'] as const).map((l) => (
                <button key={l} role="radio" aria-checked={s.lang === l} className={s.lang === l ? 'is-on' : ''} onClick={() => setSetting('lang', l)}>
                  {l === 'de' ? 'Deutsch' : 'English'}
                </button>
              ))}
            </div>
            <p className="set-note">{t('Gilt für die Oberfläche. KIBO und die Agenten sprechen weiter Deutsch.', 'Applies to the interface. KIBO and the agents keep speaking German.')}</p>
          </Block>

          <Block title={t('Anzeige', 'Display')}>
            <div className="set-sense set-place">
              <div className="set-sense-head">
                <strong>{t('Chat mit KIBO öffnet', 'Chat with KIBO opens')}</strong>
              </div>
              <div className="pop-seg set-seg" role="radiogroup" aria-label={t('Chat mit KIBO öffnet', 'Chat with KIBO opens')}>
                {(
                  [
                    ['bottom', t('Unten, aus dem Eingabefeld', 'Below, out of the input')],
                    ['side', t('Rechts daneben', 'On the right')],
                  ] as [ChatPlace, string][]
                ).map(([place, label]) => (
                  <button key={place} role="radio" aria-checked={s.chatPlace === place} className={s.chatPlace === place ? 'is-on' : ''} onClick={() => setSetting('chatPlace', place)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <Switch on={s.holo} onChange={flag('holo')} label={t('Hologramm-Ansicht', 'Hologram view')} sub={t('Glas-Anzeigen um den Ring', 'Glass panels around the ring')} />
            <Switch on={s.boot} onChange={flag('boot')} label={t('Boot-Animation beim Start', 'Boot animation at start')} />
            <Switch
              on={s.bootGate}
              onChange={flag('bootGate')}
              label={t('Mit Hochfahren-Knopf starten', 'Start with the power-up button')}
              sub={t('Wartet beim Öffnen auf deinen Klick, sonst nach 10 Sekunden von selbst', 'Waits for your click when opening, otherwise powers up by itself after 10 seconds')}
            />
            <Switch on={s.sound} onChange={flag('sound')} label={t('Sound beim Start', 'Sound at start')} />
            <Switch on={s.scanline} onChange={flag('scanline')} label={t('Scan-Linie', 'Scan line')} />
            <Switch
              on={s.powerSave}
              onChange={flag('powerSave')}
              label={t('Stromsparmodus', 'Power save')}
              sub={t('Weniger Hintergrundbewegung und langsamere Ring-Animation', 'Less background motion and a slower ring animation')}
            />
            <Switch on={s.focus} onChange={flag('focus')} label={t('Fokus-Modus', 'Focus mode')} />
          </Block>

          <Block title={t('Hinweise und Test', 'Hints and test')}>
            <div className="set-actions">
              <button className="btn small" disabled={!s.hiddenHints.length} onClick={showAllHints}>
                {t('Hinweise wieder zeigen', 'Show hints again')}
                {s.hiddenHints.length ? ` (${s.hiddenHints.length})` : ''}
              </button>
              <button className="btn small" onClick={onToggleAlert} title={t('auch mit Taste A', 'or press A')}>
                {t('Alarm-Modus testen', 'Test alert mode')}
              </button>
              <a className="btn small" href={IS_DEMO ? window.location.pathname : `${window.location.pathname}?mock`}>
                {IS_DEMO ? t('Zurück zu Live-Daten', 'Back to live data') : t('Demo-Modus (Beispieldaten)', 'Demo mode (sample data)')}
              </a>
            </div>
          </Block>
          <Block title="Links">
            <div className="set-links">
              {LINKS.map((a) => (
                <a key={a.url} href={a.url} target="_blank" rel="noreferrer">
                  <ExternalLink size={13} />
                  {a.label}
                </a>
              ))}
            </div>
          </Block>
        </div>
      </div>
    </ViewShell>
  );
}
