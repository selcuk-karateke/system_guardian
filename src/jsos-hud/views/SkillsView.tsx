import { Wrench } from 'lucide-react';
import { useState } from 'react';
import { useApi } from '../data/api';
import type { SkillsResponse } from '../data/apiTypes';
import { tr, useT } from '../ui/settings';
import { Chip, Loading, ViewShell } from './ViewShell';

/** Where a skill comes from, in words ("openclaw-workspace" → "eigener Skill"). */
const SOURCES: Record<string, [string, string]> = {
  'openclaw-workspace': ['eigener Skill', 'own skill'],
  'openclaw-bundled': ['mitgeliefert', 'bundled'],
  'openclaw-extra': ['Erweiterung', 'extension'],
  'openclaw-custodian': ['Wartung von OpenClaw', 'OpenClaw upkeep'],
  'openclaw-managed': ['installiert', 'installed'],
};
const sourceName = (s?: string) => (s && SOURCES[s] ? tr(...SOURCES[s]) : (s ?? ''));

export function SkillsView() {
  const { data, error, loading, reload, updatedAt } = useApi<SkillsResponse>('skills');
  const [tab, setTab] = useState<'skills' | 'tools'>('skills');
  const [only, setOnly] = useState(true);
  const [q, setQ] = useState('');
  const needle = q.toLowerCase();
  const skills = (data?.skills ?? []).filter((s) => (!only || (s.eligible && !s.disabled)) && (!needle || `${s.name} ${s.description}`.toLowerCase().includes(needle)));
  const groups = (data?.toolGroups ?? [])
    .map((g) => ({ ...g, tools: g.tools.filter((t) => !needle || `${t.label} ${t.description}`.toLowerCase().includes(needle)) }))
    .filter((g) => g.tools.length);
  const ready = data?.skills.filter((s) => s.eligible && !s.disabled).length;
  const toolCount = data?.toolGroups.reduce((n, g) => n + g.tools.length, 0) ?? '…';
  const t = useT();
  return (
    <ViewShell
      icon={Wrench}
      title={t('Werkzeuge & Skills', 'Tools & Skills')}
      subtitle={t(
        `${ready ?? '…'} von ${data?.skills.length ?? '…'} Skills bereit · ${toolCount} Werkzeuge`,
        `${ready ?? '…'} of ${data?.skills.length ?? '…'} skills ready · ${toolCount} tools`,
      )}
      onReload={reload} reloading={loading} updatedAt={updatedAt}
      actions={
        <>
          <div className="seg">
            <button className={tab === 'skills' ? 'on' : ''} onClick={() => setTab('skills')}>
              Skills
            </button>
            <button className={tab === 'tools' ? 'on' : ''} onClick={() => setTab('tools')}>
              {t('Werkzeuge', 'Tools')}
            </button>
          </div>
          <input className="view-search" placeholder={t('Filtern…', 'Filter…')} value={q} onChange={(e) => setQ(e.target.value)} />
          {tab === 'skills' && (
            <label className="toggle">
              <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> {t('nur bereite', 'ready only')}
            </label>
          )}
        </>
      }
    >
      <Loading error={error} loading={loading && !data} />
      {tab === 'skills' ? (
        <div className="card-grid small">
          {skills.map((s) => (
            <div key={s.name} className={`card is-static ${s.eligible && !s.disabled ? '' : 'is-muted'}`}>
              <div className="card-head">
                <span className="card-emoji">{s.emoji ?? '🧩'}</span>
                <div>
                  <strong>{s.name}</strong>
                  <span>{sourceName(s.source)}</span>
                </div>
                {s.disabled ? (
                  <Chip tone="purple">{t('aus', 'off')}</Chip>
                ) : s.eligible ? (
                  <Chip tone="green">{t('bereit', 'ready')}</Chip>
                ) : (
                  <Chip tone="amber">{t(`${s.missing} fehlt`, `${s.missing} missing`)}</Chip>
                )}
              </div>
              <p className="card-text">{s.description}</p>
            </div>
          ))}
        </div>
      ) : (
        groups.map((g) => (
          <div key={g.id} className="tool-group">
            <h3 className="side-title">
              {g.label} <span>{g.tools.length}</span>
            </h3>
            <div className="tool-list">
              {g.tools.map((t) => (
                <span key={t.id} className="tool" title={t.description}>
                  {t.label}
                </span>
              ))}
            </div>
          </div>
        ))
      )}
    </ViewShell>
  );
}
