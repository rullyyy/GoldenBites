/**
 * Golden Club: tarjeta de lealtad. Se usa igual en la página, el panel y el servidor.
 *
 * Cómo funciona
 *   - La tarjeta es del celular del cliente (sus últimos 10 dígitos).
 *   - Cada pedido suma 1 sello al hacerse; si se cancela, se quita.
 *   - Al juntar los sellos del nivel, gana el premio de ese nivel (un código personal de un solo uso)
 *     y pasa al siguiente nivel, que empieza en 0. En el último nivel se repite el premio.
 *
 * Para cambiar la escalera, edita `niveles`.
 */
export type Nivel = { n: number; nombre: string; meta: number; premio: string; premioNombre: string; icono: 'masita' | 'migajita' | 'galletita' | 'golden' };

export const club = {
  nombre: 'Golden Club',
  /** sellos de regalo para quienes ya habían pedido antes de lanzar el club (se dan una sola vez) */
  cortesiaIniciales: 1,
  niveles: [
    { n: 1, nombre: 'Masita', meta: 4, premio: 'box3', premioNombre: 'Box 3', icono: 'masita' },
    { n: 2, nombre: 'Migajita', meta: 7, premio: 'box4', premioNombre: 'Box 4', icono: 'migajita' },
    { n: 3, nombre: 'Galletita', meta: 9, premio: 'box6', premioNombre: 'Box 6', icono: 'galletita' },
    { n: 4, nombre: 'Golden', meta: 12, premio: 'party', premioNombre: 'Party Box', icono: 'golden' },
  ] as Nivel[],
};

export const nivelDe = (n: number) => club.niveles[Math.min(Math.max(n, 1), club.niveles.length) - 1];
/** "Nivel Masita" */
export const nivelLabel = (n: number) => `Nivel ${nivelDe(n).nombre}`;

/** Celular → últimos 10 dígitos. El número del negocio nunca tiene tarjeta. */
export const tel10Of = (telefono: string) => telefono.replace(/\D/g, '').slice(-10);
export const BUSINESS_TEL10 = '6624737694';
export const hasCard = (tel10: string) => tel10.length === 10 && tel10 !== BUSINESS_TEL10;

export type ClubState = { nivel: number; sellos: number };

/** Suma `k` sellos. Regresa el estado nuevo y los niveles cuyo premio se ganó. */
export function addStamps(s: ClubState, k: number): ClubState & { premios: Nivel[] } {
  let { nivel, sellos } = s;
  const premios: Nivel[] = [];
  sellos += k;
  for (;;) {
    const lv = nivelDe(nivel);
    if (sellos < lv.meta) break;
    sellos -= lv.meta;
    premios.push(lv);
    nivel = Math.min(nivel + 1, club.niveles.length);
  }
  return { nivel, sellos, premios };
}

/** Quita un sello (si se cancela un pedido). Nunca baja de 0 ni regresa de nivel. */
export const removeStamp = (s: ClubState): ClubState => ({ nivel: s.nivel, sellos: Math.max(0, s.sellos - 1) });

/** Los códigos de premio se ven así: REGALO-7KQ2MX */
export const isPremioCode = (code: string) => /^REGALO-[A-Z0-9]{6}$/.test(code.trim().toUpperCase());
