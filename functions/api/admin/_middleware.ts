/** Todo lo que está en /api/admin/ pide sesión, menos el login (ver functions/_lib/admin-auth.ts). */
import { adminEmail, type AdminEnv } from '../../_lib/admin-auth';

type Ctx = { request: Request; env: AdminEnv; next: () => Promise<Response>; data: Record<string, unknown> };

const OPEN = new Set(['/api/admin/login', '/api/admin/verify', '/api/admin/logout']);

const noStore = (res: Response) => {
  const out = new Response(res.body, res);
  out.headers.set('Cache-Control', 'no-store');
  out.headers.set('X-Robots-Tag', 'noindex');
  return out;
};

export const onRequest = async ({ request, env, next, data }: Ctx) => {
  const path = new URL(request.url).pathname.replace(/\/$/, '');
  if (OPEN.has(path)) return noStore(await next());
  const email = await adminEmail(request, env);
  if (!email) {
    return new Response(JSON.stringify({ ok: false, error: 'Necesitas entrar como administradora.', login: true }), {
      status: 401,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  data.admin = email;
  return noStore(await next());
};
