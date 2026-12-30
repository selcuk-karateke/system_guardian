import { PORTABLE_HUD } from './hudIdentity';
import { useEffect, useSyncExternalStore } from 'react';
import { getSettings, locale, setSetting, tr, type Place } from '../ui/settings';
import { IS_DEMO } from './api';

// Weather from Open-Meteo (free, no key; only the coordinates leave the page) for the place chosen in
// the bottom bar, the configured place. Refreshed every 15 minutes while the HUD is open.

export const DEFAULT_PLACE: Place = { name: '—', country: '', lat: 0, lon: 0 };
const REFRESH_MS = 15 * 60_000;
const HOURS = 12;
const DAYS = 6;

export const currentPlace = (): Place => getSettings().place ?? DEFAULT_PLACE;
export const placeLabel = (p: Place) => (p.country ? `${p.name}, ${p.country}` : p.name);

const forecastUrl = (p: Place) =>
  `https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}` +
  '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m' +
  '&hourly=temperature_2m,weather_code,precipitation_probability' +
  `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&forecast_days=${DAYS}&timezone=auto`;

export interface WeatherHour {
  /** Local time at the place, "HH:MM". */
  time: string;
  temp: number;
  code: number;
  rain: number;
}

export interface WeatherDay {
  /** Local date at the place, "YYYY-MM-DD". */
  date: string;
  min: number;
  max: number;
  code: number;
  rain: number;
}

export interface Weather {
  place: string;
  temp: number;
  feels: number;
  humidity: number;
  /** WMO weather code. */
  code: number;
  /** In German, for what KIBO says (he speaks German). */
  text: string;
  min: number;
  max: number;
  rain: number;
  wind: number;
  sunrise?: string;
  sunset?: string;
  /** The next hours and days, for the weather view in the bottom bar. */
  hours: WeatherHour[];
  days: WeatherDay[];
  at: number;
}

/** WMO weather codes in plain words, German and English. */
export function describe(code: number): [string, string] {
  if (code === 0) return ['klar', 'clear'];
  if (code <= 2) return ['leicht bewölkt', 'partly cloudy'];
  if (code === 3) return ['bedeckt', 'overcast'];
  if (code <= 48) return ['neblig', 'foggy'];
  if (code <= 57) return ['Nieselregen', 'drizzle'];
  if (code <= 67) return ['Regen', 'rain'];
  if (code <= 77) return ['Schnee', 'snow'];
  if (code <= 82) return ['Regenschauer', 'showers'];
  if (code <= 86) return ['Schneeschauer', 'snow showers'];
  return ['Gewitter', 'thunderstorm'];
}

let current: Weather | null = null;
let loading: Promise<Weather | null> | null = null;
let generation = 0;
const listeners = new Set<() => void>();
const round = (v: unknown) => (typeof v === 'number' ? Math.round(v) : NaN);

interface Forecast {
  current?: Record<string, number | string>;
  hourly?: Record<string, (number | string)[]>;
  daily?: Record<string, (number | string)[]>;
}

function parse(d: Forecast, place: Place): Weather {
  const c = d.current ?? {};
  const h = d.hourly ?? {};
  const day = d.daily ?? {};
  // The hours from now on (times are local to the place).
  const now = String(c.time ?? '').slice(0, 13);
  const times = (h.time ?? []).map(String);
  const from = Math.max(0, times.findIndex((t) => t.slice(0, 13) >= now));
  const hours = times.slice(from, from + HOURS).map((t, i) => ({
    time: t.slice(11, 16),
    temp: round(h.temperature_2m?.[from + i]),
    code: Number(h.weather_code?.[from + i] ?? -1),
    rain: round(h.precipitation_probability?.[from + i] ?? 0),
  }));
  const days = (day.time ?? []).map((date, i) => ({
    date: String(date),
    min: round(day.temperature_2m_min?.[i]),
    max: round(day.temperature_2m_max?.[i]),
    code: Number(day.weather_code?.[i] ?? -1),
    rain: round(day.precipitation_probability_max?.[i] ?? 0),
  }));
  const code = Number(c.weather_code ?? -1);
  return {
    place: place.name,
    temp: round(c.temperature_2m),
    feels: round(c.apparent_temperature),
    humidity: round(c.relative_humidity_2m),
    code,
    text: describe(code)[0],
    min: days[0]?.min ?? NaN,
    max: days[0]?.max ?? NaN,
    rain: days[0]?.rain ?? 0,
    wind: round(c.wind_speed_10m ?? 0),
    sunrise: String(day.sunrise?.[0] ?? '').slice(11, 16) || undefined,
    sunset: String(day.sunset?.[0] ?? '').slice(11, 16) || undefined,
    hours,
    days,
    at: Date.now(),
  };
}

