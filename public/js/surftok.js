// SurfTok : fil vertical de clips + caméra.
// Mémoire : un seul élément <video> pour tout le fil, déplacé dans le clip visible.
// Les autres clips n'affichent qu'une vignette JPEG de quelques Ko.

import { api, el, showStatus, getSpots, favorites } from './app.js';

const feed = document.getElementById('feed');
let tab = new URLSearchParams(location.search).get('tab') === 'friends' ? 'friends' : 'foryou';
let next = 0;
let loading = false;
let me = null;
let muted = true;

// ---------- Lecteur unique ----------

const player = el('video', { class: 'tok-video', playsinline: true, loop: true, preload: 'none' });
player.muted = true;
let activeClip = null;

function activate(article) {
  if (activeClip === article) return;
  release();
  activeClip = article;
  player.src = article.dataset.video;
  player.muted = muted;
  article.querySelector('.tok-media').append(player);
  player.play().catch(() => {});
}

function release() {
  if (!activeClip) return;
  player.pause();
  player.removeAttribute('src'); // libère le décodeur et la mémoire tampon de la vidéo
  player.load();
  player.remove();
  activeClip = null;
}

const visible = new IntersectionObserver((entries) => {
  for (const entry of entries) if (entry.isIntersecting) activate(entry.target);
}, { root: feed, threshold: 0.7 });

document.addEventListener('visibilitychange', () => {
  if (document.hidden) player.pause();
  else if (activeClip) player.play().catch(() => {});
});

// ---------- Fil ----------

const DOT = { ok: 'ok', watch: 'watch', alert: 'alert', unknown: 'unknown' };

function clipView(c) {
  const like = el('button', { type: 'button', class: `tok-action${c.liked ? ' on' : ''}`, 'aria-pressed': String(c.liked), 'aria-label': 'J’aime' },
    el('span', { class: 'ico', 'aria-hidden': 'true' }, c.liked ? '❤️' : '🤍'), el('span', { class: 'n' }, String(c.likes)));
  const share = el('button', { type: 'button', class: 'tok-action', 'aria-label': 'Partager' }, el('span', { class: 'ico', 'aria-hidden': 'true' }, '↗'), el('span', { class: 'n' }, 'Partager'));
  const sound = el('button', { type: 'button', class: 'tok-action', 'aria-label': 'Activer ou couper le son' }, el('span', { class: 'ico', 'aria-hidden': 'true' }, muted ? '🔇' : '🔊'), el('span', { class: 'n' }, 'Son'));
  const report = el('button', { type: 'button', class: 'tok-action', 'aria-label': 'Signaler ce clip' }, el('span', { class: 'ico', 'aria-hidden': 'true' }, '⚑'), el('span', { class: 'n' }, 'Signaler'));

  const article = el('article', { class: 'tok-clip', 'data-id': c.id, 'data-video': c.video_url, 'aria-label': `Clip de ${c.pseudo}` },
    el('div', { class: 'tok-media' },
      c.poster_url ? el('img', { class: 'tok-poster', src: c.poster_url, alt: '', loading: 'lazy', decoding: 'async' }) : null),
    el('div', { class: 'tok-info' },
      el('p', { class: 'tok-author' }, `@${c.pseudo}`, c.influencer ? el('span', { class: 'verified', title: 'Influenceur vérifié par Surfrider' }, ' ✔') : null,
        c.visibility === 'friends' ? el('span', { class: 'tok-private' }, ' · surfriends') : null),
      c.caption ? el('p', { class: 'tok-caption' }, c.caption) : null,
      c.spot ? el('a', { class: 'tok-spot', href: `/spots?spot=${encodeURIComponent(c.spot.id)}` },
        el('span', { class: `dot ${DOT[c.spot.level] || 'unknown'}`, 'aria-hidden': 'true' }), `${c.spot.name} · ${c.spot.label}`) : null),
    el('div', { class: 'tok-actions' }, like, share, sound, report),
    el('div', { class: 'tok-report', hidden: true }));

  like.addEventListener('click', async () => {
    if (!me) return askLogin(article);
    const action = like.classList.contains('on') ? 'unlike' : 'like';
    try {
      const r = await api('/api/clips/react', { method: 'POST', body: { clip_id: c.id, action }, device: null });
      like.classList.toggle('on', r.liked);
      like.setAttribute('aria-pressed', String(r.liked));
      like.querySelector('.ico').textContent = r.liked ? '❤️' : '🤍';
      like.querySelector('.n').textContent = String(r.likes);
    } catch { /* hors ligne : on ignore */ }
  });
  share.addEventListener('click', async () => {
    const url = `${location.origin}/surftok?clip=${c.id}`;
    try {
      if (navigator.share) await navigator.share({ title: 'SurfTok', text: c.caption || 'Un clip sur SurfJeton', url });
      else { await navigator.clipboard.writeText(url); toast(article, 'Lien copié !'); }
    } catch { /* partage annulé */ }
  });
  sound.addEventListener('click', () => {
    muted = !muted;
    player.muted = muted;
    // greenskill-ignore G10 : une seule recherche par clic sur le bouton son, pas dans une boucle.
    feed.querySelectorAll('.tok-action[aria-label^="Activer"] .ico').forEach((i) => { i.textContent = muted ? '🔇' : '🔊'; });
  });
  report.addEventListener('click', () => (me ? openReport(article, c) : askLogin(article)));
  return article;
}

