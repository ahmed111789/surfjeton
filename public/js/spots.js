import { POLLUTION, SYMPTOMS, ICONS, labelOf, distanceKm } from './data.js';
import {
  KEYS, store, api, deviceId, el, showStatus, formatDate, formatKm,
  getSpots, favorites, getPosition, checkProximity, proximityMessage
} from './app.js';
import { renderDetective } from './detective.js';

const NS = 'http://www.w3.org/2000/svg';
const mapBox = document.getElementById('map');
const card = document.getElementById('spot-card');
const mapStatus = document.getElementById('map-status');

let spots = [];
let here = null;
let selected = null;

// ---------- Carte (dessinée sur place, aucune tuile externe) ----------

const BOUNDS = { north: 43.70, south: 43.34, west: -1.84, east: -1.38 };
const SCALE = 1000;
const KX = Math.cos((43.5 * Math.PI) / 180);
const project = ({ lat, lng }) => ({ x: (lng - BOUNDS.west) * KX * SCALE, y: (BOUNDS.north - lat) * SCALE });
const inBounds = ({ lat, lng }) => lat <= BOUNDS.north && lat >= BOUNDS.south && lng >= BOUNDS.west && lng <= BOUNDS.east;
const WIDTH = (BOUNDS.east - BOUNDS.west) * KX * SCALE;
const HEIGHT = (BOUNDS.north - BOUNDS.south) * SCALE;

// Trait de côte simplifié, du nord (Landes) au sud (Hendaye).
const COAST = [
  [43.70, -1.432], [43.66, -1.445], [43.60, -1.468], [43.53, -1.518], [43.515, -1.529], [43.50, -1.540],
  [43.488, -1.556], [43.482, -1.561], [43.476, -1.567], [43.46, -1.580], [43.445, -1.596], [43.43, -1.611],
  [43.415, -1.634], [43.395, -1.660], [43.388, -1.690], [43.392, -1.718], [43.378, -1.760], [43.366, -1.789],
  [43.355, -1.795], [43.34, -1.797]
];
const TOWNS = [
  ['Hossegor', 43.665, -1.41], ['Bayonne', 43.492, -1.475], ['Anglet', 43.515, -1.50], ['Biarritz', 43.474, -1.535],
  ['Bidart', 43.437, -1.565], ['Saint-Jean-de-Luz', 43.39, -1.62], ['Hendaye', 43.36, -1.755]
];

const svg = (tag, attrs = {}, text) => {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text != null) node.textContent = text;
  return node;
};

