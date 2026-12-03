import { el } from './app.js';

// Mesure en direct de la page courante (Chrome expose performance.memory).
function update() {
  const tiles = [];
  if (performance.memory) {
    tiles.push([`${(performance.memory.usedJSHeapSize / 1e6).toFixed(1).replace('.', ',')} Mo`, 'tas JavaScript utilisé']);
  }
  tiles.push([String(document.getElementsByTagName('*').length), 'éléments dans la page']);
  const bytes = performance.getEntriesByType('resource').reduce((s, e) => s + e.transferSize, 0)
    + (performance.getEntriesByType('navigation')[0]?.transferSize || 0);
  tiles.push([`${Math.round(bytes / 1024)} Ko`, 'téléchargés pour cette page']);
  document.getElementById('live').replaceChildren(...tiles.map(([v, l]) =>
    el('div', { class: 'tile' }, el('span', { class: 'value' }, v), el('span', { class: 'label' }, l))));
  document.getElementById('live-note').textContent = performance.memory
    ? 'Mise à jour toutes les 2 secondes.'
    : 'La mémoire JavaScript n’est mesurable que dans Chrome et Edge.';
}

update();
let timer = setInterval(update, 2000);
document.addEventListener('visibilitychange', () => {
  clearInterval(timer);
  if (!document.hidden) timer = setInterval(update, 2000);
});
