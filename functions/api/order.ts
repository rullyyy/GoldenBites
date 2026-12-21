/**
 * POST /api/order — recibe un pedido del sitio, lo valida y manda dos correos:
 * uno para Golden Bites y una confirmación al cliente.
 *
 * Variables (públicas en wrangler.toml, secretas en Cloudflare → Settings → Variables and Secrets):
 *   MAIL_FROM           remitente y buzón de pedidos (wrangler.toml)
 *   BREVO_API_KEY       (secreta) envía por Brevo
 *   GMAIL_USER + GMAIL_APP_PASSWORD  (alternativa) envía por Gmail; se usa si no hay BREVO_API_KEY
 *   TURNSTILE_SECRET    (secreta) clave de Turnstile
 *   ORDER_TO            (opcional) a dónde llegan los pedidos; por defecto MAIL_FROM
 *   DRY_RUN             (opcional) "1" = no envía, regresa el HTML para revisarlo
 *   GB_DESCUENTOS       (binding de KV) quién ya usó cada código de descuento
 *   GB_DB               (binding de D1) guarda el pedido para el panel /admin
 */
import { boxes, business, cookies } from '../../src/data/menu';
import { zoneFor } from '../../src/data/delivery';
import { isVacationDay, resumeLabel } from '../../src/data/vacation';
import { customerEmail, ownerEmail, type Order } from '../_lib/emails';
import { mailProvider, sendMails, type MailEnv } from '../_lib/mailer';
import { applied, markUsed, validateFor, type DiscountEnv } from '../_lib/discount-store';
import { saveOrder, type OrdersEnv } from '../_lib/orders-db';
import { cardUrl, cardView, checkPremio, ensureCard, previewAfterStamp, stampOrder, usePremio } from '../_lib/club';
import { pushUpdate, type WalletEnv } from '../_lib/gwallet';
import { isPremioCode, nivelDe } from '../../src/data/loyalty';


