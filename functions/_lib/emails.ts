/**
 * Plantillas de correo de Golden Bites.
 * Escritas con tablas y estilos en línea porque así las entienden Gmail, Outlook y Apple Mail.
 */
import { boxes, business, cookies, shipping, shippingCost } from '../../src/data/menu';
import { calendarDownloadUrl, googleCalendarUrl, type CalEvent } from './calendar';

export type Order = {
  folio: string;
  customer: {
    nombre: string;
    telefono: string;
    email: string;
    entrega: 'Pick-up' | 'A domicilio';
    /** id de shipping.zones; vacío en pick-up */
    zona: string;
    /** ubicación del pin (solo a domicilio) */
    lat?: number;
    /** distancia aproximada desde la cocina */
    km?: number;
    lng?: number;
    direccion: string;
    fecha: string;
    hora: string;
    pago: 'Transferencia' | 'Efectivo';
    notas: string;
  };
  items: Array<{ kind: 'box'; boxId: string; cookies: string[] } | { kind: 'loose'; cookies: string[] }>;
  /** código de descuento aplicado (lo calcula el servidor) */
  descuento?: { codigo: string; pct: number; monto: number };
  /** premio del Golden Club canjeado en este pedido: una caja de regalo */
  premio?: { codigo: string; caja: string };
};

/** Cómo queda la tarjeta del cliente con este pedido (para el correo). */
export type ClubInfo = { url: string; nivel: number; nivelNombre: string; sellos: number; meta: number; gano: string };

const C = {
  gold: '#b28735',
  goldSoft: '#e9cf98',
  pink: '#cd7591',
  pinkDeep: '#a8527a',
  blush: '#fbd9e5',
  blushSoft: '#fcebf1',
  cream: '#f7f5ec',
  paper: '#fffdf7',
  cocoa: '#3b2418',
  cocoaSoft: '#6b4a37',
};
/** Fondo del correo: el crema de la marca */
const BG = '#f7f5ec';
const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

const byId = new Map(cookies.map((c) => [c.id, c]));
const money = (n: number) => `$${n.toLocaleString('es-MX')}`;
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
const priceOf = (ids: string[]) => ids.reduce((s, id) => s + (byId.get(id)?.price ?? 0), 0);
const subtotal = (o: Order) => o.items.reduce((s, it) => s + priceOf(it.cookies), 0);
const shipCost = (o: Order) => (o.customer.entrega === 'A domicilio' ? shippingCost(o.customer.zona, subtotal(o)) : 0);
const discountOf = (o: Order) => o.descuento?.monto ?? 0;
const total = (o: Order) => subtotal(o) - discountOf(o) + shipCost(o);
/** Totales tal como salen en los correos (para guardarlos igual en la base de datos). */
export const orderTotals = (o: Order) => ({ subtotal: subtotal(o), descuento: discountOf(o), envio: shipCost(o), total: total(o) });
const discountLabel = (o: Order) => (o.descuento ? `Descuento ${o.descuento.codigo} (${o.descuento.pct}%)` : '');
const zoneName = (o: Order) => {
  const name = shipping.zones.find((z) => z.id === o.customer.zona)?.name ?? '';
  return o.customer.km != null ? `${name} · ${o.customer.km.toLocaleString('es-MX')} km` : name;
};
/**
 * Enlace a Google Maps con la dirección escrita (calle, número y colonia): Google sí conoce
 * los números de casa. Las referencias entre paréntesis no se mandan a la búsqueda.
 */
const mapsUrl = (o: Order) => {
  if (o.customer.entrega !== 'A domicilio') return null;
  const addr = o.customer.direccion.replace(/\s*\([^)]*\)\s*$/, '').trim();
  if (addr) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${addr}, Hermosillo, Sonora`)}`;
  return o.customer.lat != null && o.customer.lng != null
    ? `https://www.google.com/maps/search/?api=1&query=${o.customer.lat},${o.customer.lng}`
    : null;
};
const shipLabel = (o: Order) =>
  o.customer.entrega === 'Pick-up' ? 'Pick-up' : shipCost(o) === 0 ? 'Gratis' : money(shipCost(o));
