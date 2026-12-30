import { ArrowRight, Check, ChevronDown, Eraser, Eye, Minus, Plus, RotateCcw, ShieldCheck, Square, Swords, X } from 'lucide-react';
import { useState } from 'react';
import { ROOM_OPERATOR_ID } from '../../data/hudIdentity';
import type { Text } from '../../data/types';
import {
  acceptConfirmedSettings,
  approvalsOn,
  clearView,
  members,
  mentionsOf,
  MODE_LABEL,
  nameOf,
  resetAgents,
  setRoomOperator,
  setRoomSettings,
  showWholeView,
  stopAgent,
  stopAll,
  toggleApprovals,
  toggleMember,
  useWarRoom,
  type Participant,
  type RoomMessage,
  type RoomMode,
  type WarRoomState,
} from '../../data/warRoom';
import { clock, txt } from '../../ui/format';
import { Hint } from '../../ui/Hint';
import { Popover } from '../../ui/Popover';
import { tr, useT } from '../../ui/settings';
import { toast } from '../../ui/toast';
import { Chip, ViewShell } from '../ViewShell';
import { RoomFeed } from './RoomFeed';
import { participantActivity, participantStyle } from './presentation';

const MODES: { id: RoomMode; hint: Text }[] = [
  {
    id: 'mention',
    hint: { de: 'Nur wer angesprochen wird, antwortet. Ohne @name geht es an die Leitung.', en: 'Only those addressed answer. Without @name it goes to the lead.' },
  },
  { id: 'all', hint: { de: 'Alle im Raum antworten auf dieselbe Frage.', en: 'Everyone in the room answers the same question.' } },
  {
    id: 'council',
    hint: {
      de: 'Alle antworten, lesen die anderen und diskutieren die eingestellten Runden. Am Ende fasst die Leitung zusammen.',
      en: 'Everyone answers, reads the others and discusses for the set number of rounds. At the end the lead sums up.',
    },
  },
];

