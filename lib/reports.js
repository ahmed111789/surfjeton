import { query } from './db.js';

// Fiche publique de chaque spot, calculée à partir des sessions de tous les surfeurs.

export const MIN_SURFERS_FOR_HEALTH = 3; // en dessous, rien n'est affiché (anonymat)
const EPISODE_GAP_DAYS = 3; // au-delà, un nouveau signalement ouvre un nouvel épisode
const DEFAULT_CLEAR_DAYS = 3; // retour à la normale par défaut, sans historique
const MIN_CLEAR_DAYS = 2;

const DAY = 86_400_000;
const toTime = (iso) => Date.parse(`${iso}T00:00:00Z`);
const todayIso = () => new Date().toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((toTime(b) - toTime(a)) / DAY);

function median(values) {
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

// Regroupe les signalements de symptômes en épisodes et estime leur durée habituelle.
export function healthSummary(rows, today = todayIso()) {
  const sick = rows.filter((r) => r.sick).sort((a, b) => a.date.localeCompare(b.date));
  const recent = sick.filter((r) => daysBetween(r.date, today) <= 30);
  const surfers = new Set(recent.map((r) => r.device_id)).size;
  if (surfers < MIN_SURFERS_FOR_HEALTH) return { visible: false };

  const episodes = [];
  for (const r of sick) {
    const last = episodes[episodes.length - 1];
    if (last && daysBetween(last.end, r.date) <= EPISODE_GAP_DAYS) last.end = r.date;
    else episodes.push({ start: r.date, end: r.date });
  }
  const current = episodes[episodes.length - 1];
  const past = episodes.filter((e) => e !== current && daysBetween(e.end, today) > EPISODE_GAP_DAYS);
  const durations = past.map((e) => daysBetween(e.start, e.end) + 1);
  const typicalDays = Math.max(MIN_CLEAR_DAYS, durations.length ? Math.round(median(durations)) : DEFAULT_CLEAR_DAYS);

  const lastDate = current.end;
  const daysAgo = daysBetween(lastDate, today);
  const elapsedInEpisode = daysBetween(current.start, today);
  const clearInDays = Math.max(0, typicalDays - elapsedInEpisode, MIN_CLEAR_DAYS - daysAgo);

  // Trois surfeurs différents sans symptôme après le dernier signalement : retour à la normale anticipé.
  const healthyAfter = new Set(rows.filter((r) => !r.sick && r.date > lastDate).map((r) => r.device_id)).size;
  const cleared = clearInDays === 0 || healthyAfter >= MIN_SURFERS_FOR_HEALTH;

  const symptoms = {};
  for (const r of recent) for (const s of r.symptoms) if (s !== 'rien') symptoms[s] = (symptoms[s] || 0) + 1;

  return {
    visible: true,
    surfers,
    reports: recent.length,
    lastDate,
    daysAgo,
    typicalDays,
    basis: durations.length ? 'history' : 'default',
    pastEpisodes: durations.length,
    clearInDays: cleared ? 0 : clearInDays,
    cleared,
    healthyAfter,
    symptoms
  };
}

function statusOf({ health, pollution, sessions30 }) {
  const reasons = [];
  let level = sessions30 ? 'ok' : 'unknown';
  const weekPollution = pollution.filter((p) => p.week > 0);
  const recentPollutionSurfers = Math.max(0, ...weekPollution.map((p) => p.surfers));

  if (health.visible && !health.cleared) {
    level = 'alert';
    reasons.push('Symptômes signalés récemment');
  }
  if (recentPollutionSurfers >= 2) {
    level = 'alert';
    reasons.push('Pollution signalée cette semaine par plusieurs surfeurs');
  } else if (pollution.length && level !== 'alert') {
    level = 'watch';
    reasons.push('Pollution signalée ces 30 derniers jours');
  }
  if (health.visible && health.cleared && level === 'ok') {
    level = 'watch';
    reasons.push('Symptômes signalés ces 30 derniers jours, situation revenue à la normale');
  }
  const labels = { ok: 'RAS', watch: 'À surveiller', alert: 'Signalements récents', unknown: 'Pas de données récentes' };
  return { level, label: labels[level], reasons };
}

export async function spotReports(spots) {
  const [ratings, activity, pollution, health] = await Promise.all([
    query(`SELECT spot_id, ROUND(AVG(rating)::numeric, 1)::float8 AS avg, COUNT(rating)::int AS count
           FROM sessions WHERE rating IS NOT NULL GROUP BY spot_id`),
    query(`SELECT spot_id, COUNT(*)::int AS sessions, MAX(session_date)::text AS last
           FROM sessions WHERE session_date > current_date - 30 GROUP BY spot_id`),
    query(`SELECT spot_id, p AS key, COUNT(*)::int AS count, COUNT(DISTINCT device_id)::int AS surfers,
                  MAX(session_date)::text AS last,
                  COUNT(*) FILTER (WHERE session_date > current_date - 7)::int AS week
           FROM sessions, unnest(pollution) AS u(p)
           WHERE p <> 'rien' AND session_date > current_date - 30
           GROUP BY spot_id, p ORDER BY count DESC`),
    query(`SELECT spot_id, device_id, session_date::text AS date, symptoms,
                  cardinality(array_remove(symptoms, 'rien')) > 0 AS sick
           FROM health_reports WHERE session_date > current_date - 180`)
  ]);

  const today = todayIso();
  return spots.map((spot) => {
    const rating = ratings.find((r) => r.spot_id === spot.id) || { avg: null, count: 0 };
    const act = activity.find((a) => a.spot_id === spot.id) || { sessions: 0, last: null };
    const pol = pollution.filter((p) => p.spot_id === spot.id)
      .map(({ key, count, surfers, last, week }) => ({ key, count, surfers, last, week, daysAgo: daysBetween(last, today) }));
    const h = healthSummary(health.filter((r) => r.spot_id === spot.id), today);
    return {
      ...spot,
      rating: { avg: rating.avg, count: rating.count },
      sessions30: act.sessions,
      lastSession: act.last,
      pollution: pol,
      health: h,
      status: statusOf({ health: h, pollution: pol, sessions30: act.sessions })
    };
  });
}
