import { SPOTS, PRODUCTS, POLLUTION, COUNTERS, RANGES, rangeGroup, FACES, FACE_WORDS, ICONS, spotById, distanceKm } from './data.js';
import {
  KEYS, store, api, deviceId, queue, today, timeOf, showStatus, el, formatDuration,
  getSpots, favorites, checkProximity, proximityMessage, formatKm, getPosition
} from './app.js';
import { renderConditions } from './conditions.js';

const form = document.getElementById('session-form');
const spotSelect = document.getElementById('spot');
const status = document.getElementById('form-status');
const locateStatus = document.getElementById('locate-status');
const timerText = document.getElementById('timer-text');
const timerBtn = document.getElementById('timer-btn');
const submitBtn = document.getElementById('submit');
const otherWrap = document.getElementById('other-wrap');
const note = document.getElementById('note');
const noteCount = document.getElementById('note-count');

// ---------- Construction du formulaire ----------

let spots = SPOTS;

function buildSpots() {
  const current = spotSelect.value;
  spotSelect.replaceChildren(el('option', { value: '' }, 'Choisis un spot'));
  const favs = spots.filter((s) => favorites.has(s.id));
  if (favs.length) {
    const group = el('optgroup', { label: '★ Mes spots favoris' });
    for (const s of favs) group.append(el('option', { value: s.id }, `${s.name} (${s.town})`));
    spotSelect.append(group);
  }
  for (const town of [...new Set(spots.map((s) => s.town))]) {
    const group = el('optgroup', { label: town });
    for (const s of spots.filter((x) => x.town === town)) {
      group.append(el('option', { value: s.id }, s.public ? s.name : `${s.name} (en attente de confirmation)`));
    }
    spotSelect.append(group);
  }
  const wanted = new URLSearchParams(location.search).get('spot') || current || store.get(KEYS.lastSpot);
  if (wanted && spotById(wanted, spots)) spotSelect.value = wanted;
}

function buildRanges() {
  const box = document.getElementById('counters');
  for (const [key, label] of COUNTERS) {
    const options = el('div', { class: 'range-group' });
    for (const [value, text] of RANGES[rangeGroup(key)]) {
      options.append(el('label', { class: 'range-opt' },
        el('input', { type: 'radio', name: key, value, checked: value === '0' }),
        el('span', {}, text)));
    }
    box.append(el('fieldset', { class: 'range' }, el('legend', {}, label), options));
  }
}

function buildPicks(containerId, name, items) {
  const box = document.getElementById(containerId);
  for (const [value, label] of items) {
    box.append(el('label', { class: 'pick' },
      el('input', { type: 'checkbox', name, value }),
      el('span', { class: 'pick-card' },
        el('span', { class: 'pick-icon', 'aria-hidden': 'true' }, ICONS[value] || '•'),
        el('span', { class: 'pick-label' }, label))));
  }
}

function showFaceWord() {
  const value = Number(form.querySelector('input[name="rating"]:checked')?.value || 0);
  document.getElementById('face-word').textContent = value ? FACE_WORDS[value - 1] : '';
}

function buildFaces() {
  const box = document.getElementById('faces');
  FACES.forEach((face, i) => {
    const n = i + 1;
    box.append(el('label', { class: 'face', title: FACE_WORDS[i] },
      el('input', { type: 'radio', name: 'rating', value: String(n) }),
      el('span', { class: 'face-emoji', 'aria-hidden': 'true' }, face),
      el('span', { class: 'visually-hidden' }, `${n} sur 5 : ${FACE_WORDS[i]}`)));
  });
  box.append(el('p', { class: 'face-word', id: 'face-word', 'aria-live': 'polite' }));
  box.addEventListener('change', showFaceWord);
}

// ---------- Durée ----------

const durValue = document.getElementById('dur-value');
const durLive = document.querySelector('.dur-live');

// Affiche une heure (en minutes depuis minuit) au format HH:MM.
const clockOf = (min) => timeOf(new Date(2000, 0, 1, Math.floor(min / 60), min % 60));

function updateDuration() {
  const filled = Boolean(form.start_time.value && form.end_time.value);
  const diff = filled ? minutes(form.end_time.value) - minutes(form.start_time.value) : 0;
  durValue.textContent = diff > 0 && diff <= 720 ? formatDuration(diff) : '–';
  durLive.classList.toggle('bad', filled && diff <= 0);
}

