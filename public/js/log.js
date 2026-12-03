import { SPOTS, PRODUCTS, POLLUTION, COUNTERS, spotById } from './data.js';
import { KEYS, store, api, deviceId, queue, today, timeOf, showStatus, el, formatDuration } from './app.js';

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

function buildSpots() {
  spotSelect.append(el('option', { value: '' }, 'Choisis un spot'));
  for (const town of [...new Set(SPOTS.map((s) => s.town))]) {
    const group = el('optgroup', { label: town });
    for (const s of SPOTS.filter((x) => x.town === town)) group.append(el('option', { value: s.id }, s.name));
    spotSelect.append(group);
  }
  const last = store.get(KEYS.lastSpot);
  if (last && spotById(last)) spotSelect.value = last;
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

function buildChips(containerId, name, items) {
  const box = document.getElementById(containerId);
  for (const [value, label] of items) {
    box.append(el('label', { class: 'chip' }, el('input', { type: 'checkbox', name, value }), el('span', {}, label)));
  }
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

timerBtn.addEventListener('click', () => {
  if (store.get(KEYS.timer)) store.remove(KEYS.timer);
  else store.set(KEYS.timer, new Date().toISOString());
  setDefaultTimes();
  renderTimer();
});

// ---------- Spot le plus proche ----------

function distanceKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

document.getElementById('locate').addEventListener('click', () => {
  if (!('geolocation' in navigator)) {
    locateStatus.textContent = "La localisation n'est pas disponible sur cet appareil.";
    return;
  }
  locateStatus.textContent = 'Recherche de ta position…';
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      const here = { lat: coords.latitude, lng: coords.longitude };
      let best = null;
      let best_d = Infinity;
      for (const s of SPOTS) {
        const d = distanceKm(here, s);
        if (d < best_d) { best = s; best_d = d; }
      }
      if (best_d > 30) {
        locateStatus.textContent = `Aucun spot connu à moins de 30 km (le plus proche est à ${Math.round(best_d)} km). Choisis dans la liste.`;
        return;
      }
      spotSelect.value = best.id;
      const km = best_d < 1 ? `${Math.round(best_d * 1000)} m` : `${best_d.toFixed(1).replace('.', ',')} km`;
      locateStatus.textContent = `Spot le plus proche : ${best.name} (${best.town}), à ${km}. Ta position n'est ni envoyée ni enregistrée.`;
    },
    (err) => {
      locateStatus.textContent = err.code === 1
        ? 'Localisation refusée : choisis ton spot dans la liste.'
        : 'Position introuvable : choisis ton spot dans la liste.';
    },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
  );
});

// ---------- Interactions ----------

document.getElementById('products').addEventListener('change', () => {
  otherWrap.hidden = !form.querySelector('input[name="products"][value="autre"]').checked;
});

document.getElementById('pollution').addEventListener('change', (e) => {
  if (!e.target.checked) return;
  for (const box of form.querySelectorAll('input[name="pollution"]')) {
    if (box === e.target) continue;
    if (e.target.value === 'rien' || box.value === 'rien') box.checked = false;
  }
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
  for (const box of form.querySelectorAll('input[type="checkbox"]')) box.checked = false;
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

  const spot = spotById(spotSelect.value);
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
    pollution: checked('pollution'),
    note: note.value.trim() || null
  };
  for (const [key] of COUNTERS) session[key] = Math.min(999, Math.max(0, parseInt(form[key].value, 10) || 0));

  const device = deviceId({ create: true });
  store.set(KEYS.lastSpot, spot.id);
  submitBtn.disabled = true;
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
buildCounters();
buildChips('products', 'products', PRODUCTS);
buildChips('pollution', 'pollution', POLLUTION);
setDefaultTimes();
renderTimer();