const count = (o: Order) => o.items.reduce((s, it) => s + it.cookies.length, 0);
const title = (it: Order['items'][number]) =>
  it.kind === 'box' ? (boxes.find((b) => b.id === it.boxId)?.name ?? 'Caja') : 'Galletas sueltas';

function grouped(ids: string[]) {
  const m = new Map<string, number>();
  ids.forEach((id) => m.set(id, (m.get(id) ?? 0) + 1));
  return [...m].map(([id, n]) => ({ c: byId.get(id)!, n }));
}

function prettyDate(iso: string) {
  const [y, mo, d] = iso.split('-').map(Number);
  if (!y) return iso;
  const dt = new Date(Date.UTC(y, mo - 1, d, 12));
  return dt.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}
function prettyTime(hhmm: string) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const ampm = h >= 12 ? 'pm' : 'am';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${ampm}`;
}
const when = (o: Order) =>
  `${prettyDate(o.customer.fecha)}${o.customer.hora ? ` · ${prettyTime(o.customer.hora)}` : ''}`;

/* ---------------------------------------------------------------- blocks -- */

function shell(origin: string, preheader: string, body: string) {
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><title>Golden Bites</title></head>
<body bgcolor="${BG}" style="margin:0;padding:0;width:100%;background:${BG};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${esc(preheader)}</div>
<div style="background:${BG};margin:0;padding:0;width:100%;">
<table role="presentation" width="100%" height="100%" bgcolor="${BG}" cellpadding="0" cellspacing="0" border="0" style="background:${BG};width:100%;min-width:100%;margin:0;">
<tr><td align="center" bgcolor="${BG}" style="padding:28px 10px 36px;background:${BG};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">
    <tr><td align="center" style="padding:0 0 18px;">
      <img src="${origin}/email/golden-bites-logo.png" width="200" alt="Golden Bites" style="display:block;width:200px;height:auto;border:0;">
    </td></tr>
    <tr><td bgcolor="${BG}" style="background:${BG};border-radius:24px;overflow:hidden;">
      ${body}
    </td></tr>
    <tr><td align="center" style="padding:22px 10px 0;font:13px/1.6 ${SANS};color:${C.cocoaSoft};">
      Golden Bites · ${esc(business.city)}<br>
      <a href="https://instagram.com/${business.instagram}" style="color:${C.pinkDeep};text-decoration:none;">@${business.instagram}</a>
    </td></tr>
  </table>
</td></tr></table>
</div>
</body></html>`;
}

