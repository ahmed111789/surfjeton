// Carte interactive de la côte basque : déplacement, zoom, pincement, calques météo.
// Tout est dessiné sur place (SVG + un seul canvas) : aucune tuile, aucune bibliothèque.

const NS = 'http://www.w3.org/2000/svg';
export const BOUNDS = { north: 43.70, south: 43.34, west: -1.84, east: -1.38 };
const SCALE = 1000;
const KX = Math.cos((43.5 * Math.PI) / 180);
export const WIDTH = (BOUNDS.east - BOUNDS.west) * KX * SCALE;
export const HEIGHT = (BOUNDS.north - BOUNDS.south) * SCALE;
export const project = ({ lat, lng }) => ({ x: (lng - BOUNDS.west) * KX * SCALE, y: (BOUNDS.north - lat) * SCALE });
const unproject = (x, y) => ({ lat: BOUNDS.north - y / SCALE, lng: BOUNDS.west + x / (KX * SCALE) });
export const inBounds = ({ lat, lng }) => lat <= BOUNDS.north && lat >= BOUNDS.south && lng >= BOUNDS.west && lng <= BOUNDS.east;

const COAST = [
  [43.70, -1.432], [43.66, -1.445], [43.60, -1.468], [43.53, -1.518], [43.515, -1.529], [43.50, -1.540],
  [43.488, -1.556], [43.482, -1.561], [43.476, -1.567], [43.46, -1.580], [43.445, -1.596], [43.43, -1.611],
  [43.415, -1.634], [43.395, -1.660], [43.388, -1.690], [43.392, -1.718], [43.378, -1.760], [43.366, -1.789],
  [43.355, -1.795], [43.34, -1.797]
];
const TOWNS = [
  ['Hossegor', 43.665, -1.41], ['Bayonne', 43.492, -1.475], ['Anglet', 43.515, -1.50], ['Biarritz', 43.474, -1.535],
  ['Bidart', 43.437, -1.565], ['Saint-Jean-de-Luz', 43.39, -1.62], ['Hendaye', 43.36, -1.755]
];
const MAX_ZOOM = 8;

const svg = (tag, attrs = {}, text) => {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text != null) node.textContent = text;
  return node;
};

