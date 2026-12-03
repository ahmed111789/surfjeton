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

export const COUNTERS = [
  ['swimmers', 'Baigneurs'],
  ['riders', 'Autres pratiquants (surf, kite, paddle…)'],
  ['boats_fishing', 'Bateaux de pêche'],
  ['boats_leisure', 'Bateaux de loisir'],
  ['boats_sailing', 'Voiliers']
];

// Pages comptées par la mesure d'audience maison.
export const TRACKED_PAGES = [
  '/', '/log', '/sessions', '/surfrider',
  '/mentions-legales', '/confidentialite', '/statistiques', '/404'
];

export const spotById = (id) => SPOTS.find((s) => s.id === id);
export const labelOf = (list, key) => (list.find(([k]) => k === key) || [key, key])[1];
