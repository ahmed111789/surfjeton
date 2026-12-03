import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { query } from './db.js';

// Comptes : pseudo + mot de passe (haché avec scrypt), cookie de connexion signé.

const scrypt = promisify(scryptCb);
const COOKIE = 'sj_user';
const MAX_AGE = 30 * 24 * 3600;
const secret = () => process.env.SESSION_SECRET || process.env.SURFRIDER_PASSWORD || '';

export const PSEUDO_RE = /^[a-zA-Z0-9_.-]{3,20}$/;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 32);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  const [, salt, key] = String(stored).split('$');
  if (!salt || !key) return false;
  const candidate = await scrypt(password, Buffer.from(salt, 'base64'), 32);
  const expected = Buffer.from(key, 'base64');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

const sign = (v) => createHmac('sha256', secret()).update(`user:${v}`).digest('base64url');
const isHttps = (req) => (req.headers['x-forwarded-proto'] || '').includes('https');

export function userCookie(req, userId) {
  const expires = Math.floor(Date.now() / 1000) + MAX_AGE;
  const value = `${userId}.${expires}.${sign(`${userId}.${expires}`)}`;
  return `${COOKIE}=${value}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; SameSite=Lax${isHttps(req) ? '; Secure' : ''}`;
}

export function clearUserCookie(req) {
  return `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${isHttps(req) ? '; Secure' : ''}`;
}

function userIdFromCookie(req) {
  const raw = (req.headers.cookie || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`));
  if (!raw) return null;
  const [id, expires, signature] = raw.slice(COOKIE.length + 1).split('.');
  if (!id || !expires || !signature || Number(expires) < Date.now() / 1000) return null;
  const expected = sign(`${id}.${expires}`);
  if (expected.length !== signature.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) return null;
  return id;
}

export async function currentUser(req) {
  const id = userIdFromCookie(req);
  if (!id) return null;
  const [user] = await query('SELECT id, pseudo, bio, influencer, created_at FROM users WHERE id = $1', [id]);
  return user || null;
}

export async function requireUser(req) {
  const user = await currentUser(req);
  if (!user) throw Object.assign(new Error('Connecte-toi pour faire ça.'), { status: 401 });
  return user;
}

// Paire ordonnée pour la table des amitiés.
export const pair = (a, b) => (a < b ? [a, b] : [b, a]);
