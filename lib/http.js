const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);

export function send(res, status, data, headers = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(status === 204 ? undefined : JSON.stringify(data));
}

export function methodNotAllowed(res, allowed) {
  send(res, 405, { error: 'Méthode non autorisée' }, { Allow: allowed.join(', ') });
}

// Lit le corps de la requête (Vercel le fournit parfois déjà parsé).
export async function readBody(req, limit = 16_000) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') return req.body;
    if (Buffer.isBuffer(req.body)) return req.body.toString('utf8');
    return JSON.stringify(req.body);
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('Corps trop volumineux'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

// Corps binaire (vidéo, image), sans conversion en texte.
export async function readRaw(req, limit) {
  if (req.body !== undefined && req.body !== null) {
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body), 'binary');
    if (buf.length > limit) throw Object.assign(new Error('Fichier trop volumineux'), { status: 413 });
    return buf;
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('Fichier trop volumineux'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function readJson(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  const raw = await readBody(req);
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    throw Object.assign(new Error('JSON invalide'), { status: 400 });
  }
}

export function deviceIdFrom(req) {
  const v = req.headers['x-device-id'];
  return isUuid(v) ? v.toLowerCase() : null;
}

export function searchParams(req) {
  return new URL(req.url, 'http://localhost').searchParams;
}

export function handleError(res, err) {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  send(res, status, { error: status >= 500 ? 'Erreur serveur' : err.message });
}
