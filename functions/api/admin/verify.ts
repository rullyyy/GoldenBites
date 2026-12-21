/** POST /api/admin/verify  { email, code } → abre la sesión (cookie de 30 días). */
import { allowedEmails, checkCode, sessionCookie, type AdminEnv } from '../../_lib/admin-auth';
import { json, sameOrigin } from '../../_lib/http';

export const onRequestPost = async ({ request, env }: { request: Request; env: AdminEnv }) => {
  if (!sameOrigin(request)) return json({ ok: false, error: 'Origen inválido.' }, 403);
  if (!env.GB_DESCUENTOS) return json({ ok: false, error: 'Falta configurar el acceso al panel.' }, 503);
  const body = (await request.json().catch(() => ({}))) as { email?: unknown; code?: unknown };
  const email = String(body.email ?? '').trim().toLowerCase();
  const code = String(body.code ?? '').replace(/\D/g, '');
  if (!allowedEmails(env).includes(email) || code.length !== 6) return json({ ok: false, error: 'Ese código no es correcto.' }, 401);
  const r = await checkCode(env, email, code);
  if (r !== true) return json({ ok: false, error: r }, 401);
  return json({ ok: true, email }, 200, { 'Set-Cookie': await sessionCookie(env, email) });
};
