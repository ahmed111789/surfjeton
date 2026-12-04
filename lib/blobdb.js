// Base PostgreSQL embarquée (PGlite) sauvegardée dans Vercel Blob, chiffrée en AES-256-GCM.
// Utilisée quand aucune base externe (DATABASE_URL) n'est configurée.
//
// Plusieurs instances du serveur tournent en même temps. Pour qu'aucune écriture ne se perde :
// - chaque groupe d'écritures est envoyé dans son propre petit fichier (« journal »), au nom unique :
//   deux instances ne peuvent jamais écraser le travail l'une de l'autre ;
// - chaque instance rejoue les journaux des autres (au plus toutes les 3 s), une seule fois chacun,
//   grâce à la table _applied_logs qui voyage avec la base ;
// - de temps en temps, une instance « compacte » : elle sauvegarde la base complète puis supprime
//   les journaux qu'elle contient déjà.
// Tous les fichiers sont chiffrés avec une clé dérivée de SESSION_SECRET.

import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { get, head, put, list, del, BlobPreconditionFailedError } from '@vercel/blob';
import { waitUntil } from '@vercel/functions';

const PATH = 'data/surfjeton-db.enc';
const LOG_PREFIX = 'data/log/';
const MAGIC = Buffer.from('SJDB1');
const REFRESH_MS = 3000; // au plus une synchronisation toutes les 3 s par instance
const COMPACT_AFTER = 40; // nombre de journaux au-delà duquel on compacte
const WRITE_RE = /^\s*(insert|update|delete|create|alter|drop)\b/i;
const APPLIED_SQL = 'CREATE TABLE IF NOT EXISTS _applied_logs (name TEXT PRIMARY KEY)';

let key = null;
let db = null;
let snapEtag = null;
let schemaSql = '';
let opening = null;
let syncing = null;
let lastCheck = 0;
let applied = new Set();
let knownLogs = [];
let pending = [];
let flushTimer = null;

const getKey = () => {
  if (!key) key = scryptSync(process.env.SESSION_SECRET || '', 'surfjeton-blob-db', 32);
  return key;
};

