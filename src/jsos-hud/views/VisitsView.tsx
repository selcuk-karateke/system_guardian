import { History } from 'lucide-react';
import { PORTABLE_HUD } from '../data/hudIdentity';
import { useSyncExternalStore } from 'react';
import { useApi } from '../data/api';
import { visitEvents, type VisitReport } from '../data/visits';
import { txt } from '../ui/format';
import { href } from '../ui/router';
import { locale, useT } from '../ui/settings';
import { markVisitSeen, subscribeVisit, visitSnapshot } from '../ui/visitClock';
import { tagWord } from '../ui/words';
import { Loading, ViewShell } from './ViewShell';

const when = (time: number) => new Date(time).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' });

export function VisitsView() {
  const t = useT();
  const { visit, stored } = useSyncExternalStore(subscribeVisit, visitSnapshot);
  const { data, error, loading, reload, updatedAt } = useApi<VisitReport>('visits', undefined, 10_000);
  const since = visit?.since ?? visit?.started;
  const events = data && since !== undefined ? visitEvents(data.items, since) : [];
  const jobs = data && since !== undefined ? data.completed.filter(j => j.at > since).sort((a, b) => b.at - a.at) : [];
  return (
    <ViewShell icon={History} title={t('Seit deinem letzten Besuch', 'Since your last visit')}
      subtitle={since === undefined ? undefined : visit?.since
        ? t(`Ab ${when(since)}`, `Since ${when(since)}`)
        : t(`Erster Besuch in diesem Browser · ab ${when(since)}`, `First visit in this browser · since ${when(since)}`)}
      onReload={reload} reloading={loading} updatedAt={updatedAt}
      actions={<button className="btn small" disabled={!data || !!error || !visit || data.asOf <= (visit.since ?? 0)}
        onClick={() => data && void markVisitSeen(data.asOf)}>
        {t('Stand als gesehen markieren', 'Mark this update as seen')}
      </button>}>
      <Loading error={error} loading={!data && loading} />
      {!stored && <p>{t('Der Browser kann den Zeitpunkt nur für diesen Tab merken.', 'The browser can only remember the time in this tab.')}</p>}
      {data && <>
        {!data.gatewayConnected && <p role="status">{t('OpenClaw ist getrennt. Seit dem Verbindungsabbruch können Ereignisse fehlen.', 'OpenClaw is disconnected. Events may be missing since the connection dropped.')}</p>}
        <section className="visit-section">
          <h3>{t('Wartet im War Room auf dich', 'Waiting for you in the War Room')}</h3>
          {data.approvalsUnknown ? <p>{t('Freigaben nicht abrufbar.', 'Approvals unavailable.')}</p> : data.approvals.length ? <ul>{data.approvals.map((a,i) => <li key={a.agent + i}>
            <a href={href('warroom')}>{a.agent === 'ADMIN' ? 'Codex' : a.agent === 'CLAUDE' ? 'Claude' : a.agent}
              {' · '}{t('Freigabe ansehen', 'Review approval')}</a>
          </li>)}</ul> : <p>{t('Der War Room meldet aktuell keine offene Freigabe.', 'The War Room currently reports no pending approvals.')}</p>}
        </section>
        {since !== undefined && <>
          <section className="visit-section">
            <h3>{t('Erledigte Aufträge im aktuellen War Room', 'Completed jobs in the current War Room')}</h3>
            {jobs.length ? <ul>{jobs.map(j => <li key={j.id}>
              <a href={href('warroom')}>{j.title || t('War-Room-Auftrag', 'War Room job')}</a><small>{when(j.at)}</small>
            </li>)}</ul> : <p>{t('Für diesen Zeitraum ist kein erledigter Auftrag verzeichnet.', 'No completed jobs are recorded for this period.')}</p>}
            {data.jobLimitAt !== null && since < data.jobLimitAt && <p>{t('Das Auftragsjournal hält die letzten 80 beendeten Aufträge. Frühere können fehlen.', 'The job journal retains the last 80 finished jobs. Earlier jobs may be missing.')}</p>}
          </section>
          <section className="visit-section">
            <h3>{PORTABLE_HUD ? t('Aktuelle Sitzungen und Automationen', 'Recent sessions and automation runs') : t('Beobachtete Ereignisse', 'Observed events')}</h3>
            {!PORTABLE_HUD && data.startedAt > since && <p>{t(`Der HUD-Dienst startete am ${when(data.startedAt)} neu. Davor sind nur einzeln übernommene Einträge verfügbar.`,
              `The HUD service restarted at ${when(data.startedAt)}. Only individual imported entries may remain from before then.`)}</p>}
            {!PORTABLE_HUD && data.droppedThrough > since && <p>{t('Der Feed-Puffer ist vollgelaufen. Ältere Ereignisse fehlen.', 'The feed buffer filled up. Some older events are missing.')}</p>}
            {events.length ? <ul>{events.map(({ item, count }) => <li key={item.id}>
              <a href={item.target ? href(item.target.view, item.target.id) : href('feed', item.id, { at: String(item.at) })}>
                {txt(item.title)}{count > 1 && ` ×${count}`}</a>
              <small>{when(item.at)} · {tagWord(item.tag)} · {txt(item.sub)}</small>
            </li>)}</ul> : <p>{t('Seit diesem Zeitpunkt ist kein Ereignis im verfügbaren Feed verzeichnet.', 'No events since this time are recorded in the available feed.')}</p>}
          </section>
        </>}
      </>}
      <p className="visit-help">{t('Weitere Tabs und Neuladen zählen zum selben Besuch. Nach 30 Minuten ohne sichtbares HUD beginnt ein neuer Besuch. „Als gesehen“ setzt den Rückblick auf den angezeigten Stand.',
        'Other tabs and reloads share this visit. A new visit starts after 30 minutes without a visible HUD. Marking an update as seen moves the starting point to the displayed update.')}</p>
    </ViewShell>
  );
}
