import { Copy, RotateCcw, ShieldAlert } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { answerApproval, useBridgeSlot, type BridgeApproval, type SlotState } from '../../data/codexBridge';
import { roomRows } from '../../data/handoff';
import { DEFAULT_OPERATOR, ROOM_OPERATOR_ID } from '../../data/hudIdentity';
import type { Text } from '../../data/types';
import {
  attachBridgeConversations,
  continueHeld,
  loadOlderRoom,
  markApproval,
  nameOf,
  setRoomOperator,
  showWholeView,
  useWarRoom,
  type Participant,
  type RoomMessage,
} from '../../data/warRoom';
import { JumpDown, useChatScroll } from '../../ui/ChatScroll';
import { copyText } from '../../ui/clipboard';
import { Typing } from '../../ui/Composer';
import { DraftHandoff, sourceUrl } from '../../ui/DraftHandoff';
import { clock, txt } from '../../ui/format';
import { Hint } from '../../ui/Hint';
import { RichText } from '../../ui/RichText';
import { useT } from '../../ui/settings';
import { participantActivity, participantStyle } from './presentation';

/**
 * The room's timeline: messages, who is working or writing, approval cards and the round limit. Used by
 * the War Room page and by the chat above the input in the bottom bar.
 */
export function RoomFeed({ operator = DEFAULT_OPERATOR }: { operator?: string }) {
  setRoomOperator(operator);
  const t = useT();
  const w = useWarRoom();
  const codex = useBridgeSlot('ADMIN@room');
  const claude = useBridgeSlot('CLAUDE@room');
  const end = useRef<HTMLDivElement>(null);
  const { room, participants } = w;
  const shown = room.messages.filter((m) => m.seq > room.viewFrom);
  const hidden = room.messages.length - shown.length;
  const lead = participants.find((p) => p.lead);
  const byId = useMemo(() => new Map(participants.map((p) => [p.id, p])), [participants]);
  const slots: Record<string, SlotState> = { ADMIN: codex, CLAUDE: claude };

  // Their questions reach this page once it follows the room's Codex and Claude conversations.
  const contextKey = JSON.stringify(room.contexts);
  useEffect(() => attachBridgeConversations(), [contextKey]);
  useEffect(() => markApproval('ADMIN', codex.approvals.length > 0), [codex.approvals.length]);
  useEffect(() => markApproval('CLAUDE', claude.approvals.length > 0), [claude.approvals.length]);

  const approvals = [...codex.approvals.map((a) => ({ a, slot: 'ADMIN' })), ...claude.approvals.map((a) => ({ a, slot: 'CLAUDE' }))];
  // Working here or on another device.
  const activity = (id: string) => participantActivity(w, id);
  const anyWorking = participants.some((p) => activity(p.id));
  const scroll = useChatScroll(end, shown.length + approvals.length, `${codex.draft.length}:${claude.draft.length}:${anyWorking}`);

  return (
    <>
      <div className="chat wr-chat">
        {room.hasOlder && <button className="btn small" onClick={() => void loadOlderRoom()}>{t('Ältere Nachrichten laden', 'Load older messages')}</button>}
        {hidden > 0 && (
          <div className="wr-note">
            {hidden} {t('ältere Nachrichten ausgeblendet', 'older messages hidden')} ·{' '}
            <button className="wr-link" onClick={showWholeView}>
              {t('zeigen', 'show')}
            </button>
          </div>
        )}
        {w.loaded && room.messages.length === 0 && (
          <Hint id="warroom-empty">
            {t(
              `Der Raum ist leer. Schreib unten. Ohne @name geht es an ${lead?.name ?? 'die Leitung'}, mit @codex, @claude, @all … an die Genannten. Oben stellst du den Modus und die Runden ein.`,
              `The room is empty. Write below. Without @name it goes to ${lead?.name ?? 'the lead'}; with @codex, @claude, @all … to those named. Set the mode and rounds at the top.`,
            )}
          </Hint>
        )}
        {shown.map((m) => (
          <RoomLine key={m.seq} m={m} p={byId.get(m.from)} operator={operator} />
        ))}
        {participants
          .filter((p) => activity(p.id))
          .map((p) => {
            const draft = p.kind === 'bridge' ? slots[p.id]?.draft : '';
            const waiting = activity(p.id) === 'approval';
            return draft && !waiting ? (
              <div key={`live-${p.id}`} className="msg is-agent wr-msg" style={participantStyle(p)}>
                <span className="avatar-dot">{p.emoji}</span>
                <div className="msg-body">
                  <div className="msg-meta">
                    {p.name} · {t('schreibt…', 'writing…')}
                  </div>
                  <pre className="bridge-live">{draft}</pre>
                </div>
              </div>
            ) : (
              <div key={`live-${p.id}`} className="wr-msg" style={participantStyle(p)}>
                <Typing avatar={p.emoji} label={waiting ? t(`${p.name} wartet auf deine Freigabe…`, `${p.name} is waiting for your approval…`) : t(`${p.name} arbeitet…`, `${p.name} is working…`)} />
              </div>
            );
          })}
        {approvals.map(({ a, slot }) => (
          <ApprovalCard key={a.id} a={a} slot={slot} p={byId.get(slot)} />
        ))}
        {w.held && (
          <div className="wr-held">
            <span>
              {t('Rundenlimit erreicht. Wartet:', 'Round limit reached. Waiting:')} {w.held.targets.map(nameOf).join(', ')}
            </span>
            <button className="btn small is-primary" onClick={continueHeld}>
              {t('Weiter (+1 Runde)', 'Continue (+1 round)')}
            </button>
          </div>
        )}
        {shown.length > 0 && <DraftHandoff key={room.gen} collect={() => ({
          title: 'War Room · ' + t('Raum', 'Room') + ' ' + room.gen,
          reference: sourceUrl('warroom'),
          rows: roomRows(shown, id => id === ROOM_OPERATOR_ID ? operator : (byId.get(id)?.name ?? id), t('de', 'en') === 'en'),
        })} />}
        <div ref={end} />
      </div>
      <JumpDown show={scroll.away} unseen={scroll.unseen} onClick={scroll.toBottom} />
    </>
  );
}

