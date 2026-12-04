import { api, deviceId, showStatus, el, formatDate } from './app.js';
import { sound } from './sound.js';

const $ = (id) => document.getElementById(id);
const wheel = $('wheel');
const COLORS = ['#be185d', '#0a4f6e', '#c2410c', '#0b7285', '#7c3aed', '#17663a', '#b45309', '#1d4ed8', '#9d174d', '#0f766e'];
let data = null;
let angle = 0;

const pct = (p) => `${Math.round(p * 100)} %`;
const short = (name) => name.replace(/\s*\(.*\)$/, '');
const fmt = (v, unit) => (v == null ? '—' : `${v} ${unit}`);

// La roue est un simple SVG : une part par spot ouvert, taille = probabilité.
function drawWheel(table) {
  const open = table.filter((t) => !t.closed && t.p > 0);
  wheel.textContent = '';
  const ns = 'http://www.w3.org/2000/svg';
  const make = (tag, attrs) => { const n = document.createElementNS(ns, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };
  const rot = make('g', { id: 'wheel-rot' });
  let a0 = -Math.PI / 2;
  open.forEach((t, i) => {
    const a1 = a0 + t.p * 2 * Math.PI;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const [x0, y0, x1, y1] = [Math.cos(a0) * 100, Math.sin(a0) * 100, Math.cos(a1) * 100, Math.sin(a1) * 100];
    rot.append(make('path', { d: `M0 0 L${x0.toFixed(2)} ${y0.toFixed(2)} A100 100 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}Z`, fill: COLORS[i % COLORS.length], 'data-id': t.id }));
    if (t.p > 0.06) {
      const mid = (a0 + a1) / 2;
      const label = make('text', { x: (Math.cos(mid) * 62).toFixed(1), y: (Math.sin(mid) * 62).toFixed(1), transform: `rotate(${((mid * 180) / Math.PI).toFixed(1)} ${(Math.cos(mid) * 62).toFixed(1)} ${(Math.sin(mid) * 62).toFixed(1)})` });
      label.textContent = short(t.name).slice(0, 14);
      rot.append(label);
    }
    t._a = [a0, a1];
    a0 = a1;
  });
  rot.append(make('circle', { r: 16, class: 'hub' }));
  wheel.append(rot);
}

// Animation CSS (transform) : le navigateur la calcule sur le GPU, aucune boucle JS.
function spinTo(spotId) {
  const t = data.odds.table.find((x) => x.id === spotId);
  const rot = $('wheel-rot');
  if (!t?._a || !rot) return Promise.resolve();
  const mid = ((t._a[0] + t._a[1]) / 2) * (180 / Math.PI) + 90; // 0° = en haut
  angle += 1440 + ((360 - ((angle + mid) % 360)) % 360);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { rot.style.transform = `rotate(${angle}deg)`; return Promise.resolve(); }
  rot.style.transition = 'transform 3.2s cubic-bezier(.17,.67,.2,1)';
  rot.style.transform = `rotate(${angle}deg)`;
  let ticks = 0;
  const tick = setInterval(() => { sound.play('tick'); if (++ticks > 22) clearInterval(tick); }, 140);
  return new Promise((r) => rot.addEventListener('transitionend', () => { clearInterval(tick); r(); }, { once: true }));
}

function renderOdds() {
  const { odds } = data;
  $('target-day').textContent = formatDate(odds.day, { weekday: 'long', day: 'numeric', month: 'long' });
  $('croupier-says').textContent = odds.commentaire;
  $('croupier-source').textContent = odds.source === 'formule'
    ? 'Cotes : formule de secours (le modèle d’IA n’a pas répondu).'
    : `Cotes et commentaire : modèle d’IA ${odds.source}, calculés une fois pour la journée.`;
  const rows = [...odds.table].sort((a, b) => (a.closed - b.closed) || b.p - a.p);
  $('odds').replaceChildren(...rows.map((t) => el('tr', { class: t.closed ? 'closed' : '' },
    el('th', { scope: 'row' }, t.name, el('span', { class: 'why' }, t.reason || '')),
    el('td', {}, t.closed ? '—' : pct(t.p)),
    el('td', {}, t.closed ? 'Fermée' : `×${t.odds}`))));
  $('inputs').replaceChildren(...rows.map((t) => el('tr', {},
    el('th', { scope: 'row' }, short(t.name)),
    el('td', {}, fmt(t.inputs.vagues_m, 'm')), el('td', {}, fmt(t.inputs.periode_s, 's')),
    el('td', {}, fmt(t.inputs.vent_kmh, 'km/h')), el('td', {}, fmt(t.inputs.pluie_48h_mm, 'mm')),
    el('td', {}, t.inputs.note == null ? '—' : `${t.inputs.note}/5`))));
  const select = $('bet-spot');
  const keep = select.value;
  select.replaceChildren(...rows.filter((t) => !t.closed).map((t) => el('option', { value: t.id }, `${short(t.name)} · ×${t.odds}`)));
  if (keep) select.value = keep;
  drawWheel(odds.table);
  updateGain();
}

function renderWallet() {
  const w = data.wallet;
  $('balance').textContent = w ? w.balance : 100;
  $('bet-amount').max = Math.min(500, w ? w.balance : 100);
  const labels = { en_cours: 'En cours', gagne: 'Gagné', perdu: 'Perdu', rembourse: 'Mise rendue' };
  const name = (id) => short(data.odds.table.find((t) => t.id === id)?.name || id);
  const bets = data.bets || [];
  $('bets').replaceChildren(...(bets.length ? bets.map((b) => el('li', { class: `bet ${b.status}` },
    el('strong', {}, `${b.amount} jetons sur ${name(b.spot_id)} (×${b.odds})`),
    el('span', {}, ` · ${formatDate(b.day, { day: 'numeric', month: 'short' })} · ${labels[b.status]}${b.status === 'gagne' ? ` : +${b.payout}` : ''}`)))
    : [el('li', {}, 'Aucun pari pour l’instant.')]));
  const r = data.review;
  $('review-card').hidden = !r;
  if (r) {
    $('review').textContent = !r.winner
      ? `Personne n’a noté de session hier : impossible de vérifier. Le favori était ${name(r.favorite)}.`
      : r.winner === r.favorite
        ? `Oui ! Favori : ${name(r.favorite)}. Spot le mieux noté par les surfeurs : ${name(r.winner)} (${r.avg.toFixed(1)}/5).`
        : `Non. Favori : ${name(r.favorite)}, mais les surfeurs ont mieux noté ${name(r.winner)} (${r.avg.toFixed(1)}/5). Le modèle se trompe aussi.`;
  }
}

function updateGain() {
  const t = data?.odds.table.find((x) => x.id === $('bet-spot').value);
  const n = Math.max(0, Math.floor(+$('bet-amount').value || 0));
  $('bet-gain').textContent = t ? `Si ${short(t.name)} gagne : ${Math.round(n * t.odds)} jetons.` : '';
}

async function load() {
  try {
    data = await api('/api/casino');
    renderOdds();
    renderWallet();
  } catch (err) {
    $('croupier-says').textContent = `Le casino est fermé pour le moment (${err.message}).`;
  }
}

$('bet-amount').addEventListener('input', updateGain);
$('bet-spot').addEventListener('change', updateGain);
document.querySelector('.chip-picks').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const input = $('bet-amount');
  const max = +input.max || 100;
  input.value = b.dataset.all ? max : Math.min(max, (+input.value || 0) + +b.dataset.add);
  sound.play('chip');
  if (b.dataset.all) document.dispatchEvent(new CustomEvent('sj:allin'));
  updateGain();
});

$('bet-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const spot = $('bet-spot').value;
  const amount = Math.floor(+$('bet-amount').value);
  const btn = e.submitter || e.target.querySelector('[type=submit]');
  btn.disabled = true;
  try {
    const device = deviceId({ create: true });
    const next = await api('/api/casino', { method: 'POST', body: { spot, amount }, device });
    await spinTo(spot);
    data = next;
    renderWallet();
    sound.play('chip');
    showStatus($('bet-status'), `Pari enregistré : ${amount} jetons. Résultat après les sessions de demain.`, 'ok');
  } catch (err) {
    sound.play('lose');
    showStatus($('bet-status'), err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

const soundBtn = $('sound-toggle');
const paintSound = () => { soundBtn.setAttribute('aria-pressed', String(sound.on)); soundBtn.textContent = sound.on ? '🔊 Son activé' : '🔇 Son coupé'; };
soundBtn.addEventListener('click', () => { sound.on = !sound.on; paintSound(); sound.play('win'); });
paintSound();

load();
