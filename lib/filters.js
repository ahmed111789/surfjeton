import { SPOTS } from '../public/js/data.js';

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

// Construit la clause WHERE des vues Surfrider à partir de la query string.
export function buildFilters(params) {
  const where = [];
  const values = [];

  const spot = params.get('spot');
  const town = params.get('town');
  const from = params.get('from');
  const to = params.get('to');

  if (spot && SPOTS.some((s) => s.id === spot)) {
    values.push(spot);
    where.push(`spot_id = $${values.length}`);
  } else if (town) {
    const ids = SPOTS.filter((s) => s.town === town).map((s) => s.id);
    if (ids.length) {
      values.push(ids);
      where.push(`spot_id = ANY($${values.length}::text[])`);
    }
  }
  if (from && MONTH_RE.test(from)) {
    values.push(`${from}-01`);
    where.push(`session_date >= $${values.length}::date`);
  }
  if (to && MONTH_RE.test(to)) {
    values.push(`${to}-01`);
    where.push(`session_date < ($${values.length}::date + interval '1 month')`);
  }

  return { clause: where.length ? `WHERE ${where.join(' AND ')}` : '', values };
}
