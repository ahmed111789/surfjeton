// Entraîne le réseau du Line-up sur des séries simulées et écrit public/js/lineup-model.js.
// Usage : node scripts/train-lineup.mjs
import { writeFileSync } from 'node:fs';
import { rng, makeSet, features, predict } from '../public/js/lineup-core.js';

const random = rng(2026);
const HIDDEN = 8;

function sample(n) {
  const data = [];
  while (data.length < n) {
    const hs = 0.4 + random() * 2.6;
    const period = 6 + random() * 12;
    const waves = makeSet(hs, period, random);
    for (let i = 0; i < waves.length; i++) {
      const bigger = waves.slice(i + 1).some((w) => w > waves[i]) ? 1 : 0;
      data.push([features(waves.slice(0, i + 1), hs, period), bigger]);
    }
  }
  return data;
}

const train = sample(60_000);
const test = sample(15_000);
const init = () => (random() - 0.5) * 0.8;
const m = {
  w1: Array.from({ length: HIDDEN }, () => Array.from({ length: 6 }, init)),
  b1: Array.from({ length: HIDDEN }, () => 0),
  w2: Array.from({ length: HIDDEN }, init),
  b2: 0
};

// Descente de gradient stochastique, perte d'entropie croisée.
for (let epoch = 0; epoch < 25; epoch++) {
  const lr = 0.05 * (1 - epoch / 30);
  for (const [x, y] of train) {
    const h = m.b1.map((b, j) => Math.tanh(b + m.w1[j].reduce((s, w, k) => s + w * x[k], 0)));
    const p = 1 / (1 + Math.exp(-(m.b2 + h.reduce((s, v, j) => s + v * m.w2[j], 0))));
    const g = p - y;
    for (let j = 0; j < HIDDEN; j++) {
      const gh = g * m.w2[j] * (1 - h[j] ** 2);
      m.w2[j] -= lr * g * h[j];
      m.b1[j] -= lr * gh;
      for (let k = 0; k < 6; k++) m.w1[j][k] -= lr * gh * x[k];
    }
    m.b2 -= lr * g;
  }
}

const acc = (set) => set.filter(([x, y]) => (predict(m, x) >= 0.5 ? 1 : 0) === y).length / set.length;
const base = test.filter(([, y]) => y === 1).length / test.length;
const r = (v) => Math.round(v * 1000) / 1000;
const model = {
  w1: m.w1.map((row) => row.map(r)), b1: m.b1.map(r), w2: m.w2.map(r), b2: r(m.b2),
  accuracy: Math.round(acc(test) * 1000) / 10,
  baseline: Math.round(Math.max(base, 1 - base) * 1000) / 10,
  trainedOn: train.length
};
writeFileSync(new URL('../public/js/lineup-model.js', import.meta.url),
  `// Généré par scripts/train-lineup.mjs : poids du réseau 6 → 8 → 1 (${HIDDEN * 6 + HIDDEN * 2 + 1} nombres).\nexport const MODEL = ${JSON.stringify(model)};\n`);
console.log(`précision ${model.accuracy} % sur ${test.length} vagues jamais vues (toujours répondre pareil : ${model.baseline} %)`);