function applyDuration(wanted) {
  if (form.start_time.value) {
    form.end_time.value = clockOf((minutes(form.start_time.value) + wanted) % 1440);
  } else {
    const end = new Date();
    form.end_time.value = timeOf(end);
    form.start_time.value = timeOf(new Date(end.getTime() - wanted * 60000));
  }
  updateDuration();
}

for (const chip of document.querySelectorAll('.dur-chip[data-dur]')) {
  chip.addEventListener('click', () => applyDuration(Number(chip.dataset.dur)));
}

document.getElementById('now-btn').addEventListener('click', () => {
  form.end_time.value = timeOf(new Date());
  if (!form.start_time.value) form.start_time.value = clockOf((minutes(form.end_time.value) - 90 + 1440) % 1440);
  updateDuration();
});

for (const field of [form.start_time, form.end_time]) {
  field.addEventListener('input', updateDuration);
  field.addEventListener('change', updateDuration);
}

// ---------- Heures et chrono ----------

function setDefaultTimes() {
  const started = store.get(KEYS.timer);
  const now = new Date();
  if (started) {
    const start = new Date(started);
    form.date.value = today();
    form.start_time.value = timeOf(start);
    form.end_time.value = timeOf(now);
  } else {
    const end = new Date(Math.floor(now.getTime() / 300000) * 300000);
    const start = new Date(end.getTime() - 90 * 60000);
    form.date.value = today();
    form.start_time.value = start.getDate() === end.getDate() ? timeOf(start) : '00:00';
    form.end_time.value = timeOf(end);
  }
  updateDuration();
}

function renderTimer() {
  const started = store.get(KEYS.timer);
  if (started) {
    timerText.textContent = `Chrono lancé à ${timeOf(new Date(started))}. En sortant de l'eau, l'heure de fin est remplie toute seule.`;
    timerBtn.textContent = 'Annuler le chrono';
  } else {
    timerText.textContent = "Lance le chrono en entrant dans l'eau : on remplit les heures pour toi.";
    timerBtn.textContent = "Je pars à l'eau";
  }
}

timerBtn.addEventListener('click', async () => {
  if (store.get(KEYS.timer)) {
    store.remove(KEYS.timer);
  } else {
    const spot = spotById(spotSelect.value, spots);
    if (!spot) return fail('Choisis d’abord ton spot.', spotSelect);
    const near = await checkProximity(spot);
    if (!near.ok) return fail(proximityMessage(near, 'démarrer une session'));
    showStatus(status, '');
    store.set(KEYS.timer, new Date().toISOString());
  }
  setDefaultTimes();
  renderTimer();
});

// ---------- Spot le plus proche ----------

document.getElementById('locate').addEventListener('click', async () => {
  locateStatus.textContent = 'Recherche de ta position…';
  try {
    const here = await getPosition();
    const sorted = spots.map((s) => ({ s, d: distanceKm(here, s) })).sort((a, b) => a.d - b.d);
    const { s: best, d } = sorted[0];
    if (d > 30) {
      locateStatus.textContent = `Aucun spot connu à moins de 30 km (le plus proche est à ${Math.round(d)} km). Tu peux en ajouter un depuis la carte.`;
      return;
    }
    spotSelect.value = best.id;
    spotSelect.dispatchEvent(new Event('change'));
    locateStatus.textContent = `Spot le plus proche : ${best.name} (${best.town}), à ${formatKm(d)}. Ta position n'est ni envoyée ni enregistrée.`;
  } catch (err) {
    locateStatus.textContent = err && err.code === 1
      ? 'Localisation refusée : choisis ton spot dans la liste.'
      : 'Position introuvable : choisis ton spot dans la liste.';
  }
});

// ---------- Interactions ----------

document.getElementById('products').addEventListener('change', () => {
  otherWrap.hidden = !form.querySelector('input[name="products"][value="autre"]').checked;
});

