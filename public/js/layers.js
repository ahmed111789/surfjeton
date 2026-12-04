// Calques météo de la carte. Optimisés pour la mémoire :
// - la chaleur est calculée sur une grille de 48 × 38 pixels, puis agrandie par le navigateur ;
// - le vent utilise un seul Float32Array réutilisé (aucun objet créé à chaque image) ;
// - l'animation s'arrête quand la carte n'est pas visible ou que l'onglet est en arrière-plan.

import { WIDTH, BOUNDS } from './map.js';

const CACHE_MS = 10 * 60 * 1000;

// Météo de la zone affichée, gardée 10 minutes par zone.
const cache = new Map();
export async function loadWeather(b = BOUNDS) {
  const key = [b.north, b.south, b.west, b.east].map((v) => v.toFixed(1)).join(',');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  const [n, s, w, e] = key.split(',');
  const res = await fetch(`/api/weather?n=${n}&s=${s}&w=${w}&e=${e}`);
  if (!res.ok) throw new Error('Météo indisponible');
  const data = await res.json();
  if (cache.size > 12) cache.clear(); // jamais plus d'une douzaine de zones en mémoire
  cache.set(key, { at: Date.now(), data });
  return data;
}

// Rectangle (unités carte) couvert par une réponse météo.
function areaOf(map, b) {
  const a = map.project({ lat: b.north, lng: b.west });
  const z = map.project({ lat: b.south, lng: b.east });
  return { x: a.x, y: a.y, w: z.x - a.x, h: z.y - a.y };
}
// Terres du monde dessinées dans un canvas minuscule (taille de l'image météo) : 1 octet d'alpha par pixel.
let worldPath = null;
function landMask(map, zone, w, h) {
  const d = map.worldPathData();
  if (!d) return null;
  worldPath = worldPath || new Path2D(d);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.setTransform(w / zone.w, 0, 0, h / zone.h, (-zone.x * w) / zone.w, (-zone.y * h) / zone.h);
  g.fill(worldPath);
  const data = g.getImageData(0, 0, w, h).data;
  c.width = 0; // libère tout de suite
  return data;
}
const isLocal = (b) => b.north <= BOUNDS.north + 1e-6 && b.south >= BOUNDS.south - 1e-6 && b.west >= BOUNDS.west - 1e-6 && b.east <= BOUNDS.east + 1e-6;

export const LAYERS = {
  wind: { label: 'Vent', unit: 'km/h', key: 'ws', min: 0, max: 50, colors: ['#e0f7fa', '#4dd0e1', '#0277bd', '#4a148c'] },
  temp: { label: 'Température de l’air', unit: '°C', key: 't', min: 0, max: 30, colors: ['#2c7bb6', '#abd9e9', '#ffffbf', '#fdae61', '#d7191c'] },
  sst: { label: 'Température de l’eau', unit: '°C', key: 'sst', min: 8, max: 24, colors: ['#08306b', '#2171b5', '#6baed6', '#fdd49e', '#ef6548'], sea: true },
  wave: { label: 'Hauteur des vagues', unit: 'm', key: 'wave', min: 0, max: 4, colors: ['#e0f3db', '#7bccc4', '#2b8cbe', '#084081'], sea: true },
  rain: { label: 'Pluie des dernières 48 h', unit: 'mm', key: 'rain48', min: 0, max: 40, colors: ['#ffffff', '#9ecae1', '#3182bd', '#6a51a3'] }
};

