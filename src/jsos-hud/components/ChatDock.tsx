import { Maximize2, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBridgeState } from '../data/codexBridge';
import { useWarRoomState } from '../data/warRoom';
import { BridgeTranscript } from '../ui/BridgeChat';
import { RoomFeed } from '../views/war-room/RoomFeed';
import { TargetSwitch, useChatTargets } from './ChatTargets';
import { useSessionHistory } from '../data/useSessionHistory';
import { awaitingReply, settlePending, usePending } from '../data/hud';
import { JumpDown, useChatScroll } from '../ui/ChatScroll';
import { setChatDock, useChatDock } from '../ui/chatDock';
import { href } from '../ui/router';
import { useT } from '../ui/settings';
import { toItems, Transcript } from '../ui/Transcript';
import { sessionTitle } from '../ui/format';

/** Width of the chat on the right, height of the chat below; the command center shrinks to make room (see .hud.chat-open). */
const DOCK_PX = 540;
export const SHEET_PX = 430;
const GAP_PX = 14;

/**
 * The big chat. `side`: it slides in from the right and the panels move aside. `bottom`: it folds up
 * out of the input in the bottom bar and the panels move up. It opens when Operator writes in the bottom
 * bar (or opens it there) and everything goes back when it closes. At the top Operator switches between
 * the agents (KIBO, other agents, Codex, Claude) and the War Room.
 */
