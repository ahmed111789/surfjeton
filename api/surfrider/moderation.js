import { query } from '../../lib/db.js';
import { send, readJson, isUuid, methodNotAllowed, handleError } from '../../lib/http.js';
import { isAdmin } from '../../lib/auth.js';
import { deleteFiles } from '../../lib/storage.js';

// Modération des clips signalés et attribution du badge influenceur.

export default async function handler(req, res) {
  if (!isAdmin(req)) return send(res, 401, { error: 'Connexion requise' });
  try {
    if (req.method === 'GET') {
      const reported = await query(
        `SELECT c.id, c.caption, c.video_url, c.hidden, u.pseudo,
                COUNT(r.user_id)::int AS reports, array_agg(r.reason) AS reasons
         FROM clips c JOIN users u ON u.id = c.user_id JOIN clip_reports r ON r.clip_id = c.id
         GROUP BY c.id, u.pseudo ORDER BY reports DESC LIMIT 50`
      );
      const influencers = await query('SELECT pseudo FROM users WHERE influencer ORDER BY pseudo');
      return send(res, 200, { reported, influencers: influencers.map((u) => u.pseudo) });
    }
    if (req.method !== 'POST') return methodNotAllowed(res, ['GET', 'POST']);

    const body = await readJson(req);
    if (body.action === 'influencer') {
      const rows = await query(
        'UPDATE users SET influencer = $1 WHERE lower(pseudo) = lower($2) RETURNING pseudo',
        [body.value === true, String(body.pseudo || '').trim()]
      );
      if (!rows.length) return send(res, 404, { error: 'Pseudo introuvable' });
      return send(res, 200, { ok: true });
    }
    if (!isUuid(body.clip_id)) return send(res, 422, { error: 'Clip invalide' });
    if (body.action === 'restore') {
      await query('UPDATE clips SET hidden = false WHERE id = $1', [body.clip_id]);
      await query('DELETE FROM clip_reports WHERE clip_id = $1', [body.clip_id]);
    } else if (body.action === 'delete') {
      const [clip] = await query('SELECT video_url, poster_url FROM clips WHERE id = $1', [body.clip_id]);
      if (clip) await deleteFiles([clip.video_url, clip.poster_url]);
      await query('DELETE FROM clips WHERE id = $1', [body.clip_id]);
    } else {
      return send(res, 400, { error: 'Action inconnue' });
    }
    return send(res, 200, { ok: true });
  } catch (err) {
    return handleError(res, err);
  }
}
