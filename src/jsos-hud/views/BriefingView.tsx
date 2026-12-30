import { Bot, CalendarDays, Database, DollarSign, RefreshCw, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { PORTABLE_HUD } from '../data/hudIdentity';
import { apiPost, IS_DEMO, useApi } from '../data/api';
import type { CostResponse, GreetingResponse } from '../data/apiTypes';
import type { DashboardState } from '../data/types';
import { Typing } from '../ui/Composer';
import { ago, clock, dateTime, inTime, runningFor, statusTone, txt, txtDe, usd } from '../ui/format';
import { RichText } from '../ui/RichText';
import { href } from '../ui/router';
import { tr, useSettings, useT } from '../ui/settings';
import { toast } from '../ui/toast';
import { ViewShell } from './ViewShell';

/** The looked-up details by heading, each to fold open; short ones start open, long lists closed. */
function DetailSections({ markdown }: { markdown: string }) {
  const parts = markdown.split(/^#{2,3}\s+/m).filter((x) => x.trim());
  if (parts.length < 2) return <RichText text={markdown} />;
  return (
    <div className="brief-sections">
      {parts.map((part, i) => {
        const [title, ...rest] = part.split('\n');
        const body = rest.join('\n').trim();
        const items = (body.match(/^\s*[-*]\s/gm) ?? []).length;
        return (
          <details key={i} className="brief-section" open={items <= 3}>
            <summary>
              {title.trim()}
              {items > 0 && <em>{items}</em>}
            </summary>
            <RichText text={body} />
          </details>
        );
      })}
    </div>
  );
}

/**
 * What KIBO looked up, once for both the greeting and this page: appointments, follow-ups, GitHub and
 * news (what the HUD knows itself, like automations and costs, stands in the cards next to it). On top
 * the few sentences he says in the greeting, below everything in detail.
 */
function JarvisBrief({ g }: { g: ReturnType<typeof useApi<GreetingResponse>> }) {
  const t = useT();
  const [asked, setAsked] = useState(false);
  const {lang} = useSettings();
  if (IS_DEMO) return null;
  const preparing = asked || g.data?.preparing;
  const again = async () => {
    setAsked(true);
    try {
      await apiPost('greeting/prepare', { force: true, lang });
      g.reload();
    } catch (error) {
      toast(`${t('KIBO nicht erreichbar', 'KIBO unreachable')}: ${(error as Error).message}`);
    } finally {
      window.setTimeout(() => setAsked(false), 3000);
    }
  };
  return (
    <section className="jarvis-brief">
      <header>
        <h3>{PORTABLE_HUD ? t('Aktueller Stand','Current status') : t('Von KIBO nachgeschaut', 'Looked up by KIBO')}</h3>
        {g.data?.at ? <span>{t('Bericht vom', 'Report from')} {dateTime(g.data.at)}</span> : null}
        <div className="jarvis-brief-actions">
          <button className="btn small" onClick={again} disabled={!!preparing}>
            <RefreshCw size={13} /> {PORTABLE_HUD ? t('Termine, offene Punkte, GitHub und News prüfen','Check calendar, follow-ups, GitHub and news') : t('Neu nachschauen', 'Look again')}
          </button>
        </div>
      </header>
      {preparing && <Typing avatar="⚡" label={t('KIBO schaut nach: Termine, offene Punkte, GitHub, News…', 'KIBO is looking up appointments, follow-ups, GitHub, news…')} />}
      {g.error || g.data?.lastAttemptFailed ? <p role="status">{t('Bericht konnte nicht aktualisiert werden.', 'The report could not be refreshed.')}</p> : null}
      {g.data?.at && !g.data.fresh ? <p>{t('Gespeicherter Bericht · Angaben können veraltet sein.', 'Saved report · information may be out of date.')}</p> : null}
      {!!g.data?.details && !g.data.unavailableSources && <p>{t('Prüfstatus der einzelnen Quellen fehlt in diesem Bericht.', 'This report has no per-source status.')}</p>}
      {g.data?.details ? (
        <>
          {g.data.spoken.trim() && <p className="brief-spoken">{g.data.spoken.trim()}</p>}
          <DetailSections markdown={g.data.details} />
        </>
      ) : preparing || g.error || g.data?.lastAttemptFailed ? null : (
        <p className="briefing-foot">
          {t(
            'Noch nichts. Beim nächsten Öffnen des HUD schaut KIBO Termine, offene Punkte, GitHub und News nach, oder jetzt mit „Neu nachschauen“.',
            'Nothing yet. Next time the HUD opens, KIBO looks up appointments, follow-ups, GitHub and news, or now with “Look again”.',
          )}
        </p>
      )}
    </section>
  );
}

function greeting(name: string) {
  const h = new Date().getHours();
  const part = h >= 5 && h < 11 ? tr('Guten Morgen', 'Good morning') : h >= 11 && h < 18 ? tr('Hallo', 'Hello') : tr('Guten Abend', 'Good evening');
  return `${part}, ${name}.`;
}

/** KIBO' own briefing on top, below a local status summary straight from live data. */
export function BriefingView({ state }: { state: DashboardState }) {
  const cost = useApi<CostResponse>('cost', { days: '7' });
  const { lang } = useSettings();
  const brief = useApi<GreetingResponse>('greeting', PORTABLE_HUD ? { lang } : undefined, 10000);
  const autos = state.automations ?? [];
  const warnings = autos.filter((a) => a.enabled && statusTone(a.lastStatus) === 'amber');
  const failing = autos.filter((a) => a.enabled && /error|fail/i.test(a.lastStatus ?? ''));
  const next = autos.filter((a) => a.enabled && a.nextRunAt && a.nextRunAt > Date.now()).sort((a, b) => (a.nextRunAt ?? 0) - (b.nextRunAt ?? 0)).slice(0, 3);
  const running = autos.filter((a) => a.runningSince);
  const dateKey = new Date().toLocaleDateString('sv-SE');
  const today = cost.data?.daily.find((day) => day.date === dateKey)?.costUsd;
  const online = state.nodes.filter((n) => n.status === 'online').map((n) => n.name);
  const memory = state.core.find((c) => c.id === 'memory')?.status;
  const system = state.core.find((c) => c.id === 'system')?.status;
  const t = useT();
  return (
    <ViewShell
      icon={Sparkles}
      title={t('Lagebericht', 'Executive Briefing')}
      subtitle={t(`Systemdaten von ${clock(state.now)}`, `System snapshot at ${clock(state.now)}`)}
    >
      <div className="briefing-doc">
        <p className="briefing-lead">
          {greeting(state.operator.name)}{' '}
          {state.connection === 'live'
            ? state.alert
              ? t('Es gibt eine Störung, die deine Aufmerksamkeit braucht.', 'There is a problem that needs your attention.')
              : t('OpenClaw ist verbunden.', 'OpenClaw is connected.')
            : t('Ich habe gerade keine Verbindung zu OpenClaw, die Angaben sind der letzte Stand.', 'No connection to OpenClaw right now; this is the last known state.')}
          {!!brief.data?.unavailableSources?.length && <strong> {t('Laut Bericht nicht prüfbar', 'Unavailable in the report')}: {brief.data.unavailableSources.join(', ')}.</strong>}
        </p>
        <div className="briefing-grid">
          <div className="briefing-main">
            <JarvisBrief g={brief} />
          </div>
          <aside className="briefing-facts">
            <a className="fact-card" href={href('sessions')}>
              <span className="fact-head">
                <Bot size={15} /> {t('Agenten', 'Agents')}
              </span>
              <strong className={state.lanesRunning ? 'is-busy' : ''}>
                {state.lanesRunning ? t(`${state.lanesRunning} arbeiten gerade`, `${state.lanesRunning} working now`) : t('Alle bereit', 'All ready')}
              </strong>
              <span>
                {t(`${state.memory.activeSessions} in 24 h aktiv · ${state.sessionsOpen} insgesamt`, `${state.memory.activeSessions} active in 24 h · ${state.sessionsOpen} in total`)}
              </span>
            </a>
            <a className="fact-card" href={href('cron')}>
              <span className="fact-head">
                <CalendarDays size={15} /> {t('Automationen', 'Cron jobs')}
              </span>
              <strong className={failing.length ? 'is-bad' : warnings.length || (system && txtDe(system) !== 'Optimal') ? '' : 'is-good'}>
                {failing.length ? t(`${failing.length} mit Fehler`, `${failing.length} failing`) : warnings.length ? t(`${warnings.length} mit Hinweis`, `${warnings.length} with warnings`) : system && txtDe(system) !== 'Optimal' ? txt(system) : autos.length ? t('Keine gemeldeten Fehler', 'No reported failures') : t('Keine Laufdaten', 'No run data')}
              </strong>
              {running.map((a) => (
                <span key={a.id}>
                  <b>{a.name}</b> {t(`läuft ${ago(a.runningSince).replace('vor', 'seit')}`, runningFor(a.runningSince))}
                </span>
              ))}
              {failing.map((a) => (
                <span key={a.id} className="is-error">
                  <b>{a.name}</b> {t('zuletzt fehlgeschlagen', 'failed last time')} ({ago(a.lastRunAt)})
                </span>
              ))}
              {next.map((a) => (
                <span key={a.id}>
                  {clock(a.nextRunAt)} · <b>{a.name}</b> {inTime(a.nextRunAt)}
                </span>
              ))}
              {(failing.length > 0 || warnings.length > 0) && system && txtDe(system) !== 'Optimal' && (
                <span>
                  {t('Hinweis', 'Note')}: {txt(system)}
                </span>
              )}
            </a>
            <a className="fact-card" href={href('cost')}>
              <span className="fact-head">
                <DollarSign size={15} /> {t('Kosten', 'Costs')}
              </span>
              <strong>{usd(today)}</strong>
              <span>{t(`heute · ${usd(cost.data?.totals.costUsd)} in 7 Tagen`, `today · ${usd(cost.data?.totals.costUsd)} in 7 days`)}</span>
            </a>
            <a className="fact-card" href={href('nodes')}>
              <span className="fact-head">
                <Database size={15} /> {t('Gedächtnis und Geräte', 'Memory and nodes')}
              </span>
              <strong>{memory === undefined ? '—' : txt(memory)}</strong>
              <span>{online.length ? t(`online: ${online.join(', ')}`, `online: ${online.join(', ')}`) : t('keine Geräte online', 'no devices online')}</span>
            </a>
          </aside>
        </div>
      </div>
    </ViewShell>
  );
}