function toast(article, text) {
  const t = el('p', { class: 'tok-toast', role: 'status' }, text);
  article.append(t);
  setTimeout(() => t.remove(), 1800);
}

function askLogin(article) {
  toast(article, 'Connecte-toi depuis « Compte » pour réagir.');
}

function openReport(article, c) {
  const box = article.querySelector('.tok-report');
  if (!box.hidden) { box.hidden = true; return; }
  const reasons = ['Contenu choquant', 'Personne filmée sans son accord', 'Présence d’un mineur', 'Spam ou publicité', 'Autre'];
  const select = el('select', { 'aria-label': 'Raison du signalement' }, ...reasons.map((r) => el('option', { value: r }, r)));
  const status = el('div', { class: 'status', role: 'status' });
  const send = el('button', { type: 'button', class: 'btn small' }, 'Envoyer le signalement');
  send.addEventListener('click', async () => {
    try {
      await api('/api/clips/react', { method: 'POST', body: { clip_id: c.id, action: 'report', reason: select.value }, device: null });
      showStatus(status, 'Merci, le clip sera examiné.', 'ok');
      setTimeout(() => { box.hidden = true; }, 1500);
    } catch (err) {
      showStatus(status, err.message, 'error');
    }
  });
  box.replaceChildren(el('p', {}, 'Pourquoi signaler ce clip ?'), select, send, status);
  box.hidden = false;
}

const sentinel = el('div', { class: 'tok-sentinel', 'aria-hidden': 'true' });
const more = new IntersectionObserver(([e]) => { if (e.isIntersecting) loadPage(); }, { root: feed, rootMargin: '200%' });

function emptyState(text, link) {
  feed.append(el('div', { class: 'tok-empty' }, el('p', {}, text), link || null));
}

async function loadPage() {
  if (loading || next === null) return;
  loading = true;
  feed.setAttribute('aria-busy', 'true');
  const only = new URLSearchParams(location.search).get('clip');
  try {
    const qs = new URLSearchParams({ tab, offset: String(next) });
    if (only && next === 0) qs.set('clip', only);
    const data = await api(`/api/clips?${qs}`, { device: null });
    sentinel.remove();
    for (const c of data.clips) {
      const view = clipView(c);
      feed.append(view);
      visible.observe(view);
    }
    next = only && next === 0 ? 0 : data.next;
    if (only && next === 0) { history.replaceState(null, '', '/surftok'); next = 0; }
    if (!feed.querySelector('.tok-clip')) {
      if (tab === 'friends' && !me) emptyState('Connecte-toi pour voir les clips de tes surfriends.', el('a', { class: 'btn small', href: '/compte' }, 'Se connecter'));
      else if (tab === 'friends') emptyState('Pas encore de clip de tes surfriends. Ajoute-les depuis « Compte ».', el('a', { class: 'btn small', href: '/compte' }, 'Ajouter des surfriends'));
      else emptyState('Aucun clip pour l’instant. Sois le premier à filmer ta session !');
    }
    if (next !== null) { feed.append(sentinel); more.observe(sentinel); }
  } catch {
    if (!feed.children.length) emptyState('Impossible de charger les clips (pas de réseau ?).');
  } finally {
    loading = false;
    feed.setAttribute('aria-busy', 'false');
  }
}

