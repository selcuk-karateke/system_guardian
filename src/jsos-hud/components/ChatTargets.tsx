import { Check, ChevronDown, Minus, Plus, Swords, Users } from 'lucide-react';
import { apiPost, IS_DEMO, useApi } from '../data/api';
import { useState } from 'react';
import { toast } from '../ui/toast';
import { isEmbeddedHud } from '../data/hudTransport';
import { PORTABLE_HUD } from '../data/hudIdentity';
import { navigate } from '../ui/router';
import type { AgentInfo } from '../data/apiTypes';
import { BRIDGE_AGENTS } from '../data/codexBridge';
import { MODE_LABEL, setRoomSettings, useWarRoomState, type RoomMode } from '../data/warRoom';
import { Popover } from '../ui/Popover';
import { setSetting, useSettings, useT } from '../ui/settings';

// Who the chat above the input (and the input itself) talks to: an OpenClaw agent in its own HUD
// chat, Codex or Claude through the Codex bridge, or the War Room. The choice is kept per device.

export type TargetKind = 'agent' | 'bridge' | 'room';

export interface ChatTarget {
  /** OpenClaw agent id, bridge slot ("ADMIN", "CLAUDE") or "room". */
  id: string;
  kind: TargetKind;
  name: string;
  emoji: string;
  /** The HUD chat session of an OpenClaw agent (it is created with the first message). */
  key?: string;
}

const ROOM: ChatTarget = { id: 'room', kind: 'room', name: 'War Room', emoji: '⚔️' };

export function useChatTargets(): { targets: ChatTarget[]; current: ChatTarget; write: boolean } {
  const settings = useSettings();
  const hud = useApi<{ chat?: string; access?: string; write: boolean; agentChatKeys?: Record<string, string> }>(
    'hud', undefined, isEmbeddedHud ? 2_000 : 0,
  );
  const agents = useApi<{ agents: AgentInfo[] }>('agents', undefined, 60_000);
  const mainKey = IS_DEMO ? undefined : hud.data?.chat;
  const list: ChatTarget[] = (agents.data?.agents ?? [{ id: 'main', name: 'KIBO', emoji: '⚡' } as AgentInfo]).map((a) => ({
    id: a.id,
    kind: 'agent',
    name: a.name,
    emoji: a.emoji ?? a.name[0],
    key: isEmbeddedHud ? hud.data?.agentChatKeys?.[a.id]
      : a.id === 'main' ? mainKey : mainKey ? `agent:${a.id}:hud` : undefined,
  }));
  const bridge: ChatTarget[] = BRIDGE_AGENTS.map((b) => ({ id: b.slot, kind: 'bridge', name: b.name, emoji: b.emoji }));
  const targets = PORTABLE_HUD ? list : [...list, ...bridge, ROOM];
  const current = targets.find((x) => x.id === settings.chatTarget) ?? list[0] ?? {
    id: '', name: 'OpenClaw', kind: 'agent' as const, emoji: '·', key: undefined,
  };
  return { targets, current, write: !!hud.data?.write && !IS_DEMO && !!current.id };
}

export const setChatTarget = (id: string) => setSetting('chatTarget', id);

