import {
  Bot,
  CalendarDays,
  Cpu,
  Database,
  DollarSign,
  Focus,
  LayoutDashboard,
  MessagesSquare,
  Network,
  Sparkles,
  Swords,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useBridgeState } from '../data/codexBridge';
import { useWarRoomState } from '../data/warRoom';
import type { DashboardState } from '../data/types';
import { href } from '../ui/router';
import { useSettings, useT } from '../ui/settings';
import { setOnlyJarvis } from '../ui/holoChatLayout';
import { toast } from '../ui/toast';

interface NavItem {
  label: string;
  icon: LucideIcon;
  view: string;
  badge?: number;
}

/** Open questions of Codex and Claude plus busy agents in the War Room; a toast when a question comes in elsewhere. */
function useWarRoomBadge(view: string): number | undefined {
  const room = useWarRoomState();
  const t = useT();
  const asks = useBridgeState('ADMIN@room').approvals.length + useBridgeState('CLAUDE@room').approvals.length;
  const before = useRef(asks);
  useEffect(() => {
    if (asks > before.current && view !== 'warroom') toast(t('Im War Room wartet eine Freigabe auf dich.', 'An approval is waiting for you in the War Room.'));
    before.current = asks;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asks, view]);
  const busy = new Set([...Object.keys(room.working), ...Object.keys(room.room.activity)]).size;
  return asks || busy || undefined;
}

export function Sidebar({ state, view }: { state: DashboardState; view: string }) {
  const settings = useSettings();
  const t = useT();
  const roomBadge = useWarRoomBadge(view);

  const nav: NavItem[] = [
    { label: t('Kommandozentrale', 'Command Center'), icon: LayoutDashboard, view: 'home' },
    { label: t('Lagebericht', 'Executive Briefing'), icon: Sparkles, view: 'briefing' },
    { label: 'War Room', icon: Swords, view: 'warroom', badge: roomBadge },
    { label: t('KI-Kern', 'AI Core'), icon: Cpu, view: 'core' },
    { label: t('Agenten', 'Agents'), icon: Bot, view: 'agents' },
    { label: t('Automationen', 'Cron Jobs'), icon: CalendarDays, view: 'cron' },
    { label: t('Gedächtnis', 'Memory'), icon: Database, view: 'memory' },
    { label: t('Sitzungen', 'Sessions'), icon: MessagesSquare, view: 'sessions', badge: state.sessionsOpen },
    { label: t('Geräte', 'Nodes'), icon: Network, view: 'nodes' },
    { label: t('Werkzeuge & Skills', 'Tools & Skills'), icon: Wrench, view: 'skills' },
    { label: t('Kosten', 'Costs'), icon: DollarSign, view: 'cost' },
  ];
  const activeView = view === 'session' ? 'sessions' : view === 'agentfiles' || view === 'bridge' ? 'agents' : view;

  return (
    <aside className="sidebar panel">
      <span className="corner tl" />
      <span className="corner tr" />
      <span className="corner bl" />
      <span className="corner br" />
      {/* Only the name: the ring is KIBO himself in the middle of the page. */}
      <a className="brand" href={href('home')}>
        <div>
          <div className="brand-name">K.I.B.O.</div>
          <div className="brand-sub">Betrieb · Observability</div>
        </div>
      </a>

      <nav className="nav">
        {nav.map((item) => (
          <a key={item.view} className={`nav-item ${activeView === item.view ? 'active' : ''}`} href={href(item.view)}>
            <item.icon size={17} strokeWidth={1.6} />
            <span>{item.label}</span>
            {item.badge !== undefined && <em>{item.badge}</em>}
          </a>
        ))}
      </nav>

      {/* "Only KIBO": the panels glide out of view, the ring and the input stay (Esc brings them back). */}
      <button
        className={`focus-btn ${settings.focus ? 'is-on' : ''}`}
        onClick={() => setOnlyJarvis(!settings.focus)}
        title={settings.focus ? t('Alle Panels wieder zeigen (Esc)', 'Show all panels again (Esc)') : t('Nur der Ring und das Eingabefeld bleiben', 'Only the ring and the input stay')}
      >
        <Focus size={15} strokeWidth={1.8} />
        {settings.focus ? t('Alles zeigen', 'Show all') : t('Nur KIBO', 'Only KIBO')}
      </button>
    </aside>
  );
}
