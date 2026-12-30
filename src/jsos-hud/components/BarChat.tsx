import { Mic, MicOff, PanelBottomClose, PanelBottomOpen, PanelRightClose, PanelRightOpen, Square } from 'lucide-react';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useApi } from '../data/api';
import { PORTABLE_HUD } from '../data/hudIdentity';
import { slotCommands, stopBridge, useBridgeState } from '../data/codexBridge';
import { abortChat, hudSession, sendChat, usePending } from '../data/hud';
import { members, mentionItems, nameOf, sendToRoom, stopAll, useWarRoomState } from '../data/warRoom';
import { BridgeChoiceChips, BridgeRightsChip, sendBridgeMessage } from '../ui/BridgeChat';
import { liftChat, setChatDock, toggleChatDock, useChatDock } from '../ui/chatDock';
import { PopoverLift, SheetSlot } from '../ui/Popover';
import { useRoute } from '../ui/router';
import { hasWork, WorkStrip, type SessionWork } from './WorkStrip';
import { Composer, type CommandItem } from '../ui/Composer';
import { bridgeDraftKey, recipientDraftKey } from '../data/composerDraft';
import { ChatDock } from './ChatDock';
import { RoomModeChip, useChatTargets } from './ChatTargets';
import { useSessionControls } from '../ui/SessionControls';
import { useSettings, useT } from '../ui/settings';
import { bindDisplayedTalkChat, stopTalkForTarget, toggleMute, toggleTalk, useVoice, voiceFrame } from '../voice/voice';

const TALK_LINE = {
  connecting: ['Verbinde…', 'Connecting…'],
  listening: ['Ich höre zu…', 'Listening…'],
  thinking: ['Denke nach…', 'Thinking…'],
  speaking: ['KIBO spricht…', 'KIBO is speaking…'],
  error: ['Gespräch gestört', 'Connection problem'],
} as const;

const BARS = 8;

/** Loudness as a row of little bars, read every frame (no re-render), like OpenClaw's voice input. */
function VoiceMeter() {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const bars = [...(box.current?.children ?? [])] as HTMLElement[];
    let raf = 0;
    let smooth = 0;
    const loop = () => {
      const { level } = voiceFrame();
      smooth += (Math.min(1, level * 2.4) - smooth) * 0.35;
      const lit = smooth * BARS;
      bars.forEach((bar, i) => {
        const on = i < lit;
        bar.classList.toggle('on', on);
        bar.style.height = `${on ? 7 + Math.min(1, lit - i) * (11 - i) : 4}px`;
      });
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <span className="voice-meter" ref={box} aria-hidden>
      {Array.from({ length: BARS }, (_, i) => (
        <i key={i} />
      ))}
    </span>
  );
}

/** The microphone in the input: starts the talk with KIBO; while talking, the level, mute and stop. */
function VoiceButton() {
  const t = useT();
  const v = useVoice();
  const talking = v.mode !== 'idle' && v.mode !== 'error';
  if (!talking)
    return (
      <button type="button" className="composer-chip composer-mic" onClick={toggleTalk} title={t('Mit KIBO sprechen', 'Talk to KIBO')} aria-label={t('Mit KIBO sprechen', 'Talk to KIBO')}>
        <Mic size={16} />
      </button>
    );
  return (
    <span className={`voice-pill ${v.mode === 'connecting' || v.mode === 'thinking' ? 'is-waiting' : ''} ${v.muted ? 'is-muted' : ''}`}>
      <button
        type="button"
        className="voice-mute"
        onClick={toggleMute}
        aria-pressed={v.muted}
        title={v.muted ? t('Stummschaltung aufheben', 'Unmute') : t('Stumm: KIBO hört dich nicht, das Gespräch läuft weiter', 'Mute: KIBO can’t hear you, the conversation goes on')}
        aria-label={v.muted ? t('Stummschaltung aufheben', 'Unmute') : t('Stumm schalten', 'Mute')}
      >
        {v.muted ? <MicOff size={14} /> : <Mic size={14} />}
      </button>
      <VoiceMeter />
      <button type="button" className="voice-stop" onClick={toggleTalk} title={t('Gespräch beenden', 'End conversation')} aria-label={t('Gespräch beenden', 'End conversation')}>
        <Square size={10} fill="currentColor" />
      </button>
    </span>
  );
}

