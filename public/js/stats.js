import { api, el, formatDate } from './app.js';
import { barChart, table } from './chart.js';

const NAMES = {
  '/': 'Accueil',
  '/log': 'Noter une session',
  '/sessions': 'Mes sessions',
  '/surfrider': 'Espace Surfrider',
  '/mentions-legales': 'Mentions légales',
  '/confidentialite': 'Confidentialité',
  '/statistiques': 'Statistiques',
  '/404': 'Page introuvable'
};

const rows = (list) => list.map((r) => [`${NAMES[r.path] || r.path} (${r.path})`, String(r.views)]);

async function load() {
  try {
    const data = await api('/api/stats', { device: null });
    const last30 = data.days.reduce((s, d) => s + d.views, 0);
    const today = data.today.reduce((s, d) => s + d.views, 0);
    document.getElementById('tiles').replaceChildren(
      ...[[today, "pages vues aujourd'hui"], [last30, 'sur 30 jours'], [data.total, data.since ? `depuis le ${formatDate(data.since, { day: 'numeric', month: 'long', year: 'numeric' })}` : 'au total']]
        .map(([v, l]) => el('div', { class: 'tile' }, el('span', { class: 'value' }, String(v)), el('span', { class: 'label' }, l))));

    document.getElementById('day-chart').replaceChildren(barChart(
      data.days.map((d, i) => ({ label: i % 5 === 4 || i === 29 ? d.day.slice(8) : '', value: d.views })),
      { title: 'Pages vues par jour', desc: `${last30} pages vues sur les 30 derniers jours.` }
    ));
    const empty = el('p', {}, 'Aucune visite pour le moment.');
    document.getElementById('today').replaceChildren(data.today.length ? table(['Page', 'Vues'], rows(data.today), [1]) : empty);
    document.getElementById('pages').replaceChildren(data.pages.length ? table(['Page', 'Vues'], rows(data.pages), [1]) : empty.cloneNode(true));
  } catch {
    document.getElementById('tiles').replaceChildren(el('p', {}, 'Statistiques indisponibles pour le moment.'));
  }
}

document.getElementById('refresh').addEventListener('click', load);
// Laisse au compteur le temps d'enregistrer la visite en cours.
setTimeout(load, 500);
