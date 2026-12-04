import { api, deviceId, getSpots, showStatus, el, formatDate } from './app.js';
import { sound } from './sound.js';

const $ = (id) => document.getElementById(id);
let game = null;
let maxBet = 200;
const spots = new Map();

const m = (h) => `${String(h).replace('.', ',')} m`;
const spotName = (id) => spots.get(id)?.name || id;

// Barres de la série : hauteur proportionnelle à la vague, « ? » pour ce qui n'est pas encore arrivé.
function bars(list, waves, { mark = -1, hidden = 0, scale } = {}) {
  const top = scale || Math.max(...waves, 0.5);
  // Hauteur passée par une variable CSS via le CSSOM : autorisé par la politique de sécurité (pas d'attribut style).
  const bar = (cls, pct, label) => {
    const li = el('li', { class: cls }, el('span', {}, label));
    li.style.setProperty('--h', `${pct}%`);
    return li;
  };
  list.replaceChildren(
    ...waves.map((h, i) => bar(i === mark ? 'ridden' : '', Math.round((h / top) * 100), m(h))),
    ...Array.from({ length: hidden }, () => bar('unknown', 30, '?'))
  );
}

function showWave() {
  const h = game.seen[game.pos];
  $('wave-n').textContent = game.pos + 1;
  $('wave-h').textContent = m(h);
  // La vague grossit selon sa hauteur : une transformation CSS, calculée par le GPU.
  const wave = $('big-wave');
  wave.style.transform = `scaleY(${Math.min(1.25, 0.35 + h / Math.max(game.hs * 2, 1))})`;
  wave.classList.remove('arrive');
  void wave.getBBox();
  wave.classList.add('arrive');
  bars($('track'), game.seen, { mark: game.pos, hidden: 2, scale: Math.max(game.hs * 1.8, ...game.seen) });
  $('gauge').hidden = true;
  $('local-says').textContent = 'Le local t’observe en silence. Il jouera sa série avec son réseau de neurones.';
  $('local-caption').textContent = 'Besoin d’un avis ? Il ne parle que contre 2 jetons.';
  sound.play('tick');
}

function setBusy(on) {
  for (const id of ['take', 'wait', 'tip']) $(id).disabled = on;
}

function showResult(r) {
  $('game').hidden = true;
  $('result').hidden = false;
  const verdicts = {
    win: ['Tu gagnes la série ! 🏆', 'win'],
    tie: ['Égalité : mise rendue.', 'chip'],
    lose: ['Le local a eu la plus belle.', 'lose']
  };
  const kind = r.payout > r.amount ? 'win' : r.payout === r.amount ? 'tie' : 'lose';
  $('verdict').textContent = r.status === 'rate' ? 'La série est passée… tu n’as rien pris ! 🌊' : verdicts[kind][0];
  const mine = r.status === 'rate' ? 'aucune vague' : m(r.ridden);
  const best = Math.max(...r.waves);
  $('verdict-detail').textContent = `Toi : ${mine}. Le local : ${r.local.height ? m(r.local.height) : 'aucune vague'}. `
    + `La plus grosse de ta série faisait ${m(best)}. ${r.payout ? `+${r.payout} jetons.` : `−${r.amount} jetons.`}`;
  const scale = Math.max(...r.waves, ...r.local.waves);
  bars($('track-me'), r.waves, { mark: r.status === 'rate' ? -1 : r.pos, scale });
  bars($('track-local'), r.local.waves, { mark: r.local.index, scale });
  sound.play(kind === 'win' ? 'win' : kind === 'tie' ? 'chip' : 'lose');
  if (kind === 'win') document.dispatchEvent(new CustomEvent('sj:allin'));
  game = null;
  loadWallet();
}

async function act(action) {
  if (!game) return;
  setBusy(true);
  try {
    const r = await api('/api/casino', { method: 'POST', body: { action, ticket: game.ticket } });
    if (r.status !== 'en_cours') return showResult(r);
    game = { ...game, ...r };
    if (action === 'tip') {
      $('gauge').hidden = false;
      $('gauge-fill').style.setProperty('--p', r.tip / 100);
      $('local-says').textContent = r.tip >= 50
        ? `« À ${r.tip} %, une plus grosse arrive encore. Moi, j’attendrais. »`
        : `« Seulement ${r.tip} % de chances qu’une plus grosse arrive. Prends-la ! »`;
      $('local-caption').textContent = 'Probabilité calculée par son réseau de neurones (−2 jetons).';
      sound.play('chip');
      loadWallet();
    } else showWave();
  } catch (err) {
    showStatus($('status'), err.message, 'error');
    // Série expirée ou déjà jouée : retour au départ au lieu de rester bloqué.
    if (err.status === 409 || err.status === 410) {
      game = null;
      $('game').hidden = true;
      $('start-form').hidden = false;
    }
  } finally {
    setBusy(false);
  }
}