function itemsTable(o: Order, origin: string, forOwner = false) {
  const rows = o.items
    .map((it) => {
      const g = grouped(it.cookies);
      const thumbs = g
        .map(
          ({ c, n }) => `<div style="display:inline-block;vertical-align:top;width:76px;margin:0 6px 8px 0;text-align:center;">
            <img src="${origin}/email/${c.id}.png" width="64" height="64" alt="${esc(c.name)}" style="display:block;width:64px;height:64px;border:0;margin:0 auto;">
            <div style="font:600 12px/1.3 ${SANS};color:${C.cocoa};padding-top:4px;">${n > 1 ? `${n}× ` : ''}${esc(c.name)}</div>
          </div>`,
        )
        .join('');
      return `<tr><td style="padding:18px 24px;border-top:1px solid #f0e6dc;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
          <td style="font:700 18px/1.2 ${SERIF};color:${C.cocoa};">${esc(title(it))}
            <span style="font:500 13px ${SANS};color:${C.cocoaSoft};">&nbsp;· ${it.cookies.length} galleta${it.cookies.length === 1 ? '' : 's'}</span></td>
          <td align="right" style="font:700 17px ${SANS};color:${C.cocoa};white-space:nowrap;">${money(priceOf(it.cookies))}</td>
        </tr></table>
        <div style="margin-top:12px;font-size:0;">${thumbs}</div>
      </td></tr>`;
    })
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}
    <tr><td style="padding:18px 24px 22px;background:${C.blushSoft};">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr><td style="padding:2px 0;font:14px ${SANS};color:${C.cocoaSoft};">Galletas</td>
            <td align="right" style="padding:2px 0;font:600 14px ${SANS};color:${C.cocoa};">${money(subtotal(o))}</td></tr>
        ${
          o.descuento
            ? `<tr><td style="padding:2px 0;font:600 14px ${SANS};color:${C.pinkDeep};">${esc(discountLabel(o))}</td>
            <td align="right" style="padding:2px 0;font:700 14px ${SANS};color:${C.pinkDeep};">−${money(discountOf(o))}</td></tr>`
            : ''
        }
        <tr><td style="padding:2px 0;font:14px ${SANS};color:${C.cocoaSoft};">Envío${forOwner && o.customer.entrega === 'A domicilio' ? ` · ${esc(zoneName(o))}` : ''}</td>
            <td align="right" style="padding:2px 0;font:600 14px ${SANS};color:${C.cocoa};">${shipLabel(o)}</td></tr>
        <tr><td style="padding-top:10px;font:600 13px ${SANS};letter-spacing:.12em;text-transform:uppercase;color:${C.pinkDeep};">Total</td>
            <td align="right" style="padding-top:10px;font:800 30px ${SERIF};color:${C.gold};">${money(total(o))}</td></tr>
      </table>
    </td></tr>
  </table>`;
}

const row = (k: string, v: string) =>
  `<tr><td style="padding:6px 0;font:600 13px ${SANS};color:${C.cocoaSoft};width:110px;vertical-align:top;">${k}</td>
   <td style="padding:6px 0;font:15px/1.45 ${SANS};color:${C.cocoa};">${v}</td></tr>`;

function button(href: string, label: string, bg: string, fg = '#ffffff') {
  return `<a href="${href}" style="display:inline-block;margin:0 8px 8px 0;padding:12px 20px;border-radius:999px;background:${bg};color:${fg};font:700 14px ${SANS};text-decoration:none;">${label}</a>`;
}

/* ------------------------------------------------------------- calendario -- */

const itemsLine = (o: Order) =>
  o.items.map((it) => `${title(it)}: ${grouped(it.cookies).map(({ c, n }) => `${n}× ${c.name}`).join(', ')}`).join('\n');

function ownerEvent(o: Order): CalEvent {
  const c = o.customer;
  const home = c.entrega === 'A domicilio';
  return {
    uid: `${o.folio}-negocio@goldenbites.pages.dev`,
    title: `🍪 ${home ? 'Entregar' : 'Pick-up'} ${o.folio} · ${c.nombre}`,
    date: c.fecha,
    time: c.hora,
    description: [
      itemsLine(o),
      `Total: ${money(total(o))} (${c.pago})`,
      `Cliente: ${c.nombre} · ${c.telefono}`,
      c.notas ? `Notas: ${c.notas}` : '',
    ].filter(Boolean).join('\n'),
    location: home ? c.direccion : 'Pick-up',
    url: mapsUrl(o) ?? undefined,
  };
}

function customerEvent(o: Order): CalEvent {
  const c = o.customer;
  const home = c.entrega === 'A domicilio';
  return {
    uid: `${o.folio}-cliente@goldenbites.pages.dev`,
    title: `🍪 Tu pedido Golden Bites (${o.folio})`,
    date: c.fecha,
    time: c.hora,
    description: [
      home ? 'Te lo llevamos a domicilio.' : 'Pasas por él: te enviamos la ubicación por mensaje.',
      itemsLine(o),
      `Total: ${money(total(o))}`,
      `¿Dudas? WhatsApp ${business.phoneDisplay}`,
    ].join('\n'),
    location: home ? c.direccion : 'Golden Bites · Hermosillo',
  };
}

const calendarRow = (ev: CalEvent, origin: string) =>
  `<tr><td style="padding:4px 24px 18px;">
    ${button(googleCalendarUrl(ev), '📅 Google Calendar', C.cocoa)}
    ${button(calendarDownloadUrl(origin, ev), '📱 iPhone / Outlook', C.blush, C.cocoa)}
  </td></tr>`;

/* --------------------------------------------------------------- emails --- */

export function ownerEmail(o: Order, origin: string) {
  const c = o.customer;
  const phone = c.telefono.replace(/\D/g, '').slice(-10);
  const waText = encodeURIComponent(`¡Hola ${c.nombre}! Te escribimos de Golden Bites por tu pedido ${o.folio} 🍪`);
  const event = ownerEvent(o);
  const body = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><td style="padding:28px 24px 8px;background:${C.cocoa};">
        <div style="font:700 12px ${SANS};letter-spacing:.16em;text-transform:uppercase;color:${C.blush};">✦ Nuevo pedido</div>
        <div style="font:800 34px/1.1 ${SERIF};color:${C.paper};padding:8px 0 4px;">${esc(c.nombre)}</div>
        <div style="font:15px ${SANS};color:${C.goldSoft};padding-bottom:20px;">${o.folio} · ${count(o)} galletas · <b style="color:#fff;">${money(total(o))}</b></div>
      </td></tr>
      <tr><td style="padding:20px 24px 8px;">
        ${button(`https://wa.me/52${phone}?text=${waText}`, 'WhatsApp al cliente', '#25a35a')}
        ${button(`tel:+52${phone}`, 'Llamar', C.cocoa)}
        ${button(`mailto:${encodeURIComponent(c.email)}?subject=${encodeURIComponent(`Tu pedido ${o.folio} · Golden Bites`)}`, 'Responder por correo', C.blush, C.cocoa)}
        ${mapsUrl(o) ? button(mapsUrl(o)!, '📍 Abrir en Google Maps', C.gold) : ''}
      </td></tr>
      ${calendarRow(event, origin)}
      <tr><td style="padding:8px 24px 18px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          ${row('Entrega', `<b>${c.entrega}</b>${c.entrega === 'A domicilio' ? ` · ${esc(zoneName(o))}<br>${esc(c.direccion)}` : ''}`)}
          ${row('Para', esc(when(o)))}
          ${row('Pago', c.pago)}
          ${row('Teléfono', esc(c.telefono))}
          ${row('Correo', esc(c.email))}
          ${c.notas ? row('Notas', `<i>${esc(c.notas).replace(/\n/g, '<br>')}</i>`) : ''}
          ${o.premio ? row('Premio', `🎁 <b>${esc(o.premio.caja)} de regalo</b> (Golden Club · ${esc(o.premio.codigo)}). Pregúntale los sabores.`) : ''}
        </table>
      </td></tr>
    </table>
    ${itemsTable(o, origin, true)}`;

  const text = [
    `Nuevo pedido ${o.folio}`,
    '',
    ...o.items.map((it) => `• ${title(it)}: ${grouped(it.cookies).map(({ c, n }) => `${n}× ${c.name}`).join(', ')} — ${money(priceOf(it.cookies))}`),
    `Galletas: ${money(subtotal(o))}${o.descuento ? ` · ${discountLabel(o)}: −${money(discountOf(o))}` : ''} · Envío: ${shipLabel(o)}`,
    `TOTAL: ${money(total(o))}`,
    '',
    `Cliente: ${c.nombre} · ${c.telefono} · ${c.email}`,
    `Entrega: ${c.entrega}${c.entrega === 'A domicilio' ? ` (${zoneName(o)}) — ${c.direccion} — ${mapsUrl(o)}` : ''}`,
    `Para: ${when(o)}`,
    `Pago: ${c.pago}`,
    c.notas ? `Notas: ${c.notas}` : '',
    o.premio ? `PREMIO: ${o.premio.caja} de regalo (${o.premio.codigo}) — preguntar sabores` : '',
  ].join('\n');

  return {
    subject: `🍪 Pedido ${o.folio} · ${c.nombre} · ${money(total(o))}`,
    html: shell(origin, `${c.nombre} pidió ${count(o)} galletas para ${when(o)}`, body),
    text,
  };
}

const stampDots = (origin: string, sellos: number, meta: number) =>
  Array.from({ length: meta }, (_, i) =>
    i < sellos
      ? `<img src="${origin}/email/club-sello.png?v=2" width="26" height="26" alt="●" style="display:inline-block;width:26px;height:26px;margin:0 3px 6px 0;border:0;vertical-align:middle;">`
      : `<span style="display:inline-block;width:22px;height:22px;margin:0 3px 6px 0;border-radius:999px;border:2px dashed rgba(255,253,247,.3);vertical-align:middle;">&nbsp;</span>`,
  ).join('');

function clubRow(club: ClubInfo) {
  const dots = stampDots(club.url.split('/tarjeta')[0], club.sellos, club.meta);
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><td style="padding:0 24px 18px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.cocoa};border-radius:20px;">
          <tr><td style="padding:20px 20px 18px;">
            <div style="font:700 12px ${SANS};letter-spacing:.16em;text-transform:uppercase;color:${C.goldSoft};">Golden Club · ${esc(club.nivelNombre)}</div>
            <div style="font:800 22px/1.2 ${SERIF};color:${C.paper};padding:6px 0 12px;">${club.gano ? `¡Con este pedido ganarás tu ${esc(club.gano)} de regalo!` : `Con este pedido llevarás ${club.sellos} de ${club.meta} sellos`}</div>
            <div>${dots}</div>
            <div style="font:13px/1.5 ${SANS};color:${C.goldSoft};padding:2px 0 8px;">Tu sello se suma cuando recibas tu pedido.</div>
            ${button(club.url, 'Ver mi tarjeta', C.gold).replace('margin:0 8px 8px 0', 'margin:6px 0 0')}
          </td></tr>
        </table>
      </td></tr>
    </table>`;
}

