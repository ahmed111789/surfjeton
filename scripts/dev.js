// Serveur de développement : sert public/ comme Vercel (URLs propres, 404.html)
// et route /api/* vers les fonctions, avec une base PGlite en mémoire.

import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');
const apiDir = path.join(root, 'api');
const port = Number(process.env.PORT || 3000);

const pg = new PGlite(process.env.PGLITE_DIR);
globalThis.__surfjetonLocalDb = { query: async (text, params) => (await pg.query(text, params)).rows };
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
    const file = path.join(root, `${path.normalize(url.pathname)}.js`);
    if (!file.startsWith(apiDir) || !(await isFile(file))) {
      res.statusCode = 404;
      return res.end('{"error":"Not found"}');
    }
    try {
      const mod = await import(pathToFileURL(file).href);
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

if (process.env.SEED) {
  const { seed } = await import('./seed.js');
  const { query } = await import('../lib/db.js');
  await query('SELECT 1');
  console.log(`${await seed(query)} sessions de démonstration ajoutées`);
}

server.listen(port, () => console.log(`SurfJeton sur http://localhost:${port}`));