/**
 * The input in the bottom bar, like OpenClaw's own: writes to whoever is chosen at the top of the chat
 * (an OpenClaw agent with its rights, model and effort; Codex or Claude; or the War Room with its
 * mode), talks to KIBO with the microphone, and opens the big chat.
 */
export function BarChat({ name, alert, slotRef, hideChat = false }: { name: string; alert: boolean; slotRef: (el: HTMLDivElement | null) => void; hideChat?: boolean }) {
  const t = useT();
  const v = useVoice();
  const settings = useSettings();
  const dockOpen = useChatDock();
  const sheetSlot = useContext(SheetSlot);
  // The big chat folds up out of this input (or opens on the right, see the settings).
  const below = settings.chatPlace === 'bottom';
  const chosen = useChatTargets();
  // On the War Room page this input writes to the room (the page has no input of its own).
  const route = useRoute();
  const onRoomPage = route.view === 'warroom';
  const current = onRoomPage ? (chosen.targets.find((x) => x.kind === 'room') ?? chosen.current) : chosen.current;
  const write = chosen.write;
  const kind = current.kind;
  const key = kind === 'agent' ? current.key : undefined;
  const displayedKey = useRef(key);
  useLayoutEffect(() => { displayedKey.current = key; }, [key]);
  useLayoutEffect(() => {
    if (!PORTABLE_HUD || hideChat || kind !== 'agent') return;
    return bindDisplayedTalkChat({
      agentId: current.id,
      canWrite: write,
      currentKey: () => displayedKey.current,
      prepareKey: (signal) => hudSession('chat', current.id, signal),
    });
  }, [current.id, hideChat, kind, write]);
  useEffect(() => () => stopTalkForTarget(key), [key]);
  const controls = useSessionControls(key);
  const commands = useApi<{ commands: CommandItem[] }>('commands', { agent: key?.split(':')[1] });
  const skills = useMemo(() => commands.data?.commands.filter((c) => c.source === 'skill'), [commands.data]);
  // What the agent is working on (progress card, goal, subagents), shown on top of the input.
  const pending = usePending(key ?? '');
  const [fast, setFast] = useState(false);
  const work = useApi<SessionWork>(key ? 'session/work' : '', key ? { key } : undefined, fast ? 2_000 : 5_000, fast);
  const bridge = useBridgeState(kind === 'bridge' ? current.id : 'ADMIN');
  const room = useWarRoomState();
  const roomBusy = room.busy || room.participants.some((p) => room.working[p.id] ?? room.room.activity[p.id]?.state);
  // Someone answers: the send button becomes stop (checked more often meanwhile).
  const busy = kind === 'agent' ? !!work.data?.running || pending.length > 0 : kind === 'bridge' ? bridge.running : roomBusy;
  const draftKey = kind === 'room' ? 'war-room' : kind === 'bridge'
    ? bridgeDraftKey(current.id, bridge.contextId, bridge.threadId) : recipientDraftKey(current.id, key);
  useEffect(() => setFast(kind === 'agent' && busy), [kind, busy]);
  const talking = v.mode !== 'idle' && v.mode !== 'error';
  const line = TALK_LINE[v.mode as keyof typeof TALK_LINE];

  const lead = room.participants.find((p) => p.lead);
  const to =
    kind === 'room'
      ? room.room.settings.mode === 'mention'
        ? t(`Nachricht an den War Room (ohne @ an ${lead?.name ?? 'die Leitung'})`, `Message the War Room (without @ to ${lead?.name ?? 'the lead'})`)
        : t(`Nachricht an alle im Raum (${members().map(nameOf).join(', ')})`, `Message everyone in the room (${members().map(nameOf).join(', ')})`)
      : t(`Nachricht an ${current.name}`, `Message ${current.name}`);
  const placeholder = talking
    ? v.endingSoon
      ? t('Gespräch endet gleich… sag einfach etwas, dann geht es weiter', 'Ending soon… just say something to go on')
      : v.muted
        ? t('Stumm – KIBO hört dich nicht', 'Muted – KIBO can’t hear you')
        : t(line[0], line[1])
    : alert
      ? t(`Alarm aktiv – ${to}`, `Alert active – ${to}`)
      : kind === 'agent' && current.id === 'main' && !settings.micOff && v.wake === 'listening'
        ? t(`${to} – oder sag „Hey KIBO“`, `${to} – or say “Hey KIBO”`)
        : to;

  const dockButton = write && !onRoomPage && (
    <button
      type="button"
      className={`composer-chip ${dockOpen ? 'is-open' : ''}`}
      onClick={toggleChatDock}
      title={dockOpen ? t('Chat schließen', 'Close chat') : t('Chat öffnen', 'Open chat')}
      aria-label={dockOpen ? t('Chat schließen', 'Close chat') : t('Chat öffnen', 'Open chat')}
    >
      {below ? (dockOpen ? <PanelBottomClose size={15} /> : <PanelBottomOpen size={15} />) : dockOpen ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />}
    </button>
  );

  // On the page of this very chat the strip already sits above its own input.
  const showWork = !hideChat && write && kind === 'agent' && hasWork(work.data) && !(route.view === 'session' && route.param === key);

  const left = !write ? null : kind === 'agent' ? controls.left : kind === 'bridge' ? <BridgeRightsChip /> : <RoomModeChip />;
  const right = (
    <>
      {write && kind === 'agent' && controls.right}
      {write && kind === 'bridge' && <BridgeChoiceChips slot={current.id} s={bridge} />}
      {dockButton}
      <VoiceButton />
    </>
  );

  const send = async (text: string, files: Parameters<typeof sendChat>[2], goal: boolean) => {
    if (!write) throw new Error(t('Schreiben ist hier nicht möglich.', 'Writing is not possible here.'));
    if (!onRoomPage) setChatDock(true);
    if (kind === 'room') return sendToRoom(text);
    if (kind === 'bridge') {
      if (bridge.running) throw new Error(t(`${current.name} arbeitet noch.`, `${current.name} is still working.`));
      return sendBridgeMessage(current.id, text);
    }
    const sessionKey = await hudSession('chat', current.id);
    await sendChat(sessionKey, text, files, goal);
    if (goal) window.setTimeout(work.reload, 1500);
  };
  const stop = kind === 'agent' ? (key ? () => abortChat(key) : undefined) : kind === 'bridge' ? async () => stopBridge(current.id) : async () => stopAll();

  return (
    <div data-chat-hidden={hideChat || undefined} className={`bar-chat ${talking ? 'is-talking' : ''} ${talking && v.endingSoon ? 'is-ending' : ''} ${v.wake === 'listening' && !talking ? 'is-wake' : ''}`}>
      <div className="bar-stack">
        {below && write && !hideChat && !onRoomPage && <ChatDock variant="bottom" operator={name} />}
        {showWork && key && <WorkStrip sessionKey={key} work={work.data!} reload={work.reload} />}
        <div className="bar-sheet-slot" ref={slotRef} />
        {/* Hidden composer menus stay inside it; footer menus retain their visible portal. */}
        <SheetSlot.Provider value={hideChat ? null : sheetSlot}>
        <PopoverLift.Provider value={liftChat}>
          <Composer
            key={draftKey}
            draftKey={draftKey}
            autoFocus={onRoomPage}
            attach={write && kind === 'agent'}
            goals={write && kind === 'agent'}
            skills={kind === 'agent' ? skills : undefined}
            commands={kind === 'bridge' ? slotCommands(bridge) : undefined}
            mentions={kind === 'room' ? mentionItems() : undefined}
            left={left}
            right={right}
            placeholder={placeholder}
            busy={write && busy}
            onStop={stop}
            onSend={send}
          />
        </PopoverLift.Provider>
        </SheetSlot.Provider>
        {PORTABLE_HUD && !hideChat && v.error && <p className="voice-feedback" role="status">{v.error}</p>}
      </div>
    </div>
  );
}
