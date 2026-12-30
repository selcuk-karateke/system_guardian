import { CalendarDays, Play } from 'lucide-react';
import { useState } from 'react';
import { apiPost, IS_DEMO, useApi } from '../data/api';
import type { CronJob, CronRun } from '../data/apiTypes';
import { talkToJarvis } from '../data/hud';
import { PORTABLE_HUD } from '../data/hudIdentity';
import { ago, dateTime, duration, every, inTime, statusTone } from '../ui/format';
import { href } from '../ui/router';
import { useT } from '../ui/settings';
import { toast } from '../ui/toast';
import { cronText, stateWord, useAgentName } from '../ui/words';
import { Chip, Loading, ViewShell } from './ViewShell';

/** The bridge has no admin rights, so KIBO starts the job with his own cron tool; asks once before. */
function RunViaJarvis({ job }: { job: CronJob }) {
  const [step, setStep] = useState<'idle' | 'confirm' | 'sending'>('idle');
  const t = useT();
  if (IS_DEMO) return null;
  const run = async () => {
    setStep('sending');
    try {
      await talkToJarvis(
        `Bitte starte jetzt einmal außer der Reihe die Automation „${job.name}“ (Cron-Job-ID: ${job.id}) und sag mir kurz, wie es gelaufen ist.`,
      );
    } catch (error) {
      toast(`${t('KIBO nicht erreichbar', 'KIBO unreachable')}: ${(error as Error).message}`);
      setStep('idle');
    }
  };
  if (step === 'idle') {
    return (
      <button className="btn run-btn" onClick={() => setStep('confirm')}>
        <Play size={14} /> {t('Über KIBO jetzt starten', 'Run now via KIBO')}
      </button>
    );
  }
  return (
    <div className="confirm-box">
      <p>
        {t('KIBO startet', 'KIBO will run')} <b>{job.name}</b> {t('jetzt einmal außer der Reihe', 'once now, outside its schedule')}
        {job.enabled ? '' : t(' (die Automation ist gerade ausgeschaltet)', ' (the cron job is currently off)')}.{' '}
        {t('Du siehst es danach im Chat.', 'You will see the result in the chat.')}
      </p>
      <div>
        <button className="btn" onClick={() => setStep('idle')} disabled={step === 'sending'}>
          {t('Abbrechen', 'Cancel')}
        </button>
        <button className="btn is-primary" onClick={run} disabled={step === 'sending'}>
          {step === 'sending' ? t('Sende…', 'Sending…') : t('Ja, starten', 'Yes, run it')}
        </button>
      </div>
    </div>
  );
}

