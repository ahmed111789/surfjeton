import { randomUUID, randomInt, randomBytes, createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { query } from '../lib/db.js';
import { send, readJson, deviceIdFrom, methodNotAllowed, handleError, isUuid } from '../lib/http.js';
import { findSpot } from '../lib/spots.js';
import { currentUser } from '../lib/users.js';
import { live, simulated } from './conditions.js';
import { rng, makeSet, features, predict, localPlay } from '../public/js/lineup-core.js';
import { MODEL } from '../public/js/lineup-model.js';

// Le Line-up : un blackjack de vagues. Les vagues d'une série arrivent une à une ;
// on prend celle-ci ou on attend une plus grosse, au risque que la série se termine.
// La partie se joue sur le serveur : le navigateur ne connaît jamais les vagues à venir.
// L'état d'une série voyage dans un ticket chiffré (AES-256-GCM) que seul le serveur sait lire :
// n'importe quelle instance du serveur peut reprendre la partie, sans attendre la base.
// Seul le résultat final est enregistré.

const WELCOME = 100;
const MAX_BET = 200;
const TIP_COST = 2;
const DAILY = 100; // jetons offerts chaque jour
const TODAY = `(now() AT TIME ZONE 'Europe/Paris')::date`;
const RETENTION = '3 months';
const fail = (message, status = 422) => Object.assign(new Error(message), { status });

const TICKET_TTL = 60 * 60_000;
const ticketKey = () => createHash('sha256').update(`surfjeton-lineup:${process.env.SESSION_SECRET || 'dev'}`).digest();

function seal(game) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', ticketKey(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(game)), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64url');
}

function unseal(ticket, device) {
  try {
    const raw = Buffer.from(String(ticket), 'base64url');
    const d = createDecipheriv('aes-256-gcm', ticketKey(), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    const game = JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString());
    if (game.device !== device || Date.now() - game.t > TICKET_TTL) throw new Error();
    return game;
  } catch {
    throw fail('Série expirée : lance-en une nouvelle.', 410);
  }
}

// Houle du spot, gardée 15 minutes en mémoire pour ne pas rappeler Open-Meteo à chaque partie.
const swellCache = new Map();
async function swellOf(spot) {
  const hit = swellCache.get(spot.id);
  if (hit && Date.now() - hit.at < 15 * 60_000) return hit;
  let c = null;
  try { c = await live(spot); } catch { c = process.env.WEATHER_DEMO ? simulated() : null; }
  const swell = {
    hs: c?.waves?.h ?? 1.2,
    period: c?.waves?.period ?? 10,
    source: c?.waves?.h != null ? c.source : 'valeurs moyennes',
    at: Date.now()
  };
  swellCache.set(spot.id, swell);
  return swell;
}

async function walletOf(device) {
  const [b] = await query(
    `SELECT
       (SELECT COUNT(*)::int FROM sessions WHERE device_id = $1) AS sessions,
       (SELECT COUNT(*)::int FROM health_reports WHERE device_id = $1) AS health,
       (SELECT COUNT(*)::int FROM spot_confirmations WHERE device_id = $1) AS confirmations,
       (SELECT COALESCE(SUM(payout - amount - tips), 0)::int FROM lineup_games WHERE device_id = $1) AS games,
       (SELECT COUNT(*)::int FROM lineup_daily WHERE device_id = $1) AS days`,
    [device]
  );
  const earned = b.sessions * 10 + b.health * 5 + b.confirmations * 5;
  return { balance: WELCOME + earned + b.games + b.days * DAILY, earned, daily: b.days * DAILY };
}

// 100 jetons offerts une fois par jour. On lit d'abord : une seule écriture par appareil et par jour.
async function claimDaily(device) {
  const [has] = await query(`SELECT 1 FROM lineup_daily WHERE device_id = $1 AND day = ${TODAY}`, [device]);
  if (has) return false;
  const rows = await query(`INSERT INTO lineup_daily (device_id, day) VALUES ($1, ${TODAY}) ON CONFLICT DO NOTHING RETURNING day`, [device]);
  return rows.length > 0;
}

// Classement de la semaine : seulement les joueurs connectés à un compte, sous leur pseudo.
function leaderboard() {
  return query(
    `SELECT u.pseudo, u.influencer, SUM(g.payout - g.amount - g.tips)::int AS net,
            COUNT(*)::int AS games, ROUND(MAX(g.ridden)::numeric, 1)::float8 AS best
     FROM lineup_games g JOIN users u ON u.id = g.user_id
     WHERE g.created_at > now() - interval '7 days'
     GROUP BY u.id, u.pseudo, u.influencer
     ORDER BY net DESC, best DESC LIMIT 10`
  );
}

