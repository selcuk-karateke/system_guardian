import { NativeCatalog } from './NativeCatalog';
import { PORTABLE_HUD } from '../data/hudIdentity';
import { Bot, Code2, FolderOpen } from 'lucide-react';
import { apiPost, useApi } from '../data/api';
import { useState } from 'react';
import type { AgentInfo, CodingCatalogsResponse, CostResponse, SessionsResponse } from '../data/apiTypes';
import { BRIDGE_AGENTS, useBridgeState } from '../data/codexBridge';
import { ago, sessionTitle, usd } from '../ui/format';
import { href, navigate } from '../ui/router';
import { useT } from '../ui/settings';
import { BRIDGE_FOLDERS, vscodeLink } from '../ui/vscode';
import { levelName, modelName } from '../ui/words';
import { Chip, Loading, ViewShell } from './ViewShell';

/** Codex or Claude: working right now (in the War Room or a HUD chat) or ready. */
function BridgeStatus({ slot }: { slot: string }) {
  const t = useT();
  const chat = useBridgeState(slot);
  const room = useBridgeState(`${slot}@room`);
  const busy = room.running ? 'War Room' : chat.running ? t('Chat im HUD', 'HUD chat') : '';
  return (
    <>
      <dt>Status</dt>
      <dd>{busy ? t(`arbeitet · ${busy}`, `working · ${busy}`) : t('bereit', 'ready')}</dd>
    </>
  );
}

function CodingSessions() {
  const t = useT();
  const targets = useApi<string[]>('coding/targets');
  const access = useApi<{write:boolean}>('hud');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const open = async (catalog: string) => {
    setBusy(true);
    setFailed('');
    try {
      const { key } = await apiPost<{key:string}>('coding/start', { catalog, confirmed: true });
      navigate('session', key);
    } catch { setFailed(catalog); } finally { setBusy(false); }
  };
  const { data, error, loading } = useApi<CodingCatalogsResponse>('coding/sessions', undefined, 60_000);
  return (
    <>
      <Loading error={error} loading={loading && !data} />
      {data && (
        <div className="card-grid is-fit">
          {data.catalogs.map((catalog) => (
            <section key={catalog.id} className="card">
              <div className="card-head">
                <Code2 size={18} />
                <strong>{catalog.id === 'codex' ? 'Codex' : 'Claude Code'}</strong>
                <Chip tone={catalog.status === 'visible' ? 'cyan' : 'amber'}>
                  {catalog.status === 'visible' ? t('Sitzungskatalog', 'Session catalog')
                    : catalog.status === 'partial' ? t('Teilweise abrufbar', 'Partly available')
                      : t('Nicht abrufbar', 'Unavailable')}
                </Chip>
              </div>
              {access.data?.write && targets.data?.includes(catalog.id) && <button className="btn small" disabled={busy}
                onClick={() => open(catalog.id)}>{t('Neuer Chat mit ', 'New chat with ')}{catalog.id === 'codex' ? 'Codex' : 'Claude Code'}</button>}
              <NativeCatalog catalog={catalog.id} write={!!access.data?.write}/>
              {failed === catalog.id && <p role="alert">{t('Sitzung konnte nicht geöffnet werden. Prüfe die CLI-Anmeldung in OpenClaw.', 'Could not open a session. Check the CLI connection in OpenClaw.')}</p>}
            </section>
          ))}
        </div>
      )}
    </>
  );
}

