import { POLLUTION, SYMPTOMS, ICONS, spotById, labelOf } from './data.js';
import { KEYS, store, api, deviceId, queue, formatDuration, formatDate, showStatus, el, getSpots } from './app.js';

const list = document.getElementById('list');
const listStatus = document.getElementById('list-status');
const dataStatus = document.getElementById('data-status');
const tiles = document.getElementById('tiles');
const hello = document.getElementById('hello');
const pseudoInput = document.getElementById('pseudo');
const deleteBtn = document.getElementById('delete');

let sessions = [];
let spots = [];
const spotOf = (id) => spotById(id, spots) || spotById(id) || { name: id, town: '' };

function weekKey(iso) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // lundi de la semaine
  return d.toISOString().slice(0, 10);
}

function streakWeeks(items) {
  const weeks = new Set(items.map((s) => weekKey(s.date)));
  const cursor = new Date();
  cursor.setDate(cursor.getDate() - ((cursor.getDay() + 6) % 7));
  let key = weekKey(cursor.toISOString().slice(0, 10));
  if (!weeks.has(key)) {
    cursor.setDate(cursor.getDate() - 7);
    key = weekKey(cursor.toISOString().slice(0, 10));
  }
  let count = 0;
  while (weeks.has(key)) {
    count++;
    cursor.setDate(cursor.getDate() - 7);
    key = weekKey(cursor.toISOString().slice(0, 10));
  }
  return count;
}

function renderTiles() {
  const month = new Date().toISOString().slice(0, 7);
  const thisMonth = sessions.filter((s) => s.date.startsWith(month));
  const minutes = thisMonth.reduce((sum, s) => sum + s.duration_min, 0);
  const streak = streakWeeks(sessions);
  const data = [
    [String(thisMonth.length), 'sessions ce mois-ci'],
    [formatDuration(minutes), "dans l'eau ce mois-ci"],
    [String(sessions.length), 'sessions au total'],
    [String(streak), streak > 1 ? 'semaines de suite' : 'semaine de suite']
  ];
  tiles.replaceChildren(...data.map(([value, label]) =>
    el('div', { class: 'tile' }, el('span', { class: 'value' }, value), el('span', { class: 'label' }, label))));
}

function renderList() {
  list.replaceChildren();
  if (!sessions.length) {
    showStatus(listStatus, 'Aucune session pour l’instant. Ta première vague t’attend !');
    return;
  }
  for (const s of sessions) {
    const spot = spotOf(s.spot_id);
    const tags = (s.pollution || []).map((k) => el('span', { class: k === 'rien' ? 'tag clean' : 'tag' }, labelOf(POLLUTION, k)));
    if (s.pending) tags.unshift(el('span', { class: 'tag pending' }, 'En attente d’envoi'));
    if (s.rating) tags.unshift(el('span', { class: 'tag rating' }, `${'★'.repeat(s.rating)}${'☆'.repeat(5 - s.rating)}`));
    if (s.health) tags.push(el('span', { class: s.health.includes('rien') ? 'tag clean' : 'tag' }, `Bilan : ${s.health.map((k) => labelOf(SYMPTOMS, k)).join(', ')}`));
    list.append(el('li', {},
      el('span', { class: 'when' }, formatDate(s.date)),
      el('span', { class: 'where' }, `${spot.name} · ${spot.town}`),
      el('span', { class: 'meta' }, `${s.start_time} → ${s.end_time} · ${formatDuration(s.duration_min)}`),
      tags.length ? el('span', {}, ...tags) : null));
  }
}

function fromQueue(item) {
  const [sh, sm] = item.start_time.split(':').map(Number);
  const [eh, em] = item.end_time.split(':').map(Number);
  return { ...item, duration_min: eh * 60 + em - (sh * 60 + sm), pending: true };
}

async function load() {
  const device = deviceId();
  const pending = queue.all().map(fromQueue);
  let remote = [];
  showStatus(listStatus, '');
  if (device) {
    try {
      remote = (await api('/api/sessions')).sessions;
    } catch {
      showStatus(listStatus, 'Impossible de charger tes sessions (pas de réseau ?). Celles en attente sont affichées.', 'error');
    }
  }
  const ids = new Set(remote.map((s) => s.id));
  sessions = [...pending.filter((s) => !ids.has(s.id)), ...remote]
    .sort((a, b) => (b.date + b.start_time).localeCompare(a.date + a.start_time));
  renderTiles();
  renderList();
  renderHealthCheck();
}

// ---------- Bilan santé du lendemain ----------

const healthCard = document.getElementById('health-card');

