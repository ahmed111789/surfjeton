import { SPOTS, PRODUCTS, POLLUTION, COUNTERS, ICONS, spotById, distanceKm } from './data.js';
import {
  KEYS, store, api, deviceId, queue, today, timeOf, showStatus, el, formatDuration,
  getSpots, favorites, checkProximity, proximityMessage, formatKm, getPosition
} from './app.js';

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

function buildCounters() {
  const box = document.getElementById('counters');
  for (const [key, label] of COUNTERS) {
    const id = `c-${key}`;
    const input = el('input', { type: 'number', id, name: key, min: '0', max: '999', value: '0', inputmode: 'numeric' });
    const minus = el('button', { type: 'button', 'aria-label': `Retirer 1 : ${label}` }, '−');
    const plus = el('button', { type: 'button', 'aria-label': `Ajouter 1 : ${label}` }, '+');
    const step = (d) => {
      input.value = Math.min(999, Math.max(0, (parseInt(input.value, 10) || 0) + d));
    };
    minus.addEventListener('click', () => step(-1));
    plus.addEventListener('click', () => step(1));
    box.append(el('div', { class: 'counter' }, el('label', { for: id }, label), el('div', { class: 'stepper' }, minus, input, plus)));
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

function buildStars() {
  const box = document.getElementById('stars');
  const words = ['Mauvaise', 'Bof', 'Correcte', 'Bonne', 'Excellente'];
  for (let n = 1; n <= 5; n++) {
    box.append(el('label', { class: 'star', title: words[n - 1] },
      el('input', { type: 'radio', name: 'rating', value: String(n) }),
      el('span', { 'aria-hidden': 'true' }, '★'),
      el('span', { class: 'visually-hidden' }, `${n} sur 5 : ${words[n - 1]}`)));
  }
  box.append(el('span', { class: 'star-word', id: 'star-word', 'aria-hidden': 'true' }));
  const paint = (value) => {
    box.querySelectorAll('.star').forEach((star, i) => star.classList.toggle('on', i < value));
    document.getElementById('star-word').textContent = value ? words[value - 1] : '';
  };
  box.addEventListener('change', () => paint(Number(form.querySelector('input[name="rating"]:checked')?.value || 0)));
  box.addEventListener('mouseover', (e) => {
    const star = e.target.closest('.star');
    if (star) paint([...box.querySelectorAll('.star')].indexOf(star) + 1);
  });
  box.addEventListener('mouseleave', () => paint(Number(form.querySelector('input[name="rating"]:checked')?.value || 0)));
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
  for (const [key] of COUNTERS) form[key].value = '0';
  for (const box of form.querySelectorAll('input[type="checkbox"], input[type="radio"]')) {
    box.checked = false;
    box.disabled = false;
  }
  pollutionBox.classList.remove('is-disabled');
  form.querySelectorAll('.star').forEach((s) => s.classList.remove('on'));
  document.getElementById('star-word').textContent = '';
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
  for (const [key] of COUNTERS) session[key] = Math.min(999, Math.max(0, parseInt(form[key].value, 10) || 0));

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
getSpots().then((list) => { spots = list; buildSpots(); });
buildCounters();
buildPicks('products', 'products', PRODUCTS);
buildPicks('pollution', 'pollution', POLLUTION.filter(([k]) => k !== 'rien'));
buildStars();
setDefaultTimes();
renderTimer();
