import { Search } from 'lucide-react';
import { useContext, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { IS_DEMO, useApi } from '../data/api';
import type { AgentInfo, CronJob, SessionsResponse } from '../data/apiTypes';
import type { DashboardState } from '../data/types';
import { ago, sessionTitle, txt } from '../ui/format';
import { SheetSlot, useSheet } from '../ui/Popover';
import { href } from '../ui/router';
import { modelName } from '../ui/words';
import { useT } from '../ui/settings';

// Search over agents, sessions, automations and the feed; in the bottom bar, the results fold up
// above the input like its menus (and the panels make room).

type HitKind = 'agent' | 'session' | 'automation' | 'feed';

interface Hit {
  kind: HitKind;
  label: string;
  sub: string;
  to: string;
}

export function SearchBox({ state }: { state: DashboardState }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLLabelElement>(null);
  const t = useT();
  const results = useRef<HTMLDivElement>(null);
  const slot = useContext(SheetSlot);
  const showing = open && !!q.trim();
  const active = showing && !IS_DEMO;
  const interval = active ? 30_000 : 0;
  const sessions = useApi<SessionsResponse>(active ? 'sessions' : '', { background: '1' }, interval);
  const agents = useApi<{ agents: AgentInfo[] }>(active ? 'agents' : '', undefined, interval);
  const automations = useApi<{ jobs: CronJob[] }>(active ? 'cron' : '', undefined, interval);
  const sources = [
    { name: t('Sitzungen', 'Sessions'), ...sessions },
    { name: t('Agenten', 'Agents'), ...agents },
    { name: t('Automationen', 'Automations'), ...automations },
  ];
  const failures = sources.filter(source => source.error);
  const loading = active && sources.some(source => source.loading || (!source.data && !source.error));
  useSheet(showing, () => setOpen(false), (node) => !!box.current?.contains(node) || !!results.current?.contains(node));
  const kindLabel: Record<HitKind, string> = { agent: 'Agent', session: t('Sitzung', 'Session'), automation: 'Automation', feed: 'Feed' };
  const enabled = t('aktiv', 'on');
  const disabled = t('aus', 'off');

  const hits = useMemo(() => {
    const n = q.trim().toLowerCase();
    if (!n) return [];
    const pool: Hit[] = [
      ...(agents.data?.agents ?? []).map((x) => ({ kind: 'agent' as const, label: x.name, sub: x.model ? modelName(x.model) : x.id, to: href('sessions', undefined, { agent: x.id }) })),
      ...(sessions.data?.rows ?? []).map((x) => ({ kind: 'session' as const, label: sessionTitle(x.label, x.key), sub: `${x.agentName} · ${ago(x.activityAt)}`, to: href('session', x.key) })),
      ...(automations.data?.jobs ?? []).map((x) => ({ kind: 'automation' as const, label: x.name, sub: x.enabled ? enabled : disabled, to: href('cron', x.id) })),
    ];
    const feed = state.feed.map((f) => ({ kind: 'feed' as const, label: txt(f.title), sub: txt(f.sub), to: href('feed') }));
    return [...pool, ...feed].filter((h) => `${h.label} ${h.sub}`.toLowerCase().includes(n)).slice(0, 8);
  }, [q, sessions.data, agents.data, automations.data, state.feed, enabled, disabled]);

  const list = showing && (
    <div ref={results} className={`popover is-up search-results ${slot ? 'is-sheet' : ''}`}>
      {loading && <div className="pop-empty" role="status">{t('Suche wird aktualisiert…', 'Updating search…')}</div>}
      {failures.map(source => <div className="pop-empty" key={source.name} role="status">{source.name}: {source.error}</div>)}
      {!loading && !failures.length && !hits.length && <div className="pop-empty">{t('Keine Treffer', 'No results')}</div>}
      {hits.map((h, i) => (
        <a key={i} className="pop-item" href={h.to} onClick={() => setOpen(false)}>
          <em>{kindLabel[h.kind]}</em>
          <div>
            <strong>{h.label}</strong>
            <span>{h.sub}</span>
          </div>
        </a>
      ))}
    </div>
  );

  return (
    <label className="search" ref={box}>
      <Search size={15} strokeWidth={1.8} />
      <input
        placeholder={t('Suchen…', 'Search…')}
        title={t('Suchen: Sitzungen, Agenten, Automationen, Feed', 'Search: sessions, agents, automations, feed')}
        value={q}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && hits[0]) {
            window.location.hash = hits[0].to;
            setOpen(false);
          }
          if (e.key === 'Escape') setOpen(false);
        }}
      />
      {list && (slot ? createPortal(list, slot) : list)}
    </label>
  );
}