function renderHealthCheck() {
  const now = Date.now();
  const due = sessions.find((s) => !s.pending && !s.health && !store.get(`sj_health_skip_${s.id}`)
    && (now - Date.parse(`${s.date}T${s.end_time}`)) > 12 * 3600 * 1000
    && (now - Date.parse(`${s.date}T12:00:00`)) < 10 * 86400000);
  if (!due) {
    healthCard.hidden = true;
    return;
  }
  const spot = spotOf(due.spot_id);
  const picks = el('div', { class: 'picks' }, ...SYMPTOMS.map(([value, label]) =>
    el('label', { class: 'pick' }, el('input', { type: 'checkbox', name: 'symptoms', value }),
      el('span', { class: 'pick-card' }, el('span', { class: 'pick-icon', 'aria-hidden': 'true' }, ICONS[value] || '•'), el('span', { class: 'pick-label' }, label)))));
  picks.addEventListener('change', (e) => {
    if (!e.target.checked) return;
    for (const box of picks.querySelectorAll('input')) {
      if (box !== e.target && (e.target.value === 'rien' || box.value === 'rien')) box.checked = false;
    }
  });
  const consent = el('input', { type: 'checkbox', id: 'health-consent' });
  const status = el('div', { class: 'status', role: 'status', 'aria-live': 'polite' });
  const send = el('button', { type: 'submit', class: 'btn' }, 'Envoyer mon bilan');
  const skip = el('button', { type: 'button', class: 'btn secondary' }, 'Plus tard / ne pas répondre');
  const form = el('form', {},
    el('fieldset', {}, el('legend', {}, 'Depuis ta session, as-tu eu…'), picks),
    el('label', { class: 'switch consent-box', for: 'health-consent' }, consent,
      el('span', {}, "J'accepte que cette réponse sur ma santé soit enregistrée et utilisée, sans mon nom, pour alerter les surfeurs sur ce spot. Je peux la supprimer à tout moment.")),
    el('div', { class: 'actions' }, send, skip), status);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const symptoms = [...picks.querySelectorAll('input:checked')].map((i) => i.value);
    if (!symptoms.length) return showStatus(status, 'Choisis au moins une réponse.', 'error');
    if (!consent.checked) return showStatus(status, 'Coche la case de consentement pour envoyer ton bilan.', 'error');
    send.disabled = true;
    try {
      await api('/api/health', { method: 'POST', body: { session_id: due.id, symptoms, consent: true } });
      due.health = symptoms;
      showStatus(status, 'Merci ! Ton bilan aide les autres surfeurs.', 'ok');
      setTimeout(() => { renderList(); renderHealthCheck(); }, 1200);
    } catch (err) {
      showStatus(status, err.message, 'error');
      send.disabled = false;
    }
  });
  skip.addEventListener('click', () => {
    store.set(`sj_health_skip_${due.id}`, true);
    renderHealthCheck();
  });

  healthCard.replaceChildren(
    el('h2', { id: 'health-title' }, 'Bilan du lendemain'),
    el('p', {}, `Comment tu te sens depuis ta session du ${formatDate(due.date, { weekday: 'long', day: 'numeric', month: 'long' })} à ${spot.name} ? C'est facultatif, mais c'est ce qui permet de prévenir les autres surfeurs.`),
    form);
  healthCard.hidden = false;
}

// ---------- Pseudo (local uniquement) ----------

function renderHello() {
  const pseudo = store.get(KEYS.pseudo);
  hello.textContent = pseudo ? `Salut ${pseudo} ! Voici ton carnet.` : 'Ton carnet de sessions.';
  pseudoInput.value = pseudo || '';
}

document.getElementById('pseudo-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const value = pseudoInput.value.trim().slice(0, 30);
  if (value) store.set(KEYS.pseudo, value);
  else store.remove(KEYS.pseudo);
  renderHello();
});

// ---------- Mes données ----------

document.getElementById('export').addEventListener('click', () => {
  const payload = {
    exporte_le: new Date().toISOString(),
    identifiant_appareil: deviceId(),
    sessions
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
  const a = el('a', { href: url, download: 'mes-sessions-surfjeton.json' });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showStatus(dataStatus, 'Fichier téléchargé.', 'ok');
});

let armed = null;
deleteBtn.addEventListener('click', async () => {
  if (!armed) {
    deleteBtn.textContent = 'Confirmer : tout supprimer';
    showStatus(dataStatus, 'Appuie une seconde fois pour confirmer. Cette action est définitive.', 'error');
    armed = setTimeout(() => {
      armed = null;
      deleteBtn.textContent = 'Supprimer toutes mes sessions';
      showStatus(dataStatus, '');
    }, 6000);
    return;
  }
  clearTimeout(armed);
  armed = null;
  deleteBtn.disabled = true;
  try {
    let deleted = 0;
    if (deviceId()) deleted = (await api('/api/sessions', { method: 'DELETE' })).deleted;
    for (const key of [KEYS.device, KEYS.queue, KEYS.timer, KEYS.lastSpot]) store.remove(key);
    showStatus(dataStatus, `${deleted} session(s) supprimée(s) de nos serveurs, et les données de ce navigateur effacées.`, 'ok');
    await load();
  } catch {
    showStatus(dataStatus, 'La suppression a échoué (pas de réseau ?). Réessaie dans un instant.', 'error');
  } finally {
    deleteBtn.disabled = false;
    deleteBtn.textContent = 'Supprimer toutes mes sessions';
  }
});

document.addEventListener('sj:synced', load);
renderHello();
getSpots().then((list) => { spots = list; load(); });
