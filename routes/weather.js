import { send, methodNotAllowed } from '../lib/http.js';

// Météo sur une grille 6 × 6 couvrant la côte basque, pour les calques de la carte.
// Appel fait côté serveur (aucune donnée de l'utilisateur n'est transmise à Open-Meteo),
// puis mis en cache 30 minutes par le CDN : un seul appel pour tous les visiteurs.

const BOUNDS = { north: 43.70, south: 43.34, west: -1.84, east: -1.38 };
const N = 6;
const round = (v, d = 1) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);

function grid() {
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

async function fetchJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return Array.isArray(data) ? data : [data];
}

async function live(points) {
  const lat = points.map((p) => p.lat).join(',');
  const lng = points.map((p) => p.lng).join(',');
  const [weather, marine] = await Promise.all([
    fetchJson(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}`
      + '&current=temperature_2m,wind_speed_10m,wind_direction_10m&hourly=precipitation&past_hours=48&forecast_hours=1&timezone=Europe%2FParis'),
    fetchJson(`https://marine-api.open-meteo.com/v1/marine?latitude=${lat}&longitude=${lng}`
      + '&current=wave_height,sea_surface_temperature&timezone=Europe%2FParis').catch(() => [])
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
  return points.map((p) => {
    const sea = p.lng < -1.5 - (43.7 - p.lat) * 0.6;
    const dx = (p.lng + 1.6) * 10;
    const dy = (p.lat - 43.5) * 10;
    return {
      ...p,
      t: round(12.5 + dx * 0.8 - dy * 0.6),
      ws: round(18 + dy * 4 - dx * 2),
      wd: Math.round(295 + dx * 8),
      rain48: round(Math.max(0, 9 + dx * 5 - dy * 3)),
      wave: sea ? round(1.4 + (-dx) * 0.25) : null,
      sst: sea ? round(14.8 - dy * 0.4) : null
    };
  });
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  const points = grid();
  try {
    const data = await live(points);
    return send(res, 200, { source: 'Open-Meteo', updated: new Date().toISOString(), bounds: BOUNDS, n: N, points: data },
      { 'Cache-Control': 'public, max-age=600, s-maxage=1800, stale-while-revalidate=600' });
  } catch (err) {
    if (process.env.WEATHER_DEMO) {
      return send(res, 200, { source: 'simulation', updated: new Date().toISOString(), bounds: BOUNDS, n: N, points: simulated(points) });
    }
    return send(res, 503, { error: 'Météo indisponible pour le moment' });
  }
}
