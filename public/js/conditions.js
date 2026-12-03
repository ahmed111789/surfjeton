// Conditions en direct d'un spot, affichées dans le formulaire de session.
import { el } from './app.js';

const NS = 'http://www.w3.org/2000/svg';
const CACHE_MS = 10 * 60 * 1000;
const SKY = (c) => (c == null ? ['', '–']
  : c === 0 ? ['☀️', 'Dégagé'] : c <= 2 ? ['🌤️', 'Éclaircies'] : c === 3 ? ['☁️', 'Nuageux']
    : c <= 48 ? ['🌫️', 'Brouillard'] : c <= 57 ? ['🌦️', 'Bruine'] : c <= 67 ? ['🌧️', 'Pluie']
      : c <= 77 ? ['🌨️', 'Neige'] : c <= 82 ? ['🌧️', 'Averses'] : ['⛈️', 'Orage']);
const num = (v, unit, d = 1) => (v == null ? '–' : `${Number(v).toFixed(d).replace('.', ',')} ${unit}`);

async function fetchConditions(spotId) {
  const key = `sj_cond_${spotId}`;
  try {
    const hit = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  } catch { /* cache illisible */ }
  const res = await fetch(`/api/conditions?spot=${encodeURIComponent(spotId)}`);
  if (!res.ok) throw new Error('indisponible');
  const data = await res.json();
  try { sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), data })); } catch { /* stockage plein */ }
  return data;
}

function tile(icon, label, value, sub, cls = '') {
  return el('div', { class: `cond-tile ${cls}` },
    el('span', { class: 'cond-label' }, `${icon} ${label}`),
    el('strong', {}, value),
    el('span', { class: 'cond-sub' }, sub || ' '));
}

function tideChart(tide) {
  const W = 300;
  const H = 70;
  const P = 6;
  const v = tide.levels;
  const min = Math.min(...v);
  const max = Math.max(...v);
  const x = (i) => P + (i * (W - 2 * P)) / (v.length - 1);
  const y = (val) => H - P - ((val - min) / ((max - min) || 1)) * (H - 2 * P);
  const pts = v.map((val, i) => `${x(i).toFixed(1)},${y(val).toFixed(1)}`).join(' ');
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Marée sur 24 heures, prochaine marée ${tide.next ? `${tide.next.type} vers ${tide.next.time}` : 'inconnue'}`);
  const make = (tag, attrs) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, val] of Object.entries(attrs)) n.setAttribute(k, val);
    return n;
  };
  svg.append(
    make('polygon', { points: `${P},${H} ${pts} ${W - P},${H}`, class: 'tide-area' }),
    make('polyline', { points: pts, class: 'tide-line' }),
    make('circle', { cx: x(0), cy: y(v[0]), r: 5, class: 'tide-now' }));
  return el('figure', { class: 'tide-chart' },
    el('figcaption', {}, 'Marée sur 24 h'),
    svg,
    el('p', { class: 'tide-scale' }, el('span', {}, `maintenant (${tide.times[0]})`), el('span', {}, tide.times[tide.times.length - 1])));
}

export async function renderConditions(box, spot) {
  if (!box || !spot) return;
  box.replaceChildren(el('p', { class: 'hint' }, `Conditions à ${spot.name}…`));
  let d;
  try {
    d = await fetchConditions(spot.id);
  } catch {
    const retry = el('button', { type: 'button', class: 'btn secondary small' }, 'Conditions indisponibles : réessayer');
    retry.addEventListener('click', () => renderConditions(box, spot));
    box.replaceChildren(retry);
    return;
  }
  const w = d.weather || {};
  const [skyIcon, skyText] = SKY(w.code);
  const risk = d.rain48 == null ? null : d.rain48 < 5 ? ['lo', 'Risque bactérien faible'] : d.rain48 < 15 ? ['mid', 'Risque modéré'] : ['hi', 'Risque élevé'];
  const arrow = el('span', { class: 'wind-arrow', 'aria-hidden': 'true' }, '↑');
  if (w.wd != null) arrow.style.transform = `rotate(${w.wd + 180}deg)`;

  box.replaceChildren(
    el('h3', { class: 'cond-title' }, `Conditions en direct · ${spot.name}`),
    el('div', { class: 'cond-tiles' },
      tile('🌊', 'Vagues', num(d.waves?.h, 'm'), d.waves?.period ? `période ${d.waves.period} s` : ''),
      tile('💨', 'Vent', w.ws == null ? '–' : `${w.ws} km/h`, w.wd == null ? '' : el('span', {}, arrow, ` ${Math.round(w.wd)}°`)),
      tile('🌡️', 'Air', num(w.t, '°C'), d.waves?.sst != null ? `eau ${num(d.waves.sst, '°C')}` : ''),
      tile(skyIcon || '🌥️', 'Ciel', skyText),
      tile('🌙', 'Marée', d.tide?.next ? `${d.tide.next.type === 'haute' ? 'Haute' : 'Basse'} vers ${d.tide.next.time}` : '–'),
      tile('☔', 'Pluie 48 h', num(d.rain48, 'mm'), risk ? risk[1] : '', risk ? `risk-${risk[0]}` : '')),
    d.tide ? tideChart(d.tide) : null,
    el('p', { class: 'hint' }, `${d.source === 'simulation' ? 'Données simulées (développement hors ligne).' : 'Données Open-Meteo.'} Après de fortes pluies, les rejets d'eaux usées augmentent : le risque indiqué se base sur la pluie cumulée, ce n'est pas une mesure officielle.`));
}
