import { send, readJson, methodNotAllowed, handleError } from '../../lib/http.js';
import { checkPassword, loginCookie, passwordConfigured } from '../../lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  try {
    if (!passwordConfigured()) return send(res, 503, { error: 'Accès Surfrider non configuré' });
    const { password } = await readJson(req);
    if (!checkPassword(password)) {
      await new Promise((r) => setTimeout(r, 400));
      return send(res, 401, { error: 'Mot de passe incorrect' });
    }
    return send(res, 200, { ok: true }, { 'Set-Cookie': loginCookie(req) });
  } catch (err) {
    return handleError(res, err);
  }
}
