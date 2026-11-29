/**
 * Quién ya usó un código de descuento, guardado en Cloudflare KV (binding GB_DESCUENTOS).
 * Cada uso se guarda dos veces: por teléfono y por correo, con el folio del pedido.
 * Para reactivarle el código a un cliente, borra sus dos claves en Cloudflare
 * (Storage & Databases → KV → GB_DESCUENTOS), p. ej. FIRSTBITE13:tel:6621234567.
 */
import { checkDiscount, discountAmount, usageKeys, type Discount } from '../../src/data/discounts';

export interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}
export interface DiscountEnv {
  GB_DESCUENTOS?: KV;
}

export type Applied = { codigo: string; pct: number; monto: number };
export type DiscountResult = { ok: true; d: Discount } | { ok: false; error: string };

/** Valida el código para este cliente: que exista, esté vigente y no lo haya usado antes. */
export async function validateFor(env: DiscountEnv, code: string, telefono: string, email: string): Promise<DiscountResult> {
  const c = checkDiscount(code);
  if (!c.ok) return c;
  if (!env.GB_DESCUENTOS) {
    console.error('GB_DESCUENTOS KV binding missing');
    return { ok: false, error: 'Los códigos no están disponibles en este momento. Escríbenos por WhatsApp.' };
  }
  const keys = usageKeys(c.d, telefono, email);
  if (!keys.length) return { ok: false, error: 'Escribe tu teléfono y correo para aplicar el código.' };
  const used = await Promise.all(keys.map((k) => env.GB_DESCUENTOS!.get(k)));
  if (used.some(Boolean)) return { ok: false, error: 'Este código ya se usó con este teléfono o correo.' };
  return c;
}

export const applied = (d: Discount, cookiesSubtotal: number): Applied => ({
  codigo: d.code,
  pct: d.pct,
  monto: discountAmount(d, cookiesSubtotal),
});

/** Marca el código como usado por este cliente (después de que el pedido te llegó). */
export async function markUsed(env: DiscountEnv, d: Discount, telefono: string, email: string, folio: string) {
  if (!env.GB_DESCUENTOS) return;
  const value = JSON.stringify({ folio, fecha: new Date().toISOString() });
  await Promise.all(usageKeys(d, telefono, email).map((k) => env.GB_DESCUENTOS!.put(k, value)));
}
