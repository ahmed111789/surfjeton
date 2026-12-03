import { api, el, showStatus, deviceId } from './app.js';

const auth = document.getElementById('auth');
const profile = document.getElementById('profile');
let me = null;

const call = (method, body) => api('/api/account', { method, body, device: deviceId() });

function person(p, buttons = []) {
  return el('li', {}, el('span', { class: 'avatar small', 'aria-hidden': 'true' }, p.pseudo[0].toUpperCase()),
    el('span', { class: 'who' }, `@${p.pseudo}`, p.influencer ? el('span', { class: 'verified' }, ' ✔') : null),
    ...buttons);
}

async function friendAction(action, payload) {
  const status = document.getElementById('friend-status');
  try {
    renderFriends(await api('/api/friends', { method: 'POST', body: { action, ...payload }, device: null }));
    showStatus(status, '');
  } catch (err) {
    showStatus(status, err.message, 'error');
  }
}

function renderFriends(data) {
  const btn = (label, action, p, cls = 'secondary') => {
    const b = el('button', { type: 'button', class: `btn small ${cls}` }, label);
    b.addEventListener('click', () => friendAction(action, { user_id: p.id }));
    return b;
  };
  const fill = (id, list, make, empty) => {
    document.getElementById(id).replaceChildren(...(list.length ? list.map(make) : [el('li', { class: 'hint' }, empty)]));
  };
  fill('incoming', data.incoming, (p) => person(p, [btn('Accepter', 'accept', p, ''), btn('Refuser', 'remove', p)]), 'Aucune demande.');
  fill('friends', data.friends, (p) => person(p, [btn('Retirer', 'remove', p)]), 'Pas encore de surfriend.');
  fill('outgoing', data.outgoing, (p) => person(p, [btn('Annuler', 'remove', p)]), 'Aucune demande en attente.');
}

async function renderClips() {
  const list = document.getElementById('my-clips');
  try {
    const { clips } = await api('/api/clips?mine=1', { device: null });
    if (!clips.length) return list.replaceChildren(el('li', { class: 'hint' }, 'Aucun clip. Filme ta prochaine session depuis SurfTok !'));
    list.replaceChildren(...clips.map((c) => {
      const del = el('button', { type: 'button', class: 'btn small danger' }, 'Supprimer');
      del.addEventListener('click', async () => {
        await api(`/api/clips?id=${c.id}`, { method: 'DELETE', device: null });
        renderClips();
      });
      return el('li', {},
        el('a', { href: `/surftok?clip=${c.id}`, class: 'clip-thumb' },
          c.poster_url ? el('img', { src: c.poster_url, alt: c.caption || 'Clip', loading: 'lazy', decoding: 'async' }) : el('span', {}, '▶')),
        el('span', { class: 'hint' }, `${c.likes} ❤️${c.hidden ? ' · masqué (signalé)' : ''}`), del);
    }));
  } catch {
    list.replaceChildren(el('li', { class: 'hint' }, 'Clips indisponibles.'));
  }
}

function renderProfile() {
  auth.hidden = true;
  profile.hidden = false;
  document.getElementById('avatar').textContent = me.pseudo[0].toUpperCase();
  const name = document.getElementById('profile-name');
  name.replaceChildren(`@${me.pseudo}`, me.influencer ? el('span', { class: 'verified' }, ' ✔ Influenceur') : '');
  document.getElementById('profile-since').textContent = `Membre depuis le ${new Date(me.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}`;
  document.getElementById('bio').value = me.bio || '';
  document.getElementById('profile-stats').replaceChildren(...[[me.clips, 'clips'], [me.friends, 'surfriends'], [me.likes, 'j’aime reçus']]
    .map(([v, l]) => el('div', { class: 'tile' }, el('span', { class: 'value' }, String(v)), el('span', { class: 'label' }, l))));
  api('/api/friends', { device: null }).then(renderFriends).catch(() => {});
  renderClips();
}

function renderAuth() {
  profile.hidden = true;
  auth.hidden = false;
}

async function submitAuth(e, action) {
  e.preventDefault();
  const prefix = action === 'signup' ? 'su' : 'li';
  const status = document.getElementById(`${action === 'signup' ? 'signup' : 'login'}-status`);
  const body = {
    action,
    pseudo: document.getElementById(`${prefix}-pseudo`).value.trim(),
    password: document.getElementById(`${prefix}-password`).value
  };
  if (action === 'signup') body.age15 = document.getElementById('su-age').checked;
  try {
    me = (await call('POST', body)).user;
    renderProfile();
  } catch (err) {
    showStatus(status, err.message, 'error');
  }
}

document.getElementById('signup-form').addEventListener('submit', (e) => submitAuth(e, 'signup'));
document.getElementById('login-form').addEventListener('submit', (e) => submitAuth(e, 'login'));

document.getElementById('bio-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  me = (await call('PATCH', { bio: document.getElementById('bio').value })).user;
  renderProfile();
});

document.getElementById('friend-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = document.getElementById('friend-pseudo');
  if (input.value.trim()) friendAction('request', { pseudo: input.value.trim() });
  input.value = '';
});

document.getElementById('logout').addEventListener('click', async () => {
  await call('POST', { action: 'logout' });
  me = null;
  renderAuth();
});

let armed = null;
const del = document.getElementById('delete-account');
del.addEventListener('click', async () => {
  const status = document.getElementById('account-status');
  if (!armed) {
    del.textContent = 'Confirmer : tout supprimer';
    showStatus(status, 'Appuie une seconde fois pour confirmer. Ton compte, tes clips et tes surfriends seront supprimés.', 'error');
    armed = setTimeout(() => { armed = null; del.textContent = 'Supprimer mon compte et mes clips'; showStatus(status, ''); }, 6000);
    return;
  }
  clearTimeout(armed);
  armed = null;
  await call('DELETE');
  me = null;
  renderAuth();
});

call('GET').then((r) => { me = r.user; if (me) renderProfile(); else renderAuth(); }).catch(renderAuth);