$('take').addEventListener('click', () => act('take'));
$('wait').addEventListener('click', () => act('wait'));
$('tip').addEventListener('click', () => act('tip'));
$('again').addEventListener('click', () => { $('result').hidden = true; $('start-form').hidden = false; });

$('start-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('[type=submit]');
  btn.disabled = true;
  try {
    const device = deviceId({ create: true });
    game = await api('/api/casino', { method: 'POST', body: { action: 'start', spot: $('spot').value, amount: Math.floor(+$('amount').value) }, device });
    $('start-form').hidden = true;
    $('game').hidden = false;
    $('swell').textContent = `Houle du jour à ${spotName(game.spot)} : ${m(game.hs)}, période ${game.period} s (${game.source}). Mise : ${game.amount} jetons.`;
    showStatus($('status'), '', 'info');
    if (game.dailyClaimed) dailyToast(game.dailyAmount);
    showWave();
    loadWallet();
  } catch (err) {
    showStatus($('status'), err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

document.querySelector('.chip-picks').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const input = $('amount');
  const max = +input.max || maxBet;
  input.value = b.dataset.all ? max : Math.min(max, (+input.value || 0) + +b.dataset.add);
  sound.play('chip');
  if (b.dataset.all) document.dispatchEvent(new CustomEvent('sj:allin'));
});

function dailyToast(amount) {
  const t = $('daily-toast');
  t.textContent = `🎁 +${amount} jetons du jour ! Reviens demain pour les suivants.`;
  t.hidden = false;
  sound.play('win');
  document.dispatchEvent(new CustomEvent('sj:allin'));
}

async function loadWallet() {
  try {
    const d = await api('/api/casino');
    maxBet = d.rules.maxBet;
    const balance = d.wallet ? d.wallet.balance : d.rules.welcome + d.dailyAmount;
    if (d.dailyClaimed) dailyToast(d.dailyAmount);
    const board = d.leaderboard || [];
    $('leaderboard').replaceChildren(...(board.length ? board.map((p, i) => el('li', {},
      el('span', { class: 'rank' }, ['🥇', '🥈', '🥉'][i] || `${i + 1}`),
      el('strong', {}, `${p.pseudo}${p.influencer ? ' ⭐' : ''}`),
      el('span', { class: p.net < 0 ? 'net neg' : 'net' }, `${p.net > 0 ? '+' : ''}${p.net} jetons`),
      el('span', { class: 'small' }, ` · ${p.games} série${p.games > 1 ? 's' : ''} · record ${p.best ? m(p.best) : 'aucun'}`)))
      : [el('li', { class: 'empty' }, 'Personne cette semaine : connecte-toi et prends la première place !')]));
    $('balance').textContent = balance;
    $('amount').max = Math.max(1, Math.min(maxBet, balance));
    $('ai-acc').textContent = `${String(d.model.accuracy).replace('.', ',')} %`;
    $('ai-base').textContent = `${String(d.model.baseline).replace('.', ',')} %`;
    $('ai-trained').textContent = d.model.trainedOn.toLocaleString('fr-FR');
    const labels = { surfe: 'surfée', rate: 'série ratée', abandon: 'abandonnée' };
    const h = d.history || [];
    $('history').replaceChildren(...(h.length ? h.map((g) => el('li', {},
      el('strong', {}, `${spotName(g.spot_id)} · ${g.payout > g.amount ? `+${g.payout - g.amount}` : g.payout === g.amount ? '±0' : `−${g.amount}`} jetons`),
      el('span', {}, ` · ${formatDate(g.created_at.slice(0, 10), { day: 'numeric', month: 'short' })} · ${labels[g.status] || g.status}${g.ridden ? ` (${m(g.ridden)} contre ${m(g.local_height)})` : ''}`)))
      : [el('li', {}, 'Aucune série pour l’instant.')]));
  } catch (err) {
    showStatus($('status'), err.message, 'error');
  }
}

async function init() {
  const list = (await getSpots()).filter((s) => s.public !== false);
  for (const s of list) spots.set(s.id, s);
  $('spot').replaceChildren(...list.map((s) => el('option', { value: s.id }, `${s.name} (${s.town})`)));
  loadWallet();
}

const soundBtn = $('sound-toggle');
const paintSound = () => { soundBtn.setAttribute('aria-pressed', String(sound.on)); soundBtn.textContent = sound.on ? '🔊 Son activé' : '🔇 Son coupé'; };
soundBtn.addEventListener('click', () => { sound.on = !sound.on; paintSound(); sound.play('win'); });
paintSound();
init();
