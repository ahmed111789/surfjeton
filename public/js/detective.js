// Panneau « Peut-on se fier à ce chiffre ? » (défi Data Detective).
import { api, el, showStatus, formatDuration, formatDate, deviceId } from './app.js';

const month = () => new Date().toISOString().slice(0, 7);
const monthLabel = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
const when = (iso) => new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function compare(rows) {
  return el('table', { class: 'compare' },
    el('tbody', {}, ...rows.map(([label, value, cls]) =>
      el('tr', { class: cls || '' }, el('th', { scope: 'row' }, label), el('td', { class: 'num' }, value)))));
}

function decisionForm({ onSubmit, idPrefix }) {
  const status = el('div', { class: 'status', role: 'status', 'aria-live': 'polite' });
  const reason = el('textarea', { id: `${idPrefix}-reason`, maxlength: '300', required: true });
  const form = el('form', { class: 'decision' },
    el('fieldset', {},
      el('legend', {}, 'Ta décision'),
      el('label', { class: 'switch' }, el('input', { type: 'radio', name: `${idPrefix}-choice`, value: 'accept', checked: true }), el('span', {}, 'Accepter la correction proposée')),
      el('label', { class: 'switch' }, el('input', { type: 'radio', name: `${idPrefix}-choice`, value: 'verify' }), el('span', {}, 'Laisser l’anomalie « à vérifier »'))),
    el('div', { class: 'field' },
      el('label', { for: `${idPrefix}-reason` }, 'Motif ', el('span', { class: 'hint' }, 'Obligatoire : il reste consultable dans le journal.')),
      reason),
    el('button', { type: 'submit', class: 'btn small' }, 'Enregistrer ma décision'),
    status);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const choice = form.querySelector(`input[name="${idPrefix}-choice"]:checked`).value;
    if (reason.value.trim().length < 3) return showStatus(status, 'Indique le motif de ta décision.', 'error');
    try {
      await onSubmit(choice, reason.value.trim());
    } catch (err) {
      showStatus(status, err.message, 'error');
    }
  });
  return form;
}

