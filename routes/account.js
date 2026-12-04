import { randomUUID } from 'node:crypto';
import { query } from '../lib/db.js';
import { send, readJson, deviceIdFrom, methodNotAllowed, handleError } from '../lib/http.js';
import {
  PSEUDO_RE, hashPassword, verifyPassword, userCookie, clearUserCookie, currentUser, requireUser
} from '../lib/users.js';
import { deleteFiles } from '../lib/storage.js';

const fail = (message, status = 422) => Object.assign(new Error(message), { status });

async function profile(user) {
  const [counts] = await query(
    `SELECT (SELECT COUNT(*)::int FROM clips WHERE user_id = $1) AS clips,
            (SELECT COUNT(*)::int FROM friendships WHERE status = 'accepted' AND (user_a = $1 OR user_b = $1)) AS friends,
            -- greenskill-ignore G09 : requête d'une seule ligne, chaque sous-requête s'exécute une fois.
            (SELECT COUNT(*)::int FROM clip_likes l JOIN clips c ON c.id = l.clip_id WHERE c.user_id = $1) AS likes`,
    [user.id]
  );
  return { ...user, ...counts };
}

// Rattache les sessions déjà notées sur ce téléphone au compte.
async function linkDevice(req, userId) {
  const device = deviceIdFrom(req);
  if (device) await query('UPDATE sessions SET user_id = $1 WHERE device_id = $2 AND user_id IS NULL', [userId, device]);
}

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const user = await currentUser(req);
      return send(res, 200, { user: user ? await profile(user) : null });
    }

    if (req.method === 'POST') {
      const body = await readJson(req);

      if (body.action === 'logout') return send(res, 200, { ok: true }, { 'Set-Cookie': clearUserCookie(req) });

      const pseudo = String(body.pseudo || '').trim();
      const password = String(body.password || '');

      if (body.action === 'signup') {
        if (!PSEUDO_RE.test(pseudo)) throw fail('Pseudo : 3 à 20 caractères, lettres, chiffres, point, tiret ou souligné.');
        if (password.length < 8) throw fail('Mot de passe : 8 caractères minimum.');
        if (body.age15 !== true) throw fail('Il faut avoir 15 ans ou plus pour créer un compte.');
        const [taken] = await query('SELECT 1 FROM users WHERE lower(pseudo) = lower($1)', [pseudo]);
        if (taken) throw fail('Ce pseudo est déjà pris.', 409);
        const id = randomUUID();
        await query('INSERT INTO users (id, pseudo, pass_hash) VALUES ($1, $2, $3)', [id, pseudo, await hashPassword(password)]);
        await linkDevice(req, id);
        const [user] = await query('SELECT id, pseudo, bio, influencer, created_at FROM users WHERE id = $1', [id]);
        return send(res, 201, { user: await profile(user) }, { 'Set-Cookie': userCookie(req, id) });
      }

      if (body.action === 'login') {
        const [row] = await query('SELECT id, pass_hash FROM users WHERE lower(pseudo) = lower($1)', [pseudo]);
        if (!row || !(await verifyPassword(password, row.pass_hash))) {
          await new Promise((r) => setTimeout(r, 400));
          throw fail('Pseudo ou mot de passe incorrect.', 401);
        }
        await linkDevice(req, row.id);
        const [user] = await query('SELECT id, pseudo, bio, influencer, created_at FROM users WHERE id = $1', [row.id]);
        return send(res, 200, { user: await profile(user) }, { 'Set-Cookie': userCookie(req, row.id) });
      }
      throw fail('Action inconnue', 400);
    }

    if (req.method === 'PATCH') {
      const user = await requireUser(req);
      const body = await readJson(req);
      const bio = String(body.bio || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 160) || null;
      await query('UPDATE users SET bio = $1 WHERE id = $2', [bio, user.id]);
      return send(res, 200, { user: await profile({ ...user, bio }) });
    }

    if (req.method === 'DELETE') {
      const user = await requireUser(req);
      const clips = await query('SELECT video_url, poster_url FROM clips WHERE user_id = $1', [user.id]);
      await deleteFiles(clips.flatMap((c) => [c.video_url, c.poster_url]));
      await query('DELETE FROM friendships WHERE user_a = $1 OR user_b = $1', [user.id]);
      await query('UPDATE lineup_games SET user_id = NULL WHERE user_id = $1', [user.id]); // sort du classement
      await query('UPDATE sessions SET user_id = NULL WHERE user_id = $1', [user.id]);
      await query('DELETE FROM users WHERE id = $1', [user.id]); // clips, likes et signalements suivent (cascade)
      return send(res, 200, { deleted: true }, { 'Set-Cookie': clearUserCookie(req) });
    }

    return methodNotAllowed(res, ['GET', 'POST', 'PATCH', 'DELETE']);
  } catch (err) {
    return handleError(res, err);
  }
}
