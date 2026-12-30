import { Check, ChevronDown, Copy, Cpu, Search, ShieldAlert, Zap } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { useApi } from '../data/api';
import type { SessionSetup } from '../data/apiTypes';
import { bridgeAgent, commandToBridge, sendToBridge, useBridgeSlot, type SlotState } from '../data/codexBridge';
import { copyText } from './clipboard';
import { DraftHandoff } from './DraftHandoff';
import { bridgeRows } from '../data/handoff';
import { Typing } from './Composer';
import { clock } from './format';
import { Popover } from './Popover';
import { RichText } from './RichText';
import { useT } from './settings';

// Codex and Claude through the Codex bridge, the parts shared by their page and the chat above the
// input: the conversation, and the model and effort chosen for the next message.

type Choice = { model: string; effort: string };
const choices = new Map<string, Choice>();
const listeners = new Set<() => void>();
const NONE: Choice = { model: '', effort: '' };

/** Model and effort for the next message to this agent ('' = its own default); shared by page and chat. */
export function useBridgeChoice(slot: string): [Choice, (patch: Partial<Choice>) => void] {
  const choice = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => choices.get(slot) ?? NONE,
  );
  const set = (patch: Partial<Choice>) => {
    choices.set(slot, { ...(choices.get(slot) ?? NONE), ...patch });
    listeners.forEach((l) => l());
  };
  return [choice, set];
}

/** Sends to Codex or Claude with the chosen model and effort ("/…" goes as a command). */
export function sendBridgeMessage(slot: string, text: string) {
  const c = choices.get(slot) ?? NONE;
  return (text.startsWith('/') ? commandToBridge : sendToBridge)(slot, text, { modelId: c.model || undefined, reasoningEffort: c.effort || undefined });
}

/** The conversation with Codex or Claude, with the answer being written live. */
export function BridgeTranscript({ slot, operator }: { slot: string; operator: string }) {
  const t = useT();
  const s = useBridgeSlot(slot);
  const agent = bridgeAgent(slot) ?? { slot, name: slot, emoji: '🤖' };
  return (
    <>
      {s.resumeState === 'pending' && <div className="view-note" role="status">{t('Sitzung wird geöffnet…', 'Opening session…')}</div>}
      {s.resumeState === 'failed' && <div className="view-note is-error" role="alert">{s.error} {t('Bitte die Sitzung erneut öffnen.', 'Please reopen the session.')}</div>}
      {s.cancelPending && <div className="view-note" role="status">{t('Abbruch ausstehend; warte auf Bestätigung.', 'Cancellation pending; waiting for confirmation.')}</div>}
      {s.messages.map((m, i) =>
        m.role === 'user' ? (
          <div key={i} className="msg is-user">
            <div className="msg-body">
              <div className="bubble">
                {m.incomplete && <div className="view-note is-error">{t('Volltext wird geladen; Nachricht noch unvollständig.', 'Loading full text; message still incomplete.')}</div>}
                <RichText text={m.text} />
              </div>
              <div className="msg-meta">
                {operator}
                {m.at ? ` · ${clock(m.at)}` : ''}
              </div>
            </div>
            <span className="avatar-dot is-user">{operator[0]}</span>
          </div>
        ) : m.role === 'note' ? (
          <div key={i} className="view-note is-error">
            {m.text}
          </div>
        ) : (
          <div key={i} className="msg is-agent">
            <span className="avatar-dot">{agent.emoji}</span>
            <div className="msg-body">
              <div className="msg-meta">
                {agent.name}
                {m.at ? ` · ${clock(m.at)}` : ''}
                <button className="msg-copy" aria-label={t('Nachricht kopieren', 'Copy message')} onClick={() => copyText(m.text, t('Nachricht', 'Message'))}>
                  <Copy size={12} />
                </button>
              </div>
              {m.incomplete && <div className="view-note is-error">{t('Volltext wird geladen; Nachricht noch unvollständig.', 'Loading full text; message still incomplete.')}</div>}
                <RichText text={m.text} />
            </div>
          </div>
        ),
      )}
      {s.running &&
        (s.draft ? (
          <div className="msg is-agent">
            <span className="avatar-dot">{agent.emoji}</span>
            <div className="msg-body">
              <div className="msg-meta">
                {agent.name} · {t('schreibt…', 'writing…')}
              </div>
              <pre className="bridge-live">{s.draft}</pre>
            </div>
          </div>
        ) : (
          <Typing avatar={agent.emoji} label={t(`${agent.name} arbeitet…`, `${agent.name} is working…`)} />
        ))}
      {s.messages.length > 0 && <DraftHandoff key={s.contextId + '/' + (s.threadId ?? '')} collect={() => ({
        title: `${agent.name} · ${s.sessions.find(session => session.id === s.threadId)?.label ?? t('Direktchat', 'Direct chat')}`,
        reference: t('Quellchat', 'Source chat') + ' ' + (s.threadId ?? s.contextId),
        rows: bridgeRows(s.messages, operator, agent.name),
      })} />}
    </>
  );
}

