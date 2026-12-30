import { Activity, Play, Plus, Swords, type LucideIcon } from 'lucide-react';
import { PORTABLE_HUD } from '../data/hudIdentity';
import { Panel } from '../ui/primitives';
import { navigate } from '../ui/router';
import { useT } from '../ui/settings';
import { toast } from '../ui/toast';
import { openTaskDialog } from './TaskDialog';

/**
 * Actions only; talking to KIBO, the sessions and the briefing already have their own buttons
 * (talk button and briefing below, sessions in the menu).
 */
export function QuickCommands() {
  const t = useT();
  const commands: { id: string; label: string; icon: LucideIcon; run: () => void }[] = [
    { id: 'task', label: t('Neue Aufgabe', 'Start New Task'), icon: Plus, run: openTaskDialog },
    { id: 'room', label: t('War Room öffnen', 'Open War Room'), icon: Swords, run: () => navigate('warroom') },
    {
      id: 'run',
      label: t('Automation starten', 'Run Workflow'),
      icon: Play,
      run: () => {
        navigate('cron');
        if (!PORTABLE_HUD) toast(t('Wähle eine Automation, KIBO startet sie für dich.', 'Pick an automation and KIBO runs it for you.'));
      },
    },
    { id: 'maintenance', label: t('Wartungscheck öffnen', 'Open maintenance check'), icon: Activity, run: () => navigate('core') },
  ];
  return (
    <Panel title={t('Schnellbefehle', 'Quick Commands')} className="commands">
      <div className="cmd-list">
        {commands.map((c) => (
          <button key={c.id} className="cmd" onClick={c.run}>
            <span className="cmd-icon">
              <c.icon size={14} strokeWidth={2} />
            </span>
            {c.label}
          </button>
        ))}
      </div>
    </Panel>
  );
}
