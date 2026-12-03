import { query } from '../lib/db.js';
import { send, readBody, methodNotAllowed, handleError } from '../lib/http.js';
import { TRACKED_PAGES } from '../public/js/data.js';

// Mesure d'audience maison : un compteur de pages vues par jour.
// Aucun cookie, aucun identifiant, aucune adresse IP enregistrée.

function normalize(raw) {
  let path = String(raw || '').trim().split(/[?#]/)[0];
  if (path.endsWith('.html')) path = path.slice(0, -5);
  if (path === '/index') path = '/';
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  return path;
}

const TODAY = `(now() AT TIME ZONE 'Europe/Paris')::date`;

export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  try {
    const path = normalize(await readBody(req, 200));
    if (!TRACKED_PAGES.includes(path)) return send(res, 204);

    await query(
      `INSERT INTO page_views (day, path, views) VALUES (${TODAY}, $1, 1)
       ON CONFLICT (day, path) DO UPDATE SET views = page_views.views + 1`,
      [path]
    );
    // Les statistiques ne sont pas conservées plus de 25 mois.
    await query(`DELETE FROM page_views WHERE day < ${TODAY} - interval '25 months'`);
    return send(res, 204);
  } catch (err) {
    return handleError(res, err);
  }
}
