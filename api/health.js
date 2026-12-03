import { query } from '../lib/db.js';
import { send, readJson, deviceIdFrom, isUuid, methodNotAllowed, handleError } from '../lib/http.js';
import { SYMPTOMS } from '../public/js/data.js';

// Bilan santé du lendemain : donnée de santé, uniquement avec un consentement explicite.

const KEYS = new Set(SYMPTOMS.map(([k]) => k));
const MAX_DAYS_AFTER = 10;
const RETENTION = '1 year';

export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  try {
    const device = deviceIdFrom(req);
    if (!device) return send(res, 400, { error: 'Identifiant d’appareil manquant' });
    const body = await readJson(req);
    if (body.consent !== true) return send(res, 422, { error: 'Le consentement est nécessaire pour enregistrer un bilan santé.' });
    if (!isUuid(body.session_id)) return send(res, 422, { error: 'Session invalide' });

    let symptoms = Array.isArray(body.symptoms) ? [...new Set(body.symptoms.map(String))] : [];
    if (!symptoms.length || symptoms.some((s) => !KEYS.has(s))) return send(res, 422, { error: 'Réponse invalide' });
    if (symptoms.length > 1) symptoms = symptoms.filter((s) => s !== 'rien');

    const [session] = await query(
      `SELECT spot_id, session_date::text AS date FROM sessions
       WHERE id = $1 AND device_id = $2 AND session_date >= current_date - ${MAX_DAYS_AFTER}`,
      [body.session_id.toLowerCase(), device]
    );
    if (!session) return send(res, 404, { error: 'Session introuvable ou trop ancienne pour un bilan' });

    await query(
      `INSERT INTO health_reports (session_id, device_id, spot_id, session_date, symptoms, consent_at)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (session_id) DO UPDATE SET symptoms = EXCLUDED.symptoms, consent_at = now()`,
      [body.session_id.toLowerCase(), device, session.spot_id, session.date, symptoms]
    );
    await query(`DELETE FROM health_reports WHERE created_at < now() - interval '${RETENTION}'`);
    return send(res, 201, { ok: true });
  } catch (err) {
    return handleError(res, err);
  }
}
