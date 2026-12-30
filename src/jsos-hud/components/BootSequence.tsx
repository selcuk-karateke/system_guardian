import { Check, Music2, Power, VolumeX } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DashboardState } from '../data/types';
import { useWeather, weatherShort } from '../data/weather';
import { JarvisCore } from '../ui/JarvisCore';
import { bootBlip, playTrack, startBootSound, stopMusic } from '../ui/music';
import { getSettings, setSetting, useSettings, useT } from '../ui/settings';

const STEP_MS = 520;
/** Without a tap the start continues silently after this long (e.g. on a wall display). */
const GATE_MS = 10_000;
const CHECKS = 6;

/** The system checks, with what is known right now (they fill in as the live data arrives). */
function useChecks(state: DashboardState): { label: string; value: string }[] {
  const t = useT();
  const weather = useWeather();
  const vps = state.nodes.find((n) => n.id === 'vps');
  const live = state.connection === 'live';
  const agents = state.agents.filter((a) => a.status !== 'error').length;
  const online = state.nodes.filter((n) => n.status === 'online').length;
  const models = state.llms.filter((l) => l.status === 'connected').length;
  const wait = t('prüfe…', 'checking…');
  return [
    { label: 'OpenClaw', value: live ? (vps && vps.status !== 'offline' ? `${vps.ping} ms` : t('verbunden', 'connected')) : wait },
    { label: t('Agenten', 'Agents'), value: state.agents.length ? t(`${agents} bereit`, `${agents} ready`) : wait },
    { label: t('Gedächtnis', 'Memory'), value: state.memory.memories != null ? t(`${state.memory.memories} indexiert`, `${state.memory.memories} indexed`) : live ? t('Anzahl unbekannt', 'Count unknown') : wait },
    { label: t('Geräte', 'Nodes'), value: state.nodes.length ? t(`${online} von ${state.nodes.length} online`, `${online} of ${state.nodes.length} online`) : wait },
    { label: t('KI-Modelle', 'AI models'), value: state.llms.length ? t(`${models} verbunden`, `${models} connected`) : wait },
    { label: t('Wetter', 'Weather'), value: weatherShort(weather) ?? wait },
  ];
}

/**
 * Film-style start-up: the K.I.B.O. ring waits softly lit; "power up" ignites it (a wave of
 * light runs outwards) and starts the music, real system checks tick in left and right while a
 * progress ring runs around it, then the HUD appears. Without a click it powers up by itself after
 * ten seconds; the settings can switch the waiting off. The music button stays in the corner.
 */
export function BootSequence({ state, onDone }: { state: DashboardState; onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [running, setRunning] = useState(false);
  const [gate, setGate] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const settings = useSettings();
  const soundOn = useRef(getSettings().sound);
  const t = useT();
  const checks = useChecks(state);
  const done = step >= CHECKS;

  useEffect(() => {
    // Waiting for "power up" (the default): music and all begin with that click.
    if (getSettings().bootGate) {
      setGate(true);
      return;
    }
    if (!soundOn.current) {
      setRunning(true);
      return;
    }
    let live = true;
    startBootSound().then((r) => {
      if (!live) return;
      if (r === 'blocked') setGate(true);
      else setRunning(true);
    });
    return () => {
      live = false;
    };
  }, []);

  // Waiting for a tap does not block the HUD for good (the music then tries to start on its own).
  useEffect(() => {
    if (!gate) return;
    const timer = window.setTimeout(() => {
      setGate(false);
      setRunning(true);
      if (getSettings().sound) void startBootSound();
    }, GATE_MS);
    return () => window.clearTimeout(timer);
  }, [gate]);

  const powerUp = useCallback(() => {
    if (!gate) return;
    setGate(false);
    setRunning(true);
    if (getSettings().sound) void startBootSound();
  }, [gate]);

  /** Music on or off, for this start and the next ones (while waiting, it only chooses; "power up" starts it). */
  const toggleMusic = () => {
    const on = !getSettings().sound;
    setSetting('sound', on);
    if (!on) stopMusic();
    else if (!gate) void playTrack();
  };

  useEffect(() => {
    if (!running) return;
    if (done) {
      const timer = window.setTimeout(() => {
        setLeaving(true);
        onDone();
      }, 1100);
      return () => window.clearTimeout(timer);
    }
    const timer = window.setTimeout(() => {
      bootBlip();
      setStep((s) => s + 1);
    }, step === 0 ? 900 : STEP_MS);
    return () => window.clearTimeout(timer);
  }, [running, step, done, onDone]);

  const r = 236;
  const round = 2 * Math.PI * r;
  const row = (c: { label: string; value: string }, i: number) => (
    <div key={c.label} className={`boot-check ${i < step ? 'is-done' : ''}`}>
      <span>{c.label}</span>
      <em>{i < step ? c.value : ''}</em>
      <i>{i < step && <Check size={13} strokeWidth={2.6} />}</i>
    </div>
  );

  return (
    <div
      className={`boot ${leaving ? 'leaving' : ''} ${gate ? 'is-gated' : ''} ${running ? 'is-lit' : ''}`}
      onClick={powerUp}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && powerUp()}
      role={gate ? 'button' : undefined}
      tabIndex={gate ? 0 : undefined}
    >
      <button
        type="button"
        className={`boot-music ${settings.sound ? 'is-on' : ''}`}
        onClick={(e) => {
          e.stopPropagation();
          toggleMusic();
        }}
        title={settings.sound ? t('Musik aus', 'Music off') : t('Musik an', 'Music on')}
      >
        {settings.sound ? <Music2 size={16} /> : <VolumeX size={16} />}
        {settings.sound ? t('Musik an', 'Music on') : t('Musik aus', 'Music off')}
      </button>

      <div className="boot-stage">
        <div className="boot-checks is-left">{checks.slice(0, 3).map((c, i) => row(c, i))}</div>

        <div className={`boot-core ${running ? 'is-on' : ''}`}>
          <svg className="boot-progress" viewBox="0 0 500 500" aria-hidden="true">
            <circle cx="250" cy="250" r={r} className="boot-progress-track" />
            <circle cx="250" cy="250" r={r} className="boot-progress-value" strokeDasharray={`${(Math.min(step, CHECKS) / CHECKS) * round} ${round}`} transform="rotate(-90 250 250)" />
          </svg>
          <div className="boot-wave" aria-hidden="true" />
          <div className="boot-emblem">
            <JarvisCore activity={running ? (done ? 0.35 : 1) : 0.25} alert={false} backdrop={false} />
            <div className="core-title boot-title" aria-hidden="true">
              <div className="core-name">K.I.B.O.</div>
              <div className="core-sub">Betrieb · Observability</div>
            </div>
          </div>
        </div>

        <div className="boot-checks is-right">{checks.slice(3).map((c, i) => row(c, i + 3))}</div>
      </div>

      <div className="boot-foot">
        {gate ? (
          <button
            type="button"
            className="boot-power"
            onClick={(e) => {
              e.stopPropagation();
              powerUp();
            }}
          >
            <Power size={18} strokeWidth={2.2} />
            {t('Hochfahren', 'Power up')}
          </button>
        ) : done ? (
          <div className="boot-welcome">{t(`Willkommen zurück, ${state.operator.name}.`, `Welcome back, ${state.operator.name}.`)}</div>
        ) : (
          <div className="boot-status">{running ? t('Systeme werden hochgefahren…', 'Powering up systems…') : ''}</div>
        )}
      </div>
    </div>
  );
}
