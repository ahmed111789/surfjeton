import { SPOTS, POLLUTION, PRODUCTS, spotById, labelOf } from './data.js';
import { api, showStatus, el, formatDuration, getSpots } from './app.js';
import { barChart, table } from './chart.js';

const loginCard = document.getElementById('login-card');
const dashboard = document.getElementById('dashboard');
const filters = document.getElementById('filters');
const townSelect = document.getElementById('f-town');
const spotSelect = document.getElementById('f-spot');
const exportLink = document.getElementById('export');
const dashStatus = document.getElementById('dash-status');

let allSpots = SPOTS;
const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const SEASON = '#0b7285';
const OFF_SEASON = '#c2410c';

// ---------- Filtres ----------

function fillTowns() {
  townSelect.append(el('option', { value: '' }, 'Toutes les villes'));
  for (const town of [...new Set(SPOTS.map((s) => s.town))]) townSelect.append(el('option', { value: town }, town));
}

function fillSpots() {
  const town = townSelect.value;
  const current = spotSelect.value;
  spotSelect.replaceChildren(el('option', { value: '' }, 'Tous les spots'));
  for (const s of SPOTS.filter((x) => !town || x.town === town)) {
    spotSelect.append(el('option', { value: s.id }, town ? s.name : `${s.name} (${s.town})`));
  }
  if ([...spotSelect.options].some((o) => o.value === current)) spotSelect.value = current;
}

function queryString() {
  const params = new URLSearchParams();
  for (const [k, v] of new FormData(filters)) if (v) params.set(k, v);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

// ---------- Rendu ----------

function monthRange(byMonth) {
  if (!byMonth.length) return [];
  const [fy, fm] = byMonth[0].month.split('-').map(Number);
  const [ly, lm] = byMonth[byMonth.length - 1].month.split('-').map(Number);
  let start = fy * 12 + fm - 1;
  const end = ly * 12 + lm - 1;
  start = Math.min(start, end - 11);
  const out = [];
  for (let i = start; i <= end; i++) out.push(`${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`);
  return out;
}

function renderTiles(t) {
  const pct = (n) => (t.sessions ? `${Math.round((n / t.sessions) * 100)} %` : '–');
  const items = [
    [String(t.sessions), 'sessions'],
    [String(t.surfers), 'surfeurs (appareils)'],
    [formatDuration(t.minutes), "passées dans l'eau"],
    [pct(t.off_season), 'des sessions hors saison balnéaire'],
    [pct(t.with_pollution), 'avec pollution visible'],
    [`${t.avg_swimmers} / ${t.avg_riders}`, 'baigneurs / pratiquants en moyenne'],
    [String(t.avg_boats), 'bateaux en moyenne']
  ];
  document.getElementById('tiles').replaceChildren(...items.map(([v, l]) =>
    el('div', { class: 'tile' }, el('span', { class: 'value' }, v), el('span', { class: 'label' }, l))));
}

function renderMonths(byMonth, totals) {
  const counts = Object.fromEntries(byMonth.map((m) => [m.month, m]));
  const months = monthRange(byMonth);
  const chartBox = document.getElementById('month-chart');
  const tableBox = document.getElementById('month-table');
  if (!months.length) {
    chartBox.replaceChildren(el('p', {}, 'Aucune session pour ces filtres.'));
    tableBox.replaceChildren();
    return;
  }
  const bars = months.map((m) => {
    const [y, mo] = m.split('-').map(Number);
    return {
      label: MONTHS[mo - 1],
      sub: mo === 1 || m === months[0] ? String(y).slice(2) : '',
      value: counts[m]?.sessions || 0,
      color: mo >= 5 && mo <= 9 ? SEASON : OFF_SEASON
    };
  });
  chartBox.replaceChildren(barChart(bars, {
    title: 'Sessions par mois',
    desc: `${totals.sessions} sessions de ${months[0]} à ${months[months.length - 1]}, dont ${totals.off_season} hors saison balnéaire (octobre à avril).`
  }));
  tableBox.replaceChildren(table(['Mois', 'Sessions', "Temps dans l'eau"],
    months.map((m) => [m, String(counts[m]?.sessions || 0), formatDuration(counts[m]?.minutes || 0)]), [1, 2]));
}

function renderSpots(bySpot) {
  const box = document.getElementById('spot-table');
  if (!bySpot.length) return box.replaceChildren(el('p', {}, 'Aucune session.'));
  box.replaceChildren(table(['Spot', 'Ville', 'Sessions', "Temps dans l'eau", 'Avec pollution'],
    bySpot.map((r) => {
      const s = spotById(r.spot_id, allSpots) || { name: r.spot_id, town: '' };
      return [s.name, s.town, String(r.sessions), formatDuration(r.minutes), String(r.with_pollution)];
    }), [2, 3, 4]));
}

function renderBars(id, rows, labels) {
  const box = document.getElementById(id);
  if (!rows.length) return box.replaceChildren(el('li', {}, 'Rien de signalé.'));
  const max = Math.max(...rows.map((r) => r.count));
  box.replaceChildren(...rows.map((r) => {
    const bar = el('span', { class: 'bar', 'aria-hidden': 'true' });
    bar.style.width = `${Math.max(2, (r.count / max) * 100)}%`;
    return el('li', {}, el('span', {}, labelOf(labels, r.key)), bar, el('span', { class: 'n' }, String(r.count)));
  }));
}

async function load() {
  showStatus(dashStatus, '');
  const qs = queryString();
  try {
    const data = await api(`/api/surfrider/data${qs}`);
    loginCard.hidden = true;
    dashboard.hidden = false;
    exportLink.href = `/api/surfrider/export${qs}`;
    renderTiles(data.totals);
    renderMonths(data.byMonth, data.totals);
    renderSpots(data.bySpot);
    renderBars('pollution-bars', data.pollution, POLLUTION);
    renderBars('product-bars', data.products, PRODUCTS);
  } catch (err) {
    if (err.status === 401) {
      dashboard.hidden = true;
      loginCard.hidden = false;
    } else {
      dashboard.hidden = false;
      showStatus(dashStatus, `Chargement impossible : ${err.message}`, 'error');
    }
  }
}

// ---------- Connexion ----------

document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const loginStatus = document.getElementById('login-status');
  const password = document.getElementById('password');
  try {
    await api('/api/surfrider/login', { method: 'POST', body: { password: password.value }, device: null });
    password.value = '';
    showStatus(loginStatus, '');
    await load();
    document.getElementById('filters-title').focus?.();
  } catch (err) {
    showStatus(loginStatus, err.message, 'error');
    password.focus();
  }
});

