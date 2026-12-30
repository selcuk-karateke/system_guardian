import { Layers } from 'lucide-react';
import { useApi } from '../data/api';
import type { AgentInfo, CostResponse, ProvidersResponse } from '../data/apiTypes';
import { inTime, usd } from '../ui/format';
import { useT } from '../ui/settings';
import { modelName, stateWord, windowName } from '../ui/words';
import { Chip, Loading, ViewShell } from './ViewShell';

const NAMES: Record<string, string> = { anthropic: 'Claude', openai: 'OpenAI', google: 'Google', ollama: 'Ollama' };

/** How the HUD is signed in with a provider, in words. */
const ACCESS: Record<string, [string, string]> = { token: ['API-Schlüssel', 'API key'], api_key: ['API-Schlüssel', 'API key'], oauth: ['Anmeldung mit deinem Konto', 'sign-in with your account'] };

/** "openai/gpt-6-sol" → "openai". */
const providerOf = (model?: string) => model?.split('/')[0];

export function ProvidersView() {
  const { data, error, loading, reload, updatedAt } = useApi<ProvidersResponse>('providers', undefined, 60_000);
  const agents = useApi<{ agents: AgentInfo[] }>('agents', undefined, 300_000);
  const cost = useApi<CostResponse>('cost', { days: '7' }, 300_000);
  const t = useT();
  // Which agents run on a provider, as main model or as fallback.
  const usedBy = (id: string) =>
    (agents.data?.agents ?? []).flatMap((a) =>
      providerOf(a.model) === id ? [`${a.name} (${t('Hauptmodell', 'main model')})`] : a.fallbacks.some((f) => providerOf(f) === id) ? [`${a.name} (${t('Ersatz', 'fallback')})`] : [],
    );
  const models = (id: string) => (cost.data?.breakdown?.byModel ?? []).filter((m) => m.provider === id);
  return (
    <ViewShell
      icon={Layers}
      title={t('KI-Modelle', 'LLM Status')}
      subtitle={t('Anmeldung und Verbrauch je Anbieter · ändern kannst du das in OpenClaw', 'Sign-in and usage per provider · change it in OpenClaw')}
      onReload={reload} reloading={loading} updatedAt={updatedAt}
    >
      <Loading error={error} loading={loading && !data} />
      <div className="card-grid is-fit">
        {data?.providers.map((p) => {
          const ok = /^(ok|static)$/.test(p.status ?? '');
          return (
            <div key={p.id} className="card is-static">
              <div className="card-head">
                <span className="llm-mark">{(NAMES[p.id] ?? p.name)[0]}</span>
                <div>
                  <strong>{NAMES[p.id] ?? p.name}</strong>
                  <span>{p.id === 'anthropic' ? 'Anthropic' : t('Anbieter', 'Provider')}</span>
                </div>
                <Chip tone={ok ? 'green' : 'amber'}>{ok ? t('angemeldet', 'signed in') : stateWord(p.status)}</Chip>
              </div>
              <dl className="kv">
                {p.profiles.map((x, i) => (
                  <div key={i} className="kv-row">
                    <dt>{p.profiles.length > 1 ? `${t('Zugang', 'Access')} ${i + 1}` : t('Zugang', 'Access')}</dt>
                    <dd>
                      {x.type && ACCESS[x.type] ? t(...ACCESS[x.type]) : x.type} · {/^(ok|static)$/.test(x.status ?? '') ? t('gültig', 'valid') : stateWord(x.status)}
                    </dd>
                  </div>
                ))}
              </dl>
              {(usedBy(p.id).length > 0 || models(p.id).length > 0) && (
                <dl className="kv">
                  <dt>{t('Genutzt von', 'Used by')}</dt>
                  <dd>{usedBy(p.id).join(', ') || t('nur wenn du es im Chat auswählst', 'only when you pick it in a chat')}</dd>
                  {models(p.id).length > 0 && (
                    <>
                      <dt>{t('Letzte 7 Tage', 'Last 7 days')}</dt>
                      <dd>
                        {usd(models(p.id).reduce((s, m) => s + m.costUsd, 0))} ·{' '}
                        {models(p.id)
                          .map((m) => modelName(m.model))
                          .join(', ')}
                      </dd>
                    </>
                  )}
                </dl>
              )}
              {usedBy(p.id).length === 0 && models(p.id).length === 0 && (
                <dl className="kv">
                  <dt>{t('Genutzt von', 'Used by')}</dt>
                  <dd>{t('gerade von niemandem', 'nobody right now')}</dd>
                </dl>
              )}
              {p.windows.map((w, i) => (
                <div key={i} className="quota">
                  <span>{windowName(w.label)}</span>
                  <span className="quota-bar">
                    <i style={{ width: `${Math.min(100, w.usedPct ?? 0)}%` }} />
                  </span>
                  <span>
                    {w.usedPct !== undefined ? t(`${Math.round(w.usedPct)} % verbraucht`, `${Math.round(w.usedPct)} % used`) : '—'}
                    {w.resetsAt ? ` · ${t('wieder frei', 'resets')} ${inTime(w.resetsAt)}` : ''}
                  </span>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </ViewShell>
  );
}