function encrypt(buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getKey(), iv);
  const body = Buffer.concat([cipher.update(buffer), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
}

function decrypt(buffer) {
  if (!buffer.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('Sauvegarde illisible');
  const iv = buffer.subarray(MAGIC.length, MAGIC.length + 12);
  const tag = buffer.subarray(MAGIC.length + 12, MAGIC.length + 28);
  const decipher = createDecipheriv('aes-256-gcm', getKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(buffer.subarray(MAGIC.length + 28)), decipher.final()]);
}

async function fetchBlob(pathname) {
  const res = await get(pathname, { access: 'public', useCache: false });
  if (!res) return null;
  const chunks = [];
  for await (const chunk of res.stream) chunks.push(Buffer.from(chunk));
  return { etag: res.blob.etag, data: decrypt(Buffer.concat(chunks)) };
}

async function listLogs() {
  const names = [];
  let cursor;
  do {
    const page = await list({ prefix: LOG_PREFIX, cursor, limit: 1000 });
    names.push(...page.blobs.map((b) => b.pathname));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return names.sort(); // le nom commence par l'horodatage : ordre d'écriture
}

// Rejoue, dans l'ordre, les journaux des autres instances pas encore appliqués ici.
async function applyLogs() {
  knownLogs = await listLogs();
  const todo = knownLogs.filter((name) => !applied.has(name));
  // Téléchargements en parallèle ; seul le rejeu, en mémoire, reste dans l'ordre d'écriture.
  const blobs = await Promise.all(todo.map((name) => fetchBlob(name).catch(() => null)));
  for (let i = 0; i < todo.length; i++) {
    if (!blobs[i]) continue;
    for (const [text, params] of JSON.parse(blobs[i].data.toString())) {
      // greenskill-ignore G05 : rejeu dans la base en mémoire, l'ordre des écritures doit être conservé.
      await db.query(text, params).catch(() => {}); // une ligne déjà présente n'arrête pas le rejeu
    }
    // greenskill-ignore G05 : marque le journal comme appliqué juste après son rejeu.
    await db.query('INSERT INTO _applied_logs (name) VALUES ($1) ON CONFLICT DO NOTHING', [todo[i]]);
    applied.add(todo[i]);
  }
}

async function open() {
  const snap = await fetchBlob(PATH);
  const next = snap ? new PGlite({ loadDataDir: new Blob([snap.data]) }) : new PGlite();
  await next.waitReady;
  // Une sauvegarde faite par un ancien déploiement peut ne pas avoir les tables récentes.
  await next.exec([schemaSql, APPLIED_SQL].filter(Boolean).join(';\n'));
  const names = (await next.query('SELECT name FROM _applied_logs')).rows.map((r) => r.name);
  if (db) await db.close().catch(() => {});
  db = next;
  snapEtag = snap ? snap.etag : null;
  applied = new Set(names);
  await applyLogs();
  lastCheck = Date.now();
}

async function sync() {
  const meta = await head(PATH).catch(() => null);
  if (meta && meta.etag !== snapEtag) await open(); // une autre instance a compacté
  else await applyLogs();
}

async function ensureFresh() {
  if (!db) {
    opening = opening || open().finally(() => { opening = null; });
    return opening;
  }
  if (opening) return opening;
  if (Date.now() - lastCheck < REFRESH_MS) return;
  lastCheck = Date.now();
  syncing = syncing || sync().catch((err) => console.error('Synchronisation de la base :', err.message)).finally(() => { syncing = null; });
  return syncing;
}

// Sauvegarde complète, puis suppression des journaux qu'elle contient. Sans risque si deux instances
// compactent en même temps : la seconde est refusée (ETag) et rien n'est supprimé.
async function compact() {
  const done = knownLogs.filter((n) => applied.has(n));
  if (done.length < COMPACT_AFTER) return;
  const dump = await db.dumpDataDir('gzip');
  try {
    const res = await put(PATH, encrypt(Buffer.from(await dump.arrayBuffer())), {
      access: 'public',
      addRandomSuffix: false,
      contentType: 'application/octet-stream',
      cacheControlMaxAge: 60,
      ...(snapEtag ? { ifMatch: snapEtag } : { allowOverwrite: false })
    });
    snapEtag = res.etag;
    await del(done);
    knownLogs = knownLogs.filter((n) => !done.includes(n));
  } catch (err) {
    if (!(err instanceof BlobPreconditionFailedError) && !/already exists|precondition/i.test(err?.message || '')) throw err;
    lastCheck = 0; // une autre instance a compacté : on se resynchronise à la prochaine requête
  }
}

async function flush() {
  const batch = pending;
  pending = [];
  if (!batch.length) return;
  const name = `${LOG_PREFIX}${String(Date.now()).padStart(14, '0')}-${randomBytes(6).toString('hex')}.enc`;
  const body = encrypt(Buffer.from(JSON.stringify(batch)));
  for (let attempt = 0; ; attempt++) {
    try {
      // greenskill-ignore G05 : nouvelle tentative du même envoi après un échec réseau.
      await put(name, body, { access: 'public', addRandomSuffix: false, allowOverwrite: false, contentType: 'application/octet-stream' });
      break;
    } catch (err) {
      if (attempt >= 3) throw err;
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
  }
  await db.query('INSERT INTO _applied_logs (name) VALUES ($1) ON CONFLICT DO NOTHING', [name]);
  applied.add(name);
  knownLogs.push(name);
  await compact().catch((err) => console.error('Compactage de la base :', err.message));
}

function scheduleFlush() {
  if (flushTimer) return;
  // Regroupe les écritures d'une même requête dans un seul journal.
  const task = new Promise((resolve) => {
    flushTimer = setTimeout(async () => {
      flushTimer = null;
      try {
        await flush();
      } catch (err) {
        console.error('Sauvegarde de la base impossible :', err.message);
      } finally {
        resolve();
      }
    }, 120);
  });
  waitUntil(task);
}

export async function query(text, params = []) {
  await ensureFresh();
  const res = await db.query(text, params);
  // Les migrations « IF NOT EXISTS » sont rejouées à chaque ouverture : inutile de les journaliser.
  if (WRITE_RE.test(text) && !/\bif not exists\b/i.test(text)) {
    pending.push([text, params]);
    scheduleFlush();
  }
  return res.rows;
}

// Plusieurs instructions sans paramètres en un seul appel (schéma).
export async function batch(statements) {
  schemaSql = statements.join(';\n');
  await ensureFresh();
  await db.exec(schemaSql);
}
