/**
 * Zona de entrega por distancia desde la cocina (ver `shipping` en menu.ts).
 * Se usa igual en el navegador y en el servidor, así el costo no se puede alterar.
 */
import { shipping } from './menu';

export const HMO_CENTER: [number, number] = [29.0892, -110.9613];

/** Distancia en km entre dos puntos (haversine). */
export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Zona y distancia para un punto, o null si queda fuera de cobertura. */
export function zoneFor(lat: number, lng: number): { id: string; km: number } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const km = distanceKm(shipping.origin[0], shipping.origin[1], lat, lng);
  const zone = shipping.zones.find((z) => km <= z.maxKm);
  return zone ? { id: zone.id, km: Math.round(km * 10) / 10 } : null;
}

export const maxKm = () => Math.max(...shipping.zones.map((z) => z.maxKm));
