import { createHmac, timingSafeEqual } from 'node:crypto';

// Accès réservé à Surfrider : un mot de passe (variable d'environnement)
// et un cookie signé, strictement nécessaire à l'authentification.

const COOKIE = 'sj_admin';
const MAX_AGE = 8 * 60 * 60; // 8 heures

const secret = () => process.env.SESSION_SECRET || process.env.SURFRIDER_PASSWORD || '';

function sign(value) {
  return createHmac('sha256', secret()).update(value).digest('base64url');
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export function passwordConfigured() {
  return Boolean(process.env.SURFRIDER_PASSWORD);
}

export function checkPassword(candidate) {
  return passwordConfigured() && safeEqual(candidate || '', process.env.SURFRIDER_PASSWORD);
}

export function loginCookie(req) {
  const expires = Math.floor(Date.now() / 1000) + MAX_AGE;
  const value = `${expires}.${sign(String(expires))}`;
  return `${COOKIE}=${value}; Path=/api/surfrider; Max-Age=${MAX_AGE}; HttpOnly; SameSite=Strict${isHttps(req) ? '; Secure' : ''}`;
}

export function logoutCookie(req) {
  return `${COOKIE}=; Path=/api/surfrider; Max-Age=0; HttpOnly; SameSite=Strict${isHttps(req) ? '; Secure' : ''}`;
}

export function isAdmin(req) {
  if (!passwordConfigured()) return false;
  const raw = (req.headers.cookie || '')
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE}=`));
  if (!raw) return false;
  const [expires, signature] = raw.slice(COOKIE.length + 1).split('.');
  if (!expires || !signature) return false;
  if (Number(expires) < Date.now() / 1000) return false;
  return safeEqual(signature, sign(expires));
}

// Code surfeur pseudonyme pour l'export : stable, mais ne révèle pas l'identifiant de l'appareil.
export function surferCode(deviceId) {
  return createHmac('sha256', secret()).update(`surfer:${deviceId}`).digest('hex').slice(0, 10);
}

function isHttps(req) {
  return (req.headers['x-forwarded-proto'] || '').includes('https');
}
