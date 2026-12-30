import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, Crosshair, MapPin, Search, Sun, Sunrise, Sunset, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Connection, NodeInfo } from '../data/types';
import { currentPlace, DEFAULT_PLACE, describe, placeFromGps, placeLabel, searchPlaces, setPlace, useWeather } from '../data/weather';
import { PORTABLE_HUD } from '../data/hudIdentity';
import { clock, txt } from '../ui/format';
import { href } from '../ui/router';
import { locale, tr, useT, type Place } from '../ui/settings';

// What opens from the bottom bar's left side: the weather, the place for it, and the network.

export function weatherIcon(code: number): LucideIcon {
  if (code === 0) return Sun;
  if (code <= 2) return CloudSun;
  if (code === 3) return Cloud;
  if (code <= 48) return CloudFog;
  if (code <= 57) return CloudDrizzle;
  if (code <= 67 || (code >= 80 && code <= 82)) return CloudRain;
  // Snow (71–77) and snow showers (85–86); rain showers were caught above.
  if (code <= 86) return CloudSnow;
  return CloudLightning;
}

const dayName = (date: string, i: number) =>
  i === 0 ? tr('Heute', 'Today') : new Date(`${date}T12:00:00`).toLocaleDateString(locale(), { weekday: 'short' }).replace('.', '');

/** Now, the next 12 hours and the next days, for the chosen place. */
export function WeatherView() {
  const t = useT();
  const w = useWeather();
  if (!w) return <div className="env-pop weather-pop"><p className="pop-empty">{t('Wetter wird geladen…', 'Loading the weather…')}</p></div>;
  const Icon = weatherIcon(w.code);
  const low = Math.min(...w.days.map((d) => d.min));
  const high = Math.max(...w.days.map((d) => d.max));
  const span = Math.max(1, high - low);
  return (
    <div className="env-pop weather-pop">
      <header className="weather-now">
        <Icon size={46} strokeWidth={1.4} />
        <strong>{w.temp}°</strong>
        <div>
          <b>{t(...describe(w.code))}</b>
          <span>
            {t(`gefühlt ${w.feels}°`, `feels like ${w.feels}°`)} · {t(`Wind ${w.wind} km/h`, `wind ${w.wind} km/h`)} · {t(`Luftfeuchte ${w.humidity} %`, `humidity ${w.humidity} %`)}
          </span>
          <span>
            {t(`heute ${w.min}° bis ${w.max}°`, `today ${w.min}° to ${w.max}°`)}
            {w.rain >= 10 ? t(` · Regen ${w.rain} %`, ` · rain ${w.rain} %`) : ''}
            {w.sunrise && (
              <>
                {' · '}
                <Sunrise size={12} /> {w.sunrise} <Sunset size={12} /> {w.sunset}
              </>
            )}
          </span>
        </div>
        <em>
          <MapPin size={13} /> {placeLabel(currentPlace())}
        </em>
      </header>

      <div className="pop-title">{t('Nächste 12 Stunden', 'Next 12 hours')}</div>
      <div className="weather-hours">
        {w.hours.map((h) => {
          const HIcon = weatherIcon(h.code);
          return (
            <div key={h.time}>
              <span>{h.time}</span>
              <HIcon size={20} strokeWidth={1.5} />
              <strong>{h.temp}°</strong>
              <em className={h.rain >= 30 ? 'is-wet' : ''}>{h.rain >= 10 ? `${h.rain} %` : ''}</em>
            </div>
          );
        })}
      </div>

      <div className="pop-title">{t('Nächste Tage', 'Next days')}</div>
      <div className="weather-days">
        {w.days.map((d, i) => {
          const DIcon = weatherIcon(d.code);
          return (
            <div key={d.date}>
              <span>{dayName(d.date, i)}</span>
              <DIcon size={20} strokeWidth={1.5} />
              <em className={d.rain >= 30 ? 'is-wet' : ''}>{d.rain >= 10 ? `${d.rain} %` : ''}</em>
              <b>{d.min}°</b>
              <i className="weather-range">
                <i style={{ left: `${((d.min - low) / span) * 100}%`, right: `${((high - d.max) / span) * 100}%` }} />
              </i>
              <strong>{d.max}°</strong>
            </div>
          );
        })}
      </div>
      <p className="env-foot">{t(`Aktualisiert ${clock(w.at)}`, `Updated ${clock(w.at)}`)}</p>
    </div>
  );
}