// Interpolation par inverse de la distance (IDW) à partir des 36 points de la grille.
export function sampler(points, key) {
  const pts = points.filter((p) => p[key] != null);
  const xs = new Float32Array(pts.length);
  const ys = new Float32Array(pts.length);
  const vs = new Float32Array(pts.length);
  pts.forEach((p, i) => { xs[i] = p.lng; ys[i] = p.lat; vs[i] = p[key]; });
  return (lat, lng) => {
    let num = 0;
    let den = 0;
    for (let i = 0; i < vs.length; i++) {
      const d2 = (xs[i] - lng) ** 2 + (ys[i] - lat) ** 2;
      if (d2 < 1e-9) return vs[i];
      const w = 1 / (d2 * d2);
      num += w * vs[i];
      den += w;
    }
    return den ? num / den : null;
  };
}

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function colorAt(colors, t) {
  const x = Math.min(1, Math.max(0, t)) * (colors.length - 1);
  const i = Math.min(colors.length - 2, Math.floor(x));
  const a = hexToRgb(colors[i]);
  const b = hexToRgb(colors[i + 1]);
  const f = x - i;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

export const gradientCss = (colors) => `linear-gradient(90deg, ${colors.join(', ')})`;

// Image de chaleur minuscule : 48 × 38 pixels (≈ 7 Ko en mémoire), agrandie et lissée par le GPU.
const GW = 48;
let heatUrl = null;

export async function renderHeat(map, weather, layerName) {
  const layer = LAYERS[layerName];
  if (heatUrl) URL.revokeObjectURL(heatUrl); // libère l'image précédente
  heatUrl = null;
  if (!layer || layerName === 'wind') {
    map.layerImg.setAttribute('visibility', 'hidden');
    return;
  }
  const sample = sampler(weather.points, layer.key);
  const zone = areaOf(map, weather.bounds);
  const GH = Math.max(8, Math.min(64, Math.round(GW * (zone.h / zone.w))));
  const c = document.createElement('canvas');
  c.width = GW;
  c.height = GH;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(GW, GH);
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      const { lat, lng } = map.unproject(zone.x + ((x + 0.5) / GW) * zone.w, zone.y + ((y + 0.5) / GH) * zone.h);
      const v = sample(lat, lng);
      const o = (y * GW + x) * 4;
      if (v == null) continue;
      const [r, g, b] = colorAt(layer.colors, (v - layer.min) / (layer.max - layer.min));
      img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 150;
    }
  }
  // Mer seulement (eau, vagues) hors de la côte basque : les pixels de terre deviennent transparents.
  // Masque calculé une fois sur ces 48 pixels, au lieu d'un masque SVG coûteux à chaque image.
  if (layer.sea && !isLocal(weather.bounds)) {
    const land = landMask(map, zone, GW, GH);
    if (land) for (let i = 0; i < GW * GH; i++) if (land[i * 4 + 3] > 127) img.data[i * 4 + 3] = 0;
  }
  ctx.putImageData(img, 0, 0);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  c.width = 0; // libère la mémoire du canvas temporaire
  heatUrl = URL.createObjectURL(blob);
  map.layerImg.setAttribute('href', heatUrl);
  for (const [k, v] of Object.entries({ x: zone.x, y: zone.y, width: zone.w, height: zone.h })) map.layerImg.setAttribute(k, v.toFixed(1));
  map.clipSea(Boolean(layer.sea), isLocal(weather.bounds));
  map.layerImg.setAttribute('visibility', 'visible');
}

// ---------- Vent : particules animées ----------

const COUNT = 260;
const FIELD_W = 24;
const FIELD_H = 19;

