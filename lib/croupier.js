import { query } from './db.js';
import { allSpots } from './spots.js';
import { spotReports } from './reports.js';
import { live, simulated } from '../routes/conditions.js';

// Le croupier : estime pour chaque spot la probabilité d'être le mieux noté demain,
// en déduit une cote, et explique son choix. Calculé une fois par jour puis gardé en base.

const MODEL = process.env.CROUPIER_MODEL || 'mistral/mistral-small';
const GATEWAY = 'https://ai-gateway.vercel.sh/v1/chat/completions';
const MARGIN = 0.9; // la « maison » garde 10 % : cote = 0,9 / probabilité

export const parisDay = (offset = 0) => {
  const d = new Date(Date.now() + offset * 86_400_000);
  return d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const oddsOf = (p) => clamp(Math.round((MARGIN / Math.max(p, 0.01)) * 10) / 10, 1.2, 25);

// Score « surfabilité » simple et explicable : sert de base au modèle et de secours s'il ne répond pas.
function heuristic(f) {
  let s = 0;
  const h = f.vagues_m;
  if (h != null) s += h < 0.5 ? -2 : h < 1 ? 0 : h <= 2.5 ? 2 : h <= 3.5 ? 1 : -1;
  if (f.periode_s != null) s += f.periode_s >= 12 ? 1.5 : f.periode_s >= 9 ? 0.8 : 0;
  if (f.vent_kmh != null) s += f.vent_kmh < 12 ? 1 : f.vent_kmh < 25 ? 0 : -1.5;
  if (f.pluie_48h_mm > 20) s -= 1; // risque de rejets après fortes pluies
  if (f.note_surfeurs != null) s += (f.note_surfeurs - 3) * 0.6;
  if (f.etat === 'watch') s -= 0.8;
  return s;
}

// Raison lisible quand le modèle n'a pas répondu.
function explain(f) {
  const parts = [];
  if (f.vagues_m != null) parts.push(`vagues ${String(f.vagues_m).replace('.', ',')} m`);
  if (f.vent_kmh != null) parts.push(f.vent_kmh < 12 ? 'vent faible' : f.vent_kmh < 25 ? 'vent modéré' : 'vent fort');
  if (f.pluie_48h_mm > 20) parts.push('fortes pluies');
  if (f.note_surfeurs != null) parts.push(`noté ${String(f.note_surfeurs).replace('.', ',')}/5`);
  return parts.join(', ');
}

function softmax(scores) {
  const max = Math.max(...scores);
  const e = scores.map((s) => Math.exp(s - max));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / sum);
}

async function gatewayToken(requestToken) {
  if (process.env.AI_GATEWAY_API_KEY) return process.env.AI_GATEWAY_API_KEY;
  // Jeton OIDC fourni par Vercel à chaque requête : pas de clé à stocker.
  if (requestToken) return requestToken;
  if (process.env.VERCEL_OIDC_TOKEN) return process.env.VERCEL_OIDC_TOKEN;
  try {
    const { getVercelOidcToken } = await import('@vercel/functions/oidc');
    return await getVercelOidcToken();
  } catch {
    return null;
  }
}

