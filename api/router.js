// Point d'entrée unique de l'API : le plan gratuit de Vercel limite le nombre de fonctions,
// toutes les routes passent donc par cette fonction (voir la réécriture dans vercel.json).
// Chaque module n'est chargé qu'au premier appel de sa route.

const ROUTES = {
  'account': () => import('../routes/account.js'),
  casino: () => import('../routes/casino.js'),
  'clips': () => import('../routes/clips.js'),
  'clips/react': () => import('../routes/clips/react.js'),
  'conditions': () => import('../routes/conditions.js'),
  'detective': () => import('../routes/detective.js'),
  'friends': () => import('../routes/friends.js'),
  'health': () => import('../routes/health.js'),
  'hit': () => import('../routes/hit.js'),
  'sessions': () => import('../routes/sessions.js'),
  'spots': () => import('../routes/spots.js'),
  'spots/confirm': () => import('../routes/spots/confirm.js'),
  'stats': () => import('../routes/stats.js'),
  'surfrider/data': () => import('../routes/surfrider/data.js'),
  'surfrider/export': () => import('../routes/surfrider/export.js'),
  'surfrider/login': () => import('../routes/surfrider/login.js'),
  'surfrider/logout': () => import('../routes/surfrider/logout.js'),
  'surfrider/moderation': () => import('../routes/surfrider/moderation.js'),
  'weather': () => import('../routes/weather.js'),
};

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const route = (url.searchParams.get('route') || url.pathname.replace(/^\/api\//, '')).replace(/\/+$/, '');
  const load = ROUTES[route];
  if (!load) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ error: 'Route inconnue' }));
  }
  const { default: routeHandler } = await load();
  return routeHandler(req, res);
}