export function ChatDock({ operator, variant }: { operator: string; variant: 'side' | 'bottom' }) {
  const t = useT();
  const open = useChatDock();
  const { targets, current } = useChatTargets();
  const key = current.kind === 'agent' ? current.key : undefined;
  const pending = usePending(key ?? '');
  const [busy, setBusy] = useState(false);
  const { data, error, loadOlder, loadingOlder, hasOlder } = useSessionHistory(open ? key : undefined, busy ? 2_000 : 6_000, busy);
  const end = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLElement>(null);
  const items = useMemo(() => toItems(data?.messages ?? []), [data]);
  const s = data?.session;

  useEffect(() => {
    if (data && key) settlePending(key, data.messages);
  }, [data, key]);
  useEffect(() => {
    const check = () => setBusy(awaitingReply(data?.messages ?? [], s?.running, pending.length > 0));
    check();
    const timer = window.setTimeout(check, 21_000);
    return () => window.clearTimeout(timer);
  }, [data, s?.running, pending.length]);

  // What else grows the chat: Codex/Claude's messages and live draft, the War Room's timeline.
  const bridge = useBridgeState(current.kind === 'bridge' ? current.id : 'ADMIN');
  const room = useWarRoomState();
  const count =
    current.kind === 'agent' ? (data?.messages.length ?? 0) + pending.length : current.kind === 'bridge' ? bridge.messages.length : room.room.messages.length;
  const scroll = useChatScroll(end, count, current.kind === 'bridge' ? `${bridge.draft.length}:${bridge.running}` : busy);
  // Opening shows the newest message: once right away, once the chat has loaded, and once it has
  // finished unfolding (its height grows while it opens).
  const loaded = !!data;
  const { jump } = scroll;
  useEffect(() => {
    if (!open) return;
    jump();
    const timer = window.setTimeout(jump, 700);
    return () => window.clearTimeout(timer);
  }, [open, loaded, jump, current.id]);

  // How much the command center shrinks: the room left beside or above the chat, measured once it opens.
  useLayoutEffect(() => {
    const main = document.querySelector<HTMLElement>('.main');
    if (!main || !open) return;
    if (variant === 'side') {
      main.style.setProperty('--dock-k', String(Math.max(0.5, (main.offsetWidth - DOCK_PX - GAP_PX) / main.offsetWidth)));
      return;
    }
    const bar = dock.current?.closest<HTMLElement>('.bar-chat');
    if (!bar) return;
    // In the stage's own pixels (the stage itself is scaled to the window).
    const box = main.getBoundingClientRect();
    const scale = main.offsetWidth / box.width;
    const sheetTop = (bar.getBoundingClientRect().top - box.top) * scale - SHEET_PX;
    const content = main.querySelector<HTMLElement>(':scope > .home, :scope > .detail-area');
    const top = content?.offsetTop ?? 72;
    const height = content?.offsetHeight ?? main.offsetHeight - top;
    main.style.setProperty('--sheet-k', String(Math.max(0.35, Math.min(1, (sheetTop - GAP_PX - top) / height))));
    main.style.setProperty('--sheet-push', `${Math.max(0, main.offsetHeight - sheetTop + GAP_PX)}px`);
  }, [open, variant]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || (e.target instanceof HTMLTextAreaElement && e.target.value)) return;
      e.preventDefault();
      setChatDock(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const agentName = s?.agentName ?? current.name;
  const avatar = s?.agentEmoji ?? current.emoji;
  // The full page of what is shown here.
  const page = current.kind === 'room' ? href('warroom') : current.kind === 'bridge' ? href('bridge', current.id) : key ? href('session', key) : undefined;
  return (
    <aside
      ref={dock}
      className={`chat-dock panel is-${variant} ${open ? 'is-open' : ''}`}
      style={variant === 'side' ? { width: DOCK_PX } : undefined}
      aria-hidden={!open}
      aria-label={t(`Chat mit ${current.name}`, `Chat with ${current.name}`)}
    >
      <header className="chat-dock-head">
        <TargetSwitch targets={targets} current={current} />
        {current.kind === 'agent' && busy && <em className="chat-dock-busy">{t('arbeitet…', 'working…')}</em>}
        {page && (
          <a className="icon-btn" href={page} onClick={() => setChatDock(false)} title={t('Als ganze Seite öffnen', 'Open as a full page')} aria-label={t('Als ganze Seite öffnen', 'Open as a full page')}>
            <Maximize2 size={14} />
          </a>
        )}
        <button className="icon-btn" onClick={() => setChatDock(false)} title={t('Chat schließen (Esc)', 'Close chat (Esc)')} aria-label={t('Chat schließen', 'Close chat')}>
          <X size={15} />
        </button>
      </header>
      <div className="chat-dock-body view-body">
        {current.kind === 'agent' && (
          <>
            {error && <div className="view-note is-error">{error}</div>}
            {!data && !error && open && <div className="view-note">{t('Lade Chat…', 'Loading chat…')}</div>}
            {data && count === 0 && <div className="view-note">{t(`Noch nichts geschrieben. Schreib ${agentName} unten.`, `Nothing written yet. Write to ${agentName} below.`)}</div>}
            <div className="chat">
              {hasOlder && <button className="btn small" disabled={loadingOlder} onClick={() => void loadOlder()}>{t(loadingOlder ? 'Lade ältere Nachrichten…' : 'Ältere Nachrichten laden', loadingOlder ? 'Loading older messages…' : 'Load older messages')}</button>}
              <Transcript items={items} pending={pending} busy={busy} operator={operator} agentName={agentName} avatar={avatar}
                session={key ? { key, title: sessionTitle(s?.label, key), id: data?.sessionId } : undefined} />
              <div ref={end} />
            </div>
          </>
        )}
        {current.kind === 'bridge' && (
          <>
            {open && bridge.messages.length === 0 && !bridge.running && (
              <div className="view-note">{t(`Noch nichts in diesem Gespräch. Schreib ${current.name} unten.`, `Nothing in this conversation yet. Write to ${current.name} below.`)}</div>
            )}
            <div className="chat">
              {open && <BridgeTranscript slot={current.id} operator={operator} />}
              <div ref={end} />
            </div>
          </>
        )}
        {current.kind === 'room' && open && <RoomFeed operator={operator} />}
      </div>
      {current.kind !== 'room' && <JumpDown show={scroll.away} unseen={scroll.unseen} onClick={scroll.toBottom} />}
    </aside>
  );
}