export async function renderDetective(box, spot) {
  const m = month();
  let report;
  try {
    report = await api(`/api/detective?spot=${encodeURIComponent(spot.id)}&month=${m}`);
  } catch {
    box.replaceChildren(el('p', { class: 'hint' }, 'Chiffre indisponible hors connexion.'));
    return;
  }

  const save = async (body) => {
    await api('/api/detective', { method: 'POST', body: { spot_id: spot.id, month: m, ...body }, device: deviceId({ create: true }) });
    await renderDetective(box, spot);
    box.querySelector('details')?.setAttribute('open', '');
  };

  // 1. Le résultat affiché
  const headline = el('div', { class: 'dd-headline' },
    el('span', { class: 'dd-value' }, formatDuration(report.result.minutes)),
    el('span', {}, ` dans l’eau en ${monthLabel(m)}, sur ${report.result.sessions} session${report.result.sessions > 1 ? 's' : ''}`),
    report.pending ? el('span', { class: 'badge watch' }, `${report.pending} anomalie${report.pending > 1 ? 's' : ''} à examiner`) : el('span', { class: 'badge ok' }, 'Aucune anomalie en attente'));

  // 2. D'où vient le chiffre
  const sources = report.sources.length
    ? el('div', { class: 'table-wrap' }, el('table', {},
      el('thead', {}, el('tr', {}, ...['Date', 'Horaires', 'Durée', 'Surfeur', 'Statut'].map((h) => el('th', { scope: 'col' }, h)))),
      el('tbody', {}, ...report.sources.map((s) => el('tr', { class: s.excluded ? 'excluded' : s.flagged ? 'flagged' : '' },
        el('td', {}, formatDate(s.date, { day: 'numeric', month: 'short' })),
        el('td', {}, `${s.start_time}–${s.end_time}`),
        el('td', { class: 'num' }, formatDuration(s.duration_min)),
        el('td', {}, `#${s.surfer}`),
        el('td', {}, s.excluded ? 'Écartée' : s.flagged ? 'Anomalie' : 'Comptée'))))))
    : el('p', { class: 'hint' }, 'Aucune session ce mois-ci.');

  // 3. Anomalies réelles
  const anomalies = report.anomalies.length
    ? report.anomalies.map((a, i) => {
      const fixed = a.status === 'accept' ? report.result.minutes : report.result.minutes - a.effect;
      const initial = a.status === 'accept' ? report.result.minutes + a.effect : report.result.minutes;
      return el('div', { class: `dd-anomaly ${a.status || 'open'}` },
        el('p', {}, el('strong', {}, a.type === 'doublon' ? 'Doublon' : 'Incohérence'), ` — ${a.label}`),
        compare([
          ['Résultat avec l’anomalie', formatDuration(initial)],
          ['Résultat après correction', formatDuration(fixed), 'good'],
          ['Écart', `− ${formatDuration(a.effect)}`]
        ]),
        el('p', { class: 'hint' }, `Correction proposée : ${a.fix}`),
        a.status
          ? el('p', { class: `badge ${a.status === 'accept' ? 'ok' : 'watch'}` }, a.status === 'accept' ? 'Correction acceptée' : 'Laissée à vérifier')
          : null,
        decisionForm({ idPrefix: `dd${i}`, onSubmit: (choice, reason) => save({ anomaly_key: a.key, choice, reason }) }));
    })
    : [el('p', { class: 'hint' }, 'Aucune anomalie détectée ce mois-ci sur ce spot.')];

  // 4. Rejouer un cas (doublon simulé, sans toucher aux données)
  const replayBox = el('div', { class: 'dd-replay' });
  const replayBtn = el('button', { type: 'button', class: 'btn secondary small' }, 'Rejouer un cas de doublon');
  replayBtn.disabled = !report.sources.some((s) => !s.excluded);
  replayBtn.addEventListener('click', () => {
    const base = report.sources.find((s) => !s.excluded);
    const initial = report.result.minutes;
    const inflated = initial + base.duration_min;
    replayBox.replaceChildren(
      el('p', {}, `Simulation : la session du ${formatDate(base.date, { day: 'numeric', month: 'long' })} (${base.start_time}–${base.end_time}, surfeur #${base.surfer}) est envoyée deux fois, par exemple après une coupure réseau.`),
      compare([
        ['Résultat initial', formatDuration(initial)],
        ['Avec le doublon', formatDuration(inflated), 'bad'],
        ['Après correction (doublon retiré)', formatDuration(initial), 'good']
      ]),
      el('p', { class: 'hint' }, `Sans contrôle, le chiffre serait gonflé de ${formatDuration(base.duration_min)}. Le détecteur repère ce cas (même surfeur, même jour, horaires qui se chevauchent).`),
      decisionForm({
        idPrefix: 'ddsim',
        onSubmit: (choice, reason) => save({
          simulated: true, choice, reason,
          label: `Cas rejoué : doublon simulé de la session du ${base.date}`,
          before_min: inflated, after_min: choice === 'accept' ? initial : inflated
        })
      }));
  });

  // 5. Journal des décisions
  const journal = report.decisions.length
    ? el('ul', { class: 'dd-journal' }, ...report.decisions.map((d) => el('li', {},
      el('span', { class: `badge ${d.choice === 'accept' ? 'ok' : 'watch'}` }, d.choice === 'accept' ? 'Acceptée' : 'À vérifier'),
      ` ${when(d.created_at)}${d.simulated ? ' · simulation' : ''} · ${formatDuration(d.before_min)} → ${formatDuration(d.after_min)}`,
      el('span', { class: 'hint' }, d.anomaly_label),
      el('span', {}, `Motif : « ${d.reason} »`))))
    : el('p', { class: 'hint' }, 'Aucune décision pour l’instant.');

  box.replaceChildren(
    el('h3', {}, 'Temps passé dans l’eau ce mois-ci'),
    headline,
    el('details', { class: 'dd' },
      el('summary', {}, '🔎 Peut-on se fier à ce chiffre ?'),
      el('h4', {}, '1. D’où vient ce chiffre'),
      el('p', {}, report.rule),
      el('p', { class: 'hint' }, `Brut, sans aucune correction : ${formatDuration(report.raw.minutes)} sur ${report.raw.sessions} sessions. Si toutes les corrections proposées étaient acceptées : ${formatDuration(report.ifAllCorrected.minutes)}.`),
      sources,
      el('h4', {}, '2. Anomalies détectées'),
      ...anomalies,
      el('h4', {}, '3. Rejouer un cas d’incohérence'),
      replayBtn,
      replayBox,
      el('h4', {}, '4. Journal des décisions'),
      journal));
}
