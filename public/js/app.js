// Code commun à toutes les pages.

const KEYS = {
  device: 'sj_device',
  queue: 'sj_queue',
  pseudo: 'sj_pseudo',
  timer: 'sj_timer_start',
  lastSpot: 'sj_last_spot'
};
export { KEYS };

// localStorage peut être indisponible (navigation privée, stockage plein…).
export const store = {
  get(key, fallback = null) {
    try {
      const v = localStorage.getItem(key);
      return v === null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  },
  remove(key) {
    try { localStorage.removeItem(key); } catch { /* rien à faire */ }
  }
};

// Identifiant aléatoire de l'appareil, créé seulement au premier enregistrement.
export function deviceId({ create = false } = {}) {
  let id = store.get(KEYS.device);
  if (!id && create) {
    id = crypto.randomUUID();
    store.set(KEYS.device, id);
  }
  return id;
}

export async function api(path, { method = 'GET', body, device = deviceId() } = {}) {
  const headers = {};
  if (device) headers['X-Device-Id'] = device;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin'
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error((data && data.error) || `Erreur ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// ---------- File d'attente hors ligne ----------

export const queue = {
  all: () => store.get(KEYS.queue, []),
  add(session) {
    const items = queue.all();
    items.push(session);
    return store.set(KEYS.queue, items);
  },
  clear: () => store.remove(KEYS.queue)
};

let flushing = false;
export async function flushQueue() {
  if (flushing || !navigator.onLine) return 0;
  const items = queue.all();
  const device = deviceId();
  if (!items.length || !device) return 0;
  flushing = true;
  const remaining = [];
  let sent = 0;
  for (const item of items) {
    try {
      await api('/api/sessions', { method: 'POST', body: item, device });
      sent++;
    } catch (err) {
      // Une session refusée (données invalides) ne sera jamais acceptée : on l'abandonne.
      if (err.status !== 422) remaining.push(item);
    }
  }
  store.set(KEYS.queue, remaining);
  flushing = false;
  if (sent) document.dispatchEvent(new CustomEvent('sj:synced', { detail: { sent } }));
  return sent;
}

// ---------- Formatage ----------

export function formatDuration(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

export function formatDate(iso, options = { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', options);
}

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const timeOf = (date) =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

export function showStatus(el, text, kind = 'info') {
  el.replaceChildren();
  if (!text) return;
  const box = document.createElement('p');
  box.className = `msg ${kind}`;
  box.textContent = text;
  el.append(box);
}

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.filter((c) => c != null));
  return node;
}

// ---------- Initialisation de chaque page ----------

function markCurrentNav() {
  const here = location.pathname.replace(/\.html$/, '').replace(/\/$/, '') || '/';
  for (const a of document.querySelectorAll('.site-nav a')) {
    const target = a.getAttribute('href');
    if (target === here) a.setAttribute('aria-current', 'page');
  }
}

function fillShareLinks() {
  const url = encodeURIComponent(location.origin + '/');
  const links = {
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${url}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${url}`
  };
  for (const a of document.querySelectorAll('[data-share]')) {
    a.href = links[a.dataset.share];
  }
}

function countVisit() {
  const page = document.body.dataset.page || location.pathname;
  try {
    const blob = new Blob([page], { type: 'text/plain' });
    if (!navigator.sendBeacon || !navigator.sendBeacon('/api/hit', blob)) {
      fetch('/api/hit', { method: 'POST', body: page, keepalive: true }).catch(() => {});
    }
  } catch { /* la mesure d'audience ne doit jamais bloquer la page */ }
}

markCurrentNav();
fillShareLinks();
countVisit();
flushQueue();
window.addEventListener('online', () => flushQueue());

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