// Seules des données agrégées par spot partent vers le modèle : aucune donnée de surfeur.
async function askModel(features, base, requestToken) {
  const token = await gatewayToken(requestToken);
  if (!token) throw new Error('aucun jeton pour la passerelle IA');
  const table = features.map((f, i) => ({ ...f, proba_formule: Math.round(base[i] * 100) / 100 }));
  const res = await fetch(GATEWAY, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    signal: AbortSignal.timeout(12_000),
    body: JSON.stringify({
      model: MODEL,
      temperature: 0.4,
      max_tokens: 700,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: 'Tu es le croupier d’un jeu de pronostic de surf sans argent réel, sur la côte basque. '
            + 'Pour chaque spot, estime la probabilité qu’il soit le mieux noté par les surfeurs demain matin. '
            + 'Tiens compte des vagues (idéal 1 à 2,5 m), de la période, du vent, des fortes pluies (risque de pollution) '
            + 'et de la note des surfeurs. Les probabilités font 1 au total. Réponds uniquement en JSON : '
            + '{"spots":[{"id":"…","p":0.25,"raison":"8 mots max"}],"commentaire":"2 phrases de croupier, ton joueur, en français, '
            + 'qui rappelle de vérifier la qualité de l’eau si besoin"}'
        },
        { role: 'user', content: JSON.stringify(table) }
      ]
    })
  });
  if (!res.ok) throw new Error(`passerelle IA ${res.status} ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  const text = data.choices?.[0]?.message?.content || '';
  const json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  const ids = new Set(features.map((f) => f.id));
  const spots = (json.spots || []).filter((s) => ids.has(s.id) && Number.isFinite(+s.p) && +s.p >= 0);
  if (spots.length < features.length - 1) throw new Error('réponse du modèle incomplète');
  return { spots, commentaire: String(json.commentaire || '').slice(0, 400) };
}

async function featuresFor(spots) {
  const demo = Boolean(process.env.WEATHER_DEMO);
  return Promise.all(spots.map(async (s, i) => {
    let c = null;
    try { c = await live(s); } catch { c = demo ? simulated() : null; }
    // En démonstration, chaque spot reçoit des conditions un peu différentes.
    if (c?.source === 'simulation') c = { ...c, waves: { ...c.waves, h: Math.round((0.6 + ((i * 7) % 10) / 4) * 10) / 10 } };
    return {
      id: s.id,
      nom: `${s.name} (${s.town})`,
      vagues_m: c?.waves?.h ?? null,
      periode_s: c?.waves?.period ?? null,
      vent_kmh: c?.weather?.ws ?? null,
      pluie_48h_mm: c?.rain48 ?? null,
      note_surfeurs: s.rating?.avg ?? null,
      etat: s.status?.level || 'unknown',
      alerte: s.status?.level === 'alert'
    };
  }));
}

async function compute(day, requestToken) {
  const spots = await spotReports(await allSpots());
  const features = await featuresFor(spots);
  const open = features.filter((f) => !f.alerte);
  const base = softmax(open.map(heuristic));

  let source = 'formule';
  let probs = base;
  let reasons = {};
  let commentaire = 'Le croupier n’a pas pu consulter son modèle : les cotes viennent de la formule de secours (vagues, période, vent, pluie, note des surfeurs).';
  try {
    const ai = await askModel(open, base, requestToken);
    if (ai) {
      const raw = open.map((f) => +(ai.spots.find((s) => s.id === f.id)?.p ?? 0) || 0.01);
      const sum = raw.reduce((a, b) => a + b, 0);
      probs = raw.map((p) => p / sum);
      reasons = Object.fromEntries(ai.spots.map((s) => [s.id, String(s.raison || '').slice(0, 80)]));
      if (ai.commentaire) commentaire = ai.commentaire;
      source = MODEL;
    }
  } catch (err) {
    console.error('Croupier IA indisponible :', err.message);
  }

  const table = features.map((f) => {
    const i = open.indexOf(f);
    const p = i >= 0 ? probs[i] : 0;
    return {
      id: f.id,
      name: f.nom,
      closed: f.alerte,
      p: Math.round(p * 1000) / 1000,
      odds: f.alerte ? null : oddsOf(p),
      reason: f.alerte ? 'Table fermée : signalements de santé récents' : reasons[f.id] || explain(f),
      inputs: { vagues_m: f.vagues_m, periode_s: f.periode_s, vent_kmh: f.vent_kmh, pluie_48h_mm: f.pluie_48h_mm, note: f.note_surfeurs }
    };
  });
  return { day, source, commentaire, table, computed_at: new Date().toISOString() };
}

// Cotes pour un jour donné, calculées une fois par jour. Si le modèle n'a pas répondu,
// la formule de secours n'est gardée que 20 minutes avant un nouvel essai.
const RETRY_MS = 20 * 60_000;
export async function oddsFor(day, requestToken) {
  const [row] = await query('SELECT payload FROM casino_days WHERE day = $1', [day]);
  const cached = row && (typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload);
  if (cached && (cached.source !== 'formule' || Date.now() - Date.parse(cached.computed_at) < RETRY_MS)) return cached;
  const payload = await compute(day, requestToken);
  if (cached && payload.source === 'formule') return cached;
  await query(
    `INSERT INTO casino_days (day, payload) VALUES ($1, $2)
     ON CONFLICT (day) DO UPDATE SET payload = EXCLUDED.payload, created_at = now()`,
    [day, JSON.stringify(payload)]
  );
  return payload;
}

// Spot gagnant d'un jour passé : la meilleure note moyenne des sessions de ce jour-là.
export async function winnerOf(day) {
  const [w] = await query(
    `SELECT spot_id, AVG(rating)::float8 AS avg, COUNT(*)::int AS n
     FROM sessions WHERE session_date = $1 AND rating IS NOT NULL
     GROUP BY spot_id ORDER BY avg DESC, n DESC LIMIT 1`,
    [day]
  );
  return w || null;
}
