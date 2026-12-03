import { query } from './db.js';
import { SPOTS } from '../public/js/data.js';

// Un spot ajouté par un surfeur devient public après 2 confirmations d'appareils différents.
export const CONFIRMATIONS_NEEDED = 2;

export async function allSpots({ includePending = false } = {}) {
  // Sans base de données, les spots de référence restent utilisables (carte, conditions).
  const rows = await query(
    `SELECT s.id, s.name, s.town, s.lat::float8 AS lat, s.lng::float8 AS lng,
            COUNT(c.device_id)::int AS confirmations
     FROM custom_spots s LEFT JOIN spot_confirmations c ON c.spot_id = s.id
     GROUP BY s.id ORDER BY s.created_at`
  ).catch((err) => {
    console.error('Spots ajoutés indisponibles :', err.message);
    return [];
  });
  const custom = rows.map((r) => ({
    ...r,
    town: r.town || 'Spot ajouté par les surfeurs',
    custom: true,
    public: r.confirmations >= CONFIRMATIONS_NEEDED
  }));
  const builtIn = SPOTS.map((s) => ({ ...s, custom: false, public: true, confirmations: null }));
  return [...builtIn, ...custom.filter((s) => includePending || s.public)];
}

export async function findSpot(id) {
  if (typeof id !== 'string' || id.length > 40) return null;
  return (await allSpots({ includePending: true })).find((s) => s.id === id) || null;
}
