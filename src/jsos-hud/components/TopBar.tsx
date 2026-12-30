import { useEffect, useState } from 'react';
import { History, Settings, TriangleAlert } from 'lucide-react';
import type { DashboardState } from '../data/types';
import { txt } from '../ui/format';
import { href, useRoute } from '../ui/router';
import { useSettings, useT } from '../ui/settings';

const dateFmt = {
  de: new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  en: new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
};
const timeFmt = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });


export function TopBar({ state }: { state: DashboardState }) {
  const [now, setNow] = useState(() => new Date());
  const settings = useSettings();
  const t = useT();
  const route = useRoute();
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);
  // The gateway only shows up here when something is wrong with it.
  const gateway = state.core.find((c) => c.id === 'gateway');
  const gatewayDown = state.connection === 'offline' || gateway?.tone === 'red';

  return (
    <header className="topbar">
      {gatewayDown ? (
        <a className="gw-warn" href={href('core')} title={t('Zum KI-Kern', 'Open AI Core')}>
          <TriangleAlert size={15} strokeWidth={2} />
          {state.connection === 'offline' ? t('OpenClaw nicht erreichbar', 'OpenClaw unreachable') : `OpenClaw: ${txt(gateway?.status)}`}
        </a>
      ) : (
        <span />
      )}

      <div className="clock">
        <div className="clock-date">{dateFmt[settings.lang].format(now)}</div>
        <div className="clock-time">{timeFmt.format(now)}</div>
      </div>

      <div className="top-right">
        {route.view === 'home' && <a className="btn small visit-link" href={href('visits')}>
          <History size={15} />{t('Seit deinem letzten Besuch', 'Since your last visit')}
        </a>}
        <a
          className={`icon-btn ${route.view === 'settings' ? 'is-open' : ''}`}
          href={href('settings')}
          aria-label={t('Einstellungen', 'Settings')}
          title={t('Einstellungen', 'Settings')}
        >
          <Settings size={16} strokeWidth={1.7} />
        </a>
      </div>
    </header>
  );
}
