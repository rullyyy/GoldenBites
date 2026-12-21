/**
 * Google Wallet: botón "Guardar en Google Wallet" y actualización de sellos.
 *
 * Variables (ver README → Golden Club):
 *   GOOGLE_WALLET_ISSUER_ID  (wrangler.toml) número de emisor de la consola de Google Pay & Wallet
 *   GOOGLE_WALLET_SA         (secreto en Cloudflare) el JSON completo de la cuenta de servicio
 * Sin las dos, el botón no aparece y todo lo demás sigue igual.
 */
import type { CardView } from './club';

export interface WalletEnv {
  GOOGLE_WALLET_ISSUER_ID?: string;
  GOOGLE_WALLET_SA?: string;
}
type SA = { client_email: string; private_key: string };

export const walletReady = (env: WalletEnv) => !!(env.GOOGLE_WALLET_ISSUER_ID && env.GOOGLE_WALLET_SA);

const enc = new TextEncoder();
const b64url = (b: ArrayBuffer | Uint8Array | string) => {
  const bytes = typeof b === 'string' ? enc.encode(b) : b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = '';
  for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

async function signJwt(sa: SA, payload: Record<string, unknown>) {
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(`${head}.${body}`));
  return `${head}.${body}.${b64url(sig)}`;
}

const sa = (env: WalletEnv) => JSON.parse(env.GOOGLE_WALLET_SA!) as SA;
const classId = (env: WalletEnv) => `${env.GOOGLE_WALLET_ISSUER_ID}.golden_club`;
const objectId = (env: WalletEnv, v: CardView) => `${env.GOOGLE_WALLET_ISSUER_ID}.gc_${v.token}`;

function loyaltyClass(env: WalletEnv, origin: string) {
  return {
    id: classId(env),
    issuerName: 'Golden Bites',
    programName: 'Golden Club',
    programLogo: { sourceUri: { uri: `${origin}/email/gb-wallet-logo.png` } },
    hexBackgroundColor: '#3b2418',
    reviewStatus: 'UNDER_REVIEW',
    countryCode: 'MX',
  };
}

function loyaltyObject(env: WalletEnv, v: CardView, origin: string) {
  return {
    id: objectId(env, v),
    classId: classId(env),
    state: 'ACTIVE',
    accountName: v.nombre,
    accountId: v.token.slice(0, 8).toUpperCase(),
    loyaltyPoints: { label: 'Sellos', balance: { string: `${v.sellos} de ${v.meta}` } },
    secondaryLoyaltyPoints: { label: 'Nivel', balance: { string: v.nivelNombre } },
    barcode: { type: 'QR_CODE', value: `${origin}/tarjeta/?t=${v.token}`, alternateText: 'Golden Club' },
    textModulesData: [
      { id: 'siguiente', header: 'Siguiente premio', body: `Al completar tus ${v.meta} sellos, ganarás tu cajita de regalo Golden Bites (${v.siguientePremio}). Te ${v.faltan === 1 ? 'falta 1 sello' : `faltan ${v.faltan} sellos`}.` },
      ...(v.premios.length ? [{ id: 'premios', header: 'Premios por usar', body: v.premios.map((p) => `${p.caja}: ${p.codigo}`).join('\n') }] : []),
    ],
    linksModuleData: { uris: [{ id: 'tarjeta', uri: `${origin}/tarjeta/?t=${v.token}`, description: 'Ver mi tarjeta' }, { id: 'pedir', uri: `${origin}/pedido`, description: 'Hacer un pedido' }] },
  };
}

/** Enlace "Guardar en Google Wallet" para esta tarjeta. */
export async function saveUrl(env: WalletEnv, v: CardView, origin: string) {
  const s = sa(env);
  const jwt = await signJwt(s, {
    iss: s.client_email,
    aud: 'google',
    typ: 'savetowallet',
    iat: Math.floor(Date.now() / 1000),
    origins: [origin],
    payload: { loyaltyClasses: [loyaltyClass(env, origin)], loyaltyObjects: [loyaltyObject(env, v, origin)] },
  });
  return `https://pay.google.com/gp/v/save/${jwt}`;
}

async function accessToken(env: WalletEnv) {
  const s = sa(env);
  const now = Math.floor(Date.now() / 1000);
  const assertion = await signJwt(s, { iss: s.client_email, scope: 'https://www.googleapis.com/auth/wallet_object.issuer', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 });
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${assertion}`,
  });
  if (!res.ok) throw new Error(`google token ${res.status}`);
  return ((await res.json()) as { access_token: string }).access_token;
}

/** Actualiza los sellos en la tarjeta que el cliente ya guardó (si no la guardó, no pasa nada). */
export async function pushUpdate(env: WalletEnv, v: CardView, origin: string) {
  if (!walletReady(env)) return;
  const token = await accessToken(env);
  const obj = loyaltyObject(env, v, origin);
  const res = await fetch(`https://walletobjects.googleapis.com/walletobjects/v1/loyaltyObject/${encodeURIComponent(obj.id)}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(obj),
  });
  if (!res.ok && res.status !== 404) console.error('wallet update failed', res.status, await res.text().catch(() => ''));
}
