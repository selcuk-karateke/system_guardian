import type { LlmProvider } from '../data/types';
import { Panel } from '../ui/primitives';
import { txt } from '../ui/format';
import { href } from '../ui/router';
import { useT } from '../ui/settings';

/** `max`: how many providers fit; the rest are one click away on the LLM page. */
export function LlmStatus({ llms, max = 9 }: { llms: LlmProvider[]; max?: number }) {
  const t = useT();
  const connected = llms.filter((l) => l.status === 'connected').length;
  // Connected is the normal case (the head counts them); only the others get a label.
  const label: Record<LlmProvider['status'], string> = {
    connected: '',
    standby: t('Bereitschaft', 'Standby'),
    offline: t('Nicht verknüpft', 'Not linked'),
  };
  return (
    <Panel
      title={t('KI-Modelle', 'LLM Status')}
      className="llm"
      href={href('providers')}
      right={<span className="head-ok">{t(`${connected} verbunden`, `${connected} connected`)}</span>}
    >
      <div className="llm-grid">
        {llms.slice(0, max).map((l) => (
          <a key={l.id} className={`llm-tile is-${l.status}`} href={href('providers')}>
            <span className="llm-mark">{l.initial}</span>
            <div>
              <strong>{l.name}</strong>
              <span className="llm-detail">{txt(l.detail)}</span>
            </div>
            {label[l.status] && <em>{label[l.status]}</em>}
          </a>
        ))}
      </div>
    </Panel>
  );
}
