import { query } from '../../lib/db.js';
import { send, searchParams, methodNotAllowed, handleError } from '../../lib/http.js';
import { isAdmin } from '../../lib/auth.js';
import { buildFilters } from '../../lib/filters.js';
import { allSpots } from '../../lib/spots.js';

// Vue agrégée pour Surfrider : aucune donnée individuelle n'est renvoyée ici.

export default async function handler(req, res) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  if (!isAdmin(req)) return send(res, 401, { error: 'Connexion requise' });
  try {
    const { clause, values } = buildFilters(searchParams(req), await allSpots({ includePending: true }));
    const and = clause ? `${clause} AND` : 'WHERE';

    const [totals] = await query(
      `SELECT COUNT(*)::int AS sessions,
              COUNT(DISTINCT device_id)::int AS surfers,
              COALESCE(SUM(duration_min), 0)::int AS minutes,
              COUNT(*) FILTER (WHERE EXTRACT(MONTH FROM session_date) NOT BETWEEN 5 AND 9)::int AS off_season,
              COUNT(*) FILTER (WHERE cardinality(array_remove(pollution, 'rien')) > 0)::int AS with_pollution,
              COALESCE(ROUND(AVG(swimmers)::numeric, 1), 0)::float8 AS avg_swimmers,
              ROUND(AVG(rating)::numeric, 1)::float8 AS avg_rating,
              COALESCE(ROUND(AVG(riders)::numeric, 1), 0)::float8 AS avg_riders,
              COALESCE(ROUND(AVG(boats_fishing + boats_leisure + boats_sailing)::numeric, 1), 0)::float8 AS avg_boats
       FROM sessions ${clause}`,
      values
    );

    const byMonth = await query(
      `SELECT to_char(date_trunc('month', session_date), 'YYYY-MM') AS month,
              COUNT(*)::int AS sessions,
              COALESCE(SUM(duration_min), 0)::int AS minutes
       FROM sessions ${clause}
       GROUP BY 1 ORDER BY 1`,
      values
    );

    const bySpot = await query(
      `SELECT spot_id,
              COUNT(*)::int AS sessions,
              COALESCE(SUM(duration_min), 0)::int AS minutes,
              COUNT(*) FILTER (WHERE cardinality(array_remove(pollution, 'rien')) > 0)::int AS with_pollution
       FROM sessions ${clause}
       GROUP BY spot_id ORDER BY sessions DESC`,
      values
    );

    const pollution = await query(
      `SELECT p AS key, COUNT(*)::int AS count
       FROM sessions, unnest(pollution) AS u(p) ${and} p <> 'rien'
       GROUP BY p ORDER BY count DESC`,
      values
    );

    const products = await query(
      `SELECT p AS key, COUNT(*)::int AS count
       FROM sessions, unnest(products) AS u(p) ${clause}
       GROUP BY p ORDER BY count DESC`,
      values
    );

    return send(res, 200, { totals, byMonth, bySpot, pollution, products });
  } catch (err) {
    return handleError(res, err);
  }
}