function switchTab(name) {
  tab = name;
  for (const b of document.querySelectorAll('.tok-tabs button')) b.setAttribute('aria-selected', String(b.dataset.tab === name));
  release();
  visible.disconnect();
  feed.replaceChildren();
  next = 0;
  loadPage();
}
document.querySelector('.tok-tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]');
  if (b) switchTab(b.dataset.tab);
});

// ---------- Caméra ----------

const MAX_SECONDS = 15;
const MAX_BYTES = 4_000_000;
const rec = document.getElementById('recorder');
const recVideo = document.getElementById('rec-video');
const recStatus = document.getElementById('rec-status');
const recTimer = document.getElementById('rec-timer');
const recForm = document.getElementById('rec-form');
const capture = document.getElementById('rec-capture');
const shoot = document.getElementById('rec-shoot');
let stream = null;
let recorder = null;
let chunks = [];
let clip = null; // { blob, type, duration }
let previewUrl = null;
let facing = 'environment';
let startedAt = 0;
let ticker = 0;

function pickType() {
  const types = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
  return types.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
}

function stopCamera() {
  if (stream) stream.getTracks().forEach((t) => t.stop()); // éteint caméra et micro
  stream = null;
  recVideo.srcObject = null;
}

function clearPreview() {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;
  recVideo.removeAttribute('src');
  recVideo.load();
  clip = null;
  chunks = [];
}

async function startCamera() {
  stopCamera();
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: facing, width: { ideal: 480 }, height: { ideal: 854 }, frameRate: { max: 24 } },
      audio: true
    });
    recVideo.srcObject = stream;
    recVideo.muted = true;
    recVideo.loop = false;
    await recVideo.play();
    showStatus(recStatus, '');
  } catch {
    showStatus(recStatus, 'Caméra indisponible : autorise-la, ou choisis une vidéo déjà filmée.', 'error');
  }
}

function showForm() {
  capture.hidden = true;
  recForm.hidden = false;
  recVideo.srcObject = null;
  previewUrl = URL.createObjectURL(clip.blob);
  recVideo.src = previewUrl;
  recVideo.loop = true;
  recVideo.muted = false;
  recVideo.play().catch(() => {});
}

shoot.addEventListener('click', () => {
  if (recorder && recorder.state === 'recording') { recorder.stop(); return; }
  if (!stream) return;
  const mimeType = pickType();
  recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 900_000, audioBitsPerSecond: 48_000 });
  chunks = [];
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  recorder.onstop = () => {
    clearInterval(ticker);
    recTimer.hidden = true;
    shoot.classList.remove('on');
    const type = (mimeType || 'video/webm').split(';')[0];
    clip = { blob: new Blob(chunks, { type }), type, duration: Math.min(MAX_SECONDS, (performance.now() - startedAt) / 1000) };
    chunks = [];
    stopCamera();
    showForm();
  };
  recorder.start(1000);
  startedAt = performance.now();
  shoot.classList.add('on');
  shoot.setAttribute('aria-label', 'Arrêter l’enregistrement');
  recTimer.hidden = false;
  recTimer.textContent = String(MAX_SECONDS);
  ticker = setInterval(() => {
    const left = Math.max(0, MAX_SECONDS - Math.floor((performance.now() - startedAt) / 1000));
    recTimer.textContent = String(left);
    if (left <= 0 && recorder.state === 'recording') recorder.stop();
  }, 250);
});

