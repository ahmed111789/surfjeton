import { query } from '../lib/db.js';
import { send, readJson, searchParams, deviceIdFrom, methodNotAllowed, handleError } from '../lib/http.js';
import { findSpot } from '../lib/spots.js';
import { investigate } from '../lib/detective.js';

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const clean = (v, max) => String(v || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const params = searchParams(req);
      const spot = await findSpot(params.get('spot'));
      const month = params.get('month') || new Date().toISOString().slice(0, 7);
      if (!spot || !MONTH_RE.test(month)) return send(res, 422, { error: 'Spot ou mois invalide' });
      return send(res, 200, await investigate(spot.id, month));
    }

    if (req.method === 'POST') {
      const body = await readJson(req);
      const spot = await findSpot(body.spot_id);
      if (!spot || !MONTH_RE.test(body.month || '')) return send(res, 422, { error: 'Spot ou mois invalide' });
      if (!['accept', 'verify'].includes(body.choice)) return send(res, 422, { error: 'Choix invalide' });
      const reason = clean(body.reason, 300);
      if (reason.length < 3) return send(res, 422, { error: 'Indique le motif de ta décision.' });

      const simulated = body.simulated === true;
      let label;
      let before;
      let after;
      if (simulated) {
        label = clean(body.label, 200) || 'Cas rejoué : doublon simulé';
        before = Number(body.before_min);
        after = Number(body.after_min);
        if (!Number.isInteger(before) || !Number.isInteger(after)) return send(res, 422, { error: 'Valeurs invalides' });
      } else {
        // Les valeurs avant/après sont recalculées côté serveur, pas reprises du navigateur.
        const report = await investigate(spot.id, body.month);
        const anomaly = report.anomalies.find((a) => a.key === body.anomaly_key);
        if (!anomaly) return send(res, 404, { error: 'Anomalie introuvable' });
        label = anomaly.label;
        before = report.result.minutes;
        after = body.choice === 'accept' && anomaly.status !== 'accept' ? before - anomaly.effect : before;
      }

      await query(
        `INSERT INTO dd_decisions (spot_id, month, anomaly_key, anomaly_label, choice, reason, before_min, after_min, simulated, device_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [spot.id, body.month, simulated ? 'simulation' : body.anomaly_key, label, body.choice, reason, before, after, simulated, deviceIdFrom(req)]
      );
      return send(res, 201, await investigate(spot.id, body.month));
    }

    return methodNotAllowed(res, ['GET', 'POST']);
  } catch (err) {
    return handleError(res, err);
  }
}
