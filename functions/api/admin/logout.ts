/** POST /api/admin/logout → cierra la sesión en este navegador. */
import { clearCookie } from '../../_lib/admin-auth';
import { json } from '../../_lib/http';

export const onRequestPost = async () => json({ ok: true }, 200, { 'Set-Cookie': clearCookie() });
