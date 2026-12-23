/**
 * Ticket de confirmación: se "imprime" con el pedido que se acaba de enviar.
 */
import { gsap } from 'gsap';
import { cookieById, itemTitle, money, priceOf, type CartItem } from './store';
import { barcodeBars, createdText, savePhoto, ticketPhoto, whenText } from './ticket-image';
import { clubIcons } from '../data/clubIcons';

export type TicketData = {
  folio: string;
  items: CartItem[];
  subtotal: number;
  /** código de descuento aplicado */
  discount?: { label: string; amount: number };
  ship: number;
  /** texto del envío: "Pick-up", "Gratis", "Cerca · $50"… */
  shipLabel: string;
  nombre: string;
  email: string;
  entrega: string;
  direccion: string;
  fecha: string;
  hora: string;
  pago: string;
  /** Golden Club: cómo quedó su tarjeta con este pedido */
  club?: { url: string; nivel: number; nivelNombre: string; sellos: number; meta: number; gano: string };
  /** premio canjeado (caja de regalo) */
  gift?: string;
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const $ = <T extends HTMLElement = HTMLElement>(root: ParentNode, sel: string) => root.querySelector<T>(sel)!;

/** Código de barras decorativo, siempre el mismo para el mismo folio. */
function barcode(code: string) {
  const { bars, width } = barcodeBars(code);
  return `<svg viewBox="0 0 ${width} 40" preserveAspectRatio="none" fill="currentColor">${bars.map(([x, w]) => `<rect x="${x}" y="0" width="${w}" height="40"/>`).join('')}</svg>`;
}

function itemsHtml(items: CartItem[]) {
  return items
    .map((it) => {
      const counts = new Map<string, number>();
      it.cookies.forEach((id) => counts.set(id, (counts.get(id) ?? 0) + 1));
      const lines = [...counts]
        .map(([id, n]) => {
          const c = cookieById(id);
          return `<li class="ti__line"><img src="${c.img.replace('.webp', '-sm.webp')}" alt="">${n}× ${esc(c.name)}<span class="ti__dots"></span>${money(c.price * n)}</li>`;
        })
        .join('');
      // fotitos encimadas para la vista cerrada
      const thumbs = [...counts.keys()]
        .slice(0, 5)
        .map((id) => `<img src="${cookieById(id).img.replace('.webp', '-sm.webp')}" alt="">`)
        .join('');
      const n = it.cookies.length;
      const listId = `ti-${Math.random().toString(36).slice(2, 8)}`;
      return `<li class="ti">
        <button type="button" class="ti__head" aria-expanded="false" aria-controls="${listId}">
          <span class="ti__name">${esc(itemTitle(it))} <small>· ${n} galleta${n === 1 ? '' : 's'}</small></span>
          <span class="ti__thumbs" aria-hidden="true">${thumbs}</span>
          <span class="ti__price">${money(priceOf(it.cookies))}</span>
          <svg class="ti__chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
        </button>
        <div class="ti__body" id="${listId}" hidden><ul class="ti__lines" role="list">${lines}</ul></div>
      </li>`;
    })
    .join('');
}

/** Abre o cierra el desglose de una caja y vuelve a ajustar el ticket a la pantalla. */
function toggleItem(root: HTMLElement, btn: HTMLButtonElement) {
  const body = document.getElementById(btn.getAttribute('aria-controls')!)!;
  const open = btn.getAttribute('aria-expanded') !== 'true';
  btn.setAttribute('aria-expanded', String(open));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (open) {
    body.hidden = false;
    if (reduce) fitTicket(root);
    else
      gsap.fromTo(
        body,
        { height: 0, opacity: 0 },
        { height: 'auto', opacity: 1, duration: 0.3, ease: 'power2.out', clearProps: 'height', onComplete: () => fitTicket(root) },
      );
  } else if (reduce) {
    body.hidden = true;
    fitTicket(root);
  } else {
    gsap.to(body, {
      height: 0,
      opacity: 0,
      duration: 0.25,
      ease: 'power2.in',
      onComplete: () => {
        body.hidden = true;
        gsap.set(body, { clearProps: 'height,opacity' });
        fitTicket(root);
      },
    });
  }
}

/**
 * Botón "Guardar foto del ticket". La foto se prepara desde que sale el ticket: iPhone solo deja
 * abrir la hoja de compartir justo al tocar el botón, sin esperas de por medio.
 */
function bindPhoto(root: HTMLElement, t: TicketData, created: string) {
  const btn = $<HTMLButtonElement>(root, '[data-t-photo-btn]');
  const view = $(root, '[data-t-photo]');
  const label = 'Guardar foto del ticket';
  const say = (s: string) => {
    btn.textContent = s;
    setTimeout(() => (btn.textContent = label), 3500);
  };
  btn.textContent = label;
  view.hidden = true;
  const make = () => ticketPhoto(t, created).catch((e) => (console.error('ticket photo failed', e), null));
  let photo = make();
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      const blob = await photo;
      if (!blob) {
        photo = make(); // para el siguiente intento
        return say('No se pudo, toca otra vez');
      }
      const r = await savePhoto(blob, t.folio);
      if (r === 'guardada') say('¡Listo! Búscala en tu galería o descargas');
      if (r === 'mostrar') {
        const img = $<HTMLImageElement>(root, '[data-t-photo-img]');
        img.src = await new Promise<string>((res) => {
          const f = new FileReader();
          f.onload = () => res(String(f.result));
          f.readAsDataURL(blob);
        });
        view.hidden = false;
        $(root, '[data-t-photo-close]').focus();
      }
    } finally {
      btn.disabled = false;
    }
  };
  view.onclick = (e) => {
    e.stopPropagation(); // que no cierre el ticket
    if (!(e.target as Element).closest('img')) view.hidden = true;
  };
}

