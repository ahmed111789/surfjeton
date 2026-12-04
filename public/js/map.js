// Carte interactive : la Terre entière, avec la côte basque en détail. Déplacement, zoom, pincement, calques météo.
// Tout est dessiné sur place (SVG + un seul canvas) : aucune tuile, aucune bibliothèque.

const NS = 'http://www.w3.org/2000/svg';
export const BOUNDS = { north: 43.70, south: 43.34, west: -1.84, east: -1.38 };
const SCALE = 1000;
const KX = Math.cos((43.5 * Math.PI) / 180);
export const WIDTH = (BOUNDS.east - BOUNDS.west) * KX * SCALE;
export const HEIGHT = (BOUNDS.north - BOUNDS.south) * SCALE;

// Projection de Mercator du monde entier, à la même échelle que la carte locale (1 000 unités par degré
// de latitude sur la côte basque) et décalée pour que le coin nord-ouest de la côte reste en (0, 0) :
// les spots, la côte détaillée et les calques météo gardent exactement leurs coordonnées.
const WORLD = 360 * SCALE * KX;
const mx = (lng) => ((lng + 180) / 360) * WORLD;
const my = (lat) => {
  const p = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return (WORLD / (2 * Math.PI)) * (Math.PI - Math.log(Math.tan(Math.PI / 4 + p / 2)));
};
const X0 = mx(BOUNDS.west);
const Y0 = my(BOUNDS.north);
const W_TOP = my(84) - Y0;
const W_BOTTOM = my(-60) - Y0;
export const project = ({ lat, lng }) => ({ x: mx(lng) - X0, y: my(lat) - Y0 });
const unproject = (x, y) => ({
  lat: (Math.atan(Math.sinh(Math.PI - ((y + Y0) * 2 * Math.PI) / WORLD)) * 180) / Math.PI,
  lng: ((x + X0) / WORLD) * 360 - 180
});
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

  const root = svg('svg', { class: 'map-svg', viewBox: `0 0 ${WIDTH} ${HEIGHT}`, preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'false', role: 'group', 'aria-label': 'Carte des spots' });
  const defs = svg('defs');
  const grad = svg('linearGradient', { id: 'sea-grad', x1: '0', y1: '0', x2: '1', y2: '0' });
  grad.append(svg('stop', { offset: '0', 'stop-color': '#0a4f6e' }), svg('stop', { offset: '1', 'stop-color': '#1aa3b8' }));
  const seaClip = svg('clipPath', { id: 'sea-clip' });
  seaClip.append(svg('polygon', { points: `${coastPts} 0,${HEIGHT} 0,0` }));
  // Le tracé mondial (grossier) est découpé autour de la côte basque, dessinée en détail.
  const worldClip = svg('clipPath', { id: 'world-clip' });
  worldClip.append(svg('path', { 'clip-rule': 'evenodd', d: `M${-X0} ${W_TOP}h${WORLD}V${W_BOTTOM}H${-X0}Z M1 1H${WIDTH - 1}V${HEIGHT - 1}H1Z` }));
  defs.append(grad, seaClip, worldClip);

  const layerImg = svg('image', { x: 0, y: 0, width: WIDTH, height: HEIGHT, preserveAspectRatio: 'none', class: 'heat', visibility: 'hidden' });
  const swell = svg('g', { class: 'swells' });
  for (let i = 0; i < 7; i++) {
    swell.append(svg('path', { class: `swell s${i % 3}`, d: `M-40 ${30 + i * 52} q 20 -8 40 0 t 40 0 t 40 0 t 40 0 t 40 0`, fill: 'none' }));
  }
  // Terres du monde (Natural Earth 1:110m, domaine public) : un seul tracé, chargé après la carte locale.
  const worldSea = svg('rect', { x: -X0 - WORLD, y: W_TOP - WORLD, width: 3 * WORLD, height: W_BOTTOM - W_TOP + 2 * WORLD, class: 'world-sea' });
  const worldLand = svg('path', { id: 'world-land', class: 'world-land', d: '', 'clip-path': 'url(#world-clip)' });
  const maskLand = svg('path', { d: '', fill: '#000', 'clip-path': 'url(#world-clip)' });
  // Zone du masque = l'image météo elle-même (valeur par défaut) : rendu net et peu de mémoire.
  const seaMask = svg('mask', { id: 'sea-mask', maskContentUnits: 'userSpaceOnUse' });
  seaMask.append(svg('rect', { x: -X0 - WORLD, y: W_TOP - WORLD, width: 3 * WORLD, height: W_BOTTOM - W_TOP + 2 * WORLD, fill: '#fff' }), maskLand,
    svg('polygon', { points: `${coastPts} ${WIDTH + 40},${HEIGHT} ${WIDTH + 40},0`, fill: '#000' })); // côte basque détaillée
  defs.append(seaMask);
  fetch('/data/world.txt').then((r) => (r.ok ? r.text() : '')).then((d) => { worldLand.setAttribute('d', d); maskLand.setAttribute('d', d); }).catch(() => {});
  const landGroup = svg('g');
  landGroup.append(
    svg('polygon', { points: `${coastPts} ${WIDTH + 40},${HEIGHT} ${WIDTH + 40},0`, class: 'land' }),
    svg('polyline', { points: coastPts, class: 'beach' }));
  const towns = svg('g', { class: 'towns' });
  for (const [name, lat, lng] of TOWNS) {
    const p = project({ lat, lng });
    towns.append(svg('text', { x: p.x, y: p.y, class: 'town' }, name));
  }
  const meLayer = svg('g');
  const markers = svg('g', { class: 'markers' });

  root.append(defs, worldSea, worldLand, svg('rect', { width: WIDTH, height: HEIGHT, class: 'world-sea' }), swell, landGroup, layerImg, towns, meLayer, markers);

  const canvas = document.createElement('canvas');
  canvas.className = 'map-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  container.replaceChildren(root, canvas);

  // ---------- Vue (zoom / déplacement) : seul le viewBox change, rien n'est redessiné ----------

  const view = { x: 0, y: 0, w: WIDTH, h: HEIGHT };
  // La vue prend la forme du cadre de la carte : elle le remplit toujours, sans bandes vides.
  const ratio = () => (root.clientWidth && root.clientHeight ? root.clientHeight / root.clientWidth : HEIGHT / WIDTH);
  let frame = 0;
  const listeners = new Set();

  // On peut dézoomer jusqu'à la Terre entière ; la carte fait le tour du monde de gauche à droite.
  function clamp() {
    view.w = Math.min(WORLD, Math.max(WIDTH / MAX_ZOOM, view.w));
    view.h = view.w * ratio();
    view.x = Math.min(WORLD - X0 - view.w, Math.max(-X0, view.x));
    const span = W_BOTTOM - W_TOP;
    view.y = view.h >= span ? W_TOP + (span - view.h) / 2 : Math.min(W_BOTTOM - view.h, Math.max(W_TOP, view.y));
  }

  function apply() {
    frame = 0;
    clamp();
    root.setAttribute('viewBox', `${view.x.toFixed(1)} ${view.y.toFixed(1)} ${view.w.toFixed(1)} ${view.h.toFixed(1)}`);
    // Les repères et les noms gardent la même taille à l'écran, quelle que soit la largeur de la carte.
    const k = (view.w / (root.clientWidth || 480)) * (480 / WIDTH);
    for (const m of markers.children) m.setAttribute('transform', `translate(${m.dataset.x} ${m.dataset.y}) scale(${k.toFixed(3)})`);
    towns.style.fontSize = `${(10 * Math.max(k, 0.25)).toFixed(2)}px`; // le texte garde une taille lisible
    towns.style.display = k > 4 ? 'none' : ''; // villes masquées vues de loin
    root.classList.toggle('far', k > 4);
    listeners.forEach((fn) => fn(view));
  }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(apply); };

  const zoom = () => WIDTH / view.w;
  const unitsPerPx = () => view.w / root.clientWidth;

  function zoomAt(factor, cx = root.clientWidth / 2, cy = root.clientHeight / 2) {
    const ux = view.x + cx * unitsPerPx();
    const uy = view.y + cy * unitsPerPx();
    view.w /= factor;
    view.h = view.w * ratio();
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
  // Double-clic (ou double toucher) : zoom ×2,5 sur ce point, comme sur les cartes habituelles.
  root.addEventListener('dblclick', (e) => {
    e.preventDefault();
    const rect = root.getBoundingClientRect();
    zoomAt(e.shiftKey ? 1 / 2.5 : 2.5, e.clientX - rect.left, e.clientY - rect.top);
  });

  root.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = root.getBoundingClientRect();
    // Zoom proportionnel au geste : une molette ou un pavé tactile zooment vite et en douceur.
    const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    zoomAt(Math.exp(-Math.max(-300, Math.min(300, dy)) * 0.006), e.clientX - rect.left, e.clientY - rect.top);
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
    // Tous les spots, où qu'ils soient sur Terre.
    for (const s of spots.filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lng))) {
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
    // Ta position, partout sur Terre, à taille fixe à l'écran (comme les repères).
    if (here) {
      const p = project(here);
      const me = svg('g', { class: 'me-group', 'data-x': p.x.toFixed(1), 'data-y': p.y.toFixed(1), 'aria-hidden': 'true' });
      me.append(svg('circle', { r: 16, class: 'me-pulse' }), svg('circle', { r: 7, class: 'me' }));
      frag.prepend(me);
    }
    markers.replaceChildren(frag);
    meLayer.replaceChildren();
    apply();
  }

  function focusOn(point, z = 3) {
    const p = project(point);
    view.w = WIDTH / z;
    view.h = view.w * ratio();
    view.x = p.x - view.w / 2;
    view.y = p.y - view.h / 2;
    schedule();
  }

  function world() {
    view.w = WORLD;
    view.h = view.w * ratio();
    view.x = -X0;
    view.y = W_TOP + (W_BOTTOM - W_TOP - view.h) / 2;
    schedule();
  }
  // Vue d'ensemble de la côte basque, cadrée au centre quelle que soit la forme de l'écran.
  function reset() {
    view.w = Math.max(WIDTH, HEIGHT / ratio());
    view.h = view.w * ratio();
    view.x = (WIDTH - view.w) / 2;
    view.y = (HEIGHT - view.h) / 2;
    schedule();
  }

  function pan(dx, dy) {
    view.x += dx * view.w * 0.15;
    view.y += dy * view.h * 0.15;
    schedule();
  }

  // Premier cadrage une fois la taille connue, puis suivi des changements de taille (rotation, fenêtre).
  requestAnimationFrame(reset);
  new ResizeObserver(() => schedule()).observe(root);

  return {
    root, canvas, layerImg, view, project, unproject, zoom,
    onView: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    setSpots, focusOn, reset, pan,
    zoomIn: () => zoomAt(2.5), zoomOut: () => zoomAt(1 / 2.5), world,
    clipSea(on, local = true) {
      layerImg.removeAttribute('clip-path'); layerImg.removeAttribute('mask');
      if (on && local) layerImg.setAttribute('clip-path', 'url(#sea-clip)');
      else if (on) layerImg.setAttribute('mask', 'url(#sea-mask)'); // ailleurs : masque des terres du monde
    }
  };
}
