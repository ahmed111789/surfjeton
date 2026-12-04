import { randomUUID } from 'node:crypto';
import { query } from '../lib/db.js';
import { send, readJson, deviceIdFrom, methodNotAllowed, handleError } from '../lib/http.js';
import { oddsFor, winnerOf, parisDay } from '../lib/croupier.js';

// La Roue des Spots : on parie des jetons (sans aucune valeur) sur le spot le mieux noté demain.
// Les jetons se gagnent en aidant : session notée, symptômes déclarés, spot confirmé.

const WELCOME = 100;
const MAX_BET = 500;
const RETENTION = '3 months';
const fail = (message, status = 422) => Object.assign(new Error(message), { status });

async function balanceOf(device) {
  const [b] = await query(
    `SELECT
       (SELECT COUNT(*)::int FROM sessions WHERE device_id = $1) AS sessions,
       (SELECT COUNT(*)::int FROM health_reports WHERE device_id = $1) AS health,
       (SELECT COUNT(*)::int FROM spot_confirmations WHERE device_id = $1) AS confirmations,
       (SELECT COALESCE(SUM(payout - amount), 0)::int FROM casino_bets WHERE device_id = $1 AND status <> 'en_cours') AS results,
       (SELECT COALESCE(SUM(amount), 0)::int FROM casino_bets WHERE device_id = $1 AND status = 'en_cours') AS staked`,
    [device]
  );
  const earned = b.sessions * 10 + b.health * 5 + b.confirmations * 5;
  return { balance: WELCOME + earned + b.results - b.staked, earned, staked: b.staked, ...b };
}

// Règlement des paris des jours passés, au moment où le joueur revient.
async function settle(device) {
  const due = await query(
    `SELECT DISTINCT target_day::text AS day FROM casino_bets
     WHERE device_id = $1 AND status = 'en_cours' AND target_day < $2`,
    [device, parisDay()]
  );
  for (const { day } of due) {
    const w = await winnerOf(day);
    if (!w) {
      // Personne n'a noté de session ce jour-là : mise rendue.
      await query(`UPDATE casino_bets SET status = 'rembourse', payout = amount WHERE device_id = $1 AND target_day = $2 AND status = 'en_cours'`, [device, day]);
    } else {
      await query(
        `UPDATE casino_bets SET status = CASE WHEN spot_id = $3 THEN 'gagne' ELSE 'perdu' END,
                payout = CASE WHEN spot_id = $3 THEN ROUND(amount * odds)::int ELSE 0 END
         WHERE device_id = $1 AND target_day = $2 AND status = 'en_cours'`,
        [device, day, w.spot_id]
      );
    }
  }
}

async function state(device, token) {
  const target = parisDay(1);
  const yesterday = parisDay(-1);
  const [odds, past, winner] = await Promise.all([
    oddsFor(target, token),
    query('SELECT payload FROM casino_days WHERE day = $1', [yesterday]),
    winnerOf(yesterday)
  ]);
  // Data Detective du croupier : le favori d'hier comparé au spot vraiment le mieux noté.
  let review = null;
  if (past[0]) {
    const p = typeof past[0].payload === 'string' ? JSON.parse(past[0].payload) : past[0].payload;
    const fav = [...p.table].filter((t) => !t.closed).sort((a, b) => b.p - a.p)[0];
    review = { day: yesterday, favorite: fav?.id || null, winner: winner?.spot_id || null, avg: winner?.avg ?? null, source: p.source };
  }
  const out = { target, odds, review, rules: { welcome: WELCOME, perSession: 10, perHealth: 5, perConfirmation: 5, maxBet: MAX_BET } };
  if (device) {
    await settle(device);
    const [wallet, bets] = await Promise.all([
      balanceOf(device),
      query(
        `SELECT id, spot_id, target_day::text AS day, amount, odds::float8 AS odds, status, payout
         FROM casino_bets WHERE device_id = $1 ORDER BY created_at DESC LIMIT 20`,
        [device]
      )
    ]);
    Object.assign(out, { wallet, bets });
  }
  return out;
}

export default async function handler(req, res) {
  try {
    const device = deviceIdFrom(req);
    const token = req.headers['x-vercel-oidc-token'];
    if (req.method === 'GET') return send(res, 200, await state(device, token));

    if (req.method === 'POST') {
      if (!device) throw fail('Appareil inconnu', 400);
      const { spot, amount } = await readJson(req);
      const stake = Math.floor(Number(amount));
      if (!Number.isFinite(stake) || stake < 1 || stake > MAX_BET) throw fail(`Mise entre 1 et ${MAX_BET} jetons.`);
      const target = parisDay(1);
      const line = (await oddsFor(target, token)).table.find((t) => t.id === spot);
      if (!line) throw fail('Spot inconnu');
      if (line.closed) throw fail('Table fermée : des symptômes ont été signalés récemment sur ce spot.');
      await settle(device);
      const { balance } = await balanceOf(device);
      if (stake > balance) throw fail(`Pas assez de jetons (il t’en reste ${balance}).`);
      await query(
        'INSERT INTO casino_bets (id, device_id, spot_id, target_day, amount, odds) VALUES ($1, $2, $3, $4, $5, $6)',
        [randomUUID(), device, spot, target, stake, line.odds]
      );
      await query(`DELETE FROM casino_bets WHERE created_at < now() - interval '${RETENTION}'`);
      return send(res, 201, await state(device, token));
    }

    return methodNotAllowed(res, ['GET', 'POST']);
  } catch (err) {
    return handleError(res, err);
  }
}
