import { query } from '../lib/db.js';
import { send, methodNotAllowed, handleError } from '../lib/http.js';

// Statistiques de fréquentation, publiques et en lecture seule.

const TODAY = `(now() AT TIME ZONE 'Europe/Paris')::date`;

export default async function handler(req, res) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  try {
    const [total] = await query(
      `SELECT COALESCE(SUM(views), 0)::int AS views, MIN(day)::text AS since FROM page_views`
    );
    const days = await query(
      `SELECT d::date::text AS day, COALESCE(SUM(v.views), 0)::int AS views
       FROM generate_series(${TODAY} - 29, ${TODAY}, interval '1 day') AS d
       LEFT JOIN page_views v ON v.day = d::date
       GROUP BY d ORDER BY d`
    );
    const pages = await query(
      `SELECT path, SUM(views)::int AS views FROM page_views
       WHERE day > ${TODAY} - 30 GROUP BY path ORDER BY views DESC`
    );
    const today = await query(
      `SELECT path, views FROM page_views WHERE day = ${TODAY} ORDER BY views DESC`
    );
    return send(res, 200, { total: total.views, since: total.since, days, pages, today });
  } catch (err) {
    return handleError(res, err);
  }
}
