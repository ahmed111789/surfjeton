// Référentiels partagés entre le navigateur et l'API.

export const SPOTS = [
  { id: 'hossegor-graviere', name: 'La Gravière', town: 'Hossegor', lat: 43.6735, lng: -1.4440 },
  { id: 'anglet-cavaliers', name: 'Les Cavaliers', town: 'Anglet', lat: 43.5205, lng: -1.5270 },
  { id: 'anglet-sables-dor', name: "Sables d'Or", town: 'Anglet', lat: 43.5065, lng: -1.5370 },
  { id: 'biarritz-grande-plage', name: 'Grande Plage', town: 'Biarritz', lat: 43.4845, lng: -1.5590 },
  { id: 'biarritz-cote-des-basques', name: 'Côte des Basques', town: 'Biarritz', lat: 43.4790, lng: -1.5660 },
  { id: 'bidart-erretegia', name: 'Erretegia', town: 'Bidart', lat: 43.4460, lng: -1.5950 },
  { id: 'guethary-parlementia', name: 'Parlementia', town: 'Guéthary', lat: 43.4290, lng: -1.6100 },
  { id: 'sjdl-lafitenia', name: 'Lafitenia', town: 'Saint-Jean-de-Luz', lat: 43.4120, lng: -1.6400 },
  { id: 'hendaye-grande-plage', name: 'Grande Plage', town: 'Hendaye', lat: 43.3740, lng: -1.7740 }
];

export const PRODUCTS = [
  ['creme_solaire', 'Crème solaire'],
  ['parfum_deodorant', 'Parfum / déodorant'],
  ['creme_hydratante', 'Crème hydratante'],
  ['maquillage', 'Maquillage'],
  ['essence', 'Essence'],
  ['cigarette', 'Cigarette'],
  ['engrais_pesticides', 'Engrais / pesticides'],
  ['peintures', 'Peintures'],
  ['autre', 'Autre']
];

// Uniquement ce qu'un surfeur peut voir ou sentir sur place.
export const POLLUTION = [
  ['dechets', 'Déchets / plastique'],
  ['mousse', 'Mousse'],
  ['film_huileux', 'Film huileux'],
  ['couleur', 'Couleur anormale'],
  ['odeur', 'Mauvaise odeur'],
  ['animaux_morts', 'Animaux morts'],
  ['algues', 'Algues'],
  ['rien', 'Rien de visible']
];

// Bilan santé du lendemain (donnée sensible, consentement séparé).
export const SYMPTOMS = [
  ['rien', 'Rien, tout va bien'],
  ['oreilles', 'Oreilles (otite)'],
  ['ventre', 'Ventre (gastro)'],
  ['peau', 'Peau (irritation)'],
  ['yeux', 'Yeux'],
  ['gorge', 'Gorge / nez'],
  ['autre', 'Autre']
];

export const ICONS = {
  creme_solaire: '🧴', parfum_deodorant: '🌸', creme_hydratante: '💧', maquillage: '💄',
  essence: '⛽', cigarette: '🚬', engrais_pesticides: '🌾', peintures: '🎨', autre: '➕',
  dechets: '🥤', mousse: '🫧', film_huileux: '🛢️', couleur: '🟤', odeur: '👃',
  animaux_morts: '🐟', algues: '🌿', rien: '😊',
  oreilles: '👂', ventre: '🤢', peau: '🩹', yeux: '👁️', gorge: '🤧'
};

// Distance maximale pour démarrer une session, noter ou confirmer un spot.
export const PROXIMITY_KM = 10;

export const COUNTERS = [
  ['swimmers', 'Baigneurs'],
  ['riders', 'Autres pratiquants (surf, kite, paddle…)'],
  ['boats_fishing', 'Bateaux de pêche'],
  ['boats_leisure', 'Bateaux de loisir'],
  ['boats_sailing', 'Voiliers']
];

// Fourchettes proposées à la place des compteurs : [valeur enregistrée, libellé].
export const RANGES = {
  people: [['0', '0'], ['3', '1–5'], ['10', '6–15'], ['23', '16–30'], ['40', '30 +']],
  boats: [['0', '0'], ['1', '1–2'], ['4', '3–5'], ['8', '6 +']]
};
export const rangeGroup = (key) => (key.startsWith('boats_') ? 'boats' : 'people');

// Visages de la note globale, de 1 à 5.
export const FACES = ['😡', '🙁', '😐', '🙂', '🤩'];
export const FACE_WORDS = ['Mauvaise', 'Bof', 'Correcte', 'Bonne', 'Excellente'];

// Pages comptées par la mesure d'audience maison.
export const TRACKED_PAGES = [
  '/', '/log', '/spots', '/surftok', '/compte', '/optimisations', '/sessions', '/surfrider',
  '/casino', '/mentions-legales', '/confidentialite', '/statistiques', '/404'
];

export const spotById = (id, list = SPOTS) => list.find((s) => s.id === id);

export function distanceKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}
export const labelOf = (list, key) => (list.find(([k]) => k === key) || [key, key])[1];