/** Choose the place for the weather: this device's location (GPS) or a town by name. */
export function PlacePicker({ close }: { close: () => void }) {
  const t = useT();
  const place = currentPlace();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Place[]>([]);
  const [busy, setBusy] = useState<'gps' | 'search' | null>(null);
  const [error, setError] = useState<string>();

  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) {
      setHits([]);
      return;
    }
    const timer = window.setTimeout(() => {
      setBusy('search');
      searchPlaces(query)
        .then((list) => {
          setHits(list);
          setError(list.length ? undefined : tr('Nichts gefunden.', 'Nothing found.'));
        })
        .catch(() => setError(tr('Suche gerade nicht erreichbar.', 'Search not reachable right now.')))
        .finally(() => setBusy(null));
    }, 350);
    return () => window.clearTimeout(timer);
  }, [q]);

  const choose = (p: Place | null) => {
    setPlace(p);
    close();
  };

  return (
    <div className="env-pop place-pop">
      <div className="pop-title">{t('Ort für das Wetter', 'Place for the weather')}</div>
      <p className="place-now">
        <MapPin size={14} /> {placeLabel(place)}
        {place.gps && <em>GPS</em>}
      </p>
      {PORTABLE_HUD && <p className="env-foot">{t('Die Ortssuche nutzt Open-Meteo. Bei GPS gehen gerundete Koordinaten an OpenStreetMap und Open-Meteo.', 'City search uses Open-Meteo. GPS sends rounded coordinates to OpenStreetMap and Open-Meteo.')}</p>}
      <button
        type="button"
        className="pop-item place-gps"
        disabled={busy === 'gps'}
        onClick={() => {
          setBusy('gps');
          setError(undefined);
          placeFromGps()
            .then(choose)
            .catch((e: Error) => setError(e.message))
            .finally(() => setBusy(null));
        }}
      >
        <Crosshair size={16} />
        <span>
          <strong>{busy === 'gps' ? t('Suche Standort…', 'Finding location…') : t('Mein Standort (GPS)', 'My location (GPS)')}</strong>
          <span>{t('Fragt dieses Gerät nach seinem Standort.', 'Asks this device where it is.')}</span>
        </span>
      </button>
      <label className="place-search">
        <Search size={14} />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Stadt suchen…', 'Search a town…')} />
      </label>
      {hits.map((p) => (
        <button key={`${p.lat},${p.lon}`} type="button" className="pop-item" onClick={() => choose(p)}>
          <MapPin size={14} />
          <span>
            <strong>{placeLabel(p)}</strong>
            {p.region && <span>{p.region}</span>}
          </span>
        </button>
      ))}
      {busy === 'search' && <p className="env-foot">{t('Suche…', 'Searching…')}</p>}
      {error && <p className="env-foot is-error">{error}</p>}
      {(place.lat !== DEFAULT_PLACE.lat || place.lon !== DEFAULT_PLACE.lon) && (
        <button type="button" className="link-btn" onClick={() => choose(null)}>
          {PORTABLE_HUD ? t('Ort entfernen', 'Remove place') : t(`Zurück auf ${placeLabel(DEFAULT_PLACE)}`, `Back to ${placeLabel(DEFAULT_PLACE)}`)}
        </button>
      )}
    </div>
  );
}

/** How the HUD is connected: Tailscale, the bridge to the gateway, and the devices. */
export function NetworkView({ network, connection, nodes }: { network: string; connection?: Connection; nodes: NodeInfo[] }) {
  const t = useT();
  const vps = nodes.find((n) => n.id === 'vps');
  const live = connection === 'live';
  const row = (n: NodeInfo) => (
    <div key={n.id} className={`node-row is-${n.status}`}>
      <span className="dot" />
      <div>
        <strong>{n.name}</strong>
        <span>{txt(n.detail)}</span>
      </div>
      <em>{n.metric !== undefined ? txt(n.metric) : n.status === 'offline' ? 'offline' : `${n.ping} ms`}</em>
    </div>
  );
  return (
    <div className="env-pop net-pop">
      <div className="net-cols">
        <div>
          <div className="pop-title">{t('Netzwerk', 'Network')}</div>
          <div className="net-rows">
            <div className="node-row is-online">
              <span className="dot" />
              <div>
                <strong>Tailscale</strong>
                <span>{t('Privates Netz zwischen deinen Geräten', 'Private network between your devices')}</span>
              </div>
              <em>{network}</em>
            </div>
            <div className={`node-row ${live ? 'is-online' : 'is-offline'}`}>
              <span className="dot" />
              <div>
                <strong>{t('HUD ↔ OpenClaw', 'HUD ↔ OpenClaw')}</strong>
                <span>{t('Verbindung dieses HUDs', 'This HUD connection')}</span>
              </div>
              <em>{live ? (vps && vps.status === 'online' && vps.ping > 0 ? `${vps.ping} ms` : t('verbunden', 'connected')) : connection === 'offline' ? t('getrennt', 'disconnected') : t('verbinde…', 'connecting…')}</em>
            </div>
          </div>
        </div>
        <div>
          <div className="pop-title">{t('Geräte', 'Nodes')}</div>
          <div className="net-rows">{nodes.map(row)}</div>
        </div>
      </div>
      <a className="pop-foot" href={href('nodes')}>
        {t('Zur Geräte-Seite', 'Open the nodes page')}
      </a>
    </div>
  );
}