function drawMap() {
  const map = svg('svg', { viewBox: `0 0 ${WIDTH.toFixed(0)} ${HEIGHT.toFixed(0)}`, class: 'map-svg', role: 'group', 'aria-label': 'Carte de la côte basque et des spots' });
  const defs = svg('defs');
  const grad = svg('linearGradient', { id: 'sea', x1: '0', y1: '0', x2: '1', y2: '0' });
  grad.append(svg('stop', { offset: '0', 'stop-color': '#0a4f6e' }), svg('stop', { offset: '1', 'stop-color': '#1aa3b8' }));
  defs.append(grad);
  map.append(defs, svg('rect', { width: WIDTH, height: HEIGHT, fill: 'url(#sea)' }));

  // Houle animée au large.
  for (let i = 0; i < 7; i++) {
    const y = 30 + i * 52;
    map.append(svg('path', { class: `swell s${i % 3}`, d: `M-40 ${y} q 20 -8 40 0 t 40 0 t 40 0 t 40 0 t 40 0`, fill: 'none' }));
  }

  const pts = COAST.map(([lat, lng]) => project({ lat, lng }));
  const land = [...pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`), `${WIDTH},${HEIGHT}`, `${WIDTH},0`].join(' ');
  map.append(
    svg('polygon', { points: land, class: 'land' }),
    svg('polyline', { points: pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '), class: 'beach' })
  );
  for (const [name, lat, lng] of TOWNS) {
    const p = project({ lat, lng });
    map.append(svg('text', { x: p.x, y: p.y, class: 'town' }, name));
  }

  const markers = svg('g', { class: 'markers' });
  for (const s of spots.filter(inBounds)) {
    const p = project(s);
    const g = svg('g', {
      class: `marker ${s.status?.level || 'unknown'}${s.public ? '' : ' pending'}${selected === s.id ? ' selected' : ''}`,
      transform: `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`,
      tabindex: '0', role: 'button',
      'aria-label': `${s.name}, ${s.town} : ${s.status?.label || 'pas de données'}${favorites.has(s.id) ? ', favori' : ''}`
    });
    g.append(svg('circle', { r: 16, class: 'halo' }), svg('circle', { r: 9, class: 'pin' }));
    if (favorites.has(s.id)) g.append(svg('text', { class: 'fav-star', x: 9, y: -8 }, '★'));
    if (selected === s.id) g.append(svg('text', { class: 'pin-label', x: -14, y: 4, 'text-anchor': 'end' }, s.name));
    const open = () => select(s.id, true);
    g.addEventListener('click', open);
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    markers.append(g);
  }
  // Position de l'utilisateur sous les spots, pour ne jamais les masquer.
  if (here && inBounds(here)) {
    const p = project(here);
    map.append(svg('circle', { cx: p.x, cy: p.y, r: 14, class: 'me-pulse' }), svg('circle', { cx: p.x, cy: p.y, r: 6, class: 'me' }));
  }
  map.append(markers);
  mapBox.replaceChildren(map);
}

// ---------- Fiche du spot ----------

const ago = (days) => (days <= 0 ? "aujourd'hui" : days === 1 ? 'hier' : `il y a ${days} jours`);
const dist = (s) => (here ? distanceKm(here, s) : null);

function starsText(avg) {
  const full = Math.round(avg || 0);
  return '★★★★★'.slice(0, full) + '☆☆☆☆☆'.slice(0, 5 - full);
}

function healthBlock(h) {
  if (!h || !h.visible) {
    return el('p', { class: 'hint' }, 'Aucun symptôme affiché : moins de 3 surfeurs en ont signalé ces 30 derniers jours (seuil qui protège l’anonymat).');
  }
  const kinds = Object.entries(h.symptoms).map(([k, n]) => `${ICONS[k] || ''} ${labelOf(SYMPTOMS, k)} (${n})`).join(' · ');
  const box = el('div', { class: `health ${h.cleared ? 'cleared' : 'active'}` },
    el('p', {}, el('strong', {}, `Symptômes signalés par ${h.surfers} surfeurs ces 30 derniers jours.`),
      ` Dernier signalement ${ago(h.daysAgo)} (session du ${formatDate(h.lastDate, { day: 'numeric', month: 'long' })}).`),
    kinds ? el('p', { class: 'hint' }, kinds) : null);

  const basis = h.basis === 'history'
    ? `durée habituelle sur ce spot : ${h.typicalDays} jours, calculée sur ${h.pastEpisodes} épisode${h.pastEpisodes > 1 ? 's' : ''} passé${h.pastEpisodes > 1 ? 's' : ''}`
    : `durée par défaut : ${h.typicalDays} jours, pas encore d’historique sur ce spot`;

  if (h.cleared) {
    box.append(el('p', {}, el('strong', {}, 'Situation revenue à la normale. '),
      h.healthyAfter >= 3 ? `${h.healthyAfter} surfeurs n'ont eu aucun symptôme depuis.` : `Le délai habituel est passé (${basis}).`));
  } else {
    const progress = el('span', { class: 'clear-bar', 'aria-hidden': 'true' }, el('span'));
    progress.firstChild.style.width = `${Math.min(100, Math.max(8, 100 - (h.clearInDays / h.typicalDays) * 100))}%`;
    box.append(
      el('p', {}, el('strong', {}, `Retour à la normale estimé dans ${h.clearInDays} jour${h.clearInDays > 1 ? 's' : ''}`), ` (${basis}).`),
      progress);
  }
  return box;
}

