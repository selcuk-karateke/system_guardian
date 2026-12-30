import { useApi } from '../data/api';
import { PORTABLE_HUD } from '../data/hudIdentity';
import type { BrainGraph, SessionsResponse } from '../data/apiTypes';
import { useMemo } from 'react';
import { nativeGraph } from '../data/nativeGraph';
import type { MemoryStats } from '../data/types';
import { MemoryScene } from '../ui/brain/MemoryScene';
import { Panel } from '../ui/primitives';
import { href, navigate } from '../ui/router';
import { useT } from '../ui/settings';
import { clock } from '../ui/format';

export function MemoryInsights({ memory, alert = false }: { memory: MemoryStats; alert?: boolean }) {
  const graph = useApi<BrainGraph>(PORTABLE_HUD ? '' : 'memory/graph', undefined, 60_000);
  const sessions = useApi<SessionsResponse>(PORTABLE_HUD ? 'sessions' : '', undefined, 60_000);
  const index = useApi<{graph?:BrainGraph}>(PORTABLE_HUD ? 'memory/graph' : '', undefined, 60_000);
  const data = useMemo(() => PORTABLE_HUD ? index.data?.graph ?? nativeGraph(sessions.data, undefined, sessions.updatedAt) : graph.data,
    [sessions.data, sessions.updatedAt, graph.data,index.data?.graph]);
  const status = useApi<{ status: string; provider?: string }>(PORTABLE_HUD ? 'memory/status' : '', undefined, 60_000);
  const t = useT();
  const stats = PORTABLE_HUD ? [
    { label: t('Graph-Knoten','Graph nodes'), value:index.data?.graph?.totals.nodes ?? '…' },
    { label: t('Gedächtnisstatus', 'Memory status'), value: status.data?.status ?? '–' },
    { label: t('Anbieter', 'Provider'), value: status.data?.provider ?? '–' },
    { label: t('Aktive Sitzungen (24 h)', 'Active sessions (24 h)'), value: memory.activeSessions },
  ] : [
    memory.nativeIndex?.chunks != null
      ? { label: t('Indexierte Abschnitte · KIBO', 'Indexed sections · KIBO'), value: memory.nativeIndex.chunks }
      : { label: t('Index laut Control Room', 'Control Room index'), value: memory.memories },
    { label: t('Graph-Knoten', 'Graph nodes'), value: graph.data?.builtAt ? graph.data.totals.nodes : null },
    { label: t('Aktive Sitzungen (24 h)', 'Active sessions (24 h)'), value: memory.activeSessions },
    { label: memory.toolCallsSince
      ? t(`Werkzeugaufrufe seit ${clock(memory.toolCallsSince)}`, `Observed tool calls since ${clock(memory.toolCallsSince)}`)
      : t('Beobachtete Werkzeugaufrufe heute', 'Observed tool calls today'), value: memory.toolCalls },
  ];
  return (
    <Panel title={t('Gedächtnis', 'Memory Insights')} className="memory" href={href('memory')}>
      <div className="memory-body">
        <div className="memory-map">
          <MemoryScene mode="mini" graph={data} alert={alert} onOpen={() => navigate('memory')} />
        </div>
        <dl className="memory-stats">
          {stats.map((s) => (
            <div key={s.label}>
              <dt>{s.label}</dt>
              <dd className={s.value == null ? 'is-unknown' : undefined}>{s.value == null ? t('Anzahl unbekannt', 'Count unknown') : s.value.toLocaleString('de-DE')}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Panel>
  );
}