const clean = document.getElementById('clean');
const pollutionBox = document.getElementById('pollution');
clean.addEventListener('change', () => {
  for (const box of pollutionBox.querySelectorAll('input')) {
    if (clean.checked) box.checked = false;
    box.disabled = clean.checked;
  }
  pollutionBox.classList.toggle('is-disabled', clean.checked);
});

note.addEventListener('input', () => {
  noteCount.textContent = `${note.value.length} / 200`;
});

// ---------- Enregistrement ----------

const checked = (name) => [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((i) => i.value);
const minutes = (t) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

function fail(message, field) {
  showStatus(status, message, 'error');
  if (field) field.focus();
}

function success(text) {
  status.replaceChildren(el('p', { class: 'msg ok' }, `${text} `, el('a', { href: '/sessions' }, 'Voir mes sessions')));
}

function resetAfterSave() {
  store.remove(KEYS.timer);
  for (const box of form.querySelectorAll('input[type="checkbox"], input[type="radio"]')) {
    box.checked = false;
    box.disabled = false;
  }
  for (const [key] of COUNTERS) form.querySelector(`input[name="${key}"][value="0"]`).checked = true;
  pollutionBox.classList.remove('is-disabled');
  showFaceWord();
  form.products_other.value = '';
  otherWrap.hidden = true;
  note.value = '';
  noteCount.textContent = '0 / 200';
  setDefaultTimes();
  renderTimer();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  showStatus(status, '');

  const spot = spotById(spotSelect.value, spots);
  if (!spot) return fail('Choisis un spot.', spotSelect);
  if (!form.date.value) return fail('Indique la date.', form.date);
  if (!form.start_time.value || !form.end_time.value) return fail('Indique les heures de début et de fin.', form.start_time);
  const duration = minutes(form.end_time.value) - minutes(form.start_time.value);
  if (duration < 5) return fail("L'heure de fin doit être au moins 5 minutes après le début.", form.end_time);
  if (duration > 720) return fail('Une session ne peut pas dépasser 12 heures.', form.end_time);

  const session = {
    id: crypto.randomUUID(),
    spot_id: spot.id,
    date: form.date.value,
    start_time: form.start_time.value,
    end_time: form.end_time.value,
    products: checked('products'),
    products_other: form.products_other.value.trim() || null,
    pollution: clean.checked ? ['rien'] : checked('pollution'),
    note: note.value.trim() || null,
    rating: Number(form.querySelector('input[name="rating"]:checked')?.value) || null
  };
  for (const [key] of COUNTERS) session[key] = Number(form.querySelector(`input[name="${key}"]:checked`)?.value) || 0;

  submitBtn.disabled = true;
  showStatus(status, 'Vérification de ta position…');
  const near = await checkProximity(spot);
  if (!near.ok) {
    submitBtn.disabled = false;
    return fail(proximityMessage(near, 'enregistrer une session sur ce spot'));
  }
  const device = deviceId({ create: true });
  store.set(KEYS.lastSpot, spot.id);
  const summary = `${formatDuration(duration)} à ${spot.name} (${spot.town}).`;

  try {
    await api('/api/sessions', { method: 'POST', body: session, device });
    success(`Session enregistrée : ${summary} Merci !`);
    resetAfterSave();
  } catch (err) {
    if (err.status === 422) {
      fail(err.message);
    } else if (queue.add(session)) {
      success(`Pas de réseau : ta session (${summary}) est gardée sur ce téléphone et partira dès que la connexion revient.`);
      resetAfterSave();
    } else {
      fail("Impossible d'enregistrer la session pour le moment. Réessaie dans un instant.");
    }
  } finally {
    submitBtn.disabled = false;
  }
});

buildSpots();
getSpots().then((list) => { spots = list; buildSpots(); showConditions(); });

// Conditions en direct du spot choisi (vagues, vent, marée, pluie).
const conditionsBox = document.getElementById('conditions');
function showConditions() {
  const spot = spotById(spotSelect.value, spots);
  if (spot) renderConditions(conditionsBox, spot);
  else conditionsBox.replaceChildren();
}
spotSelect.addEventListener('change', showConditions);
buildRanges();
buildPicks('products', 'products', PRODUCTS);
buildPicks('pollution', 'pollution', POLLUTION.filter(([k]) => k !== 'rien'));
buildFaces();
setDefaultTimes();
renderTimer();
