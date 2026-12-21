export type Cookie = {
  id: string;
  name: string;
  line: 'clasica' | 'select';
  price: number;
  img: string;
  blurb: string;
  /** color used for accents behind the cookie */
  tint: string;
};

export const cookies: Cookie[] = [
  { id: 'chispas', name: 'Chispas', line: 'clasica', price: 30, img: '/cookies/chispas.webp', blurb: 'La de siempre: chispas de chocolate, orillas doradas, centro suave.', tint: '#E9C98F' },
  { id: 'red-velvet', name: 'Red Velvet', line: 'clasica', price: 30, img: '/cookies/red-velvet.webp', blurb: 'Terciopelo rojo con chispas de chocolate blanco.', tint: '#E7A3A8' },
  { id: 'nutella', name: 'Nutella', line: 'clasica', price: 35, img: '/cookies/nutella.webp', blurb: 'Rellena y bañada en hilos de Nutella.', tint: '#D9B48A' },
  { id: 'pistache', name: 'Pistache', line: 'clasica', price: 35, img: '/cookies/pistache.webp', blurb: 'Rellena de crema de pistache, con pistache tostado y chocolate blanco por encima.', tint: '#CFD9A6' },
  { id: 'smores', name: "S'mores", line: 'select', price: 35, img: '/cookies/smores.webp', blurb: 'Rellena de galleta, bombón y chocolate, con Hershey’s derretido encima.', tint: '#EFD3B0' },
  { id: 'ferrero', name: 'Ferrero', line: 'select', price: 55, img: '/cookies/ferrero.webp', blurb: 'Rellena de crema de avellanas, con base de cacao y un Ferrero Rocher completo.', tint: '#C9A27C' },
  { id: 'reeses', name: "Reese's", line: 'select', price: 55, img: '/cookies/reeses.webp', blurb: 'Rellena de crema de cacahuate, con chocolate y trozos de Reese’s.', tint: '#F0C27A' },
  { id: 'bday', name: 'B-day!', line: 'select', price: 65, img: '/cookies/bday.webp', blurb: 'Rellena de Oreo de vainilla, con glaseado y chispitas de colores.', tint: '#F7C6DA' },
];

export type BoxSize = {
  id: string;
  name: string;
  slots: number;
  cols: number;
  note: string;
};

export const boxes: BoxSize[] = [
  { id: 'box2', name: 'Box 2', slots: 2, cols: 2, note: '2 galletas a elegir' },
  { id: 'box4', name: 'Box 4', slots: 4, cols: 2, note: '4 galletas a elegir' },
  { id: 'box6', name: 'Box 6', slots: 6, cols: 3, note: '6 galletas a elegir' },
  { id: 'party', name: 'Party Box', slots: 12, cols: 4, note: '12 galletas · ideal para eventos' },
];

/**
 * Envío a domicilio: el precio depende de la distancia (en línea recta) desde la cocina.
 * `origin` es un punto aproximado de la colonia, a propósito no la casa exacta,
 * porque este archivo termina en el código público del sitio.
 * El envío es gratis cuando las galletas suman `freeFrom` o más.
 */
/** Horarios que el cliente puede elegir en "Hora aprox." (de 9:00 a.m. a 9:00 p.m., cada 30 min). */
export const hourSlots = { from: 9, to: 21, everyMin: 30 };

export const shipping = {
  origin: [29.1, -111.01] as [number, number],
  freeFrom: 300,
  zones: [
    { id: 'cerca', name: 'Cerca', maxKm: 6, price: 50 },
    { id: 'lejos', name: 'Más lejos', maxKm: 15, price: 80 },
  ],
};
export const shippingCost = (zoneId: string | undefined, subtotal: number) => {
  const zone = shipping.zones.find((z) => z.id === zoneId);
  if (!zone) return 0;
  return subtotal >= shipping.freeFrom ? 0 : zone.price;
};

export const business = {
  name: 'Golden Bites',
  city: 'Hermosillo, Sonora',
  instagram: 'goldenbiteshmo',
  whatsapp: '526624737694',
  phoneDisplay: '662 473 7694',
  email: 'goldenbites.hmo@gmail.com',
  /** Site Key pública de Cloudflare Turnstile (la Secret Key va en el panel de Cloudflare). */
  turnstileSiteKey: '0x4AAAAAAGW_0sdW2ye5FJ0g',
};

/** Firma de quien hizo el sitio: aparece en el pie de página, en <meta name="author"> y en /humans.txt. */
export const credits = {
  name: 'Raúl Luna',
  url: 'https://www.linkedin.com/in/raullunabringas',
};
