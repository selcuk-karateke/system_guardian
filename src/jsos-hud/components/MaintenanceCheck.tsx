import { useEffect, useRef, useState } from 'react';
import { apiGet, apiPost, IS_DEMO } from '../data/api';
import type { GraphStatus } from '../data/apiTypes';
import { dateTime } from '../ui/format';
import { useT } from '../ui/settings';

interface Check {
  at: number;
  connection: 'ok' | 'failed' | 'offline';
  search: 'ok' | 'failed' | 'limited' | 'skipped' | 'empty' | 'unreadable';
  graph: GraphStatus;
}

// Only the last diagnostic summary is kept while the operator is using this tab.
let previous: Check | undefined;

export function MaintenanceCheck() {
  const t = useT();
  const [result, setResult] = useState(previous);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  function remember(value: Check) {
    previous = value;
    setResult(value);
  }

  async function run(rebuild = false) {
    if (request.current || (rebuild && !result)) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage('');
    try {
      if (rebuild && result) {
        const g = await apiPost<GraphStatus>('maintenance/graph', {}, controller.signal);
        if (controller.signal.aborted) return;
        remember({ ...result, graph: g });
        if (!g.building && g.builtAt === result.graph.builtAt && g.retryAfterMs > 0) {
          setMessage(t(`Erneut möglich in ${Math.ceil(g.retryAfterMs / 1000)} s.`, `Try again in ${Math.ceil(g.retryAfterMs / 1000)} s.`));
        }
      } else {
        const checked = await apiGet<Check>('maintenance', undefined, controller.signal);
        if (!controller.signal.aborted) remember(checked);
      }
    } catch (error) {
      if (!controller.signal.aborted) setMessage((error as Error).message);
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const building = result?.graph.building === true;
  useEffect(() => {
    if (!building) return;
    const controller = new AbortController();
    let timer: number;
    async function refresh() {
      try {
        const g = await apiGet<GraphStatus>('maintenance/graph', undefined, controller.signal);
        if (controller.signal.aborted) return;
        setMessage('');
        setResult(current => {
          if (!current) return current;
          previous = { ...current, graph: g };
          return previous;
        });
        if (!g.building) return;
      } catch (error) {
        if (controller.signal.aborted) return;
        setMessage((error as Error).message);
      }
      timer = window.setTimeout(refresh, 4000);
    }
    timer = window.setTimeout(refresh, 2000);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [building]);

  const statuses: Record<Check['search'], string> = {
    ok: t('Lesbarer Treffer', 'Readable result'),
    limited: t('Eingeschränkte Suchantwort', 'Limited search response'),
    empty: t('Keine Treffer für „OpenClaw“', 'No results for “OpenClaw”'),
    unreadable: t('Treffer ohne lesbaren Auszug', 'Results without readable excerpts'),
    failed: t('Abfrage fehlgeschlagen', 'Request failed'),
    skipped: t('Übersprungen · Gateway nicht bereit', 'Skipped · gateway not ready'),
  };
  const g = result?.graph;
  return (
    <section className="card is-static" aria-label={t('Wartungscheck', 'Maintenance check')}>
      <div className="card-head">
        <strong>{t('Wartungscheck', 'Maintenance check')}</strong>
        <button className="btn small" disabled={busy || building || IS_DEMO} onClick={() => void run()}>
          {busy ? t('Prüfe…', 'Checking…') : t('Jetzt prüfen', 'Check now')}
        </button>
      </div>
      {result && g && <>
        <p className="view-note">{t('Geprüft', 'Checked')} {dateTime(result.at)}</p>
        <dl className="kv">
          <dt>Gateway</dt><dd>{result.connection === 'ok' ? t('Antwortet', 'Responding') : result.connection === 'offline' ? t('Verbindung getrennt', 'Disconnected') : t('Gesundheitsprüfung fehlgeschlagen', 'Health probe failed')}</dd>
          <dt>{t('KIBO-Suche', 'KIBO search')}</dt><dd>{statuses[result.search]}</dd>
          <dt>{t('Gedächtnisgraph', 'Memory graph')}</dt>
          <dd>{g.builtAt ? t(`${g.nodes} Knoten · Stand ${dateTime(g.builtAt)}`, `${g.nodes} nodes · as of ${dateTime(g.builtAt)}`) : t('Noch kein gespeicherter Stand', 'No saved graph yet')}
            {g.building && <> · {t('Aufbau läuft', 'Building')}</>}
            {g.failed && <> · {t('Letzter Aufbau fehlgeschlagen', 'Last build failed')}</>}
            {g.limited && <> · {t('Eingeschränkte Quellen', 'Limited sources')}</>}
            {g.due && g.builtAt && !g.building ? <> · {t('Aktualisierung fällig', 'Refresh due')}</> : null}
          </dd>
        </dl>
        <button className="btn small" disabled={busy || g.building || result.connection !== 'ok'} onClick={() => void run(true)}>
          {t('Graph neu einlesen', 'Rebuild graph')}
        </button>
      </>}
      {message && <p role="status" className="view-note">{message}</p>}
    </section>
  );
}