function RoomLine({ m, p, operator }: { m: RoomMessage; p?: Participant; operator: string }) {
  const t = useT();
  // Agents read the German text; Operator sees the English one when the HUD is in English.
  const text = t(m.text, m.en ?? m.text);
  if (m.kind === 'note') return <div className="wr-note">{text}</div>;
  if (m.kind === 'reset')
    return (
      <div className="wr-divider">
        <span>
          <RotateCcw size={12} /> {text} · {clock(m.at)}
        </span>
      </div>
    );
  // The summary comes after the last round; a round number there would read like one too many.
  const round = m.round && m.kind !== 'summary' ? t(`Runde ${m.round}`, `Round ${m.round}`) : '';
  const meta = [m.at ? clock(m.at) : '', round, m.to?.length ? t(`an ${m.to.map(nameOf).join(', ')}`, `to ${m.to.map(nameOf).join(', ')}`) : ''].filter(Boolean).join(' · ');
  if (m.from === ROOM_OPERATOR_ID) {
    return (
      <div className="msg is-user">
        <div className="msg-body">
          <div className="bubble">
            <RichText text={text} />
          </div>
          <div className="msg-meta">
            {operator}
            {meta ? ` · ${meta}` : ''}
          </div>
        </div>
        <span className="avatar-dot is-user">{operator[0]}</span>
      </div>
    );
  }
  return (
    <div className={`msg is-agent wr-msg ${m.kind === 'summary' ? 'is-summary' : ''}`} style={participantStyle(p)}>
      <span className="avatar-dot">{p?.emoji ?? '🤖'}</span>
      <div className="msg-body">
        <div className="msg-meta">
          <strong className="wr-name">{p?.name ?? m.from}</strong>
          {m.kind === 'summary' ? ` · ${t('Zusammenfassung', 'Summary')}` : ''}
          {meta ? ` · ${meta}` : ''}
          <button className="msg-copy" aria-label={t('Nachricht kopieren', 'Copy message')} onClick={() => copyText(text, t('Nachricht', 'Message'))}>
            <Copy size={12} />
          </button>
        </div>
        <RichText text={text} />
      </div>
    </div>
  );
}

const APPROVAL_TITLE: Record<BridgeApproval['kind'], Text> = {
  command: { de: 'möchte einen Befehl ausführen', en: 'wants to run a command' },
  fileChange: { de: 'möchte Dateien ändern', en: 'wants to change files' },
  tool: { de: 'möchte ein Werkzeug benutzen', en: 'wants to use a tool' },
};

function ApprovalCard({ a, slot, p }: { a: BridgeApproval; slot: string; p?: Participant }) {
  const t = useT();
  const key = `${slot}@room`;
  return (
    <div className="wr-approval" style={participantStyle(p)}>
      <div className="wr-approval-head">
        <ShieldAlert size={16} />
        <strong>{p?.name ?? slot}</strong> {txt(APPROVAL_TITLE[a.kind])}
      </div>
      {a.kind === 'command' && (
        <>
          <pre className="wr-approval-code">{a.command || t('(ohne Angabe)', '(not given)')}</pre>
          {a.cwd && <div className="wr-approval-sub">in {a.cwd}</div>}
        </>
      )}
      {a.kind === 'fileChange' && (
        <>
          {a.files?.length ? (
            <ul className="wr-approval-files">
              {a.files.map((f) => (
                <li key={f.path}>
                  <code>{f.path || t('(Datei)', '(file)')}</code>{' '}
                  {f.kind && <em>{f.kind === 'add' ? t('neu', 'new') : f.kind === 'delete' ? t('löschen', 'delete') : t('ändern', 'change')}</em>}
                </li>
              ))}
            </ul>
          ) : null}
          {a.diff && <pre className="wr-approval-code is-diff">{a.diff}</pre>}
        </>
      )}
      {a.kind === 'tool' && (
        <>
          <code>{a.tool}</code>
          {a.input && <pre className="wr-approval-code">{a.input}</pre>}
        </>
      )}
      {a.reason && (
        <div className="wr-approval-sub">
          {t('Grund:', 'Reason:')} {a.reason}
        </div>
      )}
      <div className="wr-approval-actions">
        <button className="btn small is-primary" onClick={() => answerApproval(key, a.id, 'accept')}>
          {t('Erlauben', 'Allow')}
        </button>
        {a.canAlwaysAllow && (
          <button
            className="btn small"
            onClick={() => answerApproval(key, a.id, 'acceptForSession')}
            title={t('Ähnliche Schritte in diesem Raum-Gespräch nicht mehr fragen', 'Stop asking for similar steps in this room conversation')}
          >
            {t('Für dieses Gespräch immer', 'Always for this conversation')}
          </button>
        )}
        <button className="btn small is-stop" onClick={() => answerApproval(key, a.id, 'decline')}>
          {t('Ablehnen', 'Decline')}
        </button>
      </div>
    </div>
  );
}
