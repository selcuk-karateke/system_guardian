import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import type { AutomationInfo, TimelineItem } from '../data/types';
import { clock, inTime, ago, txt } from '../ui/format';
import { Panel } from '../ui/primitives';
import { href } from '../ui/router';
import { useT } from '../ui/settings';

type Mode = 'now' | 'next' | 'recent';
const MODES: { id: Mode; de: string; en: string }[] = [
  { id: 'now', de: 'Heute', en: 'Today' },
  { id: 'next', de: 'Als Nächstes', en: 'Up next' },
  { id: 'recent', de: 'Zuletzt', en: 'Recent' },
];

function fromAutomations(list: AutomationInfo[], mode: Mode, failedLabel: string): TimelineItem[] {
  const now = Date.now();
  if (mode === 'next') {
    return list
      .filter((a) => a.enabled && a.nextRunAt && a.nextRunAt > now)
      .sort((a, b) => (a.nextRunAt ?? 0) - (b.nextRunAt ?? 0))
      .slice(0, 4)
      .map((a): TimelineItem => ({ id: a.id, time: clock(a.nextRunAt), title: a.name, status: 'upcoming', eta: inTime(a.nextRunAt), progress: 0.04, tone: 'amber' }));
  }
  return list
    .filter((a) => a.lastRunAt)
    .sort((a, b) => (b.lastRunAt ?? 0) - (a.lastRunAt ?? 0))
    .slice(0, 4)
    .map((a): TimelineItem => {
      const failed = /error|fail/i.test(a.lastStatus ?? '');
      return { id: a.id, time: clock(a.lastRunAt), title: a.name, status: 'done', eta: failed ? failedLabel : ago(a.lastRunAt), progress: 1, tone: failed ? 'red' : 'green' };
    });
}

export function MissionTimeline({ items, automations }: { items: TimelineItem[]; automations?: AutomationInfo[] }) {
  const t = useT();
  const [mode, setMode] = useState<Mode>('now');
  const [open, setOpen] = useState(false);
  const shown = mode === 'now' || !automations?.length ? items : fromAutomations(automations, mode, t('Fehler', 'Failed'));
  const label = (m?: (typeof MODES)[number]) => (m ? t(m.de, m.en) : '');
  return (
    <Panel
      title={t('Zeitplan', 'Mission Timeline')}
      className="timeline"
      href={href('cron')}
      right={
        <div className="inline-menu">
          <button className="head-link" onClick={() => setOpen((o) => !o)}>
            {label(MODES.find((m) => m.id === mode))} <ChevronDown size={13} />
          </button>
          {open && (
            <div className="popover align-right mini">
              {MODES.map((m) => (
                <button
                  key={m.id}
                  className={`pop-item as-button ${m.id === mode ? 'is-on' : ''}`}
                  onClick={() => {
                    setMode(m.id);
                    setOpen(false);
                  }}
                >
                  {label(m)}
                </button>
              ))}
            </div>
          )}
        </div>
      }
    >
      <ol className="tl-list">
        {shown.map((t) => (
          <li key={t.id}>
            <a className={`tl-row tone-${t.tone} is-${t.status}`} href={href('cron', t.id)}>
              <span className="tl-time">{t.time}</span>
              <span className="tl-dot" />
              <div className="tl-main">
                <strong>{t.title}</strong>
                <span className="tl-bar">
                  <i style={{ transform: `scaleX(${t.progress})` }} />
                </span>
              </div>
              <span className="tl-eta">{txt(t.eta)}</span>
            </a>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