/** Everyone in one room: Operator, KIBO as lead, the other OpenClaw agents, Codex and Claude. */
export function StandaloneWarRoom({ operator }: { operator: string }) {
  setRoomOperator(operator);
  const t = useT();
  const w = useWarRoom();
  const [resetOpen, setResetOpen] = useState(false);
  const { room, participants } = w;
  // "Leeren" only hides; the agents keep everything.
  const shown = room.messages.filter((m) => m.seq > room.viewFrom);
  const hidden = room.messages.length - shown.length;
  const inRoom = members();
  const lead = participants.find((p) => p.lead);
  // Working here or on another device.
  const activity = (id: string) => participantActivity(w, id);
  const anyWorking = participants.some((p) => activity(p.id));

  const lastByAgent = new Map<string, RoomMessage>();
  for (const m of room.messages) if (m.from !== ROOM_OPERATOR_ID && (m.kind === 'msg' || m.kind === 'summary')) lastByAgent.set(m.from, m);

  const settings = room.settings;
  const modeLabel = (mode: RoomMode) => t(MODE_LABEL[mode].de, MODE_LABEL[mode].en);

  return (
    <ViewShell
      icon={Swords}
      title="War Room"
      subtitle={
        <>
          {lead ? t(`${lead.name} leitet`, `${lead.name} leads`) : t('Lade…', 'Loading…')} · {inRoom.length} {t('im Raum', 'in the room')} · {t('Raum', 'Room')} {room.gen || '—'}
          {w.error ? ` · ${w.error}` : ''}
          {w.savingSettings && t(' · Wird gespeichert…', ' · Saving…')}
        </>
      }
      actions={
        <>
          {w.busy && <Chip tone="green">{t('Auftrag läuft', 'Task running')}</Chip>}
          <div className="seg wr-modes" role="radiogroup" aria-label={t('Modus', 'Mode')}>
            {MODES.map((m) => (
              <button
                key={m.id}
                role="radio"
                aria-checked={settings.mode === m.id}
                className={settings.mode === m.id ? 'on' : ''}
                title={txt(m.hint)}
                onClick={() => setRoomSettings({ mode: m.id })}
              >
                {modeLabel(m.id)}
              </button>
            ))}
          </div>
          <div className="wr-rounds" title={t('Wie oft die Agenten pro Auftrag hin und her schreiben dürfen', 'How often the agents may go back and forth per task')}>
            <span>{t('Runden', 'Rounds')}</span>
            <button className="icon-btn" aria-label={t('Eine Runde weniger', 'One round fewer')} disabled={settings.maxRounds <= 1} onClick={() => setRoomSettings({ maxRounds: settings.maxRounds - 1 })}>
              <Minus size={13} />
            </button>
            <strong>{settings.maxRounds}</strong>
            <button className="icon-btn" aria-label={t('Eine Runde mehr', 'One round more')} disabled={settings.maxRounds >= 20} onClick={() => setRoomSettings({ maxRounds: settings.maxRounds + 1 })}>
              <Plus size={13} />
            </button>
          </div>
          {(w.busy || anyWorking) && (
            <button className="btn small is-stop" onClick={stopAll}>
              <Square size={11} fill="currentColor" /> {t('Alle stoppen', 'Stop all')}
            </button>
          )}
          <RoomMenu participants={participants} shown={shown.length} hidden={hidden} onReset={() => setResetOpen(true)} />
        </>
      }
    >
      <div className="wr">
        <div className="wr-main">
          {w.settingsError && <div role="alert" className="view-note is-error">
            {w.settingsError}{' '}
            <button className="btn small" disabled={w.savingSettings} onClick={acceptConfirmedSettings}>
              {t('Angezeigte Einstellungen verwenden', 'Use displayed settings')}
            </button>
          </div>}
          <RoomFeed operator={operator} />
        </div>
        <aside className="wr-side">
          <Situation w={w} activity={activity} lastByAgent={lastByAgent} shown={shown} />
          <Hint id="warroom-legend2" className="wr-legend">
            <p>
              {t(
                `Tippe auf einen Agenten, um ihn in den Raum zu holen oder herauszunehmen. ${lead?.name ?? 'Die Leitung'} bleibt immer.`,
                `Tap an agent to bring them into the room or take them out. ${lead?.name ?? 'The lead'} always stays.`,
              )}
            </p>
            <p>
              {t(
                'Die Agenten sprechen sich mit @name an. Das wird automatisch weitergegeben, bis das Rundenlimit erreicht ist. Leeren, Reset und Freigabe-Karten findest du oben unter „Raum“.',
                'The agents address each other with @name. It is passed on automatically until the round limit is reached. Clear, reset and approval cards are under “Room” at the top.',
              )}
            </p>
          </Hint>
        </aside>
      </div>
      {resetOpen && <ResetDialog participants={participants} onClose={() => setResetOpen(false)} />}
    </ViewShell>
  );
}

/** Who starts over: those in the room are ticked; only the ticked ones lose their conversation. */
function ResetDialog({ participants, onClose }: { participants: Participant[]; onClose: () => void }) {
  const t = useT();
  const inRoom = members();
  const [chosen, setChosen] = useState<string[]>(() => participants.filter((p) => inRoom.includes(p.id)).map((p) => p.id));
  const [busy, setBusy] = useState(false);
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const run = async () => {
    setBusy(true);
    try {
      // In the order of the table, whatever order they were ticked in.
      await resetAgents(participants.map((p) => p.id).filter((id) => chosen.includes(id)));
      onClose();
    } catch (e) {
      toast(`${tr('Reset fehlgeschlagen', 'Reset failed')}: ${(e as Error).message}`);
      setBusy(false);
    }
  };
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="modal panel wr-reset" role="dialog" aria-modal="true" aria-label="Reset">
        <header className="modal-head">
          <RotateCcw size={16} />
          <h3>Reset</h3>
          <button className="icon-btn" onClick={onClose} aria-label={t('Schließen', 'Close')}>
            <X size={15} />
          </button>
        </header>
        <div className="modal-label">{t('Wer soll neu beginnen?', 'Who should start over?')}</div>
        <div className="agent-pick">
          {participants.map((p) => {
            const on = chosen.includes(p.id);
            return (
              <button key={p.id} className={`agent-opt ${on ? 'is-on' : ''}`} style={participantStyle(p)} onClick={() => toggle(p.id)} aria-pressed={on}>
                <span className="avatar-dot small">{p.emoji}</span>
                <span>
                  <strong>{p.name}</strong>
                  <em>{inRoom.includes(p.id) ? t('im Raum', 'in the room') : t('nicht im Raum', 'not in the room')}</em>
                </span>
                <span className={`wr-tick ${on ? 'is-on' : ''}`}>{on && <Check size={12} strokeWidth={3} />}</span>
              </button>
            );
          })}
        </div>
        <p className="wr-reset-text">
          {t(
            'Die Angehakten hören auf, woran sie gerade arbeiten, und beginnen ein neues Gespräch. Danach wissen sie nichts mehr von vorher. Die anderen merken nichts. Der Verlauf bleibt sichtbar, mit einer Trennlinie.',
            'The ticked agents stop what they are working on and start a new conversation. After that they know nothing from before. The others notice nothing. The history stays visible, with a divider line.',
          )}
        </p>
        <footer className="modal-foot">
          <span />
          <button className="btn" onClick={onClose}>
            {t('Abbrechen', 'Cancel')}
          </button>
          <button className="btn is-primary" onClick={run} disabled={!chosen.length || busy}>
            {busy
              ? t('Setze zurück…', 'Resetting…')
              : chosen.length === participants.length
                ? t('Alle zurücksetzen', 'Reset all')
                : t(`${chosen.length} zurücksetzen`, `Reset ${chosen.length}`)}
          </button>
        </footer>
      </div>
    </div>
  );
}

