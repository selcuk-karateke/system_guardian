import { Check, ChevronDown, ChevronRight, Cpu, Search, Shield, ShieldAlert, ShieldCheck, ShieldEllipsis, ShieldHalf, Zap, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useApi } from '../data/api';
import type { ModelChoice, PermissionMode, SessionSetup, UsageWindow } from '../data/apiTypes';
import { setSessionSetup } from '../data/hud';
import { onceByName } from './BridgeChat';
import { levelName, windowName } from './words';
import { num, tokens } from './format';
import { Popover } from './Popover';
import { href } from './router';
import { tr, useT } from './settings';
import { toast } from './toast';

// The controls next to the chat input, as in OpenClaw's own chat: rights, model, effort with fast
// mode, and how full the context is. They change only this one session; "Standard" follows the agent.

type Patch = Parameters<typeof setSessionSetup>[1];

const RIGHTS: { id: PermissionMode | null; name: [string, string]; sub: [string, string]; icon: LucideIcon; tone: string }[] = [
  { id: null, name: ['Standard', 'Default'], sub: ['Wie beim Agenten eingestellt.', 'As set for the agent.'], icon: Shield, tone: 'is-default' },
  { id: 'read-only', name: ['Nur lesen', 'Read only'], sub: ['Darf im Sitzungsordner lesen, aber nichts schreiben oder ausführen.', 'May read in the session folder, but not write or run commands.'], icon: ShieldCheck, tone: 'is-safe' },
  { id: 'guarded', name: ['Geprüft', 'Guarded'], sub: ['Ein Mensch prüft Anfragen außerhalb des Sitzungsordners.', 'A human reviews requests beyond the session folder.'], icon: ShieldHalf, tone: 'is-safe' },
  { id: 'workspace', name: ['Workspace', 'Workspace'], sub: ['Eine KI prüft Anfragen außerhalb des Sitzungsordners.', 'An AI reviewer checks requests beyond the session folder.'], icon: ShieldEllipsis, tone: 'is-safe' },
  { id: 'full', name: ['Volle Rechte', 'Full access'], sub: ['Kein Prüfer. Nur in OpenClaw einstellbar, das braucht Admin.', 'No reviewer. Only in OpenClaw, it needs admin.'], icon: ShieldAlert, tone: 'is-full' },
];


const providerName = (setup: SessionSetup, id: string) => setup.usage.find((u) => u.id === id)?.name ?? id[0].toUpperCase() + id.slice(1);
const pct = (v: number) => `${Math.round(v)} %`;
/** Size of a context window: 272 k, 1 M. */
const size = (v: number) => (v >= 1e6 ? `${num(v / 1e6, v % 1e6 ? 1 : 0)} M` : `${Math.round(v / 1000)} k`);

function resetsIn(at?: number) {
  if (!at) return '';
  const min = Math.max(0, Math.round((at - Date.now()) / 60_000));
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  const text = d ? tr(`${d} T ${h} Std`, `${d}d ${h}h`) : h ? tr(`${h} Std ${m} Min`, `${h}h ${m}m`) : tr(`${m} Min`, `${m}m`);
  return tr(`neu in ${text}`, `resets in ${text}`);
}

export const currentModel = (setup: SessionSetup): ModelChoice | undefined =>
  setup.models.find((m) => m.id === setup.session.model && (!setup.session.provider || m.provider === setup.session.provider));

