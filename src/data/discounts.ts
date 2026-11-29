/**
 * Códigos de descuento. Se usan igual en la página y en el servidor (functions/api/*),
 * así el descuento no se puede alterar desde el navegador.
 *
 * Para cambiar o agregar un código, edita esta lista:
 *   code   lo que escribe el cliente (no importan mayúsculas)
 *   pct    porcentaje sobre las galletas (el envío no se descuenta)
 *   from   primer día válido, hora de Hermosillo (AAAA-MM-DD)
 *   to     último día válido, incluido
 */
export type Discount = { code: string; pct: number; from: string; to: string };

export const discounts: Discount[] = [{ code: 'FIRSTBITE13', pct: 13, from: '2026-12-01', to: '2027-02-28' }];

export const normalizeCode = (s: string) => s.trim().toUpperCase().replace(/\s+/g, '');
export const findDiscount = (code: string) => discounts.find((d) => d.code === normalizeCode(code)) ?? null;

/** Fecha de hoy en Hermosillo (UTC-7 todo el año, sin horario de verano). */
export const todayHermosillo = (now = new Date(Date.now())) => new Date(now.getTime() - 7 * 3600 * 1000).toISOString().slice(0, 10);

export type DiscountCheck = { ok: true; d: Discount } | { ok: false; error: string };

/** ¿El código existe y está vigente hoy? (no revisa si el cliente ya lo usó) */
export function checkDiscount(code: string, now = new Date(Date.now())): DiscountCheck {
  const d = findDiscount(code);
  if (!d) return { ok: false, error: 'Ese código no existe. Revisa cómo lo escribiste.' };
  const today = todayHermosillo(now);
  if (today < d.from) return { ok: false, error: `Este código funciona a partir del ${prettyDay(d.from)}.` };
  if (today > d.to) return { ok: false, error: `Este código venció el ${prettyDay(d.to)}.` };
  return { ok: true, d };
}

/** Descuento en pesos, redondeado al peso. */
export const discountAmount = (d: Discount, cookiesSubtotal: number) => Math.round((cookiesSubtotal * d.pct) / 100);

/** Claves con las que se recuerda que un cliente ya usó un código (por teléfono y por correo). */
export function usageKeys(d: Discount, telefono: string, email: string) {
  const phone = telefono.replace(/\D/g, '').slice(-10);
  const mail = email.trim().toLowerCase();
  return [phone && `${d.code}:tel:${phone}`, mail && `${d.code}:mail:${mail}`].filter(Boolean) as string[];
}

function prettyDay(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}
