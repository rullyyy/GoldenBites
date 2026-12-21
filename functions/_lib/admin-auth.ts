/**
 * Login del panel /admin: correo + código de 6 dígitos que llega por correo.
 * Sin contraseñas. Al poner el código bien se guarda una cookie firmada que dura 30 días.
 *
 * Variables:
 *   ADMIN_EMAILS   (secreta, en Cloudflare) correos que pueden entrar, separados por coma
 *   GB_DESCUENTOS  (KV) guarda los códigos pendientes (10 min) y la llave con la que se firma la cookie
 *   ADMIN_DEV      "1" solo en .dev.vars: deja entrar sin login cuando corre en localhost
 */
import type { MailEnv } from './mailer';

export interface AdminKV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}
export interface AdminEnv extends MailEnv {
  ADMIN_EMAILS?: string;
  ADMIN_DEV?: string;
  GB_DESCUENTOS?: AdminKV;
}

export const COOKIE = 'gb_admin';
export const SESSION_DAYS = 30;
const CODE_TTL = 600; // 10 minutos
const MAX_TRIES = 5; // intentos por código
const MAX_CODES = 4; // códigos por correo cada 10 minutos

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));

export const allowedEmails = (env: AdminEnv) =>
  (env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

const isLocal = (url: URL) => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

/** Llave para firmar la cookie: se crea sola la primera vez y vive en KV. */
async function signingKey(kv: AdminKV) {
  let raw = await kv.get('admin:secret');
  if (!raw) {
    raw = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
    await kv.put('admin:secret', raw);
  }
  return crypto.subtle.importKey('raw', enc.encode(raw), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

const b64url = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function sign(kv: AdminKV, payload: string) {
  return b64url(await crypto.subtle.sign('HMAC', await signingKey(kv), enc.encode(payload)));
}

/** Cookie de sesión lista para Set-Cookie. */
export async function sessionCookie(env: AdminEnv, email: string, now = Date.now()) {
  const exp = Math.floor(now / 1000) + SESSION_DAYS * 86400;
  const payload = `${encodeURIComponent(email)}.${exp}`;
  const value = `${payload}.${await sign(env.GB_DESCUENTOS!, payload)}`;
  return `${COOKIE}=${value}; Path=/; Max-Age=${SESSION_DAYS * 86400}; HttpOnly; Secure; SameSite=Strict`;
}
export const clearCookie = () => `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;

/** Correo de quien tiene la sesión abierta, o null. */
export async function adminEmail(request: Request, env: AdminEnv, now = Date.now()): Promise<string | null> {
  if (env.ADMIN_DEV === '1' && isLocal(new URL(request.url))) return 'local@dev';
  if (!env.GB_DESCUENTOS) return null;
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(request.headers.get('Cookie') ?? '');
  if (!m) return null;
  // correo.vence.firma — el correo lleva puntos, así que se corta desde la derecha
  const parts = m[1].split('.');
  if (parts.length < 3) return null;
  const sig = parts.pop()!;
  const exp = parts.pop()!;
  const mail = parts.join('.');
  if (!/^\d+$/.test(exp) || Number(exp) * 1000 < now) return null;
  const good = await sign(env.GB_DESCUENTOS, `${mail}.${exp}`);
  if (good.length !== sig.length) return null;
  let diff = 0;
  for (let i = 0; i < good.length; i++) diff |= good.charCodeAt(i) ^ sig.charCodeAt(i);
  if (diff) return null;
  const email = decodeURIComponent(mail);
  // si quitan un correo de ADMIN_EMAILS, su sesión deja de valer
  return allowedEmails(env).includes(email) ? email : null;
}

/** Crea un código para ese correo. Regresa el código, o un error si se pidieron demasiados. */
export async function newCode(env: AdminEnv, email: string): Promise<{ code: string } | { error: string }> {
  const kv = env.GB_DESCUENTOS!;
  const rateKey = `admin:rate:${email}`;
  const sent = Number((await kv.get(rateKey)) ?? 0);
  if (sent >= MAX_CODES) return { error: 'Ya pediste varios códigos. Espera unos minutos e intenta de nuevo.' };
  await kv.put(rateKey, String(sent + 1), { expirationTtl: CODE_TTL });
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
  await kv.put(`admin:code:${email}`, JSON.stringify({ h: await sha256(`${email}:${code}`), tries: 0 }), { expirationTtl: CODE_TTL });
  return { code };
}

/** Revisa el código. Si es correcto lo borra (solo sirve una vez). */
export async function checkCode(env: AdminEnv, email: string, code: string): Promise<true | string> {
  const kv = env.GB_DESCUENTOS!;
  const key = `admin:code:${email}`;
  const raw = await kv.get(key);
  if (!raw) return 'El código venció o no existe. Pide uno nuevo.';
  const rec = JSON.parse(raw) as { h: string; tries: number };
  if (rec.tries >= MAX_TRIES) {
    await kv.delete(key);
    return 'Demasiados intentos. Pide un código nuevo.';
  }
  if ((await sha256(`${email}:${code}`)) !== rec.h) {
    await kv.put(key, JSON.stringify({ ...rec, tries: rec.tries + 1 }), { expirationTtl: CODE_TTL });
    return 'Ese código no es correcto.';
  }
  await kv.delete(key);
  return true;
}