export function AgentsView() {
  const t = useT();
  const { data, error, loading, reload, updatedAt } = useApi<{ agents: AgentInfo[] }>('agents', undefined, 15_000);
  const cost = useApi<CostResponse>('cost', { days: '7' }, 300_000);
  const week = (id: string) => cost.data?.breakdown?.byAgent.find((a) => a.agentId === id);
  const sessions = useApi<SessionsResponse>('sessions', undefined, 60_000);
  // What each agent worked on last (newest first).
  const recent = (id: string) =>
    (sessions.data?.rows ?? [])
      .filter((r) => r.agentId === id)
      .sort((a, b) => (b.activityAt ?? 0) - (a.activityAt ?? 0))
      .slice(0, 4);
  return (
    <ViewShell
      icon={Bot}
      title={t('Agenten', 'Agents')}
      subtitle={PORTABLE_HUD ? undefined : t(
        `${data?.agents.length ?? '…'} Agenten in OpenClaw, dazu Codex und Claude`,
        `${data?.agents.length ?? '…'} agents in OpenClaw, plus Codex and Claude`,
      )}
      onReload={reload}
      reloading={loading}
      updatedAt={updatedAt}
    >
      <Loading error={error} loading={loading && !data} empty={data?.agents.length === 0} />
      <div className="card-grid is-fit">
        {data?.agents.map((a) => (
          <div key={a.id} className="card">
            <div className="card-head">
              <span className="card-emoji">{a.emoji ?? '🤖'}</span>
              <div>
                <strong>{a.name}</strong>
                <span>{a.isDefault ? t('Leitung', 'Lead') : t('Agent', 'Agent')}</span>
              </div>
              {a.running > 0 && <Chip tone="green">{t(`${a.running} aktiv`, `${a.running} active`)}</Chip>}
            </div>
            <dl className="kv">
              <dt>{t('Modell', 'Model')}</dt>
              <dd>{modelName(a.model)}</dd>
              <dt>{t('Ersatzmodell', 'Fallback')}</dt>
              <dd>{a.fallbacks.map(modelName).join(', ') || '—'}</dd>
              <dt>{t('Denkstufe', 'Thinking')}</dt>
              <dd>{levelName(a.thinking)}</dd>
              <dt>{t('Sitzungen', 'Sessions')}</dt>
              <dd>{a.sessions}</dd>
              <dt>{t('Zuletzt aktiv', 'Last active')}</dt>
              <dd>{ago(a.lastActivityAt)}</dd>
              {week(a.id) && (
                <>
                  <dt>{t('Letzte 7 Tage', 'Last 7 days')}</dt>
                  <dd>{usd(week(a.id)?.costUsd)}</dd>
                </>
              )}
            </dl>
            {recent(a.id).length > 0 && (
              <div className="agent-recent">
                <span>{t('Zuletzt', 'Recently')}</span>
                {recent(a.id).map((r) => (
                  <div key={r.key} className={r.running ? 'is-running' : ''}>
                    <strong title={r.key}>{sessionTitle(r.label, r.key)}</strong>
                    <em>{r.running ? t('läuft', 'running') : ago(r.activityAt)}</em>
                  </div>
                ))}
              </div>
            )}
            <div className="card-actions">
              <a className="btn small" href={href('agentfiles', a.id)}>
                <FolderOpen size={13} /> {t('Dateien ansehen', 'View files')}
              </a>
              {a.workspace && (
                <a className="btn small" href={PORTABLE_HUD ? 'vscode://file/' + a.workspace.split('/').filter(Boolean).map(encodeURIComponent).join('/') + '?windowId=_blank' : vscodeLink(a.workspace)} title={a.workspace}>
                  <Code2 size={13} /> {t('In VS Code bearbeiten', 'Edit in VS Code')}
                </a>
              )}
              <a className="card-link" href={href('sessions', undefined, { agent: a.id })}>
                {t('Sitzungen ansehen ›', 'View sessions ›')}
              </a>
            </div>
          </div>
        ))}
      </div>
      <h3 className="side-title">{t('Codex und Claude', 'Codex and Claude')}</h3>
      {PORTABLE_HUD ? <CodingSessions /> : <div className="card-grid is-fit">
        {BRIDGE_AGENTS.map((a) => (
          <div key={a.slot} className="card">
            <div className="card-head">
              <span className="card-emoji">{a.emoji}</span>
              <div>
                <strong>{a.name}</strong>
                <span>{a.engine}</span>
              </div>
              <Chip tone="purple">{t('volle Rechte', 'full access')}</Chip>
            </div>
            <dl className="kv">
              <dt>{t('Läuft auf', 'Runs on')}</dt>
              <dd>{t('dem Server', 'the server')}</dd>
              <dt>{t('Gespräch', 'Conversation')}</dt>
              <dd>{t('eigenes HUD-Gespräch, getrennt von deiner App', 'own HUD conversation, separate from your app')}</dd>
              <BridgeStatus slot={a.slot} />
              <dt>{t('Kosten', 'Cost')}</dt>
              <dd>{t('über dein Abo, nicht über OpenClaw', 'through your subscription, not OpenClaw')}</dd>
            </dl>
            <div className="card-actions">
              <a className="btn small" href={vscodeLink(BRIDGE_FOLDERS[a.slot])} title={BRIDGE_FOLDERS[a.slot]}>
                <Code2 size={13} /> {t('In VS Code bearbeiten', 'Edit in VS Code')}
              </a>
              <a className="card-link" href={href('bridge', a.slot)}>
                {t('Chat öffnen ›', 'Open chat ›')}
              </a>
            </div>
          </div>
        ))}
      </div>}
    </ViewShell>
  );
}