export function createWind(map, weather) {
  const canvas = map.canvas;
  const ctx = canvas.getContext('2d');
  const particles = new Float32Array(COUNT * 3); // x, y (unités carte), âge — réutilisé à chaque image
  const field = new Float32Array(FIELD_W * FIELD_H * 2); // vecteur vent pré-calculé, lu par interpolation

  const speed = sampler(weather.points, 'ws');
  const dir = sampler(weather.points.map((p) => ({ ...p, sx: Math.sin((p.wd * Math.PI) / 180), cx: Math.cos((p.wd * Math.PI) / 180) })), 'sx');
  const dirC = sampler(weather.points.map((p) => ({ ...p, cx: Math.cos((p.wd * Math.PI) / 180) })), 'cx');
  const area = areaOf(map, weather.bounds);
  const maxWs = Math.max(...weather.points.map((p) => p.ws || 0));
  for (let j = 0; j < FIELD_H; j++) {
    for (let i = 0; i < FIELD_W; i++) {
      const { lat, lng } = map.unproject(area.x + (i / (FIELD_W - 1)) * area.w, area.y + (j / (FIELD_H - 1)) * area.h);
      const ws = speed(lat, lng) || 0;
      // Direction météo = d'où vient le vent ; on avance donc dans le sens opposé.
      field[(j * FIELD_W + i) * 2] = -ws * (dir(lat, lng) || 0);
      field[(j * FIELD_W + i) * 2 + 1] = ws * (dirC(lat, lng) || 0);
    }
  }

  // Les particules ne naissent que là où le vent est connu : la zone météo visible.
  const respawn = (k) => {
    const x0 = Math.max(area.x, map.view.x), x1 = Math.min(area.x + area.w, map.view.x + map.view.w);
    const y0 = Math.max(area.y, map.view.y), y1 = Math.min(area.y + area.h, map.view.y + map.view.h);
    particles[k * 3] = x1 > x0 ? x0 + Math.random() * (x1 - x0) : 0;
    particles[k * 3 + 1] = y1 > y0 ? y0 + Math.random() * (y1 - y0) : 0;
    particles[k * 3 + 2] = Math.random() * 80;
  };
  for (let k = 0; k < COUNT; k++) respawn(k);

  let running = false;
  let raf = 0;
  let dpr = 1;
  function resize() {
    // Densité plafonnée puis réduite à 75 % : la mémoire du canvas croît au carré (−44 % de pixels),
    // et de fines traînées en mouvement restent nettes à l'œil.
    dpr = Math.min(window.devicePixelRatio || 1, 1.5) * 0.75;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }

  function step() {
    raf = 0;
    if (!running) return;
    const v = map.view;
    const sx = canvas.width / v.w;
    // Estompe les traînées précédentes au lieu d'effacer : effet de sillage sans mémoire supplémentaire.
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.9)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1.2 * dpr;
    ctx.beginPath();
    const k2 = 0.025 * (v.w / WIDTH) * (20 / Math.max(10, maxWs)); // vitesse à l'écran constante
    for (let k = 0; k < COUNT; k++) {
      const o = k * 3;
      const x = particles[o];
      const y = particles[o + 1];
      const fi = Math.min(FIELD_W - 1, Math.max(0, Math.round(((x - area.x) / area.w) * (FIELD_W - 1))));
      const fj = Math.min(FIELD_H - 1, Math.max(0, Math.round(((y - area.y) / area.h) * (FIELD_H - 1))));
      const f = (fj * FIELD_W + fi) * 2;
      const nx = x + field[f] * k2;
      const ny = y + field[f + 1] * k2;
      ctx.moveTo((x - v.x) * sx, (y - v.y) * sx);
      ctx.lineTo((nx - v.x) * sx, (ny - v.y) * sx);
      particles[o] = nx;
      particles[o + 1] = ny;
      particles[o + 2] += 1;
      if (particles[o + 2] > 90 || nx < v.x || nx > v.x + v.w || ny < v.y || ny > v.y + v.h) respawn(k);
    }
    ctx.stroke();
    raf = requestAnimationFrame(step);
  }

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  function drawStatic() {
    // Sans animation : une flèche par point de grille.
    const v = map.view;
    const sx = canvas.width / v.w;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = 'rgba(255,255,255,.9)';
    ctx.lineWidth = 2 * dpr;
    for (const p of weather.points) {
      if (p.wd == null) continue;
      const { x, y } = map.project(p);
      const a = ((p.wd + 180) * Math.PI) / 180;
      const len = (8 + p.ws * 0.6) * dpr;
      const px = (x - v.x) * sx;
      const py = (y - v.y) * sx;
      const ex = px + Math.sin(a) * len;
      const ey = py - Math.cos(a) * len;
      ctx.beginPath();
      ctx.moveTo(px, py); ctx.lineTo(ex, ey);
      ctx.lineTo(ex - Math.sin(a - 0.5) * 6 * dpr, ey + Math.cos(a - 0.5) * 6 * dpr);
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex - Math.sin(a + 0.5) * 6 * dpr, ey + Math.cos(a + 0.5) * 6 * dpr);
      ctx.stroke();
    }
  }

  function start() {
    resize();
    canvas.hidden = false;
    if (reduced.matches) { drawStatic(); return; }
    running = true;
    if (!raf) raf = requestAnimationFrame(step);
  }
  function pause() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  // Pause automatique hors écran et onglet caché.
  let onScreen = true;
  const io = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    if (onScreen && !document.hidden) start(); else pause();
  });
  io.observe(canvas);
  const onVisibility = () => { if (document.hidden) pause(); else if (onScreen) start(); };
  document.addEventListener('visibilitychange', onVisibility);
  const onView = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (let k = 0; k < COUNT; k++) respawn(k);
    if (reduced.matches) drawStatic();
  };
  const offView = map.onView(onView);
  const onResize = () => { resize(); onView(); };
  window.addEventListener('resize', onResize, { passive: true });

  start();
  return {
    destroy() {
      pause();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      offView();
      window.removeEventListener('resize', onResize);
      canvas.width = 0; // rend la mémoire du canvas
      canvas.height = 0;
      canvas.hidden = true;
    }
  };
}
