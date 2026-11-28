/**
 * Una sola dirección para el sitio: goldenbites.pages.dev y www.goldenbiteshmo.com
 * redirigen (301) a https://goldenbiteshmo.com, conservando la ruta y los parámetros.
 *
 * Las llamadas a /api/ no se redirigen: un POST redirigido se convertiría en GET y el
 * pedido se perdería si alguien todavía tiene abierta la dirección vieja.
 * Las vistas previas de Cloudflare (xxxx.goldenbites.pages.dev) tampoco se tocan.
 */
const CANONICAL_HOST = 'goldenbiteshmo.com';
const REDIRECT_HOSTS = new Set(['goldenbites.pages.dev', 'www.goldenbiteshmo.com']);

export const onRequest = async ({ request, next }: { request: Request; next: () => Promise<Response> }) => {
  const url = new URL(request.url);
  if (REDIRECT_HOSTS.has(url.hostname) && !url.pathname.startsWith('/api/')) {
    url.protocol = 'https:';
    url.hostname = CANONICAL_HOST;
    url.port = '';
    return Response.redirect(url.toString(), 301);
  }
  return next();
};
