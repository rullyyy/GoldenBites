/** GET /api/admin/me → quién tiene la sesión abierta (el middleware ya la revisó). */
import { json } from '../../_lib/http';

export const onRequestGet = async ({ data }: { data: Record<string, unknown> }) => json({ ok: true, email: data.admin });
