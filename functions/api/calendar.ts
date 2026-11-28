/**
 * GET /api/calendar?... — descarga el evento de un pedido como .ics.
 * En iPhone (Safari/Mail) y Outlook abre directo la opción "Agregar al calendario".
 * Los datos vienen en el enlace que va dentro del correo del pedido.
 */
import { eventFromQuery, toIcs } from '../_lib/calendar';

export const onRequestGet = async ({ request }: { request: Request }) => {
  const ev = eventFromQuery(new URL(request.url).searchParams);
  if (!ev) return new Response('Evento inválido', { status: 400 });
  return new Response(toIcs(ev), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="pedido-golden-bites.ics"',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
};
