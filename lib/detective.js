import { query } from './db.js';
import { surferCode } from './auth.js';

// « Data Detective » : d'où vient le chiffre « temps passé dans l'eau ce mois-ci » d'un spot,
// quelles anomalies le faussent, et quelles décisions les surfeurs ont prises.

export const RULE = 'Somme des durées (fin − début) de toutes les sessions enregistrées sur ce spot pendant le mois, '
  + 'moins les sessions écartées par une correction acceptée.';
const MAX_NORMAL_MIN = 360; // au-delà de 6 h dans l'eau, la durée est jugée incohérente

const toMin = (t) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

function overlapRatio(a, b) {
  const start = Math.max(toMin(a.start_time), toMin(b.start_time));
  const end = Math.min(toMin(a.end_time), toMin(b.end_time));
  return Math.max(0, end - start) / Math.min(a.duration_min, b.duration_min);
}

export function findAnomalies(sessions) {
  const anomalies = [];
  for (let i = 0; i < sessions.length; i++) {
    for (let j = i + 1; j < sessions.length; j++) {
      const a = sessions[i];
      const b = sessions[j];
      if (a.device_id === b.device_id && a.date === b.date && overlapRatio(a, b) >= 0.5) {
        const [keep, drop] = a.created_at <= b.created_at ? [a, b] : [b, a];
        anomalies.push({
          key: `doublon:${keep.id}:${drop.id}`,
          type: 'doublon',
          label: `Doublon probable : même surfeur, même jour, horaires qui se chevauchent (${keep.start_time}–${keep.end_time} et ${drop.start_time}–${drop.end_time}).`,
          sessions: [keep.id, drop.id],
          exclude: [drop.id],
          effect: drop.duration_min,
          fix: 'Ne compter qu’une seule des deux sessions (la première enregistrée).'
        });
      }
    }
  }
  for (const s of sessions) {
    if (s.duration_min > MAX_NORMAL_MIN) {
      anomalies.push({
        key: `duree:${s.id}`,
        type: 'incoherence',
        label: `Durée incohérente : ${Math.round(s.duration_min / 6) / 10} h dans l’eau d’affilée (plus de 6 h).`,
        sessions: [s.id],
        exclude: [s.id],
        effect: s.duration_min,
        fix: 'Écarter cette session du calcul.'
      });
    }
  }
  return anomalies;
}

export async function investigate(spotId, month) {
  const rows = await query(
    `SELECT id, device_id, session_date::text AS date,
            to_char(start_time, 'HH24:MI') AS start_time, to_char(end_time, 'HH24:MI') AS end_time,
            duration_min, created_at
     FROM sessions
     WHERE spot_id = $1 AND to_char(session_date, 'YYYY-MM') = $2
     ORDER BY session_date, start_time`,
    [spotId, month]
  );
  const decisions = await query(
    `SELECT id, anomaly_key, anomaly_label, choice, reason, before_min, after_min, simulated, created_at
     FROM dd_decisions WHERE spot_id = $1 AND month = $2 ORDER BY created_at DESC`,
    [spotId, month]
  );

  const anomalies = findAnomalies(rows);
  const latest = new Map();
  for (const d of decisions) if (!latest.has(d.anomaly_key)) latest.set(d.anomaly_key, d.choice);

  const excluded = new Set();
  for (const a of anomalies) {
    a.status = latest.get(a.key) || null;
    if (a.status === 'accept') a.exclude.forEach((id) => excluded.add(id));
  }

  const raw = rows.reduce((sum, s) => sum + s.duration_min, 0);
  const shown = rows.filter((s) => !excluded.has(s.id)).reduce((sum, s) => sum + s.duration_min, 0);
  const allFixed = rows.filter((s) => !anomalies.some((a) => a.exclude.includes(s.id)))
    .reduce((sum, s) => sum + s.duration_min, 0);

  return {
    spot_id: spotId,
    month,
    rule: RULE,
    result: { minutes: shown, sessions: rows.length - excluded.size },
    raw: { minutes: raw, sessions: rows.length },
    ifAllCorrected: { minutes: allFixed },
    pending: anomalies.filter((a) => a.status !== 'accept').length,
    sources: rows.map((s) => ({
      id: s.id,
      surfer: surferCode(s.device_id).slice(0, 6),
      date: s.date,
      start_time: s.start_time,
      end_time: s.end_time,
      duration_min: s.duration_min,
      excluded: excluded.has(s.id),
      flagged: anomalies.some((a) => a.sessions.includes(s.id))
    })),
    anomalies: anomalies.map(({ key, type, label, sessions, exclude, effect, fix, status }) => ({ key, type, label, sessions, exclude, effect, fix, status })),
    decisions
  };
}