document.getElementById('logout').addEventListener('click', async () => {
  await api('/api/surfrider/logout', { method: 'POST', device: null }).catch(() => {});
  dashboard.hidden = true;
  loginCard.hidden = false;
});

townSelect.addEventListener('change', fillSpots);
filters.addEventListener('submit', (e) => {
  e.preventDefault();
  load();
});

fillTowns();
fillSpots();
getSpots().then((list) => { allSpots = list; load(); });

// ---------- Modération SurfTok ----------

const modStatus = document.getElementById('mod-status');

async function loadModeration() {
  try {
    const data = await api('/api/surfrider/moderation', { device: null });
    document.getElementById('influencers').textContent = data.influencers.length
      ? `Influenceurs : ${data.influencers.map((p) => `@${p}`).join(', ')}`
      : 'Aucun influenceur pour l’instant.';
    const list = document.getElementById('reported');
    if (!data.reported.length) return list.replaceChildren(el('li', { class: 'hint' }, 'Aucun clip signalé.'));
    list.replaceChildren(...data.reported.map((c) => {
      const act = (action, label, cls) => {
        const b = el('button', { type: 'button', class: `btn small ${cls}` }, label);
        b.addEventListener('click', async () => {
          await api('/api/surfrider/moderation', { method: 'POST', body: { action, clip_id: c.id }, device: null });
          loadModeration();
        });
        return b;
      };
      return el('li', {},
        el('a', { href: c.video_url, target: '_blank', rel: 'noopener' }, `@${c.pseudo}`),
        el('span', { class: 'who' }, ` ${c.caption || '(sans légende)'} · ${c.reports} signalement(s) : ${[...new Set(c.reasons)].join(', ')}${c.hidden ? ' · masqué' : ''}`),
        act('restore', 'Rétablir', 'secondary'), act('delete', 'Supprimer', 'danger'));
    }));
  } catch { /* non connecté */ }
}

document.getElementById('influencer-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const value = e.submitter?.dataset.value === 'true';
  try {
    await api('/api/surfrider/moderation', { method: 'POST', body: { action: 'influencer', pseudo: document.getElementById('inf-pseudo').value, value }, device: null });
    showStatus(modStatus, value ? 'Badge donné.' : 'Badge retiré.', 'ok');
    loadModeration();
  } catch (err) {
    showStatus(modStatus, err.message, 'error');
  }
});

const observer = new MutationObserver(() => { if (!dashboard.hidden) loadModeration(); });
observer.observe(dashboard, { attributes: true, attributeFilter: ['hidden'] });
