/** Todo lo que está en /api/admin/ pide pase de administradora (ver functions/_lib/admin-auth.ts). */
import { adminEmail, type AdminEnv } from '../../_lib/admin-auth';

type Ctx = { request: Request; env: AdminEnv; next: () => Promise<Response>; data: Record<string, unknown> };

export const onRequest = async ({ request, env, next, data }: Ctx) => {
  const email = await adminEmail(request, env);
  if (!email) {
    return new Response(JSON.stringify({ ok: false, error: 'Necesitas entrar como administradora.' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  data.admin = email;
  const res = await next();
  const out = new Response(res.body, res);
  out.headers.set('Cache-Control', 'no-store');
  out.headers.set('X-Robots-Tag', 'noindex');
  return out;
};
