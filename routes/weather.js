import { send, methodNotAllowed, searchParams } from '../lib/http.js';

// Météo sur une grille 7 × 7 couvrant la zone affichée (la côte basque par défaut), pour les calques de la carte.
// Appel fait côté serveur (aucune donnée de l'utilisateur n'est transmise à Open-Meteo),
// puis mis en cache 30 minutes par le CDN : un seul appel pour tous les visiteurs.

const BOUNDS = { north: 43.70, south: 43.34, west: -1.84, east: -1.38 };
const N = 7;

// Zone demandée (?n=&s=&w=&e=), arrondie pour que le cache serve tous les visiteurs qui regardent la même zone.
function boundsFrom(req) {
  const q = searchParams(req);
  const v = ['n', 's', 'w', 'e'].map((k) => Number(q.get(k)));
  if (v.some((x) => !Number.isFinite(x))) return BOUNDS;
  let [north, south, west, east] = v;
  north = Math.min(75, Math.max(-75, north));
  south = Math.min(75, Math.max(-75, south));
  west = Math.max(-180, west);
  east = Math.min(180, east);
  if (north - south < 0.2 || east - west < 0.2) return BOUNDS;
  const r = (x) => Math.round(x * 10) / 10;
  return { north: r(north), south: r(south), west: r(west), east: r(east) };
}
const round = (v, d = 1) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);

function grid(BOUNDS) {
  const pts = [];
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      pts.push({
        lat: round(BOUNDS.north - (i * (BOUNDS.north - BOUNDS.south)) / (N - 1), 3),
        lng: round(BOUNDS.west + (j * (BOUNDS.east - BOUNDS.west)) / (N - 1), 3)
      });
    }
  }
  return pts;
}

async function fetchJson(url, retry = true) {
  // Une seconde tentative si Open-Meteo tarde ou refuse ponctuellement.
  const res = await fetch(url, { signal: AbortSignal.timeout(9000) }).catch((err) => (retry ? null : Promise.reject(err)));
  if (!res || (!res.ok && retry && res.status >= 429)) return fetchJson(url, false);
  if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 160)}`);
  const data = await res.json();
  return Array.isArray(data) ? data : [data];
}

async function live(points) {
  const lat = points.map((p) => p.lat).join(',');
  const lng = points.map((p) => p.lng).join(',');
  const [weather, marine] = await Promise.all([
    fetchJson(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}`
      + '&current=temperature_2m,wind_speed_10m,wind_direction_10m&hourly=precipitation&past_hours=48&forecast_hours=1&timezone=GMT'),
    fetchJson(`https://marine-api.open-meteo.com/v1/marine?latitude=${lat}&longitude=${lng}`
      + '&current=wave_height,sea_surface_temperature&timezone=GMT').catch(() => [])
  ]);
  return points.map((p, k) => {
    const w = weather[k] || {};
    const m = marine[k] || {};
    const rain = (w.hourly?.precipitation || []).slice(0, 48).reduce((s, v) => s + (v || 0), 0);
    return {
      ...p,
      t: round(w.current?.temperature_2m),
      ws: round(w.current?.wind_speed_10m),
      wd: w.current?.wind_direction_10m ?? null,
      rain48: round(rain),
      wave: round(m.current?.wave_height),
      sst: round(m.current?.sea_surface_temperature)
    };
  });
}

// Données simulées, uniquement en développement hors ligne (clairement signalées dans l'interface).
function simulated(points) {
  // Champs lisses calculés à partir des coordonnées : vraisemblables partout sur Terre.
  return points.map((p) => {
    const a = (p.lat * Math.PI) / 180;
    const b = (p.lng * Math.PI) / 180;
    return {
      ...p,
      t: round(28 * Math.cos(a) - 4 + 3 * Math.sin(3 * b)),
      ws: round(Math.abs(14 + 12 * Math.sin(2 * a) + 8 * Math.cos(2 * b))),
      wd: Math.round((270 + 60 * Math.sin(b * 2) + 40 * Math.cos(a * 3) + 360) % 360),
      rain48: round(Math.max(0, 10 + 9 * Math.sin(5 * a + b))),
      wave: round(1.2 + 0.8 * Math.abs(Math.sin(a * 2 + b))),
      sst: round(Math.max(2, 27 * Math.cos(a) - 3))
    };
  });
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  const bounds = boundsFrom(req);
  const points = grid(bounds);
  try {
    const data = await live(points);
    return send(res, 200, { source: 'Open-Meteo', updated: new Date().toISOString(), bounds, n: N, points: data },
      { 'Cache-Control': 'public, max-age=600, s-maxage=1800, stale-while-revalidate=600' });
  } catch (err) {
    console.error('Météo indisponible :', err.message, JSON.stringify(bounds));
    if (process.env.WEATHER_DEMO) {
      return send(res, 200, { source: 'simulation', updated: new Date().toISOString(), bounds, n: N, points: simulated(points) });
    }
    return send(res, 503, { error: 'Météo indisponible pour le moment' });
  }
}