/** Codex and Claude run as root on the server without asking: shown in the input like OpenClaw's "Full access". */
export function BridgeRightsChip() {
  const t = useT();
  return (
    <span className="composer-chip rights-chip is-full" title={t('Läuft auf dem VPS mit vollen root-Rechten und ohne Rückfragen, genau wie in deiner App.', 'Runs on the VPS with full root rights and without asking, just like in your app.')}>
      <ShieldAlert size={14} />
      <span>{t('Volle Rechte', 'Full access')}</span>
    </span>
  );
}

/** A model as the chips and the list show it. */
type Pick = { id: string; label: string; context?: number };

const size = (v: number) => (v >= 1e6 ? `${v / 1e6} M` : `${Math.round(v / 1000)} k`);

/** Each model once: the same name under a second id (e.g. with a date) is left out, unless it is the chosen one. */
export function onceByName<T extends { id: string }>(list: T[], name: (m: T) => string, keep?: string): T[] {
  const byName = new Map<string, T>();
  for (const m of list) {
    const n = name(m);
    const had = byName.get(n);
    if (!had || m.id === keep || (had.id !== keep && m.id.length < had.id.length)) byName.set(n, m);
  }
  return list.filter((m) => byName.get(name(m)) === m);
}

/** Claude's short aliases (the bridge sends "opus") as names: "Claude Opus". */
const niceName = (slot: string, id: string, label?: string) =>
  label && label !== id ? label : slot === 'CLAUDE' && /^[a-z]+$/.test(id) ? `Claude ${id[0].toUpperCase()}${id.slice(1)}` : id;

/**
 * The model list, laid out like OpenClaw's own (search, groups, two columns, context size). Claude gets
 * the Anthropic catalogue OpenClaw knows (Claude Code takes a model's full name as well as an alias);
 * "Default" stands for the bridge's own choice, the newest Opus.
 */
function BridgeModelList({ slot, s, close }: { slot: string; s: SlotState; close: () => void }) {
  const t = useT();
  const [choice, set] = useBridgeChoice(slot);
  const [q, setQ] = useState('');
  const hud = useApi<{ chat: string }>('hud');
  const catalog = useApi<SessionSetup>(slot === 'CLAUDE' && hud.data?.chat ? 'session/setup' : '', hud.data?.chat ? { key: hud.data.chat } : undefined);
  const own: Pick[] = (s.models?.models ?? []).map((m) => ({ id: m.id, label: niceName(slot, m.id, m.label) }));
  const anthropic = (catalog.data?.models ?? []).filter((m) => m.provider === 'anthropic').map((m) => ({ id: m.id, label: m.name, context: m.contextWindow }));
  const groups: [string, Pick[]][] =
    slot === 'CLAUDE' ? [['Claude', onceByName(anthropic, (m) => m.label, choice.model)]] : [[slot === 'ADMIN' ? 'Codex' : slot, onceByName(own, (m) => m.label, choice.model)]];
  const needle = q.trim().toLowerCase();
  const shown = groups.map(([g, list]) => [g, list.filter((m) => !needle || `${m.label} ${m.id}`.toLowerCase().includes(needle))] as [string, Pick[]]).filter(([, list]) => list.length);
  const effective = s.models?.effectiveModelId;
  const effectiveName = effective ? niceName(slot, effective, own.find((m) => m.id === effective)?.label) : undefined;
  const choose = (id: string) => {
    set({ model: id });
    close();
  };
  return (
    <div className="setup-pop model-pop">
      <label className="model-search">
        <Search size={14} />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Modell suchen', 'Search models')} />
      </label>
      <div className="model-list">
        {!needle && (
          <button type="button" className={`pop-item setup-item ${!choice.model ? 'is-on' : ''}`} onClick={() => choose('')}>
            <span>
              <strong>{effectiveName ? t(`Standard (${effectiveName})`, `Default (${effectiveName})`) : t('Standard', 'Default')}</strong>
              <span>{t('Nimmt, was in der Brücke eingestellt ist.', 'Uses what the bridge is set to.')}</span>
            </span>
            {!choice.model && <Check size={14} className="setup-check" />}
          </button>
        )}
        {shown.map(([g, list]) => (
          <div key={g} className="model-group">
            <div className="model-group-head">
              <ChevronDown size={13} />
              <strong>{g}</strong>
              <em>{list.length}</em>
            </div>
            {list.map((m) => (
              <button key={`${g}:${m.id}`} type="button" className={`pop-item model-item ${choice.model === m.id ? 'is-on' : ''}`} title={m.id} onClick={() => choose(m.id)}>
                <strong>{m.label}</strong>
                {m.context && <span>{size(m.context)}</span>}
                {choice.model === m.id && <Check size={14} className="setup-check" />}
              </button>
            ))}
          </div>
        ))}
        {slot === 'CLAUDE' && catalog.loading && !catalog.data && <div className="pop-empty">{t('Lade Modelle…', 'Loading models…')}</div>}
        {!shown.length && needle && <div className="pop-empty">{t('Kein Modell gefunden.', 'No model found.')}</div>}
      </div>
    </div>
  );
}

