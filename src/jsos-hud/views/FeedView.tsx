import { Radio } from 'lucide-react';
import { PORTABLE_HUD } from '../data/hudIdentity';
import { useEffect, useRef } from 'react';
import { useApi } from '../data/api';
import type { FeedResponse } from '../data/apiTypes';
import { ICONS } from '../ui/icons';
import { ago, txt } from '../ui/format';
import { IconBox } from '../ui/primitives';
import { useT } from '../ui/settings';
import { tagWord } from '../ui/words';
import { Loading, ViewShell } from './ViewShell';

export function FeedView({ onlyAlerts = false, selectedId, selectedAt }: { onlyAlerts?: boolean; selectedId?: string; selectedAt?: string | null }) {
  const { data, error, loading, reload, updatedAt } = useApi<FeedResponse>('feed', undefined, 5_000);
  const items = (data?.items ?? []).filter((f) => !onlyAlerts || f.tag === 'WARN' || f.tag === 'ERROR');
  const t = useT();
  const selected = items.find(f => f.id === selectedId && String(f.at) === selectedAt);
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => { if (selected) row.current?.scrollIntoView({ block: 'nearest' }); }, [selected?.id, selected?.at]);
  return (
    <ViewShell
      icon={Radio}
      title={onlyAlerts ? t('Warnungen', 'Warnings') : t('Live-Feed', 'Live Intelligence Feed')}
      subtitle={PORTABLE_HUD ? t('Live-Ereignisse, Werkzeuge und Automationen', 'Live events, tools and automation')
        : t(`${items.length} Einträge seit dem letzten Neustart des HUD`, `${items.length} entries since the HUD last restarted`)}
      onReload={reload} reloading={loading} updatedAt={updatedAt}
    >
      <Loading
        error={error}
        loading={loading && !data}
        empty={items.length === 0}
        emptyText={onlyAlerts ? t('Alles ruhig. Keine Warnungen.', 'All quiet. No warnings.') : t('Noch ist nichts passiert.', 'Nothing has happened yet.')}
      />
      <div className="table">
        {selectedId && data && !selected && <p>{t('Der gewählte Eintrag ist nicht mehr im Feed.', 'The selected event is no longer in the feed.')}</p>}
        {items.map((f) => {
          const Icon = ICONS[f.icon];
          return (
            <div key={f.id} ref={f === selected ? row : undefined} className={`trow is-static tone-${f.tone}${f === selected ? ' visit-selected' : ''}`}>
              <IconBox tone={f.tone} size={28}>
                <Icon size={14} strokeWidth={1.8} />
              </IconBox>
              <div className="row-main">
                <strong>{txt(f.title)}</strong>
                <span>{txt(f.sub)}</span>
              </div>
              <div className="row-meta">
                <em className="feed-tag">{tagWord(f.tag)}</em>
                <span className="row-time">{ago(f.at)}</span>
              </div>
            </div>
          );
        })}
      </div>
    </ViewShell>
  );
}
