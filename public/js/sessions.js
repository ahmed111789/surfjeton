import { POLLUTION, spotById, labelOf } from './data.js';
import { KEYS, store, api, deviceId, queue, formatDuration, formatDate, showStatus, el } from './app.js';

const list = document.getElementById('list');
const listStatus = document.getElementById('list-status');
const dataStatus = document.getElementById('data-status');
const tiles = document.getElementById('tiles');
const hello = document.getElementById('hello');
const pseudoInput = document.getElementById('pseudo');
const deleteBtn = document.getElementById('delete');

let sessions = [];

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
    const spot = spotById(s.spot_id) || { name: s.spot_id, town: '' };
    const tags = (s.pollution || []).map((k) => el('span', { class: k === 'rien' ? 'tag clean' : 'tag' }, labelOf(POLLUTION, k)));
    if (s.pending) tags.unshift(el('span', { class: 'tag pending' }, 'En attente d’envoi'));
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
load();
