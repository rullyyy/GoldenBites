/** Límite sencillo de intentos con KV (se borra solo al pasar `ttl` segundos sin intentos nuevos). */
export interface LimitKV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
}

/** true = ya son demasiados intentos. Si KV falla, también frena. */
export async function tooMany(kv: LimitKV | undefined, key: string, max: number, ttl = 600) {
  if (!kv) return true;
  try {
    const n = Number(await kv.get(key)) || 0;
    if (n >= max) return true;
    await kv.put(key, String(n + 1), { expirationTtl: ttl });
    return false;
  } catch (e) {
    console.error('limit failed', e);
    return true;
  }
}

/** De quién viene la solicitud (en IPv6, su red /64: cada aparato cambia de dirección seguido). */
export function clientKey(request: Request) {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
  return ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip;
}