function RightsChip({ setup, change }: { setup: SessionSetup; change: (p: Patch) => void }) {
  const t = useT();
  const mode = setup.session.permissionMode ?? null;
  const now = RIGHTS.find((r) => r.id === mode) ?? RIGHTS[0];
  // "Standard" says what it stands for, like OpenClaw's "Default (Full Access)".
  const fallback = RIGHTS.find((r) => r.id && r.id === setup.defaultPermission);
  const label = (r: (typeof RIGHTS)[number]) => (r.id === null && fallback ? `${t(...r.name)} (${t(...fallback.name)})` : t(...r.name));
  const tone = now.id === null && fallback ? fallback.tone : now.tone;
  return (
    <Popover
      up
      align="left"
      buttonClass={`composer-chip rights-chip ${tone}`}
      label={t('Rechte dieser Sitzung', 'Rights of this session')}
      title={`${t('Rechte', 'Rights')}: ${label(now)}`}
      trigger={
        <>
          <now.icon size={14} />
          <span>{label(now)}</span>
        </>
      }
    >
      {(close) => (
        <div className="setup-pop">
          <div className="pop-title">{t('Rechte dieser Sitzung', 'Rights of this session')}</div>
          <div className="rights-list">
            {RIGHTS.map((r) => (
              <button
                key={r.id ?? 'default'}
                type="button"
                className={`pop-item setup-item ${r.id === null && fallback ? fallback.tone : r.tone} ${r.id === mode ? 'is-on' : ''}`}
                disabled={r.id === 'full'}
                onClick={() => {
                  close();
                  if (r.id !== mode) change({ permissionMode: r.id });
                }}
              >
                <r.icon size={16} />
                <span>
                  <strong>{label(r)}</strong>
                  <span>{t(...r.sub)}</span>
                </span>
                {r.id === mode && <Check size={15} className="setup-check" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </Popover>
  );
}

function ContextChip({ setup }: { setup: SessionSetup }) {
  const t = useT();
  const s = setup.session;
  const model = currentModel(setup);
  const limit = s.contextTokens ?? model?.contextWindow;
  const used = s.fresh ? s.totalTokens : undefined;
  const share = used !== undefined && limit ? Math.min(100, (used / limit) * 100) : undefined;
  const usage = setup.usage.find((u) => u.id === (model?.provider ?? s.provider));
  const r = 7;
  const round = 2 * Math.PI * r;
  return (
    <Popover
      up
      buttonClass={`composer-chip ctx-chip ${share !== undefined && share > 80 ? 'is-full' : ''}`}
      label={t('Kontext und Verbrauch', 'Context and usage')}
      title={share !== undefined ? t(`Kontext ${pct(share)} voll`, `Context ${pct(share)} full`) : t('Kontext', 'Context')}
      trigger={
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
          <circle cx="9" cy="9" r={r} className="ctx-track" />
          <circle cx="9" cy="9" r={r} className="ctx-fill" strokeDasharray={`${((share ?? 0) / 100) * round} ${round}`} transform="rotate(-90 9 9)" />
        </svg>
      }
    >
      {() => (
        <div className="setup-pop ctx-pop">
          <div className="ctx-row">
            <strong>{t('Kontextfenster', 'Context window')}</strong>
            <em>{used !== undefined && limit ? `${tokens(used)} / ${size(limit)} · ${pct(share!)}` : limit ? `— / ${size(limit)}` : '—'}</em>
          </div>
          <div className="set-bar is-level">
            <i style={{ width: `${share ?? 0}%` }} />
          </div>
          {used === undefined && <p className="ctx-note">{t('Wird nach der nächsten Antwort gemessen.', 'Measured after the next answer.')}</p>}
          <div className="ctx-row">
            <strong>{t('Letzter Lauf', 'Latest run')}</strong>
            <em>
              {t('Eingabe', 'Input')} {tokens(s.inputTokens)} · {t('Ausgabe', 'Output')} {tokens(s.outputTokens)}
            </em>
          </div>
          {usage && usage.windows.length > 0 && (
            <>
              <div className="pop-title ctx-title">
                {t('Plan-Verbrauch', 'Plan usage')} · {usage.name}
              </div>
              {usage.windows.map((w: UsageWindow, i) => (
                <div key={i} className="ctx-window">
                  <div className="ctx-row">
                    <strong>{windowName(w.label)}</strong>
                    <em>{[resetsIn(w.resetsAt), w.usedPct !== undefined ? pct(w.usedPct) : ''].filter(Boolean).join(' · ')}</em>
                  </div>
                  <div className={`set-bar is-level ${(w.usedPct ?? 0) > 80 ? 'is-warn' : ''}`}>
                    <i style={{ width: `${Math.min(100, w.usedPct ?? 0)}%` }} />
                  </div>
                </div>
              ))}
            </>
          )}
          <a className="pop-foot" href={href('providers')}>
            {t('Mehr unter Anbieter', 'More under Providers')}
          </a>
        </div>
      )}
    </Popover>
  );
}

function ModelList({ setup, change, close }: { setup: SessionSetup; change: (p: Patch) => void; close: () => void }) {
  const t = useT();
  const [q, setQ] = useState('');
  const now = currentModel(setup);
  // "Default" names the agent's own model and is ticked while the chat uses it, like for Codex and Claude.
  const base = setup.models.find((m) => `${m.provider}/${m.id}` === setup.agentModel);
  const baseName = base?.name ?? setup.agentModel?.split('/').slice(1).join('/');
  const onBase = !!now && now === base;
  const [open, setOpen] = useState<Set<string>>(() => new Set([now?.provider ?? setup.session.provider ?? '']));
  const needle = q.trim().toLowerCase();
  const groups = useMemo(() => {
    const map = new Map<string, ModelChoice[]>();
    for (const m of setup.models) {
      if (needle && !`${m.name} ${m.id} ${m.provider}`.toLowerCase().includes(needle)) continue;
      map.set(m.provider, [...(map.get(m.provider) ?? []), m]);
    }
    // Each model once (the same name under a dated id is left out, unless it is the one in use).
    return [...map.entries()].map(([p, list]) => [p, onceByName(list, (m) => m.name, now?.id)] as [string, ModelChoice[]]);
  }, [setup.models, needle, now?.id]);
  return (
    <div className="setup-pop model-pop">
      <label className="model-search">
        <Search size={14} />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Modell suchen', 'Search models')} />
      </label>
      <div className="model-list">
        {!needle && (
          <button
            type="button"
            className={`pop-item setup-item ${onBase ? 'is-on' : ''}`}
            onClick={() => {
              close();
              change({ model: null });
            }}
          >
            <span>
              <strong>{baseName ? t(`Standard (${baseName})`, `Default (${baseName})`) : t('Standard des Agenten', 'Agent default')}</strong>
              <span>{t('Nimmt das Modell, das beim Agenten eingestellt ist.', 'Uses the model set for the agent.')}</span>
            </span>
            {onBase && <Check size={14} className="setup-check" />}
          </button>
        )}
        {groups.map(([provider, models]) => {
          const shown = !!needle || open.has(provider);
          return (
            <div key={provider} className="model-group">
              <button
                type="button"
                className="model-group-head"
                onClick={() =>
                  setOpen((cur) => {
                    const next = new Set(cur);
                    if (next.has(provider)) next.delete(provider);
                    else next.add(provider);
                    return next;
                  })
                }
              >
                {shown ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <strong>{providerName(setup, provider)}</strong>
                <em>{models.length}</em>
              </button>
              {shown &&
                models.map((m) => {
                  const on = m === now && !onBase;
                  return (
                    <button
                      key={`${m.provider}/${m.id}`}
                      type="button"
                      className={`pop-item model-item ${on ? 'is-on' : ''}`}
                      disabled={!m.available}
                      title={m.available ? `${m.provider}/${m.id}` : t('Gerade nicht verfügbar', 'Not available right now')}
                      onClick={() => {
                        close();
                        if (!on) change({ model: `${m.provider}/${m.id}`, runtime: m.runtime });
                      }}
                    >
                      <strong>{m.name}</strong>
                      {m.contextWindow && <span>{size(m.contextWindow)}</span>}
                      {on && <Check size={14} className="setup-check" />}
                    </button>
                  );
                })}
            </div>
          );
        })}
        {!groups.length && <div className="pop-empty">{t('Kein Modell gefunden.', 'No model found.')}</div>}
      </div>
    </div>
  );
}

function ModelChip({ setup, change }: { setup: SessionSetup; change: (p: Patch) => void }) {
  const t = useT();
  const now = currentModel(setup);
  const name = now?.name ?? setup.session.model ?? t('Modell', 'Model');
  return (
    <Popover
      up
      buttonClass="composer-chip"
      label={t('Modell wählen', 'Choose model')}
      title={`${t('Modell', 'Model')}: ${name}`}
      trigger={
        <>
          <Cpu size={14} />
          <span>{name}</span>
          <ChevronDown size={12} />
        </>
      }
    >
      {(close) =>
        setup.restricted ? (
          <div className="setup-pop">
            <p className="pop-empty">{t('Das Modell ist für diesen Agenten fest eingestellt.', 'The model is fixed for this agent.')}</p>
          </div>
        ) : (
          <ModelList setup={setup} change={change} close={close} />
        )
      }
    </Popover>
  );
}

function EffortPanel({ setup, change }: { setup: SessionSetup; change: (p: Patch) => void }) {
  const t = useT();
  const model = currentModel(setup);
  const levels = model?.thinking ?? [];
  const current = setup.session.thinkingLevel ?? model?.thinkingDefault;
  const [pick, setPick] = useState(Math.max(0, levels.findIndex((l) => l.id === current)));
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const fast = setup.session.fastMode ?? model?.fastDefault ?? false;
  return (
    <div className="setup-pop effort-pop">
      <div className="ctx-row">
        <strong>{t('Denkstufe', 'Effort')}</strong>
        <em className="effort-now">{levelName(levels[pick]?.id ?? current)}</em>
      </div>
      {levels.length > 1 ? (
        <>
          <input
            type="range"
            className="set-range"
            min={0}
            max={levels.length - 1}
            step={1}
            value={pick}
            aria-label={t('Denkstufe', 'Effort')}
            onChange={(e) => {
              const i = Number(e.target.value);
              setPick(i);
              window.clearTimeout(timer.current);
              timer.current = window.setTimeout(() => change({ thinkingLevel: levels[i].id }), 450);
            }}
          />
          <div className="set-range-labels effort-scale">
            <span>{t('Schneller', 'Faster')}</span>
            <span>{t('Klüger', 'Smarter')}</span>
          </div>
        </>
      ) : (
        <p className="ctx-note">{t('Dieses Modell hat keine Denkstufen.', 'This model has no effort levels.')}</p>
      )}
      {model?.fast && (
        <label className="set-row effort-fast">
          <span>
            <strong>
              <Zap size={13} /> Fast mode
            </strong>
            <em>{t('Schnellere Antworten, verbraucht mehr vom Limit.', 'Faster responses, higher usage of limits.')}</em>
          </span>
          <input
            type="checkbox"
            role="switch"
            className="set-switch"
            checked={fast}
            onChange={(e) => change({ fastMode: e.target.checked })}
          />
        </label>
      )}
      {(setup.session.thinkingLevel || setup.session.fastMode !== undefined) && (
        <button type="button" className="link-btn effort-reset" onClick={() => change({ thinkingLevel: null, fastMode: null })}>
          {t(`Zurück auf Standard (${levelName(model?.thinkingDefault)})`, `Back to default (${levelName(model?.thinkingDefault)})`)}
        </button>
      )}
    </div>
  );
}

function EffortChip({ setup, change }: { setup: SessionSetup; change: (p: Patch) => void }) {
  const t = useT();
  const model = currentModel(setup);
  const current = setup.session.thinkingLevel ?? model?.thinkingDefault;
  const fast = setup.session.fastMode ?? model?.fastDefault ?? false;
  return (
    <Popover
      up
      buttonClass="composer-chip effort-chip"
      label={t('Denkstufe und Fast mode', 'Effort and fast mode')}
      title={`${t('Denkstufe', 'Effort')}: ${levelName(current)}${fast ? ' · Fast mode' : ''}`}
      trigger={
        <>
          <Zap size={14} className="effort-bolt" fill="currentColor" />
          <span>{levelName(current)}</span>
          <ChevronDown size={12} />
        </>
      }
    >
      {() => <EffortPanel setup={setup} change={change} />}
    </Popover>
  );
}

/**
 * The controls for one session, ready for the chat input: `left` (rights) and `right` (context,
 * model, effort). `oneLine` puts everything on the right (the one-line input in the bottom bar).
 */
export function useSessionControls(sessionKey: string | undefined, oneLine = false): { left?: ReactNode; right?: ReactNode; setup?: SessionSetup } {
  const setup = useApi<SessionSetup>(sessionKey ? 'session/setup' : '', sessionKey ? { key: sessionKey } : undefined, 20_000);
  const data = setup.data;
  if (!sessionKey || !data) return {};
  // No message on success: the chip itself shows the new setting.
  const change = (patch: Patch) => {
    setSessionSetup(sessionKey, patch)
      .then(() => setup.reload())
      .catch((e: Error) => toast(`${tr('Ändern fehlgeschlagen', 'Change failed')}: ${e.message}`));
  };
  const rights = <RightsChip setup={data} change={change} />;
  const right = (
    <>
      {oneLine && rights}
      <ContextChip setup={data} />
      <ModelChip setup={data} change={change} />
      <EffortChip setup={data} change={change} />
    </>
  );
  return { left: oneLine ? undefined : rights, right, setup: data };
}
