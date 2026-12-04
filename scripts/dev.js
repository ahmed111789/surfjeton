// Serveur de développement : sert public/ comme Vercel (URLs propres, 404.html)
// et route /api/* vers les fonctions, avec une base PostgreSQL embarquée (PGlite).
// Aucune installation de base de données : les données sont gardées dans .data/pglite
// (MEMORY=1 pour une base en mémoire, effacée à l'arrêt).

import http from 'node:http';
import { readFile, stat, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');
const apiDir = path.join(root, 'api');
const port = Number(process.env.PORT || 3000);

const dataDir = process.env.MEMORY ? undefined : process.env.PGLITE_DIR || path.join(root, '.data', 'pglite');
if (dataDir) await mkdir(dataDir, { recursive: true });
const pg = new PGlite(dataDir);
globalThis.__surfjetonLocalDb = {
  query: async (text, params) => (await pg.query(text, params)).rows,
  batch: (statements) => pg.exec(statements.join(';\n'))
};
process.env.SURFRIDER_PASSWORD ??= 'surfrider';
process.env.SESSION_SECRET ??= 'dev-secret';
process.env.WEATHER_DEMO ??= '1';

const config = JSON.parse(await readFile(path.join(root, 'vercel.json'), 'utf8'));
const globalHeaders = config.headers.find((h) => h.source === '/(.*)').headers;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.jpg': 'image/jpeg'
};

async function isFile(p) {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
}

async function resolveStatic(urlPath) {
  const clean = path.normalize(decodeURIComponent(urlPath)).replace(/^(\.\.[/\\])+/, '');
  const base = path.join(publicDir, clean);
  if (!base.startsWith(publicDir)) return null;
  for (const candidate of [base, `${base}.html`, path.join(base, 'index.html')]) {
    if (await isFile(candidate)) return candidate;
  }
  return null;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  for (const { key, value } of globalHeaders) res.setHeader(key, value);

  if (url.pathname.startsWith('/api/')) {
    try {
      // Même point d'entrée qu'en production : api/router.js.
      const mod = await import(pathToFileURL(path.join(apiDir, 'router.js')).href);
      return await mod.default(req, res);
    } catch (err) {
      console.error(err);
      res.statusCode = 500;
      return res.end('{"error":"Erreur serveur"}');
    }
  }

  // Clips enregistrés en local (en production : Vercel Blob).
  if (url.pathname.startsWith('/media/')) {
    const media = path.join(root, '.data/media', path.basename(url.pathname));
    if (await isFile(media)) {
      res.setHeader('Content-Type', MIME[path.extname(media)] || 'application/octet-stream');
      return res.end(await readFile(media));
    }
  }

  const file = await resolveStatic(url.pathname);
  const target = file || path.join(publicDir, '404.html');
  res.statusCode = file ? 200 : 404;
  res.setHeader('Content-Type', MIME[path.extname(target)] || 'application/octet-stream');
  res.end(await readFile(target));
});

// Données de démonstration fictives au premier lancement (base vide), sauf avec NO_SEED=1.
{
  const { query } = await import('../lib/db.js');
  const [{ n }] = await query('SELECT COUNT(*)::int AS n FROM sessions');
  if ((n === 0 && !process.env.NO_SEED) || process.env.SEED) {
    const { seed } = await import('./seed.js');
    console.log(`${await seed(query)} sessions de démonstration ajoutées`);
  }
  console.log(dataDir ? `Base de données : ${path.relative(root, dataDir)} (gardée entre deux lancements)` : 'Base de données en mémoire');
}

server.listen(port, () => console.log(`SurfJeton sur http://localhost:${port}`));
