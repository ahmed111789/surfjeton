// Mesure le réseau du Line-up : qualité de jeu face à des stratégies simples, vitesse, taille.
// Usage : node scripts/bench-lineup.mjs
import { statSync } from 'node:fs';
import { rng, makeSet, features, predict } from '../public/js/lineup-core.js';
import { MODEL } from '../public/js/lineup-model.js';

const random = rng(777); // graine différente de l'entraînement : séries jamais vues
const N = 20_000;
const sets = Array.from({ length: N }, () => {
  const hs = 0.4 + random() * 2.6;
  const period = 6 + random() * 12;
  return { hs, period, waves: makeSet(hs, period, random) };
});

const strategies = {
  'Prendre la première vague': () => 0,
  'Toujours la 3ᵉ vague': (s) => Math.min(2, s.waves.length - 1),
  'Au hasard': (s, r) => Math.floor(r() * s.waves.length),
  'Attendre une vague > houle du jour': (s) => { const i = s.waves.findIndex((w) => w > s.hs); return i; },
  'Réseau de neurones': (s) => {
    for (let i = 0; i < s.waves.length; i++) if (predict(MODEL, features(s.waves.slice(0, i + 1), s.hs, s.period)) < 0.5) return i;
    return -1;
  }
};

const r = rng(42);
const rows = [];
for (const [name, pick] of Object.entries(strategies)) {
  let sum = 0, best = 0, miss = 0;
  for (const s of sets) {
    const i = pick(s, r);
    if (i < 0) { miss++; continue; }
    const h = s.waves[i];
    sum += h / s.hs;
    if (h === Math.max(...s.waves)) best++;
  }
  rows.push({ name, ratio: sum / N, best: best / N, miss: miss / N });
}
const oracle = sets.reduce((a, s) => a + Math.max(...s.waves) / s.hs, 0) / N;

const x = features([0.8, 1.4], 1.2, 11);
const t0 = performance.now();
let acc = 0;
for (let i = 0; i < 1e6; i++) acc += predict(MODEL, x);
const us = ((performance.now() - t0) * 1000) / 1e6;

const pct = (v) => `${(v * 100).toFixed(1)} %`;
console.log(`Séries testées : ${N} (jamais vues à l'entraînement)\n`);
for (const row of rows) console.log(`${row.name.padEnd(38)} vague moyenne ${row.ratio.toFixed(2)} × houle · plus grosse vague ${pct(row.best)} · série ratée ${pct(row.miss)}`);
console.log(`${'Parfait (connaît la série à l’avance)'.padEnd(38)} vague moyenne ${oracle.toFixed(2)} × houle`);
console.log(`\nPrécision : ${MODEL.accuracy} % (toujours répondre pareil : ${MODEL.baseline} %)`);
console.log(`Calcul d'une prédiction : ${us.toFixed(2)} µs · fichier de poids : ${statSync(new URL('../public/js/lineup-model.js', import.meta.url)).size} octets · moteur : ${statSync(new URL('../public/js/lineup-core.js', import.meta.url)).size} octets`);
console.log(JSON.stringify({ rows, oracle, us, acc: acc > 0 }));