function view(game, extra = {}) {
  const done = game.status !== 'en_cours';
  return {
    id: game.id,
    spot: game.spot_id,
    hs: game.hs,
    period: game.period,
    pos: game.pos,
    seen: game.waves.slice(0, game.pos + 1),
    status: game.status,
    amount: game.amount,
    tips: game.tips,
    ...(done ? { waves: game.waves, ridden: game.ridden, payout: game.payout } : { ticket: seal(game) }),
    ...extra
  };
}

// Fin de série : le local surfe sa propre série (même houle) avec son réseau.
async function finish(game, ridden, status) {
  const set = makeSet(game.hs, game.period, rng(randomInt(2 ** 31)));
  const local = localPlay(set, game.hs, game.period, MODEL);
  const payout = ridden > local.height ? game.amount * 2 : ridden === local.height ? game.amount : 0;
  Object.assign(game, { status, ridden, payout });
  // Une seule écriture par série ; un ticket déjà joué ne peut pas être encaissé deux fois.
  const saved = await query(
    `INSERT INTO lineup_games (id, device_id, user_id, spot_id, amount, hs, period, waves, pos, tips, status, ridden, local_height, payout)
     VALUES ($1, $2, $14, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) ON CONFLICT (id) DO NOTHING RETURNING id`,
    [game.id, game.device, game.spot_id, game.amount, game.hs, game.period, game.waves, game.pos, game.tips, status, ridden, local.height, payout, game.user]
  );
  if (!saved.length) throw fail('Cette série est déjà terminée.', 409);
  return view(game, { local: { waves: set, index: local.index, height: local.height } });
}

export default async function handler(req, res) {
  try {
    const device = deviceIdFrom(req);

    if (req.method === 'GET') {
      const out = {
        rules: { welcome: WELCOME, maxBet: MAX_BET, tipCost: TIP_COST, perSession: 10, perHealth: 5, perConfirmation: 5 },
        model: { accuracy: MODEL.accuracy, baseline: MODEL.baseline, trainedOn: MODEL.trainedOn },
        dailyAmount: DAILY,
        leaderboard: await leaderboard()
      };
      if (device) {
        out.dailyClaimed = await claimDaily(device);
        const [wallet, history] = await Promise.all([
          walletOf(device),
          query(
            `SELECT spot_id, amount, status, ridden, local_height, payout, created_at
             FROM lineup_games WHERE device_id = $1 AND status <> 'en_cours' ORDER BY created_at DESC LIMIT 8`,
            [device]
          )
        ]);
        Object.assign(out, { wallet, history });
      }
      return send(res, 200, out);
    }

    if (req.method !== 'POST') return methodNotAllowed(res, ['GET', 'POST']);
    if (!device) throw fail('Appareil inconnu', 400);
    const body = await readJson(req);

    if (body.action === 'start') {
      const spot = await findSpot(body.spot);
      if (!spot) throw fail('Spot inconnu');
      const amount = Math.floor(Number(body.amount));
      if (!Number.isFinite(amount) || amount < 1 || amount > MAX_BET) throw fail(`Mise entre 1 et ${MAX_BET} jetons.`);
      const dailyClaimed = await claimDaily(device);
      const [{ balance }, swell, user] = await Promise.all([walletOf(device), swellOf(spot), currentUser(req).catch(() => null)]);
      if (amount > balance) throw fail(`Pas assez de jetons (il t’en reste ${balance}).`);
      const game = {
        id: randomUUID(), device, user: user?.id || null, t: Date.now(), spot_id: spot.id, amount, hs: swell.hs, period: swell.period,
        waves: makeSet(swell.hs, swell.period, rng(randomInt(2 ** 31))), pos: 0, tips: 0, status: 'en_cours'
      };
      await query(`DELETE FROM lineup_games WHERE created_at < now() - interval '${RETENTION}'`);
      await query(`DELETE FROM lineup_daily WHERE day < ${TODAY} - interval '${RETENTION}'`);
      return send(res, 201, view(game, { source: swell.source, dailyClaimed, dailyAmount: DAILY }));
    }

    const game = unseal(body.ticket, device);

    if (body.action === 'wait') {
      game.pos += 1;
      if (game.pos >= game.waves.length) {
        game.pos = game.waves.length - 1;
        return send(res, 200, await finish(game, 0, 'rate'));
      }
      return send(res, 200, view(game));
    }

    if (body.action === 'take') return send(res, 200, await finish(game, game.waves[game.pos], 'surfe'));

    if (body.action === 'tip') {
      // Le tuyau du coach : la sortie du réseau, seulement contre 2 jetons (jamais envoyée avant).
      const { balance } = await walletOf(device);
      if (balance - game.amount - game.tips < TIP_COST) throw fail('Pas assez de jetons pour un tuyau.');
      game.tips += TIP_COST;
      const p = predict(MODEL, features(game.waves.slice(0, game.pos + 1), game.hs, game.period));
      return send(res, 200, view(game, { tip: Math.min(99, Math.max(1, Math.round(p * 100))) }));
    }

    throw fail('Action inconnue', 400);
  } catch (err) {
    return handleError(res, err);
  }
}