export function loadWeather(force = false): Promise<Weather | null> {
  if (IS_DEMO || (PORTABLE_HUD && !getSettings().place)) return Promise.resolve(null);
  if (!force && current && Date.now() - current.at < REFRESH_MS) return Promise.resolve(current);
  if (loading && !force) return loading;
  const place = currentPlace();
  const mine = ++generation;
  loading = fetch(forecastUrl(place), { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
    .then((d: Forecast) => {
      // A newer request (another place chosen meanwhile) wins.
      if (mine !== generation) return current;
      current = parse(d, place);
      listeners.forEach((l) => l());
      return current;
    })
    .catch(() => current)
    .finally(() => {
      if (mine === generation) loading = null;
    });
  return loading;
}

/** Chooses the place for the weather on this device (null: clear the chosen place) and loads it. */
export function setPlace(place: Place | null): void {
  generation++;
  loading = null;
  current = null;
  setSetting('place', place ?? undefined);
  listeners.forEach(l => l());
  void loadWeather(true);
}

// Coordinates are rounded to about 100 m before they leave the page.
const coarse = (v: number) => Math.round(v * 1000) / 1000;

/** Places by name, from Open-Meteo's geocoding. */
export async function searchPlaces(query: string): Promise<Place[]> {
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=5&language=${locale().slice(0, 2)}&format=json`,
    { credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const d = (await r.json()) as { results?: { name: string; country_code?: string; admin1?: string; latitude: number; longitude: number }[] };
  return (d.results ?? []).map((x) => ({ name: x.name, country: x.country_code?.toUpperCase(), region: x.admin1, lat: coarse(x.latitude), lon: coarse(x.longitude) }));
}

/** The device's location, named by OpenStreetMap (only the rounded coordinates are sent). */
export async function placeFromGps(): Promise<Place> {
  if (!navigator.geolocation) throw new Error(tr('Dieses Gerät kennt seinen Standort nicht.', 'This device does not know its location.'));
  const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: false, timeout: 15_000, maximumAge: 10 * 60_000 }),
  ).catch((e: GeolocationPositionError) => {
    throw new Error(e.code === 1 ? tr('Standort nicht erlaubt. Erlaube ihn oben in der Adressleiste.', 'Location not allowed. Allow it in the address bar.') : tr('Standort nicht gefunden.', 'Location not found.'));
  });
  const lat = coarse(pos.coords.latitude);
  const lon = coarse(pos.coords.longitude);
  let name = tr('Mein Standort', 'My location');
  let country: string | undefined;
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=10&accept-language=${locale().slice(0, 2)}`, { credentials:'omit', referrerPolicy:'no-referrer' });
    const a = ((await r.json()) as { address?: Record<string, string> }).address ?? {};
    name = a.city ?? a.town ?? a.village ?? a.municipality ?? a.county ?? name;
    country = a.country_code?.toUpperCase();
  } catch {
    /* no name: "My location" */
  }
  return { name, country, lat, lon, gps: true };
}

/** "14° · bedeckt" / "14° · overcast" for the bottom bar, or undefined while unknown. */
export const weatherShort = (w: Weather | null) => (w && Number.isFinite(w.temp) ? `${w.temp}° · ${tr(...describe(w.code))}` : undefined);

/** One plain sentence for KIBO: "Am gewählten Ort ist es gerade 14 Grad und bedeckt, heute wird es zwischen 9 und 16 Grad, vielleicht etwas Regen." */
export function weatherSentence(w: Weather | null): string | undefined {
  if (!w || !Number.isFinite(w.temp)) return undefined;
  const range = Number.isFinite(w.min) && Number.isFinite(w.max) ? `, heute wird es zwischen ${w.min} und ${w.max} Grad` : '';
  const rain = w.rain >= 80 ? ', und es wird regnen' : w.rain >= 50 ? ', wahrscheinlich gibt es Regen' : w.rain >= 25 ? ', vielleicht etwas Regen' : '';
  return `In ${w.place} ist es gerade ${w.temp} Grad und ${w.text}${range}${rain}.`;
}

export function useWeather(): Weather | null {
  useEffect(() => {
    void loadWeather();
    const t = window.setInterval(() => void loadWeather(true), REFRESH_MS);
    return () => window.clearInterval(t);
  }, []);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => current,
  );
}
