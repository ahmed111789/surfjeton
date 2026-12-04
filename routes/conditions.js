import { send, searchParams, methodNotAllowed } from '../lib/http.js';
import { findSpot } from '../lib/spots.js';

// Conditions en direct pour un spot : vagues, vent, air, ciel, marée, pluie sur 48 h.
// Appel fait par notre serveur (la position de l'utilisateur n'est jamais transmise),
// puis mis en cache 15 minutes par le CDN.

const round = (v, d = 1) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function tideFrom(hourly, nowIso) {
  if (!hourly?.sea_level_height_msl) return null;
  const hourNow = nowIso.slice(0, 13);
  const i0 = Math.max(0, hourly.time.findIndex((t) => t.slice(0, 13) === hourNow));
  const levels = hourly.sea_level_height_msl.slice(i0, i0 + 25).map((v) => round(v, 2));
  const times = hourly.time.slice(i0, i0 + 25).map((t) => t.slice(11, 16));
  if (levels.length < 4 || levels[0] == null) return null;
  let next = null;
  for (let i = 1; i < levels.length - 1; i++) {
    if (levels[i] > levels[i - 1] && levels[i] >= levels[i + 1]) { next = { type: 'haute', time: times[i] }; break; }
    if (levels[i] < levels[i - 1] && levels[i] <= levels[i + 1]) { next = { type: 'basse', time: times[i] }; break; }
  }
  return { times, levels, next };
}

export async function live(spot) {
  const [f, m] = await Promise.all([
    getJson(`https://api.open-meteo.com/v1/forecast?latitude=${spot.lat}&longitude=${spot.lng}`
      + '&current=temperature_2m,wind_speed_10m,wind_direction_10m,weather_code&hourly=precipitation&past_hours=48&forecast_hours=1&timezone=Europe%2FParis'),
    // Le point marin est décalé de 4 km vers le large pour tomber en mer.
    getJson(`https://marine-api.open-meteo.com/v1/marine?latitude=${spot.lat}&longitude=${round(spot.lng - 0.04, 3)}`
      + '&current=wave_height,wave_period,sea_surface_temperature&hourly=sea_level_height_msl&forecast_days=2&timezone=Europe%2FParis').catch(() => null)
  ]);
  const rain = (f.hourly?.precipitation || []).slice(0, 48).reduce((s, v) => s + (v || 0), 0);
  return {
    source: 'Open-Meteo',
    weather: { t: round(f.current?.temperature_2m), ws: round(f.current?.wind_speed_10m, 0), wd: f.current?.wind_direction_10m ?? null, code: f.current?.weather_code ?? null },
    rain48: round(rain),
    waves: m ? { h: round(m.current?.wave_height), period: round(m.current?.wave_period, 0), sst: round(m.current?.sea_surface_temperature) } : null,
    tide: m ? tideFrom(m.hourly, m.current?.time || f.current?.time || '') : null
  };
}

export function simulated() {
  const levels = Array.from({ length: 25 }, (_, i) => round(1.6 * Math.sin(((i + 2) / 12.4) * 2 * Math.PI), 2));
  const now = new Date();
  const times = levels.map((_, i) => `${String((now.getHours() + i) % 24).padStart(2, '0')}:00`);
  return {
    source: 'simulation',
    weather: { t: 13.4, ws: 18, wd: 295, code: 2 },
    rain48: 11.2,
    waves: { h: 1.5, period: 11, sst: 15.1 },
    tide: { times, levels, next: { type: 'haute', time: times[1] } }
  };
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  const spot = await findSpot(searchParams(req).get('spot')).catch(() => null);
  if (!spot) return send(res, 422, { error: 'Spot inconnu' });
  try {
    const data = await live(spot);
    return send(res, 200, { spot: spot.id, updated: new Date().toISOString(), ...data },
      { 'Cache-Control': 'public, max-age=300, s-maxage=900, stale-while-revalidate=600' });
  } catch {
    if (process.env.WEATHER_DEMO) return send(res, 200, { spot: spot.id, updated: new Date().toISOString(), ...simulated() });
    return send(res, 503, { error: 'Conditions indisponibles pour le moment' });
  }
}
