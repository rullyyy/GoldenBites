/**
 * Íconos del Golden Club (imágenes en public/club/, hechas para la marca).
 *   masita · migajita · galletita · golden   un ícono por nivel
 *   sello                                    galleta de los sellos de la tarjeta
 *   regalo                                   cajita de regalo Golden Bites
 */
const names = ['masita', 'migajita', 'galletita', 'golden', 'sello', 'regalo'] as const;
export type ClubIcon = (typeof names)[number];

/** súbelo cada vez que cambien las imágenes, así nadie se queda con las viejas guardadas */
const VERSION = 2;
export const clubIconUrl = (n: ClubIcon) => `/club/${n}.webp?v=${VERSION}`;

export const clubIcons = Object.fromEntries(
  names.map((n) => [n, `<img class="club-ico" src="${clubIconUrl(n)}" alt="" width="160" height="160" decoding="async" />`]),
) as Record<ClubIcon, string>;