function renderCard(s) {
  const d = dist(s);
  const isFav = favorites.has(s.id);
  const favBtn = el('button', { type: 'button', class: `btn secondary small fav-btn${isFav ? ' on' : ''}`, 'aria-pressed': String(isFav) },
    isFav ? '★ Dans mes favoris' : '☆ Ajouter aux favoris');
  favBtn.addEventListener('click', () => {
    favorites.toggle(s.id);
    renderAll();
  });

  const pollution = s.pollution?.length
    ? el('ul', { class: 'facts' }, ...s.pollution.map((p) =>
      el('li', {}, `${ICONS[p.key] || ''} ${labelOf(POLLUTION, p.key)} : ${p.count} signalement${p.count > 1 ? 's' : ''}, le dernier ${ago(p.daysAgo)}`)))
    : el('p', { class: 'hint' }, 'Aucune pollution signalée ces 30 derniers jours.');

  const actions = el('div', { class: 'actions' }, el('a', { class: 'btn', href: `/log?spot=${encodeURIComponent(s.id)}` }, 'Noter une session ici'), favBtn);
  let pending = null;
  if (!s.public) {
    const confirmBtn = el('button', { type: 'button', class: 'btn secondary small' }, s.confirmedByMe ? 'Déjà confirmé par toi' : 'Je confirme ce spot');
    confirmBtn.disabled = Boolean(s.confirmedByMe);
    const pendStatus = el('div', { class: 'status', role: 'status' });
    confirmBtn.addEventListener('click', async () => {
      const near = await checkProximity(s);
      if (!near.ok) return showStatus(pendStatus, proximityMessage(near, 'confirmer ce spot'), 'error');
      try {
        await api('/api/spots/confirm', { method: 'POST', body: { spot_id: s.id }, device: deviceId({ create: true }) });
        await load();
      } catch (err) {
        showStatus(pendStatus, err.message, 'error');
      }
    });
    pending = el('div', { class: 'pending-box' },
      el('p', {}, `Spot proposé par un surfeur : ${s.confirmations}/2 confirmations. Il sera public après la confirmation d'un autre surfeur sur place.`),
      confirmBtn, pendStatus);
  }

  const ddBox = el('section', { class: 'dd-box', 'aria-label': 'Vérification du temps passé dans l’eau' }, el('p', { class: 'hint' }, 'Calcul en cours…'));
  renderDetective(ddBox, s);
  card.replaceChildren(...[
    el('div', { class: 'spot-head' },
      el('div', {}, el('h2', {}, s.name), el('p', { class: 'hint' }, `${s.town}${d != null ? ` · à ${formatKm(d)}` : ''}`)),
      el('span', { class: `badge ${s.status?.level || 'unknown'}` }, s.status?.label || 'Pas de données')),
    s.status?.reasons?.length ? el('p', { class: 'reasons-line' }, s.status.reasons.join(' · ')) : null,
    pending,
    el('div', { class: 'spot-grid' },
      el('div', {}, el('h3', {}, 'Note des surfeurs'),
        s.rating?.count
          ? el('p', {}, el('span', { class: 'big-stars', 'aria-hidden': 'true' }, starsText(s.rating.avg)), ` ${String(s.rating.avg).replace('.', ',')}/5 · ${s.rating.count} avis`)
          : el('p', { class: 'hint' }, 'Pas encore de note.'),
        el('p', { class: 'hint' }, `${s.sessions30} session${s.sessions30 > 1 ? 's' : ''} ces 30 derniers jours${s.lastSession ? `, la dernière ${ago(Math.round((Date.now() - Date.parse(`${s.lastSession}T12:00:00`)) / 86400000))}` : ''}.`)),
      el('div', {}, el('h3', {}, 'Pollution signalée'), pollution)),
    el('h3', {}, 'Santé'),
    healthBlock(s.health),
    ddBox,
    actions,
    el('p', { class: 'hint source' }, 'Informations déclarées par les surfeurs : ce n’est pas un avis officiel sur la qualité de l’eau.')
  ].filter(Boolean));
  card.hidden = false;
}

