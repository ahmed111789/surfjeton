import { query } from '../lib/db.js';
import { send, readJson, methodNotAllowed, handleError } from '../lib/http.js';
import { requireUser, pair } from '../lib/users.js';

const fail = (message, status = 422) => Object.assign(new Error(message), { status });

async function list(userId) {
  const rows = await query(
    `SELECT u.id, u.pseudo, u.influencer, f.status, f.requested_by
     FROM friendships f
     JOIN users u ON u.id = CASE WHEN f.user_a = $1 THEN f.user_b ELSE f.user_a END
     WHERE f.user_a = $1 OR f.user_b = $1
     ORDER BY u.pseudo`,
    [userId]
  );
  const strip = ({ id, pseudo, influencer }) => ({ id, pseudo, influencer });
  return {
    friends: rows.filter((r) => r.status === 'accepted').map(strip),
    incoming: rows.filter((r) => r.status === 'pending' && r.requested_by !== userId).map(strip),
    outgoing: rows.filter((r) => r.status === 'pending' && r.requested_by === userId).map(strip)
  };
}

export default async function handler(req, res) {
  try {
    const me = await requireUser(req);
    if (req.method === 'GET') return send(res, 200, await list(me.id));
    if (req.method !== 'POST') return methodNotAllowed(res, ['GET', 'POST']);

    const body = await readJson(req);
    let other;
    if (body.pseudo) {
      [other] = await query('SELECT id FROM users WHERE lower(pseudo) = lower($1)', [String(body.pseudo).trim()]);
    } else if (body.user_id) {
      [other] = await query('SELECT id FROM users WHERE id = $1', [String(body.user_id)]);
    }
    if (!other) throw fail('Surfeur introuvable.', 404);
    if (other.id === me.id) throw fail('Tu ne peux pas t’ajouter toi-même.');
    const [a, b] = pair(me.id, other.id);

    if (body.action === 'request') {
      const [existing] = await query('SELECT status, requested_by FROM friendships WHERE user_a = $1 AND user_b = $2', [a, b]);
      if (existing && existing.status === 'pending' && existing.requested_by !== me.id) {
        await query(`UPDATE friendships SET status = 'accepted' WHERE user_a = $1 AND user_b = $2`, [a, b]);
      } else if (!existing) {
        await query('INSERT INTO friendships (user_a, user_b, requested_by) VALUES ($1, $2, $3)', [a, b, me.id]);
      }
    } else if (body.action === 'accept') {
      await query(
        `UPDATE friendships SET status = 'accepted' WHERE user_a = $1 AND user_b = $2 AND requested_by <> $3`,
        [a, b, me.id]
      );
    } else if (body.action === 'remove') {
      await query('DELETE FROM friendships WHERE user_a = $1 AND user_b = $2', [a, b]);
    } else {
      throw fail('Action inconnue', 400);
    }
    return send(res, 200, await list(me.id));
  } catch (err) {
    return handleError(res, err);
  }
}
