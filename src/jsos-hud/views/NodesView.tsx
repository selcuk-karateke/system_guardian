import { Network } from 'lucide-react';
import { useApi } from '../data/api';
import type { NodesResponse } from '../data/apiTypes';
import { ago } from '../ui/format';
import { useT } from '../ui/settings';
import { platformName } from '../ui/words';
import { Chip, Loading, ViewShell } from './ViewShell';

type Client = NodesResponse['clients'][number];

export function NodesView() {
  const { data, error, loading, reload, updatedAt } = useApi<NodesResponse>('nodes', undefined, 15_000);
  const t = useT();
  const modeName = (mode?: string) =>
    ({ node: t('Hintergrund-Dienst', 'Background service'), ui: 'App', webchat: t('OpenClaw im Browser', 'OpenClaw in the browser'), gateway: t('OpenClaw auf dem Server', 'OpenClaw on the server'), cli: t('Kommandozeile', 'Command line') })[mode ?? ''] ?? mode;
  // "linux · Linux · KVM Server" → "Linux · KVM Server": each word once, platforms by their name.
  const describe = (...parts: (string | undefined)[]) =>
    parts
      .map((p) => platformName(p))
      .filter((p, i, all) => p && all.findIndex((x) => x.toLowerCase() === p.toLowerCase()) === i)
      .join(' · ');
  // A device's own connections (its node, its app) belong to its card, not in a second list.
  const clients = data?.clients ?? [];
  const same = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
  const of = (name: string) => clients.filter((c) => same(c.host, name));
  const attached = new Set<Client>((data?.nodes ?? []).flatMap((n) => of(n.name)));
  const others = clients.filter((c) => !attached.has(c));
  return (
    <ViewShell
      icon={Network}
      title={t('Geräte', 'Nodes')}
      subtitle={t('Deine Geräte und was sonst mit OpenClaw verbunden ist', 'Your devices and whatever else is connected to OpenClaw')}
      onReload={reload} reloading={loading} updatedAt={updatedAt}
    >
      <Loading error={error} loading={loading && !data} />
      <h3 className="side-title">{t('Geräte', 'Devices')}</h3>
      <div className="card-grid">
        {data?.nodes.map((n) => (
          <div key={n.id} className="card is-static">
            <div className="card-head">
              <span className={`dot ${n.connected ? 'pulse' : ''} tone-${n.connected ? 'green' : 'amber'}`} />
              <div>
                <strong>{n.name}</strong>
                <span>{describe(n.platform, n.family, n.model)}</span>
              </div>
              <Chip tone={n.connected ? 'green' : 'amber'}>{n.connected ? 'online' : 'offline'}</Chip>
            </div>
            <dl className="kv">
              <dt>Version</dt>
              <dd>{n.version ?? '—'}</dd>
              <dt>{t('Zuletzt gesehen', 'Last seen')}</dt>
              <dd>{ago(n.lastSeenAt)}</dd>
              <dt>{t('Kann', 'Can do')}</dt>
              <dd>{t(`${n.commands} Befehle`, `${n.commands} commands`)}</dd>
              {of(n.name).length > 0 && (
                <>
                  <dt>{t('Verbunden als', 'Connected as')}</dt>
                  <dd>
                    {of(n.name)
                      .map((c) => [modeName(c.mode), c.version].filter(Boolean).join(' '))
                      .join(' · ')}
                  </dd>
                </>
              )}
            </dl>
          </div>
        ))}
      </div>
      <h3 className="side-title">{t('Weitere Verbindungen', 'Other connections')}</h3>
      <div className="table">
        {others.map((c, i) => (
          <div key={i} className="trow is-static">
            <span className="dot tone-cyan" />
            <div className="row-main">
              <strong>{modeName(c.mode) ?? c.host ?? c.text ?? t('Verbindung', 'Connection')}</strong>
              <span>{describe(c.host, c.platform, c.version)}</span>
            </div>
            <div className="row-meta">
              <span className="row-time">{ago(c.at)}</span>
            </div>
          </div>
        ))}
      </div>
    </ViewShell>
  );
}