function RunNativeAutomation({ job, canRun, onQueued }: { job: CronJob; canRun: boolean; onQueued: () => void }) {
  const [step, setStep] = useState<'idle' | 'confirm' | 'sending' | 'queued'>('idle');
  const [error, setError] = useState(false);
  const t = useT();
  if (!job.enabled || !canRun) return null;

  const run = async () => {
    setStep('sending');
    setError(false);
    try {
      const { queued } = await apiPost<{ queued: boolean }>('cron/run', { id: job.id });
      if (!queued) throw new Error('Automation was not queued');
      setStep('queued');
      onQueued();
    } catch {
      setError(true);
      setStep('idle');
    }
  };
  if (step === 'queued') return (
    <div className="confirm-box" role="status">{t('OpenClaw hat den Lauf eingeplant.', 'OpenClaw queued the run.')}</div>
  );
  return (
    <>
      {error && <p className="view-note is-error" role="alert">
        {t('OpenClaw hat den Lauf nicht bestätigt. Prüfe die letzten Läufe und deine Berechtigungen.', 'OpenClaw did not confirm the run. Check recent runs and your permissions.')}
      </p>}
      {step === 'idle' ? (
        <button type="button" className="btn run-btn" onClick={() => setStep('confirm')}>
          <Play size={14} /> {t('Jetzt starten', 'Run now')}
        </button>
      ) : (
        <div className="confirm-box">
          <p>{t('Einmal jetzt starten?', 'Run once now?')} <strong>{job.name}</strong></p>
          <div>
            <button type="button" className="btn" onClick={() => setStep('idle')} disabled={step === 'sending'}>{t('Abbrechen', 'Cancel')}</button>
            <button type="button" className="btn is-primary" onClick={run} disabled={step === 'sending'}>
              {step === 'sending' ? t('Wird gestartet…', 'Starting…') : t('Ja, starten', 'Yes, run it')}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function CronView({ jobId }: { jobId?: string }) {
  const jobs = useApi<{ jobs: CronJob[]; canRun?: boolean }>('cron', undefined, 30_000);
  const runs = useApi<{ runs: CronRun[] }>('cron/runs', { id: jobId }, 30_000);
  const job = jobs.data?.jobs.find((j) => j.id === jobId);
  const list = [...(jobs.data?.jobs ?? [])].sort((a, b) => Number(b.enabled) - Number(a.enabled) || (a.nextRunAt ?? Infinity) - (b.nextRunAt ?? Infinity));
  const maxMs = Math.max(1, ...(runs.data?.runs ?? []).map((r) => r.durationMs ?? 0));
  const active = list.filter((j) => j.enabled).length;
  const t = useT();
  const agentName = useAgentName();
  const when = (j: CronJob) => every(j.everyMs) || cronText(j.expr) || j.scheduleKind || '—';
  return (
    <ViewShell
      icon={CalendarDays}
      title={job ? job.name : t('Automationen', 'Cron Jobs')}
      back={job ? href('cron') : href('home')}
      subtitle={
        job
          ? `${job.enabled ? t('aktiv', 'active') : t('aus', 'off')} · ${when(job)}${job.agentId ? ` · ${agentName(job.agentId)}` : ''}`
          : t(`${active} von ${list.length} Automationen aktiv`, `${active} of ${list.length} cron jobs active`)
      }
      onReload={() => {
        jobs.reload();
        runs.reload();
      }}
      reloading={jobs.loading || runs.loading}
      updatedAt={jobs.updatedAt}
    >
      <div className="split">
        {!job && (
          <div className="split-main">
            <Loading error={jobs.error} loading={jobs.loading && !jobs.data} empty={list.length === 0} />
            <div className="table">
              {list.map((j) => (
                <a key={j.id} className={`trow ${j.enabled ? '' : 'is-muted'}`} href={href('cron', j.id)}>
                  <span className={`dot tone-${statusTone(j.lastStatus)}`} />
                  <div className="row-main">
                    <strong>{j.name}</strong>
                    <span>{when(j)}{j.agentId ? ` · ${agentName(j.agentId)}` : ''}</span>
                  </div>
                  <div className="row-meta">
                    {!j.enabled && <Chip tone="purple">{t('aus', 'off')}</Chip>}
                    {j.lastStatus && <Chip tone={statusTone(j.lastStatus)}>{stateWord(j.lastStatus)}</Chip>}
                    <span>{t('zuletzt', 'last run')} {ago(j.lastRunAt)}</span>
                    <span className="row-time">{j.enabled ? inTime(j.nextRunAt) : '—'}</span>
                  </div>
                </a>
              ))}
            </div>
          </div>
        )}
        <div className="split-side">
          {job && (
            <dl className="kv big">
              <dt>{t('Nächster Lauf', 'Next run')}</dt>
              <dd>{job.enabled ? `${dateTime(job.nextRunAt)} (${inTime(job.nextRunAt)})` : t('deaktiviert', 'disabled')}</dd>
              <dt>{t('Letzter Lauf', 'Last run')}</dt>
              <dd>{`${dateTime(job.lastRunAt)} · ${stateWord(job.lastStatus)}`}</dd>
              <dt>{t('Zustellung', 'Delivery')}</dt>
              <dd>{stateWord(job.lastDelivery)}</dd>
              {job.lastError && (
                <>
                  <dt>{t('Letzter Fehler', 'Last error')}</dt>
                  <dd className="is-error">{job.lastError}</dd>
                </>
              )}
            </dl>
          )}
          {job && (PORTABLE_HUD
            ? <><RunNativeAutomation key={job.id} job={job} canRun={jobs.data?.canRun === true} onQueued={runs.reload} />{jobs.data?.canRun && <RunViaJarvis key={'agent-' + job.id} job={job} />}</>
            : <RunViaJarvis key={job.id} job={job} />)}
          <h3 className="side-title">{job ? t('Letzte Läufe', 'Recent runs') : t('Zuletzt gelaufen (alle)', 'Recent runs (all jobs)')}</h3>
          <Loading error={runs.error} loading={runs.loading && !runs.data} empty={runs.data?.runs.length === 0} />
          {!job && runs.data && <RunGroups runs={runs.data.runs} jobs={list} />}
          <div className="runs">
            {job && runs.data?.runs.map((r, i) => (
              <div key={i} className="run">
                <span className={`dot tone-${statusTone(r.status)}`} />
                <span className="run-name">{job ? dateTime(r.at) : r.jobName ?? r.jobId}</span>
                <span className="run-bar">
                  <i className={`tone-${statusTone(r.status)}`} style={{ width: `${Math.max(3, ((r.durationMs ?? 0) / maxMs) * 100)}%` }} />
                </span>
                <span className="run-meta">{duration(r.durationMs)}</span>
                {!job && <span className="run-meta">{ago(r.at)}</span>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </ViewShell>
  );
}

/** All recent runs, one line per automation: how often, whether all went well, how long on average. */
function RunGroups({ runs, jobs }: { runs: CronRun[]; jobs: CronJob[] }) {
  const t = useT();
  const agentName = useAgentName();
  // The same name twice (one per agent) gets the agent's name.
  const twice = (name: string) => jobs.filter((j) => j.name === name).length > 1;
  const label = (id: string, name: string) => {
    const agent = jobs.find((j) => j.id === id)?.agentId;
    return twice(name) && agent ? `${name} · ${agentName(agent)}` : name;
  };
  const groups = new Map<string, { id: string; name: string; count: number; failed: number; ok: number; totalMs: number; timed: number; last: number }>();
  for (const r of runs) {
    const g = groups.get(r.jobId) ?? { id: r.jobId, name: r.jobName ?? r.jobId, count: 0, failed: 0, ok: 0, totalMs: 0, timed: 0, last: 0 };
    g.count++;
    const tone = statusTone(r.status);
    if (tone === 'red') g.failed++;
    if (tone === 'green') g.ok++;
    if (r.durationMs !== undefined) {
      g.totalMs += r.durationMs;
      g.timed++;
    }
    g.last = Math.max(g.last, r.at ?? 0);
    groups.set(r.jobId, g);
  }
  const list = [...groups.values()].sort((a, b) => b.last - a.last);
  const avg = (g: (typeof list)[number]) => (g.timed ? g.totalMs / g.timed : undefined);
  const maxMs = Math.max(1, ...list.map((g) => avg(g) ?? 0));
  return (
    <div className="runs">
      {list.map((g) => (
        <a key={g.id} className="run run-group" href={href('cron', g.id)}>
          <span className={`dot tone-${g.failed ? 'red' : g.ok === g.count ? 'green' : 'amber'}`} />
          <span className="run-name">
            <strong>{label(g.id, g.name)}</strong>
            <em>
              {g.count}× · {g.failed ? t(`${g.failed} mit Fehler`, `${g.failed} failed`) : g.ok === g.count ? t('alle ok', 'all ok') : t(`${g.ok} erfolgreich`, `${g.ok} successful`)}
            </em>
          </span>
          <span className="run-bar" title={t('Durchschnittliche Dauer', 'Average duration')}>
            <i className={`tone-${g.failed ? 'red' : g.ok === g.count ? 'green' : 'amber'}`} style={{ width: `${Math.max(3, ((avg(g) ?? 0) / maxMs) * 100)}%` }} />
          </span>
          <span className="run-meta">Ø {duration(avg(g) === undefined ? undefined : Math.round(avg(g)!))}</span>
          <span className="run-meta">{ago(g.last || undefined)}</span>
        </a>
      ))}
    </div>
  );
}
