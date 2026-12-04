import { query } from '../lib/db.js';
import { send, readJson, deviceIdFrom, isUuid, methodNotAllowed, handleError } from '../lib/http.js';
import { PRODUCTS, POLLUTION, COUNTERS } from '../public/js/data.js';
import { findSpot } from '../lib/spots.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const PRODUCT_KEYS = new Set(PRODUCTS.map(([k]) => k));
const POLLUTION_KEYS = new Set(POLLUTION.map(([k]) => k));
const RETENTION = '3 years';

const invalid = (message) => Object.assign(new Error(message), { status: 422 });
const toMinutes = (t) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

function cleanText(value, max) {
  if (value == null) return null;
  const text = String(value).replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim();
  return text ? text.slice(0, max) : null;
}

function pickKeys(value, allowed, field) {
  if (value == null) return [];
  if (!Array.isArray(value)) throw invalid(`${field} : liste attendue`);
  const keys = [...new Set(value.map(String))];
  if (keys.some((k) => !allowed.has(k))) throw invalid(`${field} : valeur inconnue`);
  return keys;
}

async function validate(body) {
  if (!isUuid(body.id)) throw invalid('Identifiant de session invalide');
  if (!(await findSpot(body.spot_id))) throw invalid('Spot inconnu');

  if (!DATE_RE.test(body.date || '')) throw invalid('Date invalide');
  const day = new Date(`${body.date}T12:00:00Z`);
  const tomorrow = Date.now() + 36 * 3600 * 1000;
  if (Number.isNaN(day.getTime()) || day < new Date('2020-01-01') || day.getTime() > tomorrow) {
    throw invalid('Date hors limites');
  }

  if (!TIME_RE.test(body.start_time || '') || !TIME_RE.test(body.end_time || '')) {
    throw invalid('Heures invalides');
  }
  const duration = toMinutes(body.end_time) - toMinutes(body.start_time);
  if (duration < 5 || duration > 720) throw invalid('La session doit durer entre 5 minutes et 12 heures');

  const counts = {};
  for (const [key] of COUNTERS) {
    const n = Number(body[key] ?? 0);
    if (!Number.isInteger(n) || n < 0 || n > 999) throw invalid('Comptage invalide');
    counts[key] = n;
  }

  const products = pickKeys(body.products, PRODUCT_KEYS, 'Produits');
  let pollution = pickKeys(body.pollution, POLLUTION_KEYS, 'Pollution');
  const rating = body.rating == null ? null : Number(body.rating);
  if (rating !== null && !(Number.isInteger(rating) && rating >= 1 && rating <= 5)) throw invalid('Note invalide');
  if (pollution.length > 1) pollution = pollution.filter((k) => k !== 'rien');

  return {
    id: body.id.toLowerCase(),
    spot_id: body.spot_id,
    date: body.date,
    start_time: body.start_time,
    end_time: body.end_time,
    duration,
    ...counts,
    products,
    products_other: products.includes('autre') ? cleanText(body.products_other, 60) : null,
    pollution,
    note: cleanText(body.note, 200),
    rating
  };
}

const SELECT_MINE = `
  SELECT s.id, s.spot_id, s.session_date::text AS date,
         to_char(start_time, 'HH24:MI') AS start_time,
         to_char(end_time, 'HH24:MI') AS end_time,
         duration_min, swimmers, riders, boats_fishing, boats_leisure, boats_sailing,
         products, products_other, pollution, note, rating,
         h.symptoms AS health
  FROM sessions s LEFT JOIN health_reports h ON h.session_id = s.id
  WHERE s.device_id = $1
  ORDER BY s.session_date DESC, s.start_time DESC
  LIMIT 500`;

export default async function handler(req, res) {
  try {
    const device = deviceIdFrom(req);
    if (!device) return send(res, 400, { error: 'Identifiant d’appareil manquant' });

    if (req.method === 'GET') {
      const rows = await query(SELECT_MINE, [device]);
      return send(res, 200, { sessions: rows });
    }

    if (req.method === 'POST') {
      const s = await validate(await readJson(req));
      await query(
        `INSERT INTO sessions (id, device_id, spot_id, session_date, start_time, end_time, duration_min,
           swimmers, riders, boats_fishing, boats_leisure, boats_sailing,
           products, products_other, pollution, note, rating)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
         ON CONFLICT (id) DO NOTHING`,
        [s.id, device, s.spot_id, s.date, s.start_time, s.end_time, s.duration,
          s.swimmers, s.riders, s.boats_fishing, s.boats_leisure, s.boats_sailing,
          s.products, s.products_other, s.pollution, s.note, s.rating]
      );
      // Durée de conservation annoncée dans la politique de confidentialité.
      await query(`DELETE FROM sessions WHERE created_at < now() - interval '${RETENTION}'`);
      return send(res, 201, { id: s.id });
    }

    if (req.method === 'DELETE') {
      const rows = await query('DELETE FROM sessions WHERE device_id = $1 RETURNING id', [device]);
      await query('DELETE FROM health_reports WHERE device_id = $1', [device]);
      await query('DELETE FROM spot_confirmations WHERE device_id = $1', [device]);
      await query('DELETE FROM lineup_games WHERE device_id = $1', [device]);
      await query('DELETE FROM lineup_daily WHERE device_id = $1', [device]);
      await query('UPDATE custom_spots SET created_by = NULL WHERE created_by = $1', [device]);
      return send(res, 200, { deleted: rows.length });
    }

    return methodNotAllowed(res, ['GET', 'POST', 'DELETE']);
  } catch (err) {
    return handleError(res, err);
  }
}