function select(id, focusCard = false) {
  selected = id;
  const s = spots.find((x) => x.id === id);
  if (!s) return;
  renderAll();
  if (focusCard) card.focus({ preventScroll: false });
}

// ---------- Listes ----------

function spotItem(s) {
  const d = dist(s);
  const btn = el('button', { type: 'button', class: 'spot-row' },
    el('span', { class: `dot ${s.status?.level || 'unknown'}`, 'aria-hidden': 'true' }),
    el('span', { class: 'spot-name' }, `${favorites.has(s.id) ? '★ ' : ''}${s.name}`, el('span', { class: 'hint' }, ` ${s.town}${s.public ? '' : ' · en attente'}`)),
    el('span', { class: 'spot-dist' }, d != null ? formatKm(d) : s.status?.label || ''));
  btn.addEventListener('click', () => select(s.id, true));
  return el('li', {}, btn);
}

function renderLists() {
  const sorted = [...spots].sort((a, b) => (here ? dist(a) - dist(b) : a.town.localeCompare(b.town) || a.name.localeCompare(b.name)));
  document.getElementById('spot-list').replaceChildren(...sorted.map(spotItem));
  const favs = sorted.filter((s) => favorites.has(s.id));
  document.getElementById('fav-list').replaceChildren(...(favs.length ? favs.map(spotItem) : [el('li', { class: 'hint' }, 'Pas encore de favori.')]));
}

function renderAll() {
  drawMap();
  renderLists();
  const s = spots.find((x) => x.id === selected);
  if (s) renderCard(s);
}

async function load() {
  spots = await getSpots();
  renderAll();
}

// ---------- Position, ajout de spot, réglages ----------

document.getElementById('locate').addEventListener('click', async () => {
  mapStatus.textContent = 'Recherche de ta position…';
  try {
    here = await getPosition();
    mapStatus.textContent = inBounds(here)
      ? 'Tu es le point bleu. Les spots sont triés du plus proche au plus loin. Ta position reste sur ton téléphone.'
      : 'Tu es hors de la carte : les spots sont triés par distance. Ta position reste sur ton téléphone.';
    renderAll();
  } catch (err) {
    mapStatus.textContent = err && err.code === 1 ? 'Localisation refusée.' : 'Position introuvable.';
  }
});

document.getElementById('add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const addStatus = document.getElementById('add-status');
  const name = document.getElementById('add-name').value.trim();
  if (name.length < 2) return showStatus(addStatus, 'Donne un nom au spot.', 'error');
  showStatus(addStatus, 'Récupération de la position du spot…');
  try {
    const pos = await getPosition();
    const res = await api('/api/spots', {
      method: 'POST',
      body: { name, town: document.getElementById('add-town').value.trim(), lat: pos.lat, lng: pos.lng },
      device: deviceId({ create: true })
    });
    showStatus(addStatus, 'Spot ajouté ! Il deviendra public dès qu’un autre surfeur l’aura confirmé sur place.', 'ok');
    e.target.reset();
    selected = res.id;
    await load();
  } catch (err) {
    showStatus(addStatus, err.status ? err.message : 'Autorise la localisation pour enregistrer la position du spot.', 'error');
  }
});

const demo = document.getElementById('demo');
demo.checked = store.get(KEYS.demo, false) === true;
demo.addEventListener('change', () => store.set(KEYS.demo, demo.checked));

const wanted = new URLSearchParams(location.search).get('spot');
if (wanted) selected = wanted;
load();
