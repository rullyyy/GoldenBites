/**
 * Ticket de confirmación: se "imprime" con el pedido que se acaba de enviar.
 */
import { gsap } from 'gsap';
import { cookieById, itemTitle, money, priceOf, type CartItem } from './store';

export type TicketData = {
  folio: string;
  items: CartItem[];
  subtotal: number;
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
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const $ = <T extends HTMLElement = HTMLElement>(root: ParentNode, sel: string) => root.querySelector<T>(sel)!;

function whenText(fecha: string, hora: string) {
  const [y, m, d] = fecha.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('es-MX', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
  if (!hora) return day;
  const [h, mi] = hora.split(':').map(Number);
  return `${day} · ${((h + 11) % 12) + 1}:${String(mi).padStart(2, '0')} ${h >= 12 ? 'p.m.' : 'a.m.'}`;
}

/** Código de barras decorativo, siempre el mismo para el mismo folio. */
function barcode(code: string) {
  let x = 0;
  const bars: string[] = [];
  const put = (w: number, on: boolean) => {
    if (on) bars.push(`<rect x="${x}" y="0" width="${w}" height="40"/>`);
    x += w;
  };
  put(2, true); put(1, false); put(1, true); put(2, false); // inicio
  for (const ch of code) {
    const c = ch.charCodeAt(0);
    put(1 + (c % 3), true);
    put(1 + ((c >> 2) % 2), false);
    put(1 + ((c >> 3) % 2), true);
    put(1 + ((c >> 1) % 3), false);
  }
  put(1, true); put(1, false); put(2, true); // fin
  return `<svg viewBox="0 0 ${x} 40" preserveAspectRatio="none" fill="currentColor">${bars.join('')}</svg>`;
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
      return `<li><div class="ti__head"><span>${esc(itemTitle(it))} <small>· ${it.cookies.length} galleta${it.cookies.length === 1 ? '' : 's'}</small></span><span>${money(priceOf(it.cookies))}</span></div><ul class="ti__lines" role="list">${lines}</ul></li>`;
    })
    .join('');
}

let lastFocus: HTMLElement | null = null;

export function showTicket(root: HTMLElement, t: TicketData) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const first = t.nombre.trim().split(/\s+/)[0] || '¡';
  const created = new Date().toLocaleString('es-MX', {
    timeZone: 'America/Hermosillo',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
  const home = t.entrega === 'A domicilio';

  $(root, '[data-t-name]').textContent = first;
  $(root, '[data-t-folio]').textContent = t.folio;
  $(root, '[data-t-created]').textContent = created;
  $(root, '[data-t-items]').innerHTML = itemsHtml(t.items);
  $(root, '[data-t-sub]').textContent = money(t.subtotal);
  $(root, '[data-t-ship]').textContent = t.ship ? money(t.ship) : t.shipLabel;
  $(root, '[data-t-total]').textContent = money(t.subtotal + t.ship);
  $(root, '[data-t-delivery]').textContent = home ? `A domicilio · ${t.direccion}` : 'Pick-up';
  // en pick-up el desglose repite el total: solo se muestra cuando hay envío
  root.querySelectorAll<HTMLElement>('[data-t-breakdown]').forEach((el) => (el.hidden = !home));
  $(root, '[data-t-when]').textContent = whenText(t.fecha, t.hora);
  $(root, '[data-t-pay]').textContent = t.pago;
  $(root, '[data-t-barcode]').innerHTML = barcode(t.folio);
  $(root, '[data-t-code]').textContent = t.folio;
  $(root, '[data-t-email]').textContent = t.email;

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
  stage.style.transform = '';
  stage.style.marginBottom = '';
  const cs = getComputedStyle(scroller);
  const avail = scroller.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const h = stage.offsetHeight;
  const scale = Math.max(MIN_SCALE, Math.min(1, avail / h));
  if (scale < 1) {
    stage.style.transformOrigin = 'top center';
    stage.style.transform = `scale(${scale})`;
    stage.style.marginBottom = `${-h * (1 - scale)}px`; // quita el hueco que deja la escala
  }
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
