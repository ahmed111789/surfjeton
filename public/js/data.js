// Référentiels partagés entre le navigateur et l'API.

export const BASQUE_SPOTS = [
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

// Spots célèbres du monde entier (positions approximatives, à quelques centaines de mètres près).
export const WORLD_SPOTS = [
  { id: 'fr-la-torche', name: 'La Torche', town: 'Plomeur, France', lat: 47.837, lng: -4.350 },
  { id: 'fr-lacanau', name: 'Lacanau Océan', town: 'Lacanau, France', lat: 45.002, lng: -1.205 },
  { id: 'es-mundaka', name: 'Mundaka', town: 'Mundaka, Espagne', lat: 43.407, lng: -2.698 },
  { id: 'es-zarautz', name: 'Zarautz', town: 'Zarautz, Espagne', lat: 43.287, lng: -2.171 },
  { id: 'pt-nazare', name: 'Praia do Norte', town: 'Nazaré, Portugal', lat: 39.605, lng: -9.085 },
  { id: 'pt-supertubos', name: 'Supertubos', town: 'Peniche, Portugal', lat: 39.345, lng: -9.362 },
  { id: 'pt-ericeira', name: 'Ribeira d’Ilhas', town: 'Ericeira, Portugal', lat: 38.988, lng: -9.421 },
  { id: 'uk-fistral', name: 'Fistral Beach', town: 'Newquay, Royaume-Uni', lat: 50.417, lng: -5.100 },
  { id: 'uk-thurso', name: 'Thurso East', town: 'Thurso, Écosse', lat: 58.598, lng: -3.513 },
  { id: 'ie-bundoran', name: 'The Peak', town: 'Bundoran, Irlande', lat: 54.479, lng: -8.282 },
  { id: 'ma-anchor-point', name: 'Anchor Point', town: 'Taghazout, Maroc', lat: 30.545, lng: -9.721 },
  { id: 'ma-safi', name: 'Safi', town: 'Safi, Maroc', lat: 32.320, lng: -9.270 },
  { id: 'tn-tabarka', name: 'Tabarka', town: 'Tabarka, Tunisie', lat: 36.955, lng: 8.758 },
  { id: 'tn-raf-raf', name: 'Raf Raf', town: 'Raf Raf, Tunisie', lat: 37.190, lng: 10.190 },
  { id: 'sn-ouakam', name: 'Ouakam', town: 'Dakar, Sénégal', lat: 14.720, lng: -17.500 },
  { id: 'za-jeffreys-bay', name: 'Supertubes', town: 'Jeffreys Bay, Afrique du Sud', lat: -34.031, lng: 24.931 },
  { id: 'na-skeleton-bay', name: 'Skeleton Bay', town: 'Walvis Bay, Namibie', lat: -22.700, lng: 14.520 },
  { id: 'us-pipeline', name: 'Pipeline', town: 'Oahu, Hawaï', lat: 21.665, lng: -158.053 },
  { id: 'us-waimea', name: 'Waimea Bay', town: 'Oahu, Hawaï', lat: 21.642, lng: -158.066 },
  { id: 'us-jaws', name: 'Jaws (Peʻahi)', town: 'Maui, Hawaï', lat: 20.942, lng: -156.297 },
  { id: 'us-mavericks', name: 'Mavericks', town: 'Half Moon Bay, États-Unis', lat: 37.492, lng: -122.501 },
  { id: 'us-malibu', name: 'Surfrider Beach', town: 'Malibu, États-Unis', lat: 34.035, lng: -118.678 },
  { id: 'us-trestles', name: 'Lower Trestles', town: 'San Clemente, États-Unis', lat: 33.382, lng: -117.588 },
  { id: 'ca-tofino', name: 'Long Beach', town: 'Tofino, Canada', lat: 49.080, lng: -125.750 },
  { id: 'mx-zicatela', name: 'Zicatela', town: 'Puerto Escondido, Mexique', lat: 15.853, lng: -97.060 },
  { id: 'cr-pavones', name: 'Pavones', town: 'Pavones, Costa Rica', lat: 8.390, lng: -83.140 },
  { id: 'pr-rincon', name: 'Rincón', town: 'Rincón, Porto Rico', lat: 18.340, lng: -67.260 },
  { id: 'pe-chicama', name: 'Chicama', town: 'Puerto Malabrigo, Pérou', lat: -7.700, lng: -79.440 },
  { id: 'cl-punta-de-lobos', name: 'Punta de Lobos', town: 'Pichilemu, Chili', lat: -34.430, lng: -72.040 },
  { id: 'br-saquarema', name: 'Itaúna', town: 'Saquarema, Brésil', lat: -22.935, lng: -42.490 },
  { id: 'id-uluwatu', name: 'Uluwatu', town: 'Bali, Indonésie', lat: -8.815, lng: 115.087 },
  { id: 'id-g-land', name: 'G-Land', town: 'Java, Indonésie', lat: -8.700, lng: 114.350 },
  { id: 'ph-cloud-9', name: 'Cloud 9', town: 'Siargao, Philippines', lat: 9.813, lng: 126.168 },
  { id: 'lk-arugam-bay', name: 'Arugam Bay', town: 'Arugam Bay, Sri Lanka', lat: 6.840, lng: 81.840 },
  { id: 'jp-ichinomiya', name: 'Tsurigasaki', town: 'Ichinomiya, Japon', lat: 35.370, lng: 140.400 },
  { id: 'au-bells-beach', name: 'Bells Beach', town: 'Torquay, Australie', lat: -38.371, lng: 144.282 },
  { id: 'au-snapper-rocks', name: 'Snapper Rocks', town: 'Gold Coast, Australie', lat: -28.163, lng: 153.551 },
  { id: 'nz-raglan', name: 'Manu Bay', town: 'Raglan, Nouvelle-Zélande', lat: -37.810, lng: 174.810 },
  { id: 'pf-teahupoo', name: 'Teahupoʻo', town: 'Tahiti, Polynésie française', lat: -17.847, lng: -149.267 },
  { id: 'fj-cloudbreak', name: 'Cloudbreak', town: 'Tavarua, Fidji', lat: -17.880, lng: 177.190 }
];

export const SPOTS = [...BASQUE_SPOTS, ...WORLD_SPOTS];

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