/** The effort as a slider, like for the OpenClaw agents (faster … smarter), with a way back to the default. */
function BridgeEffort({ slot, s }: { slot: string; s: SlotState }) {
  const t = useT();
  const [choice, set] = useBridgeChoice(slot);
  const levels = s.models?.reasoningOptions ?? [];
  const current = choice.effort || s.models?.currentReasoningEffort || '';
  const [pick, setPick] = useState(Math.max(0, levels.indexOf(current)));
  return (
    <div className="setup-pop effort-pop">
      <div className="ctx-row">
        <strong>{t('Denkstufe', 'Effort')}</strong>
        <em className="effort-now">{levels[pick] ?? (current || t('Standard', 'Default'))}</em>
      </div>
      <input
        type="range"
        className="set-range"
        min={0}
        max={Math.max(0, levels.length - 1)}
        step={1}
        value={pick}
        aria-label={t('Denkstufe', 'Effort')}
        onChange={(e) => {
          const i = Number(e.target.value);
          setPick(i);
          set({ effort: levels[i] });
        }}
      />
      <div className="set-range-labels effort-scale">
        <span>{t('Schneller', 'Faster')}</span>
        <span>{t('Klüger', 'Smarter')}</span>
      </div>
      {choice.effort && (
        <button type="button" className="link-btn effort-reset" onClick={() => set({ effort: '' })}>
          {t('Zurück auf Standard', 'Back to default')}
          {s.models?.currentReasoningEffort ? ` (${s.models.currentReasoningEffort})` : ''}
        </button>
      )}
    </div>
  );
}

/** Model and effort for Codex or Claude, as chips next to the input (laid out like for the OpenClaw agents). */
export function BridgeChoiceChips({ slot, s }: { slot: string; s: SlotState }) {
  const t = useT();
  const [choice] = useBridgeChoice(slot);
  const hud = useApi<{ chat: string }>('hud');
  const catalog = useApi<SessionSetup>(slot === 'CLAUDE' && choice.model && hud.data?.chat ? 'session/setup' : '', hud.data?.chat ? { key: hud.data.chat } : undefined);
  const own = s.models?.models ?? [];
  const effective = s.models?.effectiveModelId;
  const nameOf = (id: string) =>
    own.find((m) => m.id === id) ? niceName(slot, id, own.find((m) => m.id === id)?.label) : (catalog.data?.models.find((m) => m.id === id)?.name ?? niceName(slot, id));
  const modelName = choice.model ? nameOf(choice.model) : effective ? nameOf(effective) : t('Standard', 'Default');
  const effortName = choice.effort || s.models?.currentReasoningEffort || t('Standard', 'Default');
  return (
    <>
      {own.length > 0 && (
        <Popover up buttonClass="composer-chip" label={t('Modell wählen', 'Choose model')} title={`${t('Modell', 'Model')}: ${modelName}`} trigger={<><Cpu size={14} /><span>{modelName}</span><ChevronDown size={12} /></>}>
          {(close) => <BridgeModelList slot={slot} s={s} close={close} />}
        </Popover>
      )}
      {(s.models?.reasoningOptions ?? []).length > 0 && (
        <Popover up buttonClass="composer-chip effort-chip" label={t('Denkstufe', 'Effort')} title={`${t('Denkstufe', 'Effort')}: ${effortName}`} trigger={<><Zap size={14} className="effort-bolt" fill="currentColor" /><span>{effortName}</span><ChevronDown size={12} /></>}>
          {() => <BridgeEffort slot={slot} s={s} />}
        </Popover>
      )}
    </>
  );
}
