// /humans.txt — quién hizo el sitio (convención de humanstxt.org)
import { credits } from '../data/menu';

export function GET() {
  const body = `/* TEAM */
Diseño y desarrollo: ${credits.name}
LinkedIn: ${credits.url}
Desde: Hermosillo, Sonora, México

/* SITE */
Hecho con: Astro, GSAP, Leaflet + OpenStreetMap
Hospedaje: Cloudflare Pages
Idioma: Español
`;
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