let lastFocus: HTMLElement | null = null;

export function showTicket(root: HTMLElement, t: TicketData) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const first = t.nombre.trim().split(/\s+/)[0] || '¡';
  const created = createdText();
  const home = t.entrega === 'A domicilio';

  $(root, '[data-t-name]').textContent = first;
  $(root, '[data-t-folio]').textContent = t.folio;
  $(root, '[data-t-created]').textContent = created;
  const itemsEl = $(root, '[data-t-items]');
  itemsEl.innerHTML = itemsHtml(t.items);
  if (!itemsEl.dataset.bound) {
    itemsEl.dataset.bound = '1';
    itemsEl.addEventListener('click', (e) => {
      const btn = (e.target as Element).closest<HTMLButtonElement>('.ti__head');
      if (btn) toggleItem(root, btn);
    });
  }
  $(root, '[data-t-sub]').textContent = money(t.subtotal);
  const disc = t.discount?.amount ?? 0;
  const discRow = $(root, '[data-t-disc-row]');
  discRow.hidden = !disc;
  if (t.discount) {
    $(root, '[data-t-disc-label]').textContent = t.discount.label;
    $(root, '[data-t-disc]').textContent = `−${money(disc)}`;
  }
  $(root, '[data-t-ship]').textContent = t.ship ? money(t.ship) : t.shipLabel;
  $(root, '[data-t-total]').textContent = money(t.subtotal - disc + t.ship);
  $(root, '[data-t-delivery]').textContent = home ? `A domicilio · ${t.direccion}` : 'Pasas por él (te mandamos la ubicación)';
  $(root, '[data-t-when]').textContent = whenText(t.fecha, t.hora);
  $(root, '[data-t-pay]').textContent = t.pago;
  $(root, '[data-t-barcode]').innerHTML = barcode(t.folio);
  $(root, '[data-t-code]').textContent = t.folio;
  $(root, '[data-t-email]').textContent = t.email;
  const clubEl = $(root, '[data-t-club]') as HTMLAnchorElement;
  clubEl.hidden = !t.club;
  if (t.club) {
    clubEl.href = t.club.url;
    $(root, '[data-t-club-title]').textContent = t.club.gano ? `¡Con este pedido ganarás tu ${t.club.gano}!` : `Con este pedido llevarás ${t.club.sellos} de ${t.club.meta} sellos`;
    $(root, '[data-t-club-dots]').innerHTML = Array.from({ length: t.club.meta }, (_, i) => `<i class="${i < t.club!.sellos ? 'on' : ''}">${i < t.club!.sellos ? clubIcons.sello : i === t.club!.meta - 1 ? clubIcons.regalo : ''}</i>`).join('');
  }
  const giftEl = $(root, '[data-t-gift]');
  giftEl.hidden = !t.gift;
  if (t.gift) giftEl.textContent = `Premio Golden Club: ${t.gift} de regalo`;
  bindPhoto(root, t, created);

  // abrir
  lastFocus = document.activeElement as HTMLElement | null;
  root.hidden = false;
  document.documentElement.style.overflow = 'hidden';
  $(root, '[data-done-scroll]').scrollTop = 0;
  fitTicket(root);
  if (!fitBound) {
    fitBound = true;
    addEventListener('resize', () => !root.hidden && fitTicket(root));
  }

  const ticket = $(root, '[data-ticket]');
  const stamp = $(root, '[data-t-stamp]');

  const title = $(root, '#ticket-title');
  if (reduce) {
    title.focus();
    return;
  }

  root.classList.add('is-printing');
  gsap.killTweensOf([ticket, stamp, '.done__actions', root]);
  gsap
    .timeline({ onComplete: () => title.focus() })
    .fromTo(root, { opacity: 0 }, { opacity: 1, duration: 0.25 })
    .fromTo('.printer', { y: -30, opacity: 0 }, { y: 0, opacity: 1, duration: 0.45, ease: 'back.out(2)' }, 0.05)
    // impresión: avanza a tirones, como un ticket de verdad
    .fromTo(ticket, { yPercent: -100 }, { yPercent: 0, duration: 1.7, ease: 'steps(14)' }, 0.35)
    .add(() => root.classList.remove('is-printing'))
    .fromTo(
      stamp,
      { scale: 2.4, opacity: 0, rotate: -40 },
      { scale: 1, opacity: 0.85, rotate: -14, duration: 0.32, ease: 'power4.in' },
      '+=0.1',
    )
    .fromTo(ticket, { x: 0 }, { keyframes: { x: [-3, 3, -1, 0] }, duration: 0.22, ease: 'none' })
    .fromTo('.done__actions > *', { y: 16, opacity: 0 }, { y: 0, opacity: 1, duration: 0.4, stagger: 0.06, ease: 'power3.out' }, '-=0.1');
}

/**
 * Que el ticket quepa completo en la pantalla sin hacer scroll: si es más alto que el
 * espacio disponible, se escala hacia abajo. Con pedidos enormes no baja de 68%, para
 * que se siga leyendo; en ese caso sí deja hacer scroll.
 */
const MIN_SCALE = 0.68;
let fitBound = false;
function fitTicket(root: HTMLElement) {
  const stage = $(root, '.done__stage');
  const scroller = $(root, '[data-done-scroll]');
  const cs = getComputedStyle(scroller);
  const avail = scroller.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - 4; // holgura por redondeo
  const h = stage.offsetHeight;
  const scale = Math.max(MIN_SCALE, Math.min(1, avail / h));
  stage.style.transformOrigin = 'top center';
  stage.style.transform = scale < 1 ? `scale(${scale})` : '';
  stage.style.marginBottom = scale < 1 ? `${-h * (1 - scale)}px` : ''; // quita el hueco que deja la escala
}

export function hideTicket(root: HTMLElement) {
  const done = () => {
    root.hidden = true;
    root.classList.remove('is-printing');
    document.documentElement.style.overflow = '';
    lastFocus?.focus?.();
  };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return done();
  gsap.to(root, { opacity: 0, duration: 0.25, onComplete: done });
}