document.getElementById('rec-flip').addEventListener('click', () => {
  facing = facing === 'environment' ? 'user' : 'environment';
  startCamera();
});

document.getElementById('rec-file').addEventListener('change', (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (file.size > MAX_BYTES) return showStatus(recStatus, 'Vidéo trop lourde (4 Mo maximum). Filme directement ici, la vidéo sera compressée.', 'error');
  const probe = el('video', { preload: 'metadata' });
  const url = URL.createObjectURL(file);
  probe.onloadedmetadata = () => {
    URL.revokeObjectURL(url);
    if (!(probe.duration > 0 && probe.duration <= MAX_SECONDS + 0.5)) {
      showStatus(recStatus, 'Un clip dure 15 secondes maximum.', 'error');
      return;
    }
    stopCamera();
    clip = { blob: file, type: file.type || 'video/mp4', duration: probe.duration };
    showForm();
  };
  probe.src = url;
});

async function posterFrom(video) {
  // Vignette 270 px de large en JPEG (~10 Ko) : c'est tout ce que le fil charge avant lecture.
  const w = 270;
  const h = Math.round((w * (video.videoHeight || 480)) / (video.videoWidth || 270));
  const c = el('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d').drawImage(video, 0, 0, w, h);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.6));
  c.width = 0;
  return blob;
}

const toBase64 = (text) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));

recForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!clip) return;
  const publish = document.getElementById('rec-publish');
  publish.disabled = true;
  showStatus(recStatus, 'Envoi du clip…');
  try {
    const meta = {
      duration: Math.round(clip.duration * 10) / 10,
      caption: document.getElementById('rec-caption').value.trim(),
      spot_id: document.getElementById('rec-spot').value || null,
      visibility: recForm.querySelector('input[name="visibility"]:checked').value
    };
    const res = await fetch('/api/clips', {
      method: 'POST',
      headers: { 'Content-Type': clip.type, 'X-Clip-Meta': toBase64(JSON.stringify(meta)) },
      body: clip.blob,
      credentials: 'same-origin'
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Envoi impossible');
    const poster = await posterFrom(recVideo).catch(() => null);
    if (poster) {
      await fetch('/api/clips', { method: 'POST', headers: { 'Content-Type': 'image/jpeg', 'X-Clip-Id': data.id }, body: poster, credentials: 'same-origin' });
    }
    closeRecorder();
    switchTab(meta.visibility === 'friends' ? 'friends' : 'foryou');
  } catch (err) {
    showStatus(recStatus, err.message, 'error');
  } finally {
    publish.disabled = false;
  }
});

document.getElementById('rec-retry').addEventListener('click', () => {
  clearPreview();
  recForm.hidden = true;
  capture.hidden = false;
  startCamera();
});

async function openRecorder() {
  if (!me) { location.href = '/compte'; return; }
  release();
  rec.hidden = false;
  document.body.classList.add('no-scroll');
  recForm.hidden = true;
  capture.hidden = false;
  const spots = await getSpots();
  const select = document.getElementById('rec-spot');
  const favs = spots.filter((s) => favorites.has(s.id));
  select.replaceChildren(el('option', { value: '' }, 'Aucun spot'),
    ...favs.map((s) => el('option', { value: s.id }, `★ ${s.name}`)),
    ...spots.filter((s) => !favorites.has(s.id)).map((s) => el('option', { value: s.id }, `${s.name} (${s.town})`)));
  document.getElementById('rec-close').focus();
  startCamera();
}

function closeRecorder() {
  if (recorder && recorder.state === 'recording') recorder.stop();
  clearInterval(ticker);
  stopCamera();
  clearPreview();
  rec.hidden = true;
  document.body.classList.remove('no-scroll');
  showStatus(recStatus, '');
}

document.getElementById('open-recorder').addEventListener('click', openRecorder);
document.getElementById('rec-close').addEventListener('click', closeRecorder);
rec.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeRecorder(); });

// ---------- Démarrage ----------

api('/api/account', { device: null }).then((r) => { me = r.user; }).catch(() => {}).finally(() => switchTab(tab));
