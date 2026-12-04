// Le Line-up : génération des séries de vagues et petit réseau de neurones (6 → 8 → 1).
// Partagé entre le navigateur (conseils) et le serveur (partie, adversaire).

// Générateur pseudo-aléatoire reproductible (mulberry32).
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Une série de 5 à 7 vagues construite à partir de la houle réelle du spot :
// hauteur significative hs (m) et période (s). Les hauteurs suivent une loi de Rayleigh
// (modèle classique en océanographie) modulée par une enveloppe de groupe : plus la
// période est longue, plus les séries sont marquées.
export function makeSet(hs, period, random) {
  const len = 5 + Math.floor(random() * 3);
  const peak = 1 + Math.floor(random() * (len - 1));
  const sigma = 0.8 + Math.min(period, 18) / 10;
  const depth = Math.min(0.7, 0.25 + Math.min(period, 18) / 30);
  const waves = [];
  for (let i = 0; i < len; i++) {
    const env = 1 - depth + depth * Math.exp(-((i - peak) ** 2) / (2 * sigma ** 2));
    const r = Math.sqrt(-Math.log(1 - random() * 0.999)) / 0.886;
    waves.push(Math.max(0.2, Math.round(hs * 0.85 * env * r * 10) / 10));
  }
  return waves;
}

// Ce que voit le réseau après la vague i (il ignore la longueur de la série).
export function features(seen, hs, period) {
  const i = seen.length - 1;
  const h = seen[i];
  const prev = i > 0 ? seen[i - 1] : 0;
  const best = i > 0 ? Math.max(...seen.slice(0, i)) : 0;
  const s = Math.max(hs, 0.3);
  return [hs / 3, period / 16, i / 6, h / s, best / s, prev / s];
}

// Propagation avant : 6 entrées, 8 neurones cachés (tanh), 1 sortie (sigmoïde).
export function predict(model, x) {
  let out = model.b2;
  for (let j = 0; j < model.b1.length; j++) {
    let z = model.b1[j];
    for (let k = 0; k < x.length; k++) z += model.w1[j][k] * x[k];
    out += model.w2[j] * Math.tanh(z);
  }
  return 1 / (1 + Math.exp(-out));
}

// Stratégie du local : il attend tant que le réseau voit une vague plus grosse probable.
export function localPlay(waves, hs, period, model, threshold = 0.5) {
  for (let i = 0; i < waves.length; i++) {
    const p = predict(model, features(waves.slice(0, i + 1), hs, period));
    if (p < threshold) return { index: i, height: waves[i] };
  }
  return { index: -1, height: 0 };
}
