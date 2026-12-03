import { randomBytes } from 'node:crypto';
import { query } from '../lib/db.js';
import { send, readJson, deviceIdFrom, methodNotAllowed, handleError } from '../lib/http.js';
import { allSpots } from '../lib/spots.js';
import { spotReports } from '../lib/reports.js';
import { distanceKm } from '../public/js/data.js';

const MAX_SPOTS_PER_DEVICE = 5;
const DUPLICATE_KM = 0.3;

const invalid = (message, status = 422) => Object.assign(new Error(message), { status });

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const device = deviceIdFrom(req);
      const spots = await allSpots({ includePending: true });
      let confirmed = new Set();
      if (device) {
        const rows = await query('SELECT spot_id FROM spot_confirmations WHERE device_id = $1', [device]);
        confirmed = new Set(rows.map((r) => r.spot_id));
      }
      const reports = await spotReports(spots);
      return send(res, 200, {
        spots: reports.map((s) => ({ ...s, confirmedByMe: confirmed.has(s.id) }))
      });
    }

    if (req.method === 'POST') {
      const device = deviceIdFrom(req);
      if (!device) throw invalid('Identifiant d’appareil manquant', 400);
      const body = await readJson(req);
      const name = String(body.name || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 40);
      const town = String(body.town || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 40) || null;
      const lat = Math.round(Number(body.lat) * 1000) / 1000; // ~100 m de précision suffisent
      const lng = Math.round(Number(body.lng) * 1000) / 1000;
      if (name.length < 2) throw invalid('Donne un nom au spot (2 caractères minimum).');
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        throw invalid('Position invalide.');
      }

      const spots = await allSpots({ includePending: true });
      const near = spots.find((s) => distanceKm(s, { lat, lng }) < DUPLICATE_KM);
      if (near) return send(res, 409, { error: `Ce spot existe déjà : ${near.name}.`, spot: near });

      const [{ n }] = await query('SELECT COUNT(*)::int AS n FROM custom_spots WHERE created_by = $1', [device]);
      if (n >= MAX_SPOTS_PER_DEVICE) throw invalid('Tu as déjà proposé 5 spots.', 429);

      const id = `u-${randomBytes(5).toString('hex')}`;
      await query(
        'INSERT INTO custom_spots (id, name, town, lat, lng, created_by) VALUES ($1, $2, $3, $4, $5, $6)',
        [id, name, town, lat, lng, device]
      );
      await query('INSERT INTO spot_confirmations (spot_id, device_id) VALUES ($1, $2)', [id, device]);
      return send(res, 201, { id });
    }

    return methodNotAllowed(res, ['GET', 'POST']);
  } catch (err) {
    return handleError(res, err);
  }
}