interface Env extends MailEnv, DiscountEnv, OrdersEnv, WalletEnv {
  TURNSTILE_SECRET?: string;
  ORDER_TO?: string;
  DRY_RUN?: string;
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

const cookieIds = new Set(cookies.map((c) => c.id));
const priceById = new Map(cookies.map((c) => [c.id, c.price]));
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function folio() {
  const d = new Date(Date.now() - 7 * 3600 * 1000); // hora de Hermosillo (UTC-7)
  const ymd = d.toISOString().slice(2, 10).replace(/-/g, '');
  const rnd = crypto.getRandomValues(new Uint32Array(1))[0].toString(36).toUpperCase().slice(0, 4).padStart(4, '0');
  return `GB-${ymd}-${rnd}`;
}

/** Clave secreta de prueba de Cloudflare: siempre aprueba. Solo se usa en local (.dev.vars). */
const TURNSTILE_TEST_SECRET = '1x0000000000000000000000000000000AA';

async function verifyTurnstile(token: string, secret: string, ip: string | null) {
  if (secret === TURNSTILE_TEST_SECRET) return token.length > 0;
  const body = new FormData();
  body.append('secret', secret);
  body.append('response', token);
  if (ip) body.append('remoteip', ip);
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
  const out = (await res.json()) as { success: boolean; 'error-codes'?: string[]; hostname?: string };
  // queda en los registros de Cloudflare (Workers & Pages → goldenbites → Functions → logs)
  if (!out.success) console.error('turnstile failed', { codes: out['error-codes'], hostname: out.hostname, tokenLength: token.length });
  return out.success === true;
}

/** Valida el pedido y recalcula precios en el servidor (nunca confía en los del navegador). */
function parseOrder(raw: any): Order | string {
  const c = raw?.customer ?? {};
  const customer = {
    nombre: str(c.nombre, 80),
    telefono: str(c.telefono, 25),
    email: str(c.email, 120).toLowerCase(),
    entrega: str(c.entrega, 20) === 'A domicilio' ? 'A domicilio' : 'Pick-up',
    zona: '',
    direccion: str(c.direccion, 200),
    fecha: str(c.fecha, 10),
    hora: str(c.hora, 5),
    pago: str(c.pago, 20) === 'Efectivo' ? 'Efectivo' : 'Transferencia',
    notas: str(c.notas, 600),
  } as Order['customer'];

  if (customer.nombre.length < 2) return 'Falta tu nombre.';
  if (customer.telefono.replace(/\D/g, '').length < 10) return 'Revisa tu teléfono.';
  if (!EMAIL_RE.test(customer.email)) return 'Revisa tu correo.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(customer.fecha)) return 'Elige una fecha.';
  if (isVacationDay(customer.fecha)) return `Estamos de vacaciones: elige una fecha a partir del ${resumeLabel()}.`;
  if (customer.entrega === 'A domicilio') {
    // la zona se calcula aquí con las coordenadas del pin; lo que diga el navegador no cuenta
    const lat = Number(c.lat);
    const lng = Number(c.lng);
    if (!c.lat || !c.lng || !Number.isFinite(lat) || !Number.isFinite(lng)) return 'Elige tu calle de la lista o usa tu ubicación.';
    const hit = zoneFor(lat, lng);
    if (!hit) return 'Esa ubicación está fuera de nuestra zona de entrega.';
    customer.zona = hit.id;
    customer.km = hit.km;
    customer.lat = Math.round(lat * 1e6) / 1e6;
    customer.lng = Math.round(lng * 1e6) / 1e6;
    if (customer.direccion.length < 5) return 'Falta la dirección de entrega.';
  } else {
    customer.direccion = '';
  }

  const items = Array.isArray(raw?.items) ? raw.items.slice(0, 12) : [];
  if (!items.length) return 'Tu pedido está vacío.';
  const clean: Order['items'] = [];
  for (const it of items) {
    const ids = (Array.isArray(it?.cookies) ? it.cookies : []).filter((id: unknown) => typeof id === 'string' && cookieIds.has(id));
    if (it?.kind === 'box') {
      const box = boxes.find((b) => b.id === it.boxId);
      if (!box || ids.length !== box.slots) return 'Alguna caja no está completa.';
      clean.push({ kind: 'box', boxId: box.id, cookies: ids });
    } else {
      if (!ids.length || ids.length > 48) return 'Revisa tus galletas sueltas.';
      clean.push({ kind: 'loose', cookies: ids });
    }
  }
  return { folio: folio(), customer, items: clean };
}

export const onRequestPost = async ({ request, env, waitUntil }: { request: Request; env: Env; waitUntil?: (p: Promise<unknown>) => void }) => {
  let raw: any;
  try {
    raw = await request.json();
  } catch {
    return json({ ok: false, error: 'Pedido inválido.' }, 400);
  }

  // anti-robots
  if (!env.TURNSTILE_SECRET) return json({ ok: false, error: 'Falta configurar Turnstile.' }, 500);
  const human = await verifyTurnstile(str(raw?.token, 2048), env.TURNSTILE_SECRET, request.headers.get('CF-Connecting-IP'));
  if (!human) return json({ ok: false, error: 'No pudimos verificar que eres humano. Recarga la página e intenta de nuevo.' }, 403);

  const order = parseOrder(raw);
  if (typeof order === 'string') return json({ ok: false, error: order }, 422);

  // código de descuento: se revisa aquí otra vez y el monto se calcula en el servidor
  const codigo = str(raw?.codigo, 40);
  let discount: Extract<Awaited<ReturnType<typeof validateFor>>, { ok: true }>['d'] | null = null;
  let premioCode = '';
  if (codigo && isPremioCode(codigo)) {
    // premio del Golden Club: una caja de regalo, solo para el celular de su tarjeta
    const r = await checkPremio(env.GB_DB, codigo, order.customer.telefono);
    if (!r.ok) return json({ ok: false, error: r.error, field: 'codigo' }, 422);
    premioCode = r.premio.codigo;
    order.premio = { codigo: r.premio.codigo, caja: r.nivel.premioNombre };
  } else if (codigo) {
    const r = await validateFor(env, codigo, order.customer.telefono, order.customer.email);
    if (!r.ok) return json({ ok: false, error: r.error, field: 'codigo' }, 422);
    discount = r.d;
    const cookiesSubtotal = order.items.reduce((s, it) => s + it.cookies.reduce((a, id) => a + (priceById.get(id) ?? 0), 0), 0);
    order.descuento = applied(r.d, cookiesSubtotal);
  }

  const origin = new URL(request.url).origin;

  // Golden Club: la tarjeta existe desde antes de mandar el correo, para poner su enlace;
  // el sello se guarda junto con el pedido
  const card = env.GB_DB ? await ensureCard(env.GB_DB, order.customer.telefono, order.customer.nombre, order.customer.email).catch((e) => (console.error('club card failed', e), null)) : null;
  const preview = card ? previewAfterStamp(card) : null;
  const clubInfo = card && preview
    ? { url: cardUrl(origin, card.token), nivel: preview.nivel, nivelNombre: `Nivel ${nivelDe(preview.nivel).nombre}`, sellos: preview.sellos, meta: nivelDe(preview.nivel).meta, gano: preview.gano?.premioNombre ?? '' }
    : undefined;

  const owner = ownerEmail(order, origin);
  const client = customerEmail(order, origin, clubInfo);

  // guardar en el panel nunca debe tumbar el pedido: si falla, igual te llega el correo
  const store = async () => {
    await saveOrder(env, order).catch((e) => console.error('saveOrder failed', order.folio, e));
    if (!env.GB_DB) return;
    try {
      if (premioCode) await usePremio(env.GB_DB, premioCode, order.folio);
      const stamped = await stampOrder(env.GB_DB, { folio: order.folio, ...order.customer });
      if (stamped) {
        const view = await cardView(env.GB_DB, stamped);
        const push = pushUpdate(env, view, origin).catch((e) => console.error('wallet push failed', e));
        if (waitUntil) waitUntil(push);
        else await push;
      }
    } catch (e) {
      console.error('club stamp failed', order.folio, e);
    }
  };

  if (env.DRY_RUN === '1') {
    await store();
    return json({ ok: true, folio: order.folio, dryRun: true, owner, client, club: clubInfo });
  }

  const fromEmail = env.MAIL_FROM || env.GMAIL_USER;
  if (!mailProvider(env) || !fromEmail) return json({ ok: false, error: 'Falta configurar el correo.' }, 500);

  const from = { name: business.name, email: fromEmail };
  const failed = { ok: false, error: 'No pudimos enviar tu pedido. Intenta de nuevo o escríbenos por WhatsApp.' };
  try {
    const [toOwner, toClient] = await sendMails(env, from, [
      {
        to: { email: env.ORDER_TO || fromEmail },
        reply: { name: order.customer.nombre, email: order.customer.email },
        subject: owner.subject,
        html: owner.html,
        text: owner.text,
      },
      {
        to: { name: order.customer.nombre, email: order.customer.email },
        reply: { name: business.name, email: env.ORDER_TO || fromEmail },
        subject: client.subject,
        html: client.html,
        text: client.text,
      },
    ]);
    // lo que importa es que el pedido te llegue a ti; si solo falla la confirmación, el pedido sigue válido
    if (!toOwner) return json(failed, 502);
    if (!toClient) console.error('customer email failed', order.folio);
    await store();
    // el pedido ya te llegó: el código queda usado para este cliente
    if (discount) await markUsed(env, discount, order.customer.telefono, order.customer.email, order.folio).catch((e) => console.error('markUsed failed', e));
  } catch (e) {
    console.error('order email failed', order.folio, e);
    return json(failed, 502);
  }

  return json({ ok: true, folio: order.folio, club: clubInfo });
};
