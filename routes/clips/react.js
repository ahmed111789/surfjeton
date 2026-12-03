import { query } from '../../lib/db.js';
import { send, readJson, isUuid, methodNotAllowed, handleError } from '../../lib/http.js';
import { requireUser } from '../../lib/users.js';

// J'aime et signalements. Un clip signalé par 3 personnes est masqué en attendant la modération.
const HIDE_AFTER_REPORTS = 3;

export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  try {
    const user = await requireUser(req);
    const body = await readJson(req);
    if (!isUuid(body.clip_id)) return send(res, 422, { error: 'Clip invalide' });
    const [clip] = await query('SELECT id FROM clips WHERE id = $1', [body.clip_id]);
    if (!clip) return send(res, 404, { error: 'Clip introuvable' });

    if (body.action === 'like') {
      await query('INSERT INTO clip_likes (clip_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [clip.id, user.id]);
    } else if (body.action === 'unlike') {
      await query('DELETE FROM clip_likes WHERE clip_id = $1 AND user_id = $2', [clip.id, user.id]);
    } else if (body.action === 'report') {
      const reason = String(body.reason || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200);
      if (reason.length < 3) return send(res, 422, { error: 'Indique la raison du signalement.' });
      await query(
        'INSERT INTO clip_reports (clip_id, user_id, reason) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
        [clip.id, user.id, reason]
      );
      await query(
        `UPDATE clips SET hidden = true WHERE id = $1
         AND (SELECT COUNT(*) FROM clip_reports WHERE clip_id = $1) >= ${HIDE_AFTER_REPORTS}`,
        [clip.id]
      );
      return send(res, 200, { reported: true });
    } else {
      return send(res, 400, { error: 'Action inconnue' });
    }
    const [{ likes }] = await query('SELECT COUNT(*)::int AS likes FROM clip_likes WHERE clip_id = $1', [clip.id]);
    return send(res, 200, { likes, liked: body.action === 'like' });
  } catch (err) {
    return handleError(res, err);
  }
}
