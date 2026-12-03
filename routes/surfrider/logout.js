import { send, methodNotAllowed } from '../../lib/http.js';
import { logoutCookie } from '../../lib/auth.js';

export default function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  return send(res, 204, null, { 'Set-Cookie': logoutCookie(req) });
}
