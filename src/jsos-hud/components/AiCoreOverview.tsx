import type { CoreItem } from '../data/types';
import { txt } from '../ui/format';
import { ICONS } from '../ui/icons';
import { IconBox, Panel } from '../ui/primitives';
import { href } from '../ui/router';
import { useT } from '../ui/settings';
import { toggleTalk } from '../voice/voice';

const SHOWN = new Set(['gateway', 'memory', 'agents']);
const TARGET: Record<string, string> = { gateway: 'core', memory: 'memory', agents: 'agents', llms: 'providers', system: 'core' };

export function AiCoreOverview({ items }: { items: CoreItem[] }) {
  const t = useT();
  return (
    <Panel title={t('KI-Kern', 'AI Core Overview')} className="overview" href={href('core')}>
      <ul className="overview-list">
        {/* Voice, LLMs and System have their own places on the page. */}
        {items.filter((it) => SHOWN.has(it.id)).map((it) => {
          const Icon = ICONS[it.icon];
          return (
            <li key={it.id}>
              <a
                className={`overview-row tone-${it.tone}`}
                href={TARGET[it.id] ? href(TARGET[it.id]) : undefined}
                onClick={TARGET[it.id] ? undefined : toggleTalk}
              >
              <IconBox tone={it.tone} size={30}>
                <Icon size={15} strokeWidth={1.8} />
              </IconBox>
              <div>
                <strong>{it.label}</strong>
                <span>{txt(it.status)}</span>
              </div>
              </a>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
