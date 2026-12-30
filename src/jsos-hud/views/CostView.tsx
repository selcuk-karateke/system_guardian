import { DollarSign } from 'lucide-react';
import { useState } from 'react';
import { useApi } from '../data/api';
import type { AgentInfo, CostResponse } from '../data/apiTypes';
import { num, usd } from '../ui/format';
import { useT } from '../ui/settings';
import { Loading, ViewShell } from './ViewShell';
import { Hint } from '../ui/Hint';
import { modelName, providerName, toolWord } from '../ui/words';

interface Share {
  key: string;
  label: string;
  sub?: string;
  costUsd: number;
  tokens: number;
}

/** One list of the split: the bar is the share of use (subscription models cost $0 but still count). */
function ShareList({ title, rows }: { title: string; rows: Share[] }) {
  const t = useT();
  const max = Math.max(1, ...rows.map((r) => r.tokens));
  const total = rows.reduce((s, r) => s + r.tokens, 0);
  return (
    <section className="cost-share">
      <h3 className="side-title">{title}</h3>
      {rows.length === 0 && <div className="cost-empty">{t('Keine Daten', 'No data')}</div>}
      {rows.map((r) => (
        <div key={r.key} className="cost-row">
          <div className="cost-row-head">
            <strong title={r.label}>{r.label}</strong>
            <span>{usd(r.costUsd)}</span>
          </div>
          <div className="cost-row-bar">
            <i style={{ width: `${Math.max(1.5, (r.tokens / max) * 100)}%` }} />
          </div>
          <em>{r.sub ?? t(`${Math.round((r.tokens / Math.max(1, total)) * 100)} % der Nutzung`, `${Math.round((r.tokens / Math.max(1, total)) * 100)} % of use`)}</em>
        </div>
      ))}
    </section>
  );
}

/** The tools in words, the same meaning counted together ("exec" and "bash" are both "ran commands"). */
function doing(tools: { name: string; count: number }[]) {
  const byWord = new Map<string, number>();
  for (const x of tools) byWord.set(toolWord(x.name), (byWord.get(toolWord(x.name)) ?? 0) + x.count);
  return [...byWord].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
}

export function CostView() {
  const [days, setDays] = useState(14);
  const { data, error, loading, reload, updatedAt } = useApi<CostResponse>('cost', { days: String(days) }, 300_000);
  const agents = useApi<{ agents: AgentInfo[] }>('agents', undefined, 300_000);
  const agentName = (id: string) => {
    const a = agents.data?.agents.find((x) => x.id === id);
    return a ? `${a.emoji ?? ''} ${a.name}`.trim() : id;
  };
  const split = data?.breakdown;
  const max = Math.max(0.01, ...(data?.daily ?? []).map((d) => d.costUsd));
  const avg = data?.daily.length ? data.totals.costUsd / data.daily.length : undefined;
  const t = useT();
  return (
    <ViewShell
      icon={DollarSign}
      title={t('Kosten', 'Costs')}
      subtitle={t(
        `${usd(data?.totals.costUsd)} in ${days} Tagen · Ø ${usd(avg)} pro Tag`,
        `${usd(data?.totals.costUsd)} in ${days} days · avg ${usd(avg)} per day`,
      )}
      onReload={reload} reloading={loading} updatedAt={updatedAt}
      actions={
        <div className="seg">
          {[7, 14, 30].map((d) => (
            <button key={d} className={days === d ? 'on' : ''} onClick={() => setDays(d)}>
              {t(`${d} T`, `${d} d`)}
            </button>
          ))}
        </div>
      }
    >
      <Loading error={error} loading={loading && !data} />
      <div className="bars">
        {data?.daily.map((d) => (
          <div key={d.date} className="bar" title={`${d.date}: ${usd(d.costUsd)}`}>
            <span className="bar-value">{d.costUsd > 0 ? usd(d.costUsd) : ''}</span>
            <i style={{ height: `${Math.max(2, (d.costUsd / max) * 100)}%` }} />
            <span className="bar-label">{d.date.slice(5).split('-').reverse().join(t('.', '/'))}</span>
          </div>
        ))}
      </div>
      {split && (
        <div className="cost-split">
          <ShareList
            title={t('Nach Modell', 'By model')}
            rows={split.byModel.map((m) => ({
              key: `${m.provider}/${m.model}`,
              label: modelName(m.model),
              sub: [providerName(m.provider), t(`${num(m.calls)} Anfragen`, `${num(m.calls)} requests`)].filter(Boolean).join(' · '),
              costUsd: m.costUsd,
              tokens: m.tokens,
            }))}
          />
          <ShareList
            title={t('Nach Agent', 'By agent')}
            rows={split.byAgent.map((a) => ({ key: a.agentId, label: agentName(a.agentId), costUsd: a.costUsd, tokens: a.tokens }))}
          />
          <section className="cost-share">
            <h3 className="side-title">
              {t('Was die Agenten am meisten tun', 'What the agents do most')} <span>{t(`in ${split.sessions} Sitzungen`, `in ${split.sessions} sessions`)}</span>
            </h3>
            {split.tools.length === 0 && <div className="cost-empty">{t('Keine Daten', 'No data')}</div>}
            {doing(split.tools).map((tool) => (
              <div key={tool.name} className="cost-tool">
                <span className="cost-tool-name">{tool.name}</span>
                <span>{num(tool.count)}×</span>
              </div>
            ))}
          </section>
        </div>
      )}
      <Hint id="cost-note">
        {t(
          'Die Beträge schätzt OpenClaw je Modell. Was über ein Abo läuft, etwa ChatGPT oder Codex, kann als 0 $ erscheinen.',
          'Amounts from OpenClaw billing (estimated cost per model). Subscription models like ChatGPT/Codex may show as $0.',
        )}
      </Hint>
    </ViewShell>
  );
}
