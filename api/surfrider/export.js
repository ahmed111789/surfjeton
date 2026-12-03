import { query } from '../../lib/db.js';
import { send, searchParams, methodNotAllowed, handleError } from '../../lib/http.js';
import { isAdmin, surferCode } from '../../lib/auth.js';
import { buildFilters } from '../../lib/filters.js';
import { allSpots } from '../../lib/spots.js';

const COLUMNS = [
  'id', 'code_surfeur', 'ville', 'spot', 'date', 'debut', 'fin', 'duree_min',
  'baigneurs', 'autres_pratiquants', 'bateaux_peche', 'bateaux_loisir', 'voiliers',
  'produits', 'produits_autre', 'pollution_visible', 'note', 'note_experience'
];

function cell(value) {
  if (value == null) return '';
  let text = Array.isArray(value) ? value.join('|') : String(value);
  // Évite qu'un tableur interprète une note comme une formule.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  if (!isAdmin(req)) return send(res, 401, { error: 'Connexion requise' });
  try {
    const spots = await allSpots({ includePending: true });
    const { clause, values } = buildFilters(searchParams(req), spots);
    const rows = await query(
      `SELECT id, device_id, spot_id, session_date::text AS date,
              to_char(start_time, 'HH24:MI') AS start_time,
              to_char(end_time, 'HH24:MI') AS end_time,
              duration_min, swimmers, riders, boats_fishing, boats_leisure, boats_sailing,
              products, products_other, pollution, note, rating
       FROM sessions ${clause}
       ORDER BY session_date, start_time`,
      values
    );

    const lines = [COLUMNS.join(';')];
    for (const r of rows) {
      const spot = spots.find((x) => x.id === r.spot_id) || { name: r.spot_id, town: '' };
      lines.push([
        r.id, surferCode(r.device_id), spot.town, spot.name, r.date, r.start_time, r.end_time,
        r.duration_min, r.swimmers, r.riders, r.boats_fishing, r.boats_leisure, r.boats_sailing,
        r.products, r.products_other, r.pollution, r.note, r.rating
      ].map(cell).join(';'));
    }

    const day = new Date().toISOString().slice(0, 10);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="surfjeton-export-${day}.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    res.end(`﻿${lines.join('\r\n')}\r\n`);
  } catch (err) {
    return handleError(res, err);
  }
}
