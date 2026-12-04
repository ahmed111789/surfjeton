import { POLLUTION, SYMPTOMS, ICONS, labelOf, distanceKm } from './data.js';
import {
  KEYS, store, api, deviceId, el, showStatus, formatDate, formatKm,
  getSpots, favorites, getPosition, checkProximity, proximityMessage
} from './app.js';
import { createMap, inBounds } from './map.js';

const mapBox = document.getElementById('map');
const card = document.getElementById('spot-card');
const mapStatus = document.getElementById('map-status');

let spots = [];
let here = null;
let selected = null;
let weather = null;
let wind = null;
let layer = 'none';
let L = null; // module des calques, chargé seulement au premier calque activé

// ---------- Carte interactive ----------

const map = createMap(mapBox, { onSelect: (id) => select(id, true) });

function drawMap() {
  map.setSpots(spots, { selected, isFav: favorites.has, here });
}

document.getElementById('zoom-in').addEventListener('click', () => map.zoomIn());
document.getElementById('zoom-out').addEventListener('click', () => map.zoomOut());
document.getElementById('zoom-reset').addEventListener('click', () => map.reset());
document.getElementById('zoom-world').addEventListener('click', () => map.world());
mapBox.addEventListener('keydown', (e) => {
  const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (e.target.closest('.marker') && (e.key === 'Enter' || e.key === ' ')) return;
  if (moves[e.key]) { e.preventDefault(); map.pan(...moves[e.key]); }
  if (e.key === '+' || e.key === '=') map.zoomIn();
  if (e.key === '-') map.zoomOut();
});

// ---------- Calques météo (chargés seulement si on en active un) ----------

const legend = document.getElementById('layer-legend');
const weatherSource = document.getElementById('weather-source');

async function setLayer(name) {
  layer = name;
  if (wind) { wind.destroy(); wind = null; }
  legend.hidden = true;
  if (name === 'none') {
    if (L) await L.renderHeat(map, null, 'none');
    return;
  }
  try {
    L = L || await import('./layers.js');
    weather = await L.loadWeather(viewBounds());
  } catch {
    // On garde la météo déjà affichée plutôt que de tout effacer.
    weatherSource.textContent = 'Météo indisponible pour cette zone pour le moment.';
    if (!weather || !L) return;
  }
  if (layer !== name) return; // un autre calque a été choisi entre-temps
  const info = L.LAYERS[name];
  await L.renderHeat(map, weather, name);
  if (name === 'wind') wind = L.createWind(map, weather);
  const bar = legend.querySelector('.legend-bar');
  bar.style.background = L.gradientCss(info.colors);
  legend.querySelector('.legend-min').textContent = `${info.min} ${info.unit}`;
  legend.querySelector('.legend-max').textContent = `${info.max} ${info.unit}`;
  legend.querySelector('.legend-title').textContent = info.label;
  legend.hidden = false;
  const time = new Date(weather.updated).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  weatherSource.textContent = weather.source === 'simulation'
    ? 'Données météo simulées (mode hors ligne de développement).'
    : `Source : Open-Meteo, mis à jour à ${time}.`;
  if (selected) renderAll();
}

document.getElementById('layers').addEventListener('change', (e) => setLayer(e.target.value));

// Zone géographique affichée (un peu élargie), pour demander la météo de là où l'on regarde.
function viewBounds() {
  const v = map.view;
  const a = map.unproject(v.x - v.w * 0.1, v.y - v.h * 0.1);
  const b = map.unproject(v.x + v.w * 1.1, v.y + v.h * 1.1);
  return { north: Math.min(75, a.lat), south: Math.max(-75, b.lat), west: Math.max(-180, a.lng), east: Math.min(180, b.lng) };
}

// Quand on se déplace ou zoome avec un calque actif, la météo suit la zone affichée (après une courte pause).
let weatherTimer = 0;
map.onView(() => {
  if (layer === 'none' || !weather) return;
  clearTimeout(weatherTimer);
  weatherTimer = setTimeout(() => {
    const want = viewBounds();
    const have = weather.bounds;
    const covered = want.north <= have.north + 0.05 && want.south >= have.south - 0.05 && want.west >= have.west - 0.05 && want.east <= have.east + 0.05;
    const tooCoarse = (have.east - have.west) > 4 * (want.east - want.west);
    if (!covered || tooCoarse) setLayer(layer);
  }, 700);
});

// ---------- Fiche du spot ----------

function weatherLine(s) {
  if (!weather || !L) return null;
  const at = (key) => L.sampler(weather.points, key)(s.lat, s.lng);
  const fmt = (v, d = 0) => (v == null ? '–' : v.toFixed(d).replace('.', ','));
  const rain = at('rain48');
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  const near = weather.points.reduce((a, b) => (Math.hypot(a.lat - s.lat, a.lng - s.lng) < Math.hypot(b.lat - s.lat, b.lng - s.lng) ? a : b));
  return el('div', { class: 'weather-line' },
    el('span', {}, `🌡️ ${fmt(at('t'))} °C`),
    el('span', {}, `💨 ${fmt(at('ws'))} km/h ${near.wd != null ? dirs[Math.round(near.wd / 45) % 8] : ''}`),
    el('span', {}, `🌊 ${fmt(at('wave'), 1)} m`),
    el('span', {}, `💧 eau ${fmt(at('sst'))} °C`),
    el('span', {}, `🌧️ ${fmt(rain)} mm en 48 h`),
    rain > 10 ? el('p', { class: 'rain-warning' }, 'Fortes pluies récentes : les rejets d’eaux usées et le ruissellement augmentent le risque de pollution bactérienne.') : null);
}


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
  import('./detective.js').then(({ renderDetective }) => renderDetective(ddBox, s)); // chargé seulement à l'ouverture d'une fiche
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
    weatherLine(s),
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
  // Un spot hors de l'écran (ailleurs dans le monde) : la carte va le chercher.
  const p = map.project(s), v = map.view;
  if (p.x < v.x || p.x > v.x + v.w || p.y < v.y || p.y > v.y + v.h) map.focusOn(s, inBounds(s) ? 2.5 : 0.12);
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
  const s = spots.find((x) => x.id === selected);
  if (s && inBounds(s) && map.zoom() < 2) map.focusOn(s, 2.5);
}

// ---------- Position, ajout de spot, réglages ----------

document.getElementById('locate').addEventListener('click', async () => {
  mapStatus.textContent = 'Recherche de ta position…';
  try {
    here = await getPosition();
    mapStatus.textContent = 'Tu es le point bleu. Spots triés du plus proche au plus loin. Ta position reste sur ton téléphone.';
    renderAll();
    // Côte basque : zoom de plage ; ailleurs, zoom régional (le tracé mondial est simplifié).
    map.focusOn(here, inBounds(here) ? 2.5 : 0.12);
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