export function createMap(container, { onSelect }) {
  const coast = COAST.map(([lat, lng]) => project({ lat, lng }));
  const coastPts = coast.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  const root = svg('svg', { class: 'map-svg', viewBox: `0 0 ${WIDTH} ${HEIGHT}`, 'aria-hidden': 'false', role: 'group', 'aria-label': 'Carte des spots' });
  const defs = svg('defs');
  const grad = svg('linearGradient', { id: 'sea-grad', x1: '0', y1: '0', x2: '1', y2: '0' });
  grad.append(svg('stop', { offset: '0', 'stop-color': '#0a4f6e' }), svg('stop', { offset: '1', 'stop-color': '#1aa3b8' }));
  const seaClip = svg('clipPath', { id: 'sea-clip' });
  seaClip.append(svg('polygon', { points: `${coastPts} 0,${HEIGHT} 0,0` }));
  defs.append(grad, seaClip);

  const layerImg = svg('image', { x: 0, y: 0, width: WIDTH, height: HEIGHT, preserveAspectRatio: 'none', class: 'heat', visibility: 'hidden' });
  const swell = svg('g', { class: 'swells' });
  for (let i = 0; i < 7; i++) {
    swell.append(svg('path', { class: `swell s${i % 3}`, d: `M-40 ${30 + i * 52} q 20 -8 40 0 t 40 0 t 40 0 t 40 0 t 40 0`, fill: 'none' }));
  }
  const landGroup = svg('g');
  landGroup.append(
    svg('polygon', { points: `${coastPts} ${WIDTH},${HEIGHT} ${WIDTH},0`, class: 'land' }),
    svg('polyline', { points: coastPts, class: 'beach' }));
  const towns = svg('g', { class: 'towns' });
  for (const [name, lat, lng] of TOWNS) {
    const p = project({ lat, lng });
    towns.append(svg('text', { x: p.x, y: p.y, class: 'town' }, name));
  }
  const meLayer = svg('g');
  const markers = svg('g', { class: 'markers' });

  root.append(defs, svg('rect', { width: WIDTH, height: HEIGHT, fill: 'url(#sea-grad)' }), swell, landGroup, layerImg, towns, meLayer, markers);

  const canvas = document.createElement('canvas');
  canvas.className = 'map-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  container.replaceChildren(root, canvas);

  // ---------- Vue (zoom / déplacement) : seul le viewBox change, rien n'est redessiné ----------

  const view = { x: 0, y: 0, w: WIDTH, h: HEIGHT };
  let frame = 0;
  const listeners = new Set();

  function clamp() {
    view.w = Math.min(WIDTH, Math.max(WIDTH / MAX_ZOOM, view.w));
    view.h = view.w * (HEIGHT / WIDTH);
    view.x = Math.min(WIDTH - view.w, Math.max(0, view.x));
    view.y = Math.min(HEIGHT - view.h, Math.max(0, view.y));
  }

  function apply() {
    frame = 0;
    clamp();
    root.setAttribute('viewBox', `${view.x.toFixed(1)} ${view.y.toFixed(1)} ${view.w.toFixed(1)} ${view.h.toFixed(1)}`);
    const k = view.w / WIDTH; // les repères gardent la même taille à l'écran
    for (const m of markers.children) m.setAttribute('transform', `translate(${m.dataset.x} ${m.dataset.y}) scale(${k.toFixed(3)})`);
    towns.style.fontSize = `${(10 * Math.max(k, 0.25)).toFixed(2)}px`; // le texte garde une taille lisible
    listeners.forEach((fn) => fn(view));
  }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(apply); };

  const zoom = () => WIDTH / view.w;
  const unitsPerPx = () => view.w / root.clientWidth;

  function zoomAt(factor, cx = root.clientWidth / 2, cy = root.clientHeight / 2) {
    const ux = view.x + cx * unitsPerPx();
    const uy = view.y + cy * unitsPerPx();
    view.w /= factor;
    view.h = view.w * (HEIGHT / WIDTH);
    view.x = ux - cx * (view.w / root.clientWidth);
    view.y = uy - cy * (view.w / root.clientWidth);
    schedule();
  }

  // Pointeurs : un doigt ou la souris déplace, deux doigts zooment.
  const pointers = new Map();
  let moved = 0;
  let pinch = 0;
  root.addEventListener('pointerdown', (e) => {
    root.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved = 0;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });
  root.addEventListener('pointermove', (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, cur);
    if (pointers.size === 1) {
      moved += Math.abs(cur.x - prev.x) + Math.abs(cur.y - prev.y);
      view.x -= (cur.x - prev.x) * unitsPerPx();
      view.y -= (cur.y - prev.y) * unitsPerPx();
      schedule();
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const rect = root.getBoundingClientRect();
      if (pinch) zoomAt(dist / pinch, (a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top);
      pinch = dist;
      moved = 99;
    }
  });
  const release = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = 0;
  };
  root.addEventListener('pointerup', release);
  root.addEventListener('pointercancel', release);
  root.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = root.getBoundingClientRect();
    zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - rect.left, e.clientY - rect.top);
  }, { passive: false });

  // Un seul écouteur pour tous les repères (délégation d'événements).
  root.addEventListener('click', (e) => {
    if (moved > 6) return; // c'était un glissement, pas un clic
    // La capture du pointeur redirige le clic vers la carte : on retrouve l'élément réellement touché.
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const marker = hit && hit.closest('.marker');
    if (marker) onSelect(marker.dataset.id);
  });
  root.addEventListener('keydown', (e) => {
    const marker = e.target.closest('.marker');
    if (marker && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      onSelect(marker.dataset.id);
    }
  });

  function setSpots(spots, { selected, isFav, here }) {
    const frag = document.createDocumentFragment();
    for (const s of spots.filter(inBounds)) {
      const p = project(s);
      const g = svg('g', {
        class: `marker ${s.status?.level || 'unknown'}${s.public ? '' : ' pending'}${selected === s.id ? ' selected' : ''}`,
        tabindex: '0', role: 'button', 'data-id': s.id, 'data-x': p.x.toFixed(1), 'data-y': p.y.toFixed(1),
        'aria-label': `${s.name}, ${s.town} : ${s.status?.label || 'pas de données'}${isFav(s.id) ? ', favori' : ''}`
      });
      g.append(svg('circle', { r: 16, class: 'halo' }), svg('circle', { r: 9, class: 'pin' }));
      if (isFav(s.id)) g.append(svg('text', { class: 'fav-star', x: 9, y: -8 }, '★'));
      if (selected === s.id) g.append(svg('text', { class: 'pin-label', x: -14, y: 4, 'text-anchor': 'end' }, s.name));
      frag.append(g);
    }
    markers.replaceChildren(frag);
    meLayer.replaceChildren();
    if (here && inBounds(here)) {
      const p = project(here);
      meLayer.append(svg('circle', { cx: p.x, cy: p.y, r: 14, class: 'me-pulse' }), svg('circle', { cx: p.x, cy: p.y, r: 6, class: 'me' }));
    }
    apply();
  }

  function focusOn(point, z = 3) {
    const p = project(point);
    view.w = WIDTH / z;
    view.h = view.w * (HEIGHT / WIDTH);
    view.x = p.x - view.w / 2;
    view.y = p.y - view.h / 2;
    schedule();
  }

  function reset() {
    Object.assign(view, { x: 0, y: 0, w: WIDTH, h: HEIGHT });
    schedule();
  }

  function pan(dx, dy) {
    view.x += dx * view.w * 0.15;
    view.y += dy * view.h * 0.15;
    schedule();
  }

  return {
    root, canvas, layerImg, view, project, unproject, zoom,
    onView: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    setSpots, focusOn, reset, pan,
    zoomIn: () => zoomAt(1.5), zoomOut: () => zoomAt(1 / 1.5),
    clipSea(on) { if (on) layerImg.setAttribute('clip-path', 'url(#sea-clip)'); else layerImg.removeAttribute('clip-path'); }
  };
}