/** Clear, reset and the approval cards of Codex and Claude, in one menu instead of a row of buttons. */
function RoomMenu({ participants, shown, hidden, onReset }: { participants: Participant[]; shown: number; hidden: number; onReset: () => void }) {
  const t = useT();
  const bridges = participants.filter((p) => p.kind === 'bridge');
  return (
    <Popover
      className="wr-room-menu"
      label={t('Raum', 'Room')}
      trigger={
        <>
          {t('Raum', 'Room')} <ChevronDown size={13} />
        </>
      }
    >
      {(close) => (
        <>
          <div className="pop-title">{t('Raum', 'Room')}</div>
          {hidden > 0 && shown === 0 ? (
            <button
              className="pop-item as-button"
              onClick={() => {
                showWholeView();
                close();
              }}
            >
              <Eye size={14} />
              <div>
                <strong>{t('Verlauf zeigen', 'Show history')}</strong>
                <span>{t('Den ausgeblendeten Verlauf wieder zeigen', 'Show the hidden history again')}</span>
              </div>
            </button>
          ) : (
            <button
              className="pop-item as-button"
              disabled={!shown}
              onClick={() => {
                clearView();
                close();
              }}
            >
              <Eraser size={14} />
              <div>
                <strong>{t('Leeren', 'Clear')}</strong>
                <span>{t('Nur die Anzeige leeren; die Agenten wissen weiter alles', 'Clears only the view; the agents still know everything')}</span>
              </div>
            </button>
          )}
          <button
            className="pop-item as-button"
            onClick={() => {
              onReset();
              close();
            }}
          >
            <RotateCcw size={14} />
            <div>
              <strong>Reset…</strong>
              <span>{t('Ausgewählte Agenten beginnen ein neues Gespräch', 'Selected agents start a new conversation')}</span>
            </div>
          </button>
          {bridges.length > 0 && (
            <>
              <div className="pop-title">{t('Freigabe-Karten', 'Approval cards')}</div>
              {bridges.map((p) => (
                <label key={p.id} className="pop-toggle">
                  <input type="checkbox" checked={approvalsOn(p.id)} onChange={() => toggleApprovals(p.id)} />
                  {t(`${p.name}: Karte vor jedem Befehl`, `${p.name}: card before every command`)}
                </label>
              ))}
              <div className="pop-foot">
                {t(
                  'Ein Go im Chat ist eine Anweisung an das Modell. Ohne Karten werden Codex-Werkzeuge ohne diese Rückfrage freigegeben; bei Claude gelten dessen eigene Berechtigungen.',
                  'A go in chat is an instruction to the model. Without cards, Codex tools proceed without this approval prompt; Claude uses its own permissions.',
                )}
              </div>
            </>
          )}
        </>
      )}
    </Popover>
  );
}

