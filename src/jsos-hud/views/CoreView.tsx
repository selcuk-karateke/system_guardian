import { Cpu } from 'lucide-react';
import { useApi } from '../data/api';
import type { CoreResponse, GatewayEvent } from '../data/apiTypes';
import type { Tone } from '../data/types';
import { ago, clock, dateTime } from '../ui/format';
import { useT } from '../ui/settings';
import { stateWord } from '../ui/words';
import { MaintenanceCheck } from '../components/MaintenanceCheck';
import { Chip, Loading, ViewShell } from './ViewShell';

function uptime(ms?: number) {
  if (!ms) return '—';
  const h = Math.floor(ms / 3_600_000);
  return h >= 24 ? `${Math.floor(h / 24)} d ${h % 24} h` : `${h} h ${Math.floor((ms % 3_600_000) / 60_000)} min`;
}

/** One fact about the system: a label, the value, a short line under it. */
function Fact({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone: Tone }) {
  return (
    <div className={`core-fact tone-${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {sub && <em title={sub}>{sub}</em>}
    </div>
  );
}

function span(ms: number) {
  const min = Math.max(1, Math.round(ms / 60_000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

/** A restart or update of the gateway, as the bridge saw it. */
function HistoryLine({ e }: { e: GatewayEvent }) {
  const t = useT();
  const parts = [
    e.downAt ? t(`${span(e.backAt - e.downAt)} nicht erreichbar`, `${span(e.backAt - e.downAt)} unreachable`) : '',
    e.from ? `${e.from} → ${e.version ?? '?'}` : '',
  ].filter(Boolean);
  return (
    <li>
      <strong>{e.from ? 'Update' : t('Neustart', 'Restart')}</strong>
      <span>{dateTime(e.backAt)}</span>
      {parts.length > 0 && <em>{parts.join(' · ')}</em>}
    </li>
  );
}

export function CoreView() {
  const { data, error, loading, reload, updatedAt } = useApi<CoreResponse>('core', undefined, 15_000);
  const t = useT();
  const indexed = data?.system?.memoryIndex?.indexed;
  const total = data?.system?.memoryIndex?.total;
  const knownCounts = typeof indexed === 'number' && typeof total === 'number';
  return (
    <ViewShell
      icon={Cpu}
      title={t('KI-Kern', 'AI Core')}
      subtitle={data ? `OpenClaw ${data.version ?? ''} · ${t('läuft seit', 'up for')} ${uptime(data.uptimeMs)}` : t('Zustand von OpenClaw', 'OpenClaw status')}
      onReload={reload} reloading={loading} updatedAt={updatedAt}
    >
      <MaintenanceCheck />
      <Loading error={error} loading={loading && !data} />
      {data && (
        <div className="split">
          <div className="split-main">
            <h3 className="side-title">{t('Kanäle', 'Channels')}</h3>
            <div className="card-grid">
              {data.channels.map((c) => (
                <div key={c.id} className="card is-static">
                  <div className="card-head">
                    <span className={`dot ${c.connected ? 'pulse' : ''} tone-${c.connected ? 'green' : c.running ? 'amber' : 'red'}`} />
                    <div>
                      <strong>{c.id[0].toUpperCase() + c.id.slice(1)}</strong>
                      <span>{c.lifecycle ? stateWord(c.lifecycle) : c.configured ? t('eingerichtet', 'set up') : t('nicht eingerichtet', 'not set up')}</span>
                    </div>
                    <Chip tone={c.connected ? 'green' : 'amber'}>{c.connected ? t('verbunden', 'connected') : t('getrennt', 'disconnected')}</Chip>
                  </div>
                  <dl className="kv">
                    <dt>{t('Zuletzt aktiv', 'Last active')}</dt>
                    <dd>{ago(c.lastEventAt)}</dd>
                    {c.lastError && (
                      <>
                        <dt>{t('Letzter Fehler', 'Last error')}</dt>
                        <dd className="is-error">{c.lastError}</dd>
                      </>
                    )}
                  </dl>
                </div>
              ))}
            </div>
            {data.system && (
              <>
                <h3 className="side-title">
                  System {data.system.at ? <span>{t(`Stand ${clock(data.system.at)}`, `as of ${clock(data.system.at)}`)}</span> : null}
                </h3>
                <div className="core-facts">
                  <Fact
                    label={t('Dienste', 'Services')}
                    value={data.system.failedUnits.length ? t(`${data.system.failedUnits.length} ausgefallen`, `${data.system.failedUnits.length} down`) : t('alle laufen', 'all running')}
                    sub={data.system.failedUnits.join(', ') || undefined}
                    tone={data.system.failedUnits.length ? 'red' : 'green'}
                  />
                  {data.nativeMemoryIndex?.chunks != null ? (
                    <Fact
                      label={t('Gedächtnisindex · KIBO', 'Memory index · KIBO')}
                      value={t(`${data.nativeMemoryIndex.chunks} Abschnitte`, `${data.nativeMemoryIndex.chunks} sections`)}
                      sub={[data.nativeMemoryIndex.files != null && t(`${data.nativeMemoryIndex.files} Dateien`, `${data.nativeMemoryIndex.files} files`),
                        data.nativeMemoryIndex.provider, data.nativeMemoryIndex.degraded && t('eingeschränkt', 'degraded')].filter(Boolean).join(' · ')}
                      tone={data.nativeMemoryIndex.degraded ? 'amber' : 'blue'}
                    />
                  ) : data.system.memoryIndex && (
                    <Fact
                      label={t('Gedächtnis', 'Memory')}
                      value={knownCounts ? t(`${indexed} von ${total} indexiert`, `${indexed} of ${total} indexed`) : t('Anzahl unbekannt', 'Count unknown')}
                      sub={knownCounts ? (indexed < total ? t(`${total - indexed} noch nicht eingelesen`, `${total - indexed} not read in yet`) : t('alle eingelesen', 'all read in')) : undefined}
                      tone={!knownCounts ? 'blue' : indexed < total ? 'amber' : 'green'}
                    />
                  )}
                  <Fact
                    label={t('Automationen', 'Cron jobs')}
                    value={t(`${data.system.automations.active} von ${data.system.automations.total} aktiv`, `${data.system.automations.active} of ${data.system.automations.total} active`)}
                    sub={data.system.automations.failing ? t(`${data.system.automations.failing} mit Fehlern`, `${data.system.automations.failing} failing`) : t('keine Fehler', 'no errors')}
                    tone={data.system.automations.failing ? 'amber' : 'green'}
                  />
                  {data.system.backupAgeDays !== undefined && (
                    <Fact
                      label={t('Letztes Backup', 'Last backup')}
                      value={data.system.backupAgeDays < 1 ? t('heute', 'today') : t(`vor ${Math.round(data.system.backupAgeDays)} d`, `${Math.round(data.system.backupAgeDays)} d ago`)}
                      tone={data.system.backupAgeDays > 2 ? 'amber' : 'green'}
                    />
                  )}
                  {data.system.diskPct !== undefined && (
                    <Fact
                      label={t('Speicher', 'Storage')}
                      value={t(`Platte ${Math.round(data.system.diskPct)} %`, `Disk ${Math.round(data.system.diskPct)} %`)}
                      sub={data.system.memPct !== undefined ? `RAM ${Math.round(data.system.memPct)} %` : undefined}
                      tone={data.system.diskPct > 85 ? 'amber' : 'green'}
                    />
                  )}
                </div>
              </>
            )}
            <h3 className="side-title">
              {t('Erweiterungen', 'Plugins')} <span>{t(`${data.plugins.loaded.length} geladen`, `${data.plugins.loaded.length} loaded`)}</span>
            </h3>
            <div className="tool-list">
              {data.plugins.loaded.map((p) => (
                <span key={p} className="tool">
                  {p}
                </span>
              ))}
              {data.plugins.errors.map((p) => (
                <span key={p} className="tool is-error">
                  {p}
                </span>
              ))}
            </div>
          </div>
          <div className="split-side">
            <dl className="kv big">
              <dt>{t('Zustand', 'State')}</dt>
              <dd>{data.healthy ? t('läuft rund', 'running fine') : t('Störung', 'Fault')}</dd>
              <dt>{t('Antwortzeit', 'Response time')}</dt>
              <dd>{data.checkMs !== undefined ? `${data.checkMs} ms` : '—'}</dd>
              <dt>{t('Neue Einstellungen', 'New settings')}</dt>
              <dd>{data.configReload ? stateWord(data.configReload) : '—'}</dd>
              <dt>{t('Erweiterungen mit Fehler', 'Plugins with errors')}</dt>
              <dd>{data.plugins.errors.length + data.plugins.unavailable.length || t('keine', 'none')}</dd>
              <dt>{t('HUD verbunden', 'HUD connected')}</dt>
              <dd>{ago(data.connectedAt)}</dd>
              {data.uptimeMs !== undefined && data.connectedAt !== undefined && (
                <>
                  <dt>{t('OpenClaw gestartet', 'OpenClaw started')}</dt>
                  <dd>{dateTime(data.connectedAt - data.uptimeMs)}</dd>
                </>
              )}
            </dl>
            <h3 className="side-title">{t('Neustarts und Updates', 'Restarts and updates')}</h3>
            {data.history?.length ? (
              <ol className="gw-history">
                {data.history.map((e) => (
                  <HistoryLine key={e.backAt} e={e} />
                ))}
              </ol>
            ) : (
              <div className="cost-empty">
                {t('Noch nichts aufgezeichnet. Das HUD merkt sich ab jetzt jeden Neustart und jedes Update von OpenClaw.', 'Nothing recorded yet. From now on the HUD notes every restart and update of OpenClaw.')}
              </div>
            )}
          </div>
        </div>
      )}
    </ViewShell>
  );
}
