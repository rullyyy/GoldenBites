/**
 * POST /api/admin/login   { email }        → manda un código de 6 dígitos a ese correo (si está autorizado)
 * La respuesta es la misma aunque el correo no esté autorizado, para no revelar cuáles sí.
 */
import { allowedEmails, newCode, type AdminEnv } from '../../_lib/admin-auth';
import { mailProvider, sendMails } from '../../_lib/mailer';
import { adminCodeEmail } from '../../_lib/emails';
import { business } from '../../../src/data/menu';
import { json, sameOrigin } from '../../_lib/http';

export const onRequestPost = async ({ request, env }: { request: Request; env: AdminEnv & { DRY_RUN?: string } }) => {
  if (!sameOrigin(request)) return json({ ok: false, error: 'Origen inválido.' }, 403);
  if (!env.GB_DESCUENTOS || !allowedEmails(env).length) return json({ ok: false, error: 'Falta configurar el acceso al panel.' }, 503);
  const body = (await request.json().catch(() => ({}))) as { email?: unknown };
  const email = String(body.email ?? '').trim().toLowerCase().slice(0, 120);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ ok: false, error: 'Revisa tu correo.' }, 422);

  const sentMsg = { ok: true, message: 'Si ese correo tiene acceso, te llegó un código. Revisa también spam.' };
  if (!allowedEmails(env).includes(email)) return json(sentMsg);

  const r = await newCode(env, email);
  if ('error' in r) return json({ ok: false, error: r.error }, 429);
  if (env.DRY_RUN === '1') return json({ ...sentMsg, devCode: r.code });

  const from = env.MAIL_FROM || env.GMAIL_USER;
  if (!mailProvider(env) || !from) return json({ ok: false, error: 'Falta configurar el correo.' }, 500);
  const mail = adminCodeEmail(r.code, new URL(request.url).origin);
  const [ok] = await sendMails(env, { name: business.name, email: from }, [{ to: { email }, ...mail }]);
  if (!ok) return json({ ok: false, error: 'No pudimos mandar el código. Intenta otra vez.' }, 502);
  return json(sentMsg);
};