/** At the top of the chat: agents or War Room, and which agent. */
export function TargetSwitch({ targets, current }: { targets: ChatTarget[]; current: ChatTarget }) {
  const t = useT();
  const engines = useApi<string[]>(PORTABLE_HUD ? 'coding/targets' : '');
  const [opening,setOpening] = useState(false);
  const openChat = async (catalog:string) => {
    setOpening(true);
    try {
      const {key} = await apiPost<{key:string}>('coding/start',{catalog,confirmed:true});
      navigate('session',key);
    } catch { toast(t('CLI-Sitzung nicht verfügbar.', 'CLI session unavailable.')); }
    finally { setOpening(false); }
  };
  const room = current.kind === 'room';
  const people = targets.filter((x) => x.kind !== 'room');
  // Back from the War Room to the agent chosen last.
  const lastAgent = () => {
    try {
      return localStorage.getItem('jarvis.lastAgentTarget') ?? 'main';
    } catch {
      return 'main';
    }
  };
  const pick = (id: string) => {
    if (id !== 'room') {
      try {
        localStorage.setItem('jarvis.lastAgentTarget', id);
      } catch {
        /* private mode */
      }
    }
    setChatTarget(id);
  };
  return (
    <div className="target-switch">
      <div className="pop-seg target-seg" role="radiogroup" aria-label={t('Chat mit', 'Chat with')}>
        <button type="button" role="radio" aria-checked={!room} className={!room ? 'is-on' : ''} onClick={() => room && pick(lastAgent())}>
          <Users size={13} /> {t('Agenten', 'Agents')}
        </button>
        <button type="button" role="radio" aria-checked={room} className={room ? 'is-on' : ''} onClick={() => PORTABLE_HUD ? navigate('warroom') : pick('room')}>
          <Swords size={13} /> War Room
        </button>
      </div>
      {!room && (
        <div className="target-agents" role="radiogroup" aria-label={t('Agent', 'Agent')}>
          {engines.data?.map(id=><button type="button" className="target-agent" key={'cli-'+id} disabled={opening}
            title={t('Neue CLI-Sitzung','New CLI session')} onClick={()=>openChat(id)}>
            {id==='codex'?'◈ Codex':'✳ Claude'}</button>)}
          {people.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={p.id === current.id} className={`target-agent ${p.id === current.id ? 'is-on' : ''}`} onClick={() => pick(p.id)} title={p.name}>
              <span>{p.emoji}</span>
              {p.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const ROOM_MODES: { id: RoomMode; de: string; en: string }[] = [
  { id: 'mention', de: 'Nur wer angesprochen wird, antwortet. Ohne @name geht es an die Leitung.', en: 'Only those addressed answer. Without @name it goes to the lead.' },
  { id: 'all', de: 'Alle im Raum antworten auf dieselbe Frage.', en: 'Everyone in the room answers the same question.' },
  { id: 'council', de: 'Alle antworten, lesen die anderen und diskutieren die eingestellten Runden; am Ende fasst die Leitung zusammen.', en: 'Everyone answers, reads the others and discusses for the set rounds; at the end the lead sums up.' },
];

/** In the input while it writes to the War Room: how the room answers, and how many rounds. */
export function RoomModeChip() {
  const t = useT();
  const w = useWarRoomState();
  const settings = w.room.settings;
  const label = t(MODE_LABEL[settings.mode].de, MODE_LABEL[settings.mode].en);
  return (
    <Popover up align="left" buttonClass="composer-chip" label={t('Modus des War Rooms', 'War Room mode')} title={`${t('Modus', 'Mode')}: ${label}`} trigger={<><Swords size={14} /><span>{label}</span><ChevronDown size={12} /></>}>
      {() => (
        <div className="setup-pop">
          <div className="pop-title">{t('So antwortet der Raum', 'How the room answers')}</div>
          {ROOM_MODES.map((m) => (
            <button key={m.id} type="button" className={`pop-item setup-item ${settings.mode === m.id ? 'is-on' : ''}`} onClick={() => setRoomSettings({ mode: m.id })}>
              <span>
                <strong>{t(MODE_LABEL[m.id].de, MODE_LABEL[m.id].en)}</strong>
                <span>{t(m.de, m.en)}</span>
              </span>
              {settings.mode === m.id && <Check size={15} className="setup-check" />}
            </button>
          ))}
          <div className="ctx-row room-rounds">
            <strong>{t('Runden', 'Rounds')}</strong>
            <span className="room-rounds-set">
              <button type="button" className="icon-btn" disabled={settings.maxRounds <= 1} onClick={() => setRoomSettings({ maxRounds: settings.maxRounds - 1 })} aria-label={t('Eine Runde weniger', 'One round fewer')}>
                <Minus size={13} />
              </button>
              <em>{settings.maxRounds}</em>
              <button type="button" className="icon-btn" disabled={settings.maxRounds >= 20} onClick={() => setRoomSettings({ maxRounds: settings.maxRounds + 1 })} aria-label={t('Eine Runde mehr', 'One round more')}>
                <Plus size={13} />
              </button>
            </span>
          </div>
        </div>
      )}
    </Popover>
  );
}