export function customerEmail(o: Order, origin: string, club?: ClubInfo) {
  const c = o.customer;
  const first = c.nombre.split(/\s+/)[0];
  const event = customerEvent(o);
  const body = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><td style="padding:30px 24px 22px;background:${C.blush};">
        <div style="font:700 12px ${SANS};letter-spacing:.16em;text-transform:uppercase;color:${C.pinkDeep};">✦ Pedido recibido</div>
        <div style="font:800 34px/1.1 ${SERIF};color:${C.cocoa};padding:8px 0 10px;">¡Gracias, ${esc(first)}!</div>
        <div style="font:16px/1.55 ${SANS};color:${C.cocoaSoft};">
          Ya tenemos tu pedido. En breve te escribimos para confirmarlo y darte los datos de pago${c.entrega === 'Pick-up' ? ' y de dónde recogerlo' : ''}. Tu folio es
          <b style="color:${C.cocoa};">${o.folio}</b>.
        </div>
      </td></tr>
      <tr><td style="padding:20px 24px 6px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          ${row('Entrega', `${c.entrega === 'Pick-up' ? 'Pasas por él (te enviamos la ubicación)' : `A domicilio<br>${esc(c.direccion)}`}`)}
          ${row('Para', esc(when(o)))}
          ${row('Pago', c.pago)}
        </table>
      </td></tr>
      ${calendarRow(event, origin)}
    </table>
    ${itemsTable(o, origin)}
    ${o.premio ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:0 24px 16px;font:15px/1.5 ${SANS};color:${C.cocoa};">🎁 <b>Premio Golden Club:</b> ${esc(o.premio.caja)} de regalo. Te escribimos para elegir los sabores.</td></tr></table>` : ''}
    ${club ? clubRow(club) : ''}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><td align="center" style="padding:22px 24px 28px;font:15px/1.55 ${SANS};color:${C.cocoaSoft};text-align:center;">
        ¿Algún cambio? Responde este correo o escríbenos:<br><br>
        ${button(`https://wa.me/${business.whatsapp}?text=${encodeURIComponent(`Hola, tengo una duda sobre mi pedido ${o.folio}`)}`, 'Escríbenos por WhatsApp', C.pink).replace('margin:0 8px 8px 0', 'margin:0')}
      </td></tr>
    </table>`;

  const text = [
    `¡Gracias, ${first}! Recibimos tu pedido ${o.folio}.`,
    '',
    ...o.items.map((it) => `• ${title(it)}: ${grouped(it.cookies).map(({ c, n }) => `${n}× ${c.name}`).join(', ')} — ${money(priceOf(it.cookies))}`),
    `Galletas: ${money(subtotal(o))}${o.descuento ? ` · ${discountLabel(o)}: −${money(discountOf(o))}` : ''} · Envío: ${shipLabel(o)} · Total: ${money(total(o))}`,
    '',
    `Entrega: ${c.entrega} · ${when(o)} · Pago: ${c.pago}`,
    o.premio ? `Premio Golden Club: ${o.premio.caja} de regalo.` : '',
    club ? `Golden Club: ${club.gano ? `con este pedido ganarás tu ${club.gano} de regalo` : `con este pedido llevarás ${club.sellos} de ${club.meta} sellos`} (se suma al recibirlo) · ${club.url}` : '',
    'Te escribimos pronto para confirmar. — Golden Bites',
  ].join('\n');

  return {
    subject: `Recibimos tu pedido ${o.folio} 🍪 Golden Bites`,
    html: shell(origin, `Tu pedido ${o.folio} está en camino al horno`, body),
    text,
  };
}

/** La tarjeta tal como está hoy (para el correo de "pedido entregado"). */
export type DeliveredClub = {
  url: string;
  /** vacío = Google Wallet sin configurar */
  walletUrl: string;
  nivelNombre: string;
  sellos: number;
  meta: number;
  faltan: number;
  siguientePremio: string;
  /** cajas que ganó justo con este pedido */
  gano: string[];
  /** premios sin usar, con su código */
  premios: { codigo: string; caja: string }[];
};

/** Pedido entregado: gracias + cómo va su tarjeta del Golden Club. */
export function deliveredEmail(o: { folio: string; nombre: string }, origin: string, club: DeliveredClub | null) {
  const first = o.nombre.trim().split(/\s+/)[0];
  const faltan = club ? (club.faltan === 1 ? 'Te falta 1 sello' : `Te faltan ${club.faltan} sellos`) : '';
  const status = club ? `Llevas ${club.sellos} de ${club.meta} sellos` : '';
  const headline = club?.gano.length ? `¡Ganaste tu ${club.gano.join(' y tu ')} de regalo!` : status;
  const prizes = (club?.premios ?? [])
    .map(
      (p) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.paper};border-radius:14px;margin:0 0 10px;"><tr><td style="padding:12px 16px;">
        <div style="font:700 15px ${SANS};color:${C.cocoa};">🎁 ${esc(p.caja)} de regalo</div>
        <div style="font:800 20px ${SANS};letter-spacing:.08em;color:${C.pinkDeep};padding:4px 0;">${esc(p.codigo)}</div>
        <div style="font:13px/1.4 ${SANS};color:${C.cocoaSoft};">Escribe este código en el paso 3 de tu próximo pedido.</div>
      </td></tr></table>`,
    )
    .join('');
  const card = club
    ? `<tr><td style="padding:22px 24px 6px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.cocoa};border-radius:20px;">
          <tr><td style="padding:22px 20px 18px;">
            <div style="font:700 12px ${SANS};letter-spacing:.16em;text-transform:uppercase;color:${C.goldSoft};">Golden Club · ${esc(club.nivelNombre)}</div>
            <div style="font:800 24px/1.2 ${SERIF};color:${C.paper};padding:6px 0 12px;">${esc(headline)}</div>
            <div>${stampDots(origin, club.sellos, club.meta)}</div>
            <div style="font:14px/1.5 ${SANS};color:${C.goldSoft};padding:4px 0 12px;">${club.gano.length ? `${status} en tu nuevo reto. ` : ''}${faltan} para tu <b style="color:#fff;">${esc(club.siguientePremio)}</b> de regalo.</div>
            ${prizes}
            ${button(club.url, 'Ver mi tarjeta', C.gold)}${club.walletUrl ? button(club.walletUrl, 'Guardar en Google Wallet', '#ffffff', C.cocoa) : ''}
          </td></tr>
        </table>
      </td></tr>
      <tr><td style="padding:6px 28px 4px;font:13px/1.55 ${SANS};color:${C.cocoaSoft};">
        <b>¿Tienes iPhone?</b> Abre tu tarjeta en Safari, toca Compartir y luego "Agregar a inicio": te queda como una app.
      </td></tr>`
    : '';
  const body = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><td style="padding:30px 24px 24px;background:${C.blush};">
        <div style="font:700 12px ${SANS};letter-spacing:.16em;text-transform:uppercase;color:${C.pinkDeep};">✦ Pedido entregado</div>
        <div style="font:800 34px/1.1 ${SERIF};color:${C.cocoa};padding:8px 0 10px;">¡Gracias por tu compra, ${esc(first)}!</div>
        <div style="font:16px/1.55 ${SANS};color:${C.cocoaSoft};">
          Tu pedido <b style="color:${C.cocoa};">${esc(o.folio)}</b> ya está contigo. Esperamos que disfrutes cada mordida.
        </div>
      </td></tr>
      ${card}
      <tr><td align="center" style="padding:22px 24px 28px;font:15px/1.55 ${SANS};color:${C.cocoaSoft};text-align:center;">
        ¿Te gustaron? Compártenos una foto en Instagram: <a href="https://instagram.com/${business.instagram}" style="color:${C.pinkDeep};font-weight:700;text-decoration:none;">@${business.instagram}</a><br><br>
        ${button(`${origin}/pedido`, 'Pedir otra vez', C.pink)}${button(`https://wa.me/${business.whatsapp}?text=${encodeURIComponent(`Hola, les escribo por mi pedido ${o.folio}`)}`, 'Escríbenos por WhatsApp', C.blush, C.cocoa)}
      </td></tr>
    </table>`;
  const text = [
    `¡Gracias por tu compra, ${first}! Tu pedido ${o.folio} ya está contigo.`,
    ...(club
      ? [
          '',
          `Golden Club · ${club.nivelNombre}`,
          ...(club.gano.length ? [headline] : []),
          `${status}. ${faltan} para tu ${club.siguientePremio} de regalo.`,
          ...club.premios.map((p) => `Premio por usar: ${p.caja} · código ${p.codigo} (escríbelo en el paso 3 de tu próximo pedido)`),
          `Ver y guardar mi tarjeta: ${club.url}`,
          ...(club.walletUrl ? [`Guardar en Google Wallet: ${club.walletUrl}`] : []),
        ]
      : []),
    '',
    `Pedir otra vez: ${origin}/pedido`,
    '— Golden Bites',
  ].join('\n');
  return {
    subject: club?.gano.length ? `🎁 ¡Ganaste tu ${club.gano[0]} de regalo! Gracias por tu compra` : `¡Gracias por tu compra, ${first}! 🍪 Golden Bites`,
    html: shell(origin, club ? `${headline} · Golden Club` : 'Tu pedido ya está contigo', body),
    text,
  };
}

/** Entregado sin pagar: recordatorio con el total y los datos de transferencia. */
export function paymentEmail(o: { folio: string; nombre: string; total: number; pago: string }, origin: string, bank: [string, string][]) {
  const first = o.nombre.trim().split(/\s+/)[0];
  const cash = o.pago === 'Efectivo';
  const intro = cash ? 'Habías elegido pagar en efectivo; si te queda mejor, puedes hacer una transferencia.' : 'Puedes hacer tu transferencia cuando gustes con estos datos.';
  const noBank = 'Escríbenos por WhatsApp y te pasamos los datos para tu transferencia.';
  const wa = `https://wa.me/${business.whatsapp}?text=${encodeURIComponent(bank.length ? `Hola, les mando el comprobante de mi pedido ${o.folio}` : `Hola, ¿me pasan los datos para pagar mi pedido ${o.folio}?`)}`;
  const body = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><td style="padding:30px 24px 24px;background:${C.blush};">
        <div style="font:700 12px ${SANS};letter-spacing:.16em;text-transform:uppercase;color:${C.pinkDeep};">✦ Pedido entregado</div>
        <div style="font:800 32px/1.15 ${SERIF};color:${C.cocoa};padding:8px 0 10px;">¡Que las disfrutes, ${esc(first)}!</div>
        <div style="font:16px/1.55 ${SANS};color:${C.cocoaSoft};">
          Tu pedido <b style="color:${C.cocoa};">${esc(o.folio)}</b> ya está contigo y solo falta registrar tu pago. ${bank.length ? intro : ''}
        </div>
      </td></tr>
      <tr><td style="padding:22px 24px 6px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.paper};border-radius:20px;">
          <tr><td style="padding:20px 20px 16px;">
            <div style="font:600 13px ${SANS};letter-spacing:.12em;text-transform:uppercase;color:${C.pinkDeep};">Total por pagar</div>
            <div style="font:800 36px/1.1 ${SERIF};color:${C.gold};padding:6px 0 12px;">${money(o.total)}</div>
            ${
              bank.length
                ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${bank.map(([k, v]) => row(esc(k), `<b>${esc(v)}</b>`)).join('')}${row('Concepto', `<b>${esc(o.folio)}</b>`)}</table>`
                : `<div style="font:15px/1.5 ${SANS};color:${C.cocoa};">${noBank}</div>`
            }
          </td></tr>
        </table>
      </td></tr>
      <tr><td align="center" style="padding:20px 24px 28px;font:14px/1.55 ${SANS};color:${C.cocoaSoft};text-align:center;">
        ${button(wa, bank.length ? 'Mandar comprobante por WhatsApp' : 'Pedir los datos por WhatsApp', '#25a35a').replace('margin:0 8px 8px 0', 'margin:0')}<br><br>
        ¿Ya pagaste? Ignora este correo, en breve lo registramos.
      </td></tr>
    </table>`;
  return {
    subject: `Tu pago pendiente de ${money(o.total)} · Pedido ${o.folio}`,
    html: shell(origin, `Total por pagar: ${money(o.total)}`, body),
    text: [
      `¡Que las disfrutes, ${first}! Tu pedido ${o.folio} ya está contigo y solo falta registrar tu pago.`,
      '',
      `Total por pagar: ${money(o.total)}`,
      ...(bank.length ? [intro, ...bank.map(([k, v]) => (k ? `${k}: ${v}` : v)), `Concepto: ${o.folio}`, `Mándanos tu comprobante por WhatsApp: ${wa}`] : [`${noBank} ${wa}`]),
      '',
      '¿Ya pagaste? Ignora este correo, en breve lo registramos. — Golden Bites',
    ].join('\n'),
  };
}

/** El enlace personal de la tarjeta, cuando lo piden desde /tarjeta con su celular. */
export function cardLinkEmail(nombre: string, url: string, origin: string) {
  const first = nombre.trim().split(/\s+/)[0];
  const body = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><td align="center" style="padding:32px 24px;background:${C.cocoa};">
        <div style="font:700 12px ${SANS};letter-spacing:.16em;text-transform:uppercase;color:${C.goldSoft};">Golden Club</div>
        <div style="font:800 28px/1.2 ${SERIF};color:${C.paper};padding:8px 0 10px;">Aquí está tu tarjeta, ${esc(first)}</div>
        <div style="font:15px/1.5 ${SANS};color:${C.goldSoft};padding-bottom:18px;">Ábrela para ver tus premios y guardarla en tu celular. Este enlace es personal.</div>
        ${button(url, 'Abrir mi tarjeta', C.gold).replace('margin:0 8px 8px 0', 'margin:0')}
        <div style="font:13px ${SANS};color:${C.goldSoft};padding-top:18px;">Si no la pediste, ignora este correo.</div>
      </td></tr>
    </table>`;
  return {
    subject: 'Tu tarjeta del Golden Club 🍪',
    html: shell(origin, 'Ábrela para ver tus premios y guardarla', body),
    text: `${first}, aquí está tu tarjeta del Golden Club: ${url}\nEste enlace es personal. Si no la pediste, ignora este correo.`,
  };
}

/** Código para entrar al panel /admin. */
export function adminCodeEmail(code: string, origin: string) {
  const body = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><td align="center" style="padding:32px 24px;background:${C.cocoa};">
        <div style="font:700 12px ${SANS};letter-spacing:.16em;text-transform:uppercase;color:${C.blush};">Panel Golden Bites</div>
        <div style="font:15px ${SANS};color:${C.goldSoft};padding:10px 0 14px;">Tu código para entrar:</div>
        <div style="font:800 40px ${SERIF};letter-spacing:.3em;color:${C.paper};">${code}</div>
        <div style="font:13px ${SANS};color:${C.goldSoft};padding-top:16px;">Vence en 10 minutos. Si no lo pediste, ignora este correo.</div>
      </td></tr>
    </table>`;
  return {
    subject: `${code} es tu código del panel · Golden Bites`,
    html: shell(origin, `Tu código: ${code}`, body),
    text: `Tu código para entrar al panel de Golden Bites: ${code}\nVence en 10 minutos. Si no lo pediste, ignora este correo.`,
  };
}
