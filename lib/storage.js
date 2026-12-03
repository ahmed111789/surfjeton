import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';

// Stockage des clips : Vercel Blob en production, dossier local en développement.

const LOCAL_DIR = path.resolve('.data/media');

export async function saveFile(name, buffer, contentType) {
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const { put } = await import('@vercel/blob');
    const blob = await put(`clips/${name}`, buffer, { access: 'public', contentType, addRandomSuffix: true });
    return blob.url;
  }
  await mkdir(LOCAL_DIR, { recursive: true });
  await writeFile(path.join(LOCAL_DIR, name), buffer);
  return `/media/${name}`;
}

export async function deleteFiles(urls) {
  const list = urls.filter(Boolean);
  if (!list.length) return;
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const { del } = await import('@vercel/blob');
    await del(list.filter((u) => u.startsWith('https://')));
    return;
  }
  for (const url of list) {
    if (url.startsWith('/media/')) await rm(path.join(LOCAL_DIR, path.basename(url)), { force: true });
  }
}
