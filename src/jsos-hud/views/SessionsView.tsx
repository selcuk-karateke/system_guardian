import { Archive, ArchiveRestore, CalendarClock, ListTodo, MessageCircle, MessagesSquare, Monitor, Pencil, Radio, Send, Trash2, type LucideIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { apiPost, IS_DEMO, useApi } from '../data/api';
import type { SessionRow, SessionsResponse } from '../data/apiTypes';
import { archiveSession, confirmDeleteSession } from '../data/hud';
import { PORTABLE_HUD } from '../data/hudIdentity';
import { toast } from '../ui/toast';
import { ago, sessionTitle, usd } from '../ui/format';
import { RenameInput } from '../ui/RenameInput';
import { href, type Route } from '../ui/router';
import { Chip, Loading, ViewShell } from './ViewShell';
import { Hint } from '../ui/Hint';
import { modelName } from '../ui/words';
import { useT } from '../ui/settings';

/** Where a session comes from, as a small icon: a chat app, the HUD, or an automation. */
function sourceIcon(r: SessionRow): LucideIcon {
  if (r.background) return CalendarClock;
  const c = (r.channel ?? '').toLowerCase();
  if (c.includes('telegram')) return Send;
  if (c.includes('whatsapp') || c.includes('signal')) return MessageCircle;
  if (c.includes('discord') || c.includes('slack')) return MessagesSquare;
  if (!c || c === 'webchat' || c.includes('hud')) return Monitor;
  return Radio;
}

type Group = { id: string; de: string; en: string };
const GROUPS: Group[] = [
  { id: 'running', de: 'Läuft gerade', en: 'Running now' },
  { id: 'today', de: 'Heute', en: 'Today' },
  { id: 'yesterday', de: 'Gestern', en: 'Yesterday' },
  { id: 'week', de: 'Diese Woche', en: 'This week' },
  { id: 'older', de: 'Älter', en: 'Older' },
];

function groupOf(r: SessionRow): string {
  if (r.running) return 'running';
  const at = r.activityAt ?? 0;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const day = 86_400_000;
  if (at >= start.getTime()) return 'today';
  if (at >= start.getTime() - day) return 'yesterday';
  if (at >= start.getTime() - 6 * day) return 'week';
  return 'older';
}

/** All sessions, or only running ones ("Lanes"), grouped by day, with search and filters by agent and source. */
export function SessionsView({ route, lanes = false }: { route: Route; lanes?: boolean }) {
  const t = useT();
  const [q, setQ] = useState('');
  const [bg, setBg] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [archive, setArchive] = useState(false);
  const [working, setWorking] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | undefined>(route.query.get('agent') ?? undefined);
  const [channel, setChannel] = useState<string | undefined>();
  const agent = picked;
  const showArchive = archive && !lanes;
  const { data, error, loading, reload, updatedAt } = useApi<SessionsResponse>(
    'sessions',
    { q: q || undefined, agent, running: lanes ? '1' : undefined, background: bg ? '1' : undefined, archived: showArchive ? '1' : undefined },
    10_000,
  );
  // Filters from what is there: the agents, and the chat apps sessions came from.
  const agents = useMemo(() => {
    const m = new Map<string, { id: string; name: string; emoji?: string }>();
    for (const r of data?.rows ?? []) if (!m.has(r.agentId)) m.set(r.agentId, { id: r.agentId, name: r.agentName, emoji: r.agentEmoji });
    if (agent && !m.has(agent)) m.set(agent, { id: agent, name: agent });
    return [...m.values()];
  }, [data, agent]);
  const channels = useMemo(() => [...new Set((data?.rows ?? []).map((r) => r.channel).filter((c): c is string => !!c && c !== 'webchat'))], [data]);
  const rows = (data?.rows ?? []).filter((r) => !channel || r.channel === channel);
  const grouped = GROUPS.map((g) => ({ g, rows: rows.filter((r) => groupOf(r) === g.id) })).filter((x) => x.rows.length);

  const access = useApi<{write: boolean}>(PORTABLE_HUD ? 'hud' : '', undefined, 5000);
  const act = async (r: SessionRow, what: 'archive' | 'restore' | 'delete') => {
    setWorking(r.key);
    try {
      if (what === 'delete') {
        if (await confirmDeleteSession(r.key, r.label)) toast(t('Gelöscht.', 'Deleted.'));
      } else {
        await archiveSession(r.key, what === 'archive');
        toast(what === 'archive' ? t('Archiviert. Unter „Archiv“ holst du sie zurück.', 'Archived. You can bring it back under “Archive”.') : t('Wiederhergestellt.', 'Restored.'));
      }
      reload();
    } catch (e) {
      const verb = what === 'delete' ? t('Löschen', 'Deleting') : what === 'archive' ? t('Archivieren', 'Archiving') : t('Wiederherstellen', 'Restoring');
      toast(t(`${verb} fehlgeschlagen: ${(e as Error).message}`, `${verb} failed: ${(e as Error).message}`));
    } finally {
      setWorking(null);
    }
  };
  return (
    <ViewShell
      icon={lanes ? ListTodo : MessagesSquare}
      title={lanes ? 'Lanes' : t('Sitzungen', 'Sessions')}
      subtitle={
        lanes
          ? t('Sitzungen, die gerade arbeiten', 'Sessions working right now')
          : `${showArchive ? t('Archiv · ', 'Archive · ') : ''}${t(
              `${data?.rows.length ?? '…'} angezeigt · ${data?.total ?? '…'} insgesamt`,
              `${data?.rows.length ?? '…'} shown · ${data?.total ?? '…'} total`,
            )}${agent ? ` · Agent ${agent}` : ''}`
      }
      onReload={reload} reloading={loading} updatedAt={updatedAt}
      actions={
        <>
          <input className="view-search" placeholder={t('Sitzungen durchsuchen…', 'Search sessions…')} value={q} onChange={(e) => setQ(e.target.value)} />
          {!lanes && !IS_DEMO && (
            <div className="seg" role="radiogroup" aria-label={t('Aktive oder archivierte Sitzungen', 'Active or archived sessions')}>
              <button className={showArchive ? '' : 'on'} role="radio" aria-checked={!showArchive} onClick={() => setArchive(false)}>
                {t('Aktiv', 'Active')}
              </button>
              <button className={showArchive ? 'on' : ''} role="radio" aria-checked={showArchive} onClick={() => setArchive(true)}>
                {t('Archiv', 'Archive')}
              </button>
            </div>
          )}
        </>
      }
    >
      <Loading error={error} loading={loading && !data} empty={data?.rows.length === 0} />
      {lanes && data?.rows.length === 0 && (
        <Hint id="lanes-empty">
          {t(
            'Gerade arbeitet kein Agent. Sobald ein Agent arbeitet, erscheint seine Sitzung hier.',
            'No agent is working right now. Agent sessions will appear here when work starts.',
          )}
        </Hint>
      )}
      {!lanes && (
        <div className="sess-filters">
          <button type="button" className={`sess-chip ${!agent && !channel ? 'is-on' : ''}`} onClick={() => (setPicked(undefined), setChannel(undefined))}>
            {t('Alle', 'All')}
          </button>
          {agents.map((a) => (
            <button key={a.id} type="button" className={`sess-chip ${agent === a.id ? 'is-on' : ''}`} onClick={() => setPicked(agent === a.id ? undefined : a.id)}>
              {a.emoji && <span>{a.emoji}</span>}
              {a.name}
            </button>
          ))}
          {channels.map((c) => (
            <button key={c} type="button" className={`sess-chip ${channel === c ? 'is-on' : ''}`} onClick={() => setChannel(channel === c ? undefined : c)}>
              {c[0].toUpperCase() + c.slice(1)}
            </button>
          ))}
          {!showArchive && (
            <button type="button" className={`sess-chip ${bg ? 'is-on' : ''}`} onClick={() => setBg(!bg)} title={t('Auch Läufe von Automationen zeigen', 'Also show automation runs')}>
              <CalendarClock size={13} /> {t('Automationen', 'Automations')}
            </button>
          )}
        </div>
      )}
      {grouped.map(({ g, rows: list }) => (
        <section key={g.id} className="sess-group">
          <h3 className="sess-group-title">
            {t(g.de, g.en)} <em>{list.length}</em>
          </h3>
          <div className="table">
            {list.map((r) =>
              editing === r.key ? (
                <div key={r.key} className="trow is-editing">
                  <span className="dot tone-blue" />
                  <RenameInput
                    value={r.label}
                    onCancel={() => setEditing(null)}
                    onSave={async (label) => {
                      await apiPost('session/rename', { sessionKey: r.key, label });
                      setEditing(null);
                      reload();
                    }}
                  />
                </div>
              ) : (
              <div key={r.key} className="trow-wrap">
              <a className={`trow ${r.running ? 'is-running' : ''}`} href={href('session', r.key)}>
                <span className={`sess-avatar ${r.running ? 'is-running' : r.status === 'failed' ? 'is-failed' : ''}`}>{r.agentEmoji ?? r.agentName[0]}</span>
                <div className="row-main">
                  <strong title={r.key}>{sessionTitle(r.label, r.key)}</strong>
                  <span>
                    <SourceIcon r={r} />
                    {r.agentName}
                    {r.channel ? ` · ${r.channel}` : ''}
                    {r.headline ? ` · ${r.headline}` : ''}
                  </span>
                </div>
                <div className="row-meta">
                  {r.running ? <Chip tone="green">{t('läuft', 'running')}</Chip> : r.background ? <Chip tone="purple">{t('Hintergrund', 'background')}</Chip> : null}
                  {r.unread && <Chip tone="amber">{t('neu', 'new')}</Chip>}
                  <span>{modelName(r.model)}</span>
                  <span>{usd(r.costUsd)}</span>
                  <span className="row-time">{ago(r.activityAt)}</span>
                </div>
              </a>
              {!IS_DEMO && (!PORTABLE_HUD || access.data?.write === true && !access.error) && r.key.startsWith('agent:') && (
                <div className="trow-tools">
                  {showArchive ? (
                    <button className="icon-btn" disabled={working === r.key} onClick={() => act(r, 'restore')} title={t('Wiederherstellen', 'Restore')} aria-label={t(`${r.label} wiederherstellen`, `Restore ${r.label}`)}>
                      <ArchiveRestore size={13} />
                    </button>
                  ) : (
                    <>
                      <button className="icon-btn" onClick={() => setEditing(r.key)} title={t('Umbenennen', 'Rename')} aria-label={t(`${r.label} umbenennen`, `Rename ${r.label}`)}>
                        <Pencil size={13} />
                      </button>
                      <button className="icon-btn" disabled={working === r.key || r.running} onClick={() => act(r, 'archive')} title={t('Archivieren', 'Archive')} aria-label={t(`${r.label} archivieren`, `Archive ${r.label}`)}>
                        <Archive size={13} />
                      </button>
                    </>
                  )}
                  <button className="icon-btn is-danger" disabled={working === r.key || r.running} onClick={() => act(r, 'delete')} title={t('Löschen', 'Delete')} aria-label={t(`${r.label} löschen`, `Delete ${r.label}`)}>
                    <Trash2 size={13} />
                  </button>
                </div>
              )}
              </div>
            ),
            )}
          </div>
        </section>
      ))}
    </ViewShell>
  );
}

function SourceIcon({ r }: { r: SessionRow }) {
  const Icon = sourceIcon(r);
  return <Icon size={12} className="sess-source" />;
}
