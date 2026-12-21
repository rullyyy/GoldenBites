/**
 * Quién puede usar /api/admin/*.
 *
 * La puerta es Cloudflare Access (Zero Trust): antes de llegar aquí, Cloudflare pide el correo
 * y manda un código. Esta función revisa además el pase firmado que Access agrega a cada
 * petición, para que nadie pueda saltarse la puerta llamando a la API directo.
 *
 * Variables (wrangler.toml):
 *   ACCESS_TEAM_DOMAIN  p. ej. "goldenbites.cloudflareaccess.com"
 *   ACCESS_AUD          el "Application Audience (AUD) Tag" de la aplicación en Access
 *   ADMIN_EMAILS        (opcional) correos permitidos separados por coma; segunda revisión además de Access
 *   ADMIN_DEV           "1" solo en .dev.vars: deja entrar sin Access cuando corre en localhost
 */
export interface AdminEnv {
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  ADMIN_EMAILS?: string;
  ADMIN_DEV?: string;
}

type Jwk = JsonWebKey & { kid: string };
let certs: { keys: Jwk[]; at: number; team: string } | null = null;

async function keysFor(team: string, fetcher: typeof fetch) {
  if (certs && certs.team === team && Date.now() - certs.at < 3600_000) return certs.keys;
  const res = await fetcher(`https://${team}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`certs ${res.status}`);
  const body = (await res.json()) as { keys: Jwk[] };
  certs = { keys: body.keys, at: Date.now(), team };
  return body.keys;
}

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
const json = (s: string) => JSON.parse(new TextDecoder().decode(b64url(s)));

function tokenOf(request: Request) {
  const h = request.headers.get('Cf-Access-Jwt-Assertion');
  if (h) return h;
  const m = /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(request.headers.get('Cookie') ?? '');
  return m?.[1] ?? '';
}

const isLocal = (url: URL) => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

/** Correo de la administradora si la petición viene con un pase válido; null si no. */
export async function adminEmail(request: Request, env: AdminEnv, fetcher: typeof fetch = fetch, now = Date.now()): Promise<string | null> {
  if (env.ADMIN_DEV === '1' && isLocal(new URL(request.url))) return 'local@dev';

  const team = env.ACCESS_TEAM_DOMAIN;
  const aud = env.ACCESS_AUD;
  if (!team || !aud) return null;

  const token = tokenOf(request);
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const head = json(parts[0]);
    const body = json(parts[1]);
    if (head.alg !== 'RS256') return null;
    const jwk = (await keysFor(team, fetcher)).find((k) => k.kid === head.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    if (!ok) return null;

    const auds: string[] = Array.isArray(body.aud) ? body.aud : [body.aud];
    if (!auds.includes(aud)) return null;
    if (body.iss !== `https://${team}`) return null;
    if (typeof body.exp !== 'number' || body.exp * 1000 < now) return null;
    const email = String(body.email ?? '').toLowerCase();
    if (!email) return null;

    const allow = (env.ADMIN_EMAILS ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (allow.length && !allow.includes(email)) return null;
    return email;
  } catch (e) {
    console.error('access check failed', e);
    return null;
  }
}
