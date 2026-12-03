import { query } from '../../lib/db.js';
import { send, readJson, deviceIdFrom, methodNotAllowed, handleError } from '../../lib/http.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  try {
    const device = deviceIdFrom(req);
    if (!device) return send(res, 400, { error: 'Identifiant d’appareil manquant' });
    const { spot_id: spotId } = await readJson(req);
    const [spot] = await query('SELECT id FROM custom_spots WHERE id = $1', [String(spotId || '')]);
    if (!spot) return send(res, 404, { error: 'Spot introuvable' });
    await query(
      'INSERT INTO spot_confirmations (spot_id, device_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [spot.id, device]
    );
    const [{ n }] = await query('SELECT COUNT(*)::int AS n FROM spot_confirmations WHERE spot_id = $1', [spot.id]);
    return send(res, 200, { confirmations: n });
  } catch (err) {
    return handleError(res, err);
  }
}