/** How long ago, short: "3 min", "2 h". */
function since(at?: number): string {
  if (!at) return '';
  const min = Math.max(0, Math.round((Date.now() - at) / 60_000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h`;
}

/**
 * The situation at a glance: every agent with what they are doing and for whom, and the last
 * hand-overs (who asked whom). Tapping an agent brings them into the room or takes them out.
 */
function Situation({
  w,
  activity,
  lastByAgent,
  shown,
}: {
  w: WarRoomState;
  activity: (id: string) => string | undefined;
  lastByAgent: Map<string, RoomMessage>;
  shown: RoomMessage[];
}) {
  const t = useT();
  const inRoom = members();
  const name = nameOf;
  const recent = (id: string) => {
    const m = lastByAgent.get(id);
    return m && Date.now() - m.at < 8000 ? m.seq : 0;
  };

  // Hand-overs: Operator's messages carry their addressees, agents address each other with @name.
  const flow = shown
    .filter((m) => m.kind === 'msg')
    .map((m) => ({ m, to: (m.from === ROOM_OPERATOR_ID ? (m.to ?? []) : mentionsOf(m.text)).filter((id) => id !== m.from) }))
    .filter((f) => f.to.length);
  const last = flow.slice(-5).reverse();
  // Who gave an agent its current task: the latest hand-over that named it.
  const askedBy = (id: string) => [...flow].reverse().find((f) => f.to.includes(id))?.m.from;

  return (
    <section className="wr-lage">
      <h3 className="side-title">{t('Lage', 'Situation')}</h3>
      <ul className="wr-agents">
        {w.participants.map((p) => {
          const on = inRoom.includes(p.id);
          const act = activity(p.id);
          const from = act ? askedBy(p.id) : undefined;
          const spoke = recent(p.id);
          const status =
            act === 'cancel_pending' ? t('Abbruch ausstehend', 'Cancellation pending')
            : act === 'unknown' ? t('Zustand unklar', 'State unknown')
            : act === 'approval'
              ? t('wartet auf deine Freigabe', 'waiting for your approval')
              : act
                ? [t('arbeitet', 'working'), since(w.room.activity[p.id]?.since), from ? t(`für ${name(from)}`, `for ${name(from)}`) : '']
                    .filter(Boolean)
                    .join(' · ')
                : on
                  ? p.lead
                    ? t('Leitung · bereit', 'lead · ready')
                    : t('bereit', 'ready')
                  : t('nicht im Raum', 'not in the room');
          return (
            <li
              key={p.id}
              className={`wr-agent ${on ? '' : 'is-out'} ${act === 'working' ? 'is-working' : ''} ${act === 'approval' ? 'is-approval' : ''}`}
              style={participantStyle(p)}
            >
              <button
                className="wr-agent-main"
                onClick={() => toggleMember(p.id)}
                disabled={p.lead}
                title={
                  p.lead
                    ? t(`${p.name} leitet den Raum`, `${p.name} leads the room`)
                    : on
                      ? t(`${p.name} aus dem Raum nehmen`, `Take ${p.name} out of the room`)
                      : t(`${p.name} in den Raum holen`, `Bring ${p.name} into the room`)
                }
              >
                <span className="avatar-dot small">
                  {spoke ? <i key={spoke} className="wr-flash" /> : null}
                  {p.emoji}
                </span>
                <span className="wr-agent-text">
                  <strong>{p.name}</strong>
                  <em>{status}</em>
                </span>
              </button>
              {p.kind === 'bridge' && approvalsOn(p.id) && (
                <span className="wr-agent-shield" title={t('Freigabe-Karten an (Menü „Raum“)', 'Approval cards on (“Room” menu)')}>
                  <ShieldCheck size={13} />
                </span>
              )}
              {act && (
                <button className="wr-agent-stop" onClick={() => stopAgent(p.id)} title={t(`${p.name} stoppen`, `Stop ${p.name}`)} aria-label={t(`${p.name} stoppen`, `Stop ${p.name}`)}>
                  <Square size={9} fill="currentColor" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <h3 className="side-title">{t('Wer an wen', 'Who asked whom')}</h3>
      {last.length ? (
        <ol className="wr-flow">
          {last.map(({ m, to }) => (
            <li key={m.seq}>
              <strong style={participantStyle(w.participants.find((p) => p.id === m.from))}>{name(m.from)}</strong>
              <ArrowRight size={12} />
              <span>{to.map(name).join(', ')}</span>
              <em>{clock(m.at)}</em>
            </li>
          ))}
        </ol>
      ) : (
        <div className="wr-flow-empty">{t('Noch keine Aufträge in dieser Ansicht.', 'No tasks in this view yet.')}</div>
      )}
    </section>
  );
}
