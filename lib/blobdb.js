// Base PostgreSQL embarquée (PGlite) sauvegardée dans Vercel Blob, chiffrée en AES-256-GCM.
// Utilisée quand aucune base externe (DATABASE_URL) n'est configurée.
//
// - Au démarrage de la fonction, la dernière sauvegarde est téléchargée, déchiffrée et ouverte.
// - Après chaque écriture, la base est sauvegardée en arrière-plan (après l'envoi de la réponse).
// - Les écritures concurrentes de deux instances sont détectées grâce à l'ETag (ifMatch) :
//   l'instance en retard recharge la version la plus récente et rejoue ses écritures.
// - Le fichier est chiffré avec une clé dérivée de SESSION_SECRET : sans cette clé, il est illisible.

import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { get, head, put, BlobPreconditionFailedError } from '@vercel/blob';
import { waitUntil } from '@vercel/functions';

const PATH = 'data/surfjeton-db.enc';
const MAGIC = Buffer.from('SJDB1');
const REFRESH_MS = 3000; // au plus une vérification de fraîcheur toutes les 3 s
const WRITE_RE = /^\s*(insert|update|delete|create|alter|drop)\b/i;

let key = null;
let db = null;
let etag = null;
let opening = null;
let lastCheck = 0;
let journal = []; // écritures pas encore sauvegardées, rejouées en cas de conflit
let saveTimer = null;
let saving = null;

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

async function download() {
  const res = await get(PATH, { access: 'public', useCache: false });
  if (!res) return null;
  const chunks = [];
  for await (const chunk of res.stream) chunks.push(Buffer.from(chunk));
  return { etag: res.blob.etag, data: decrypt(Buffer.concat(chunks)) };
}

let schemaSql = '';

async function open() {
  const remote = await download();
  const next = remote
    ? new PGlite({ loadDataDir: new Blob([remote.data]) })
    : new PGlite();
  await next.waitReady;
  // Une version sauvegardée par une autre instance (ou un ancien déploiement) peut ne pas avoir
  // les tables les plus récentes : on rejoue le schéma (IF NOT EXISTS) à chaque chargement.
  if (schemaSql) await next.exec(schemaSql);
  if (db) await db.close().catch(() => {});
  db = next;
  etag = remote ? remote.etag : null;
  lastCheck = Date.now();
}

async function ensureFresh() {
  if (!db) {
    opening = opening || open().finally(() => { opening = null; });
    await opening;
    return;
  }
  if (opening) { await opening; return; }
  if (saving || journal.length || Date.now() - lastCheck < REFRESH_MS) return;
  lastCheck = Date.now();
  const meta = await head(PATH).catch(() => null);
  if (meta && meta.etag !== etag) {
    opening = open().finally(() => { opening = null; });
    await opening;
  }
}

const isConflict = (err) => err instanceof BlobPreconditionFailedError || /already exists|precondition/i.test(err?.message || '');

async function upload() {
  const dump = await db.dumpDataDir('gzip');
  const res = await put(PATH, encrypt(Buffer.from(await dump.arrayBuffer())), {
    access: 'public',
    addRandomSuffix: false,
    contentType: 'application/octet-stream',
    cacheControlMaxAge: 60,
    ...(etag ? { ifMatch: etag } : { allowOverwrite: false })
  });
  etag = res.etag;
}

async function save() {
  const pending = journal;
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      await upload();
      journal = journal.slice(pending.length);
      return;
    } catch (err) {
      if (!isConflict(err)) throw err;
      // Une autre instance a sauvegardé entre-temps : on repart de sa version et on rejoue nos écritures.
      // Attente croissante et un peu aléatoire, pour que deux instances ne se recroisent pas.
      await new Promise((r) => setTimeout(r, 200 * (attempt + 1) + Math.random() * 300));
      await open();
      if (!etag) etag = (await head(PATH).catch(() => null))?.etag || null;
      // greenskill-ignore G05 : rejeu du journal, l'ordre des écritures doit être conservé.
      for (const [text, params] of pending) await db.query(text, params).catch(() => {});
    }
  }
  throw new Error('Conflits de sauvegarde répétés');
}

function scheduleSave() {
  if (saveTimer) return;
  // Regroupe les écritures d'une même requête en une seule sauvegarde.
  const task = new Promise((resolve) => {
    saveTimer = setTimeout(async () => {
      saveTimer = null;
      try {
        while (saving) await saving;
        saving = save();
        await saving;
      } catch (err) {
        console.error('Sauvegarde de la base impossible :', err.message);
      } finally {
        saving = null;
        resolve();
      }
    }, 150);
  });
  waitUntil(task);
}

export async function query(text, params = []) {
  await ensureFresh();
  const res = await db.query(text, params);
  // Les migrations « IF NOT EXISTS » sont rejouées à chaque démarrage : inutile de sauvegarder pour elles.
  if (WRITE_RE.test(text) && !/\bif not exists\b/i.test(text)) {
    journal.push([text, params]);
    scheduleSave();
  }
  return res.rows;
}

// Plusieurs instructions sans paramètres en un seul appel (schéma).
export async function batch(statements) {
  schemaSql = statements.join(';\n');
  await ensureFresh();
  await db.exec(schemaSql);
}
