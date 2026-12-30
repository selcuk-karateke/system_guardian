import { Brain, Copy, Crosshair, Maximize2, MessageSquareText, Minimize2, Minus, Plus, RotateCcw, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { apiGet, apiPost, useApi } from '../data/api';
import { PORTABLE_HUD } from '../data/hudIdentity';
import { nativeGraph } from '../data/nativeGraph';
import type { SessionsResponse } from '../data/apiTypes';
import { changeMemorySearch, type MemorySearchSelection } from '../data/memorySearchSelection';
import type { AgentInfo, BrainGraph, BrainNode, GbrainResponse, GraphStatus, MemoryResponse, MemoryStatus } from '../data/apiTypes';
import { MemoryScene, type MemorySceneHandle } from '../ui/brain/MemoryScene';
import { copyText } from '../ui/clipboard';
import { ago, clock, dateTime } from '../ui/format';
import { navigate } from '../ui/router';
import { useT } from '../ui/settings';
import { toast } from '../ui/toast';
import { Chip, ViewShell } from './ViewShell';
import { Hint } from '../ui/Hint';

function MemoryCard({ node, topic, neighbours, onPick, onClose }: {
  node: BrainNode;
  topic?: string;
  neighbours: { index: number; node: BrainNode }[];
  onPick: (index: number) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState<string>();
  const [error, setError] = useState<string>();
  const t = useT();
  useEffect(() => {
    let stop = false;
    setText(undefined);
    setError(undefined);
    if (PORTABLE_HUD) {
      setText(node.snippet || node.title);
      return;
    }
    apiGet<{ snippet: string }>('memory/node', { id: node.id })
      .then((r) => !stop && setText(r.snippet))
      .catch((e: Error) => !stop && setError(e.message));
    return () => {
      stop = true;
    };
  }, [node.id, node.snippet, node.title]);
  return (
    <section className="brain-card">
      <header>
        <span className={`brain-dot ${node.src === 'm' ? 'is-memory' : 'is-talk'}`} />
        <strong>{node.title}</strong>
        <button className="icon-btn" onClick={onClose} aria-label={t('Schließen', 'Close')}>
          <X size={14} />
        </button>
      </header>
      <div className="brain-card-meta">
        {topic && <Chip tone="blue">{topic}</Chip>}
        <span>{node.at ? dateTime(node.at) : '—'}</span>
        <span className="brain-path">
          {node.path}{node.lines[0] > 0 && <> · {t('Zeile', 'lines')} {node.lines[0]}-{node.lines[1]}</>}
        </span>
      </div>
      <div className="brain-card-text">{error ? <span className="is-error">{error}</span> : (text ?? t('Lade…', 'Loading…'))}</div>
      <div className="brain-card-actions">
        {node.sessionKey && (
          <button className="btn small" onClick={() => navigate('session', node.sessionKey)}>
            <MessageSquareText size={13} /> {t('Gespräch öffnen', 'Open conversation')}
          </button>
        )}
        <button className="btn small" disabled={!text} onClick={() => text && copyText(text, t('Erinnerung', 'Memory'))}>
          <Copy size={13} /> {t('Kopieren', 'Copy')}
        </button>
      </div>
      {neighbours.length > 0 && (
        <>
          <h4>{t('Verbunden mit', 'Linked to')}</h4>
          <ul className="brain-links">
            {neighbours.map((n) => (
              <li key={n.index}>
                <button onClick={() => onPick(n.index)}>
                  <span className={`brain-dot ${n.node.src === 'm' ? 'is-memory' : 'is-talk'}`} />
                  {n.node.title}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** KIBO' memory as an explorable 3D brain, with search, topics and the text of every memory. */
export function MemoryView({ alert = false }: { alert?: boolean }) {
  const [refresh, setRefresh] = useState(5 * 60_000);

  const [selection, setSelection] = useState<MemorySearchSelection>({
    agent: PORTABLE_HUD ? '' : 'main', source: PORTABLE_HUD ? 'openclaw' : 'all', query: '', selected: -1,
  });
  const { selected, agent, source, query, focus } = selection;
  const [topic, setTopic] = useState<number | null>(null);
  const [input, setInput] = useState('');
  const agents = useApi<{ agents: AgentInfo[] }>('agents', undefined, 300_000);
  const [full, setFull] = useState(false);
  const brain = useRef<MemorySceneHandle>(null);
  const layout = useRef<HTMLDivElement>(null);
  const t = useT();


  const hasGbrain = PORTABLE_HUD || agent === 'main';
  const scope = hasGbrain ? source : 'openclaw';
  const useNative = scope !== 'gbrain';
  const useGbrain = scope !== 'openclaw';
  const search = useApi<MemoryResponse>(query && useNative ? 'memory' : '', { q: query, agent: agent || undefined });
  const memoryStatus = useApi<MemoryStatus>(PORTABLE_HUD ? 'memory/status' : '', { agent: agent || undefined }, 60_000);
  const memoryAgent = agent || agents.data?.agents.find(a => a.isDefault)?.id || '';
  const gbrain = useApi<GbrainResponse>(query && useGbrain && memoryAgent ? 'memory/gbrain' : '', { q: query, agent: memoryAgent });
  const graphApi = useApi<BrainGraph>(PORTABLE_HUD ? '' : 'memory/graph', undefined, refresh);
  const index = useApi<GraphStatus & {graph?:BrainGraph}>(PORTABLE_HUD ? 'memory/graph' : '', {agent:agent || undefined}, refresh);
  const sessions = useApi<SessionsResponse>(PORTABLE_HUD ? 'sessions' : '', { agent: agent || undefined }, refresh);
  const g = useMemo(() => PORTABLE_HUD
    ? index.data?.graph ?? nativeGraph(sessions.data, search.data, Math.max(sessions.updatedAt ?? 0, search.updatedAt ?? 0))
    : graphApi.data, [graphApi.data, sessions.data, search.data, sessions.updatedAt, search.updatedAt, index.data]);
  const nodes = useMemo(() => g?.nodes ?? [], [g]);
  const topics = useMemo(() => [...(g?.topics ?? [])].sort((a, b) => b.size - a.size), [g]);
  const building = index.data?.building === true || g?.building === true;
  const [rebuilding, setRebuilding] = useState(false);
  useEffect(() => setRefresh(building ? 4_000 : 5 * 60_000), [building]);
  useEffect(() => {
    setSelection((current) => ({ ...current, selected: -1, focus: undefined }));
  }, [g?.builtAt]);
  const inGraph = PORTABLE_HUD || (agent === 'main' && (!search.data?.agentId || search.data.agentId === 'main'));
  const hits = useMemo(() => {
    if (!query || !useNative || !inGraph || !search.data) return null;
    if (PORTABLE_HUD && !index.data?.graph) return new Set(search.data.results.map((_, i) => i));
    const set = new Set<number>();
    for (const r of search.data.results) {
      nodes.forEach((n, i) => {
        if (n.path === r.path && (r.startLine === undefined || n.lines[0] === r.startLine)) set.add(i);
      });
    }
    return set;
  }, [query, useNative, inGraph, search.data, nodes, index.data?.graph]);

  const highlight = useMemo(() => {
    if (hits) return hits;
    if (topic === null) return null;
    return new Set(nodes.flatMap((n, i) => (n.t === topic ? [i] : [])));
  }, [hits, topic, nodes]);

  const neighbours = useMemo(() => {
    if (selected < 0 || !g) return [];
    return g.edges
      .filter(([a, b]) => a === selected || b === selected)
      .sort((x, y) => y[2] - x[2])
      .slice(0, 6)
      .map(([a, b]) => {
        const index = a === selected ? b : a;
        return { index, node: nodes[index] };
      })
      .filter((n) => n.node);
  }, [selected, g, nodes]);

  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === layout.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  const pick = (i: number, fly = true) => {
    const nextFocus = fly && i >= 0 ? { key: Date.now(), node: i } : undefined;
    setSelection((current) => ({ ...current, selected: i, focus: nextFocus }));
  };
  const changeSearch = (changes: Parameters<typeof changeMemorySearch>[1]) => {
    const next = changeMemorySearch(selection, changes);
    if (next === selection) return;
    if (focus) brain.current?.reset();
    setSelection(next);
  };
  const chooseTopic = (id: number) => {
    const next = topic === id ? null : id;
    setTopic(next);
    const nextFocus = next !== null ? { key: Date.now(), topic: next } : undefined;
    setSelection((current) => ({ ...changeMemorySearch(current, { query: '' }), selected: -1, focus: nextFocus }));
    setInput('');
  };
  const readAgain = async () => {
    setRebuilding(true);
    try {
      const status = await apiPost<GraphStatus>('maintenance/graph', PORTABLE_HUD ? {agent:agent || undefined} : {});
      if (status.building) {
        toast(t('KIBO liest sein Gedächtnis neu ein…', 'KIBO is re-reading his memory…'));
      } else if (status.retryAfterMs > 0) {
        const seconds = Math.ceil(status.retryAfterMs / 1000);
        toast(t(`Erneut möglich in ${seconds} s.`, `Try again in ${seconds} s.`));
      }
      if (PORTABLE_HUD) index.reload(); else graphApi.reload();
    } catch (error) {
      toast(`${t('Neu einlesen ging nicht', 'Re-reading failed')}: ${(error as Error).message}`);
    } finally {
      setRebuilding(false);
    }
  };

  const topicName = (id: number) => g?.topics.find((t) => t.id === id)?.label;
  const sel = selected >= 0 ? nodes[selected] : undefined;
  const maxSize = Math.max(1, ...topics.map((t) => t.size));
  const limits = g?.retainedAfter ?? g?.limits ?? [];
  let emptyGraphMessage = t('Der letzte Durchlauf ergab keine Abschnitte.', 'The last run found no sections.');
  if (PORTABLE_HUD) {
    emptyGraphMessage = sessions.error ?? t('Suche nach Erinnerungen oder öffne eine Sitzung.', 'Search memory or open a session.');
  } else if (building) {
    emptyGraphMessage = t('KIBO sammelt seine Erinnerungen…', 'KIBO is gathering his memories…');
  } else if (graphApi.loading) {
    emptyGraphMessage = t('Graph wird geladen…', 'Loading graph…');
  } else if (!g?.builtAt) {
    emptyGraphMessage = t('Mit „Neu einlesen“ baust du den ersten Graphen auf.', 'Choose “Read again” to build the first graph.');
  }
  const limitNames = {
    sessions: t('Sitzungsthemen fehlen', 'Session topics unavailable'),
    automations: t('Automationsthemen fehlen', 'Automation topics unavailable'),
    search: t('Suchindex eingeschränkt', 'Limited search coverage'),
  };

  return (
    <ViewShell
      icon={Brain}
      title={t('Gedächtnis', 'Memory')}
      subtitle={
        g && nodes.length
          ? t(
              `${g.totals.nodes} Graph-Knoten in ${topics.length} Themen · eingelesen ${ago(g.builtAt)}`,
              `${g.totals.nodes} graph nodes in ${topics.length} topics · read ${ago(g.builtAt)}`,
            )
          : t('Gedächtnis von KIBO', 'KIBO’ memory')
      }
      onReload={PORTABLE_HUD ? () => { index.reload(); sessions.reload(); memoryStatus.reload(); search.reload(); } : graphApi.reload}
      reloading={PORTABLE_HUD ? memoryStatus.loading || search.loading : graphApi.loading}
      updatedAt={PORTABLE_HUD ? memoryStatus.updatedAt : graphApi.updatedAt}
      actions={(
        <button className="btn small" onClick={readAgain} disabled={(PORTABLE_HUD ? index.loading : graphApi.loading) || building || rebuilding}>
          <RotateCcw size={13} /> {building || rebuilding ? t('Liest ein…', 'Reading…') : t('Neu einlesen', 'Read again')}
        </button>
      )}
    >
      <div className={`brain-layout ${full ? 'is-full' : ''}`} ref={layout}>
        <div className="brain-stage">
          <MemoryScene
            ref={brain}
            graph={g}
            mode="full"
            alert={alert}
            selected={selected}
            highlight={highlight}
            focus={focus}
            onSelect={(i, fly) => pick(i, !!fly)}
            onTopic={chooseTopic}
          />
          <div className="brain-tools">
            <button className="icon-btn" onClick={() => brain.current?.zoom(0.78)} aria-label={t('Hineinzoomen', 'Zoom in')} title={t('Hineinzoomen', 'Zoom in')}>
              <Plus size={15} />
            </button>
            <button className="icon-btn" onClick={() => brain.current?.zoom(1.28)} aria-label={t('Herauszoomen', 'Zoom out')} title={t('Herauszoomen', 'Zoom out')}>
              <Minus size={15} />
            </button>
            <button className="icon-btn" onClick={() => brain.current?.reset()} aria-label={t('Ansicht zurücksetzen', 'Reset view')} title={t('Ansicht zurücksetzen', 'Reset view')}>
              <Crosshair size={15} />
            </button>
            <button
              className="icon-btn"
              onClick={() => {
                const done = full ? document.exitFullscreen() : layout.current?.requestFullscreen();
                done?.catch(() => toast(t('Vollbild geht hier nicht.', 'Full screen is not available here.')));
              }}
              aria-label={full ? t('Vollbild beenden', 'Exit full screen') : t('Vollbild', 'Full screen')}
              title={full ? t('Vollbild beenden', 'Exit full screen') : t('Vollbild', 'Full screen')}
            >
              {full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
          </div>
          <div className="brain-legend">
            <span>
              <i className="brain-dot is-memory" /> {t('Memory-Abschnitte', 'Memory sections')} {g?.builtAt ? g.totals.memory : t('unbekannt', 'unknown')}
            </span>
            <span>
              <i className="brain-dot is-talk" /> {t('Gesprächsabschnitte', 'Conversation sections')} {g?.builtAt ? g.totals.sessions : t('unbekannt', 'unknown')}
            </span>
            {g?.builtAt && <span>{topics.length} {t('Themen', 'topics')}</span>}
          </div>
          {(g?.error || graphApi.error || !nodes.length) && (
            <div className="brain-note">
              {g?.error
                ? `${t('Einlesen fehlgeschlagen', 'Reading failed')}: ${g.error}`
                : graphApi.error ?? emptyGraphMessage}
            </div>
          )}
          <div className="brain-hint">
            <Hint id="memory-controls" className="brain-hint-text">
              {t(
                'Ziehen zum Drehen · Mausrad oder zwei Finger zum Zoomen · Punkt anklicken',
                'Drag to rotate · Scroll or pinch to zoom · Click a point',
              )}
            </Hint>
          </div>
        </div>

        <aside className="brain-side">
          {PORTABLE_HUD && (index.error || index.data?.failed) && <p role="alert" className="view-note is-error">{t('Karte konnte nicht aktualisiert werden.', 'Could not refresh the map.')}</p>}
          {limits.length > 0 && (
            <p className="view-note">
              {g?.retainedAfter
                ? t('Letzter vollständiger Graph bleibt sichtbar.', 'Showing the last complete graph.')
                : t('Dieser Graph ist eingeschränkt.', 'This graph has limited coverage.')}
              {' '}{limits.map((key) => limitNames[key]).join(' · ')}
            </p>
          )}
          {g && g.totals.nodes > 0 && (
            <div className="mem-stats">
              <div className="mem-stat">
                <em>{PORTABLE_HUD && !index.data?.graph ? t('Sitzungen und Treffer', 'Sessions and results') : t('Abschnitte im KIBO-Graphen', 'Sections in the KIBO graph')}</em>
                <strong>{g.totals.nodes}</strong>
                <span>{t(`${g.totals.memory} aus Notizen`, `${g.totals.memory} from notes`)}</span>
              </div>
              <div className="mem-stat">
                <em>{t('Themen', 'Topics')}</em>
                <strong>{topics.length}</strong>
                <span>{PORTABLE_HUD && !index.data?.graph ? t('nach Suchthema und Quelle', 'by search topic and source') : t('selbst erkannt', 'found by itself')}</span>
              </div>
              <div className="mem-stat">
                <em>{t('Eingelesen', 'Read')}</em>
                <strong>{g.builtAt ? clock(g.builtAt) : '—'}</strong>
                <span>{g.builtAt ? ago(g.builtAt) : ''}</span>
              </div>
            </div>
          )}
          <label>
            {t('Agent', 'Agent')}{' '}
            <select value={agent} onChange={(e) => changeSearch({ agent: e.target.value })}>
              {PORTABLE_HUD
                ? <option value="">{t('Standardagent', 'Default agent')}</option>
                : <option value="main">{agents.data?.agents.find((a) => a.id === 'main')?.name ?? 'KIBO'}</option>}
              {agents.data?.agents.filter((a) => PORTABLE_HUD || a.id !== 'main')
                .map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          {hasGbrain && (
            <label>
              {t('Quelle', 'Source')}{' '}
              <select value={scope} onChange={(e) => changeSearch({ source: e.target.value })}>
                {hasGbrain && <option value="all">{t('Alle Quellen', 'All sources')}</option>}
                <option value="openclaw">OpenClaw</option>
                {hasGbrain && <option value="gbrain">gbrain</option>}
              </select>
            </label>
          )}
          {PORTABLE_HUD && !memoryStatus.loading && (
            <p className="view-note" role="status">
              {memoryStatus.data?.provider && <>{memoryStatus.data.provider} · </>}
              {memoryStatus.error || !memoryStatus.data
                ? t('Speicherstatus nicht abrufbar.', 'Memory status unavailable.')
                : memoryStatus.data.status === 'ready'
                  ? t('Speicher bereit.', 'Memory ready.')
                  : memoryStatus.data.status === 'degraded'
                    ? t('Speicher eingeschränkt.', 'Memory partially available.')
                    : t('Speicher nicht verfügbar.', 'Memory unavailable.')}
            </p>
          )}
          <form
            className="memory-search"
            onSubmit={(e) => {
              e.preventDefault();
              changeSearch({ query: input.trim() });
              setTopic(null);
            }}
          >
            <Search size={15} />
            <input value={input} onChange={(e) => setInput(e.target.value)} placeholder={t('Im Gedächtnis suchen…', 'Search memory…')} />
            {query && (
              <button
                type="button"
                className="icon-btn"
                aria-label={t('Suche löschen', 'Clear search')}
                onClick={() => {
                  changeSearch({ query: '' });
                  setInput('');
                }}
              >
                <X size={14} />
              </button>
            )}
          </form>

          {sel && (
            <MemoryCard node={sel} topic={topicName(sel.t)} neighbours={neighbours} onPick={(i) => pick(i)} onClose={() => pick(-1)} />
          )}

          {query && useNative && (
            <section className="brain-results">
              <h4>
                OpenClaw ·{' '}
                {search.error ? t('Suche fehlgeschlagen', 'Search failed') : search.loading
                  ? t('Suche…', 'Searching…')
                  : t(`${search.data?.results.length ?? 0} Treffer`, `${search.data?.results.length ?? 0} results`)}
                {hits && hits.size > 0 && <span> · {t(`${hits.size} leuchten im Gehirn`, `${hits.size} lit up in the brain`)}</span>}
              </h4>
              {search.error && <div className="view-note is-error">{search.error}</div>}
              {search.data && <p className="view-note">{[
                search.data.provider,
                search.data.searchMode === 'fts-only' ? t('Wortsuche', 'Keyword search')
                  : search.data.searchMode === 'hybrid' ? t('Wort- und Ähnlichkeitssuche', 'Keyword and semantic search') : search.data.searchMode,
              ].filter(Boolean).join(' · ')}</p>}
              {(search.data?.warning || search.data?.stale) && (
                <div className="view-note">{search.data.warning || t('Der Suchindex ist veraltet.', 'The search index is stale.')}</div>
              )}
              {search.data?.action && <div className="view-note">{search.data.action}</div>}
              {search.data?.results.map((r, i) => {
                const resultIndex = PORTABLE_HUD && !index.data?.graph ? i : inGraph ? nodes.findIndex((n) => n.path === r.path && (r.startLine === undefined || n.lines[0] === r.startLine)) : -1;
                if (resultIndex < 0) return (
                  <details key={i} className="brain-search-excerpt">
                    <summary>{r.title}</summary>
                    <small>{[r.path, r.startLine, r.source].filter((part) => part !== undefined).join(' · ')}</small>
                    <p>{r.snippet || t('Kein Textausschnitt verfügbar.', 'No excerpt available.')}</p>
                  </details>
                );
                return (
                  <button key={i} className="brain-result" onClick={() => pick(resultIndex)}>
                    <strong>{nodes[resultIndex].title}</strong>
                    <span>{r.snippet}</span>
                  </button>
                );
              })}
            </section>
          )}

          {query && useGbrain && (
            <section className="brain-results">
              <h4>gbrain · {gbrain.error ? t('Suche fehlgeschlagen', 'Search failed')
                : gbrain.loading || gbrain.data?.agentId !== memoryAgent ? t('Suche…', 'Searching…')
                  : t(`${gbrain.data.results.length} Treffer`, `${gbrain.data.results.length} results`)}</h4>
              {gbrain.error && <div className="view-note is-error">{PORTABLE_HUD ? t('Prüfe, ob gbrain für diesen Agenten eingerichtet und freigegeben ist.', 'Check gbrain configuration and access for this agent.') : gbrain.error}</div>}
              {gbrain.data?.agentId === memoryAgent && <>
                {gbrain.data.degraded && <p className="view-note">{t('gbrain meldet eingeschränkte Suchergebnisse.', 'gbrain reports partial coverage.')}</p>}
                {gbrain.data.truncated && <p className="view-note">{t('gbrain zeigt eine begrenzte Auswahl.', 'gbrain returned a limited selection.')}</p>}
                {gbrain.data.results.map((hit, index) => {
                  const kind = hit.kind === 'fact' ? t('Fakt', 'Fact') : t('Seite', 'Page');
                  return <details key={index} className="brain-search-excerpt">
                    <summary>{hit.title ? `${kind} · ${hit.title}` : kind}</summary>
                    <small>{[hit.source, hit.reference].filter(Boolean).join(' · ')}</small>
                    <p>{hit.snippet}</p>
                  </details>;
                })}
              </>}
            </section>
          )}

          <section className="brain-topics">
            <h4>
              {t('Themen', 'Topics')} {topic !== null && <button onClick={() => setTopic(null)}>{t('alle zeigen', 'show all')}</button>}
            </h4>
            {topics.map((t) => (
              <button key={t.id} className={`brain-topic ${topic === t.id ? 'is-on' : ''}`} onClick={() => chooseTopic(t.id)}>
                <span className="brain-topic-name">{t.label}</span>
                <span className="brain-topic-bar">
                  <i className="is-memory" style={{ width: `${(t.memory / maxSize) * 100}%` }} />
                  <i className="is-talk" style={{ width: `${(t.sessions / maxSize) * 100}%` }} />
                </span>
                <span className="brain-topic-count">{t.size}</span>
              </button>
            ))}
            {!topics.length && <div className="view-note">{t('Noch keine Themen.', 'No topics yet.')}</div>}
          </section>
        </aside>
      </div>
    </ViewShell>
  );
}
