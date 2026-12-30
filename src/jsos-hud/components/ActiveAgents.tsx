import { useApi } from '../data/api';
import type { AgentInfo, SessionsResponse } from '../data/apiTypes';
import { BRIDGE_AGENTS, useBridgeState } from '../data/codexBridge';
import { useWarRoomState } from '../data/warRoom';
import { sessionTitle } from '../ui/format';
import { Panel } from '../ui/primitives';
import { useT } from '../ui/settings';
import { modelName } from '../ui/words';
import { href } from '../ui/router';

interface Row {
  id: string;
  name: string;
  emoji: string;
  role: string;
  /** What it is working on right now, if anything. */
  doing?: string;
  to: string;
}

/**
 * The agents themselves (not their sessions): KIBO and the other OpenClaw agents, Codex and
 * Claude, each with what it is doing right now.
 */
export function ActiveAgents() {
  const agents = useApi<{ agents: AgentInfo[] }>('agents', undefined, 15_000);
  const running = useApi<SessionsResponse>('sessions', { running: '1' }, 8_000);
  const room = useWarRoomState();
  const codexChat = useBridgeState('ADMIN');
  const codexRoom = useBridgeState('ADMIN@room');
  const claudeChat = useBridgeState('CLAUDE');
  const claudeRoom = useBridgeState('CLAUDE@room');
  const t = useT();
  const hudChat = t('Chat im HUD', 'HUD chat');

  const busyIn = (agentId: string) => {
    const r = running.data?.rows.find((x) => x.agentId === agentId);
    return r && sessionTitle(r.label, r.key);
  };
  const inRoom = (id: string) => !!(room.working[id] ?? room.room.activity[id]);
  const bridgeBusy: Record<string, string | undefined> = {
    ADMIN: codexRoom.running || inRoom('ADMIN') ? 'War Room' : codexChat.running ? hudChat : undefined,
    CLAUDE: claudeRoom.running || inRoom('CLAUDE') ? 'War Room' : claudeChat.running ? hudChat : undefined,
  };

  const rows: Row[] = [
    ...[...(agents.data?.agents ?? [])]
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
      .map((a) => ({
        id: a.id,
        name: a.name,
        emoji: a.emoji ?? '🤖',
        role: [a.isDefault ? t('Leitung', 'Lead') : '', a.model ? modelName(a.model) : ''].filter(Boolean).join(' · ') || 'OpenClaw',
        doing: busyIn(a.id) ?? (inRoom(a.id) ? 'War Room' : undefined),
        to: href('sessions', undefined, { agent: a.id }),
      })),
    ...BRIDGE_AGENTS.map((b) => ({
      id: b.slot,
      name: b.name,
      emoji: b.emoji,
      role: `${b.engine} · ${t('Server', 'server')}`,
      doing: bridgeBusy[b.slot],
      to: href('bridge', b.slot),
    })),
  ];

  return (
    <Panel title={t('Aktive Agenten', 'Active Agents')} className="agents" href={href('agents')}>
      <div className="agent-list">
        {agents.error && !agents.data && <div className="agent-note">{agents.error}</div>}
        {rows.map((r) => (
          <a key={r.id} className={`agent-row ${r.doing ? 'is-working' : ''}`} href={r.to}>
            <span className="agent-avatar">{r.emoji}</span>
            <span className="agent-meta">
              <strong>{r.name}</strong>
              <span>{r.doing ? `${t('arbeitet', 'working')} · ${r.doing}` : r.role}</span>
            </span>
            <em className="agent-state">{r.doing ? t('aktiv', 'active') : t('bereit', 'ready')}</em>
          </a>
        ))}
      </div>
    </Panel>
  );
}
