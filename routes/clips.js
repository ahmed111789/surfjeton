import { randomUUID } from 'node:crypto';
import { query } from '../lib/db.js';
import { send, readRaw, searchParams, isUuid, methodNotAllowed, handleError } from '../lib/http.js';
import { currentUser, requireUser } from '../lib/users.js';
import { allSpots } from '../lib/spots.js';
import { spotReports } from '../lib/reports.js';
import { saveFile, deleteFiles } from '../lib/storage.js';

export const MAX_BYTES = 4_000_000; // ~15 s en 480p à 1 Mbit/s, sous la limite de 4,5 Mo des fonctions
const MAX_SECONDS = 15.5;
const PAGE = 8;
const TYPES = { 'video/webm': 'webm', 'video/mp4': 'mp4', 'video/quicktime': 'mov' };
const fail = (message, status = 422) => Object.assign(new Error(message), { status });

function readMeta(req) {
  try {
    return JSON.parse(Buffer.from(String(req.headers['x-clip-meta'] || ''), 'base64').toString('utf8'));
  } catch {
    throw fail('Métadonnées du clip invalides');
  }
}

async function feed(req, me) {
  const params = searchParams(req);
  const tab = params.get('tab') === 'friends' ? 'friends' : 'foryou';
  const offset = Math.max(0, Math.min(500, parseInt(params.get('offset') || '0', 10) || 0));
  const only = params.get('clip');
  const userId = me?.id || null;

  const friendsSql = `EXISTS (SELECT 1 FROM friendships f WHERE f.status = 'accepted'
                       AND ((f.user_a = $1 AND f.user_b = c.user_id) OR (f.user_b = $1 AND f.user_a = c.user_id)))`;
  const visible = `(c.visibility = 'public' OR c.user_id = $1 OR ${friendsSql})`;
  let where = `NOT c.hidden AND ${visible}`;
  if (tab === 'friends') where += ` AND (c.user_id = $1 OR ${friendsSql})`;
  const values = [userId];
  if (params.get('mine') === '1') {
    if (!userId) throw fail('Connecte-toi pour voir tes clips.', 401);
    where = 'c.user_id = $1';
  } else if (only && isUuid(only)) {
    values.push(only);
    where = `c.id = $2 AND NOT c.hidden AND ${visible}`;
  }

  // Les clips d'influenceurs remontent dans « Pour toi ».
  const rows = await query(
    `SELECT c.id, c.spot_id, c.caption, c.visibility, c.video_url, c.poster_url, c.duration_s, c.created_at,
            u.pseudo, u.influencer, c.user_id = $1 AS mine, c.hidden,
            COALESCE(lk.likes, 0) AS likes, COALESCE(lk.liked, false) AS liked
     FROM clips c JOIN users u ON u.id = c.user_id
     -- Un seul passage sur les « j'aime » de chaque clip (compte + « aimé par moi »).
     LEFT JOIN LATERAL (SELECT COUNT(*)::int AS likes, bool_or(l.user_id = $1) AS liked
                        FROM clip_likes l WHERE l.clip_id = c.id) lk ON true
     WHERE ${where}
     ORDER BY c.created_at + CASE WHEN u.influencer AND '${tab}' = 'foryou' THEN interval '3 days' ELSE interval '0' END DESC
     LIMIT ${PAGE} OFFSET ${offset}`,
    values
  );

  const spotIds = new Set(rows.map((r) => r.spot_id).filter(Boolean));
  const spots = spotIds.size ? await spotReports((await allSpots({ includePending: true })).filter((s) => spotIds.has(s.id))) : [];
  const clips = rows.map((r) => {
    const s = spots.find((x) => x.id === r.spot_id);
    return { ...r, spot: s ? { id: s.id, name: s.name, town: s.town, level: s.status.level, label: s.status.label } : null };
  });
  return { tab, clips, next: rows.length === PAGE ? offset + PAGE : null };
}

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') return send(res, 200, await feed(req, await currentUser(req)));

    if (req.method === 'POST') {
      const user = await requireUser(req);
      const type = String(req.headers['content-type'] || '').split(';')[0].trim();

      // Vignette (petite image JPEG) envoyée juste après la vidéo.
      if (type === 'image/jpeg') {
        const clipId = String(req.headers['x-clip-id'] || '');
        const [clip] = await query('SELECT id, poster_url FROM clips WHERE id = $1 AND user_id = $2', [isUuid(clipId) ? clipId : null, user.id]);
        if (!clip) throw fail('Clip introuvable', 404);
        const image = await readRaw(req, 150_000);
        const url = await saveFile(`${clip.id}.jpg`, image, 'image/jpeg');
        await query('UPDATE clips SET poster_url = $1 WHERE id = $2', [url, clip.id]);
        return send(res, 200, { poster_url: url });
      }

      if (!TYPES[type]) throw fail('Format vidéo non accepté (WebM ou MP4).');
      const meta = readMeta(req);
      const video = await readRaw(req, MAX_BYTES);
      if (!video.length) throw fail('Vidéo vide.');
      const duration = Number(meta.duration);
      if (!(duration > 0 && duration <= MAX_SECONDS)) throw fail('Un clip dure 15 secondes maximum.');

      const spots = await allSpots({ includePending: true });
      const spotId = spots.some((s) => s.id === meta.spot_id) ? meta.spot_id : null;
      const caption = String(meta.caption || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 150) || null;
      const visibility = meta.visibility === 'friends' ? 'friends' : 'public';

      const id = randomUUID();
      const videoUrl = await saveFile(`${id}.${TYPES[type]}`, video, type);
      const posterUrl = null;
      await query(
        `INSERT INTO clips (id, user_id, spot_id, caption, visibility, video_url, poster_url, duration_s, size_bytes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [id, user.id, spotId, caption, visibility, videoUrl, posterUrl, duration, video.length]
      );
      return send(res, 201, { id });
    }

    if (req.method === 'DELETE') {
      const user = await requireUser(req);
      const id = searchParams(req).get('id');
      const [clip] = await query('SELECT video_url, poster_url FROM clips WHERE id = $1 AND user_id = $2', [isUuid(id) ? id : null, user.id]);
      if (!clip) throw fail('Clip introuvable', 404);
      await deleteFiles([clip.video_url, clip.poster_url]);
      await query('DELETE FROM clips WHERE id = $1', [id]);
      return send(res, 200, { deleted: true });
    }

    return methodNotAllowed(res, ['GET', 'POST', 'DELETE']);
  } catch (err) {
    return handleError(res, err);
  }
}
