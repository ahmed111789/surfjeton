// Données de démonstration (fictives) pour présenter le site au jury.
// Local : SEED=1 npm run dev   ·   Production : DATABASE_URL=... node scripts/seed.js

import { randomUUID } from 'node:crypto';
import { SPOTS } from '../public/js/data.js';

const DAY = 86_400_000;
const iso = (d) => d.toISOString().slice(0, 10);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const chance = (p) => Math.random() < p;

export async function seed(query) {
  const devices = Array.from({ length: 24 }, () => randomUUID());
  const today = new Date();
  const rows = [];

  // Sessions réparties sur 14 mois, plus nombreuses l'été, mais présentes toute l'année.
  for (let i = 0; i < 260; i++) {
    const daysAgo = Math.floor(Math.random() * 420);
    const date = new Date(today.getTime() - daysAgo * DAY);
    const month = date.getMonth() + 1;
    if (month >= 10 || month <= 4) { if (chance(0.25)) continue; }
    const spot = pick(SPOTS);
    const startH = 7 + Math.floor(Math.random() * 10);
    const dur = 45 + Math.floor(Math.random() * 100);
    const end = startH * 60 + dur;
    const pollution = chance(0.7) ? ['rien'] : [pick(['dechets', 'mousse', 'algues', 'odeur', 'film_huileux'])];
    rows.push({
      id: randomUUID(), device: pick(devices), spot: spot.id, date: iso(date),
      start: `${String(startH).padStart(2, '0')}:${String(Math.floor(Math.random() * 6) * 10).padStart(2, '0')}`,
      end: `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`,
      swimmers: month >= 6 && month <= 9 ? Math.floor(Math.random() * 40) : Math.floor(Math.random() * 4),
      riders: 2 + Math.floor(Math.random() * 25),
      products: chance(0.6) ? ['creme_solaire'] : [],
      pollution,
      rating: 2 + Math.floor(Math.random() * 4)
    });
  }

  // Épisode en cours à la Côte des Basques (après de fortes pluies) et épisodes passés terminés.
  const episode = (spotId, startDaysAgo, length, sick) => {
    for (let k = 0; k < sick; k++) {
      const date = new Date(today.getTime() - (startDaysAgo - (k % length)) * DAY);
      rows.push({
        id: randomUUID(), device: devices[k], spot: spotId, date: iso(date), start: '09:00', end: '10:30',
        swimmers: 1, riders: 12, products: [], pollution: ['mousse', 'odeur'], rating: 2, sick: pick(['ventre', 'oreilles', 'peau'])
      });
    }
  };
  episode('biarritz-cote-des-basques', 2, 2, 4);
  episode('biarritz-cote-des-basques', 70, 4, 4);
  episode('biarritz-cote-des-basques', 150, 5, 3);
  episode('anglet-cavaliers', 12, 3, 3);

  // Un doublon ce mois-ci (session envoyée deux fois) pour la démonstration Data Detective.
  const dupDate = iso(new Date(today.getTime() - (today.getUTCDate() > 1 ? DAY : 0)));
  for (const [start, end] of [['10:00', '11:40'], ['10:05', '11:40']]) {
    rows.push({ id: randomUUID(), device: devices[20], spot: 'biarritz-cote-des-basques', date: dupDate, start, end,
      swimmers: 0, riders: 8, products: [], pollution: ['rien'], rating: 4 });
  }

  for (const r of rows) {
    const [h1, m1] = r.start.split(':').map(Number);
    const [h2, m2] = r.end.split(':').map(Number);
    await query(
      `INSERT INTO sessions (id, device_id, spot_id, session_date, start_time, end_time, duration_min,
         swimmers, riders, boats_fishing, boats_leisure, boats_sailing, products, pollution, rating)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) ON CONFLICT DO NOTHING`,
      [r.id, r.device, r.spot, r.date, r.start, r.end, h2 * 60 + m2 - (h1 * 60 + m1),
        r.swimmers, r.riders, chance(0.3) ? 1 : 0, chance(0.2) ? 1 : 0, chance(0.2) ? 1 : 0,
        r.products, r.pollution, r.rating]
    );
    const daysAgo = Math.round((today - new Date(`${r.date}T12:00:00Z`)) / DAY);
    if (r.sick || (daysAgo < 180 && chance(0.35))) {
      await query(
        `INSERT INTO health_reports (session_id, device_id, spot_id, session_date, symptoms, consent_at)
         VALUES ($1,$2,$3,$4,$5, now()) ON CONFLICT DO NOTHING`,
        [r.id, r.device, r.spot, r.date, r.sick ? [r.sick] : ['rien']]
      );
    }
  }
  return rows.length;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { query } = await import('../lib/db.js');
  console.log(`${await seed(query)} sessions de démonstration ajoutées`);
}
