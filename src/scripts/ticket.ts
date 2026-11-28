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
  /** texto del envío cuando no hay costo: "Pick-up" o "Gratis" */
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
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Sáb 5 dic · 4:30 p.m." */
function whenText(fecha: string, hora: string) {
  const [y, m, d] = fecha.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  const wd = dt.toLocaleDateString('es-MX', { weekday: 'short', timeZone: 'UTC' }).replace('.', '');
  const mo = dt.toLocaleDateString('es-MX', { month: 'short', timeZone: 'UTC' }).replace('.', '');
  const day = `${cap(wd)} ${d} ${mo}`;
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

/** Una línea por caja con su precio, y debajo las galletas en una sola línea. */
function itemsHtml(items: CartItem[]) {
  return items
    .map((it) => {
      const counts = new Map<string, number>();
      it.cookies.forEach((id) => counts.set(id, (counts.get(id) ?? 0) + 1));
      const detail = [...counts].map(([id, n]) => `${n} ${cookieById(id).name}`).join(', ');
      return `<li><div class="rc-line"><span>${esc(itemTitle(it))}</span><span class="rc-dots"></span><span>${money(
        priceOf(it.cookies),
      )}</span></div><p class="rc-detail">${esc(detail)}</p></li>`;
    })
    .join('');
}

let lastFocus: HTMLElement | null = null;

export function showTicket(root: HTMLElement, t: TicketData) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const first = t.nombre.trim().split(/\s+/)[0] || '';
  const now = new Date();
  const created = `${now.toLocaleDateString('es-MX', { timeZone: 'America/Hermosillo', day: '2-digit', month: '2-digit', year: '2-digit' })} ${now.toLocaleTimeString('es-MX', { timeZone: 'America/Hermosillo', hour: '2-digit', minute: '2-digit', hour12: false })}`;
  const home = t.entrega === 'A domicilio';

  $(root, '[data-t-name]').textContent = first;
  $(root, '[data-t-folio]').textContent = t.folio;
  $(root, '[data-t-created]').textContent = created;
  $(root, '[data-t-items]').innerHTML = itemsHtml(t.items);
  $(root, '[data-t-sub]').textContent = money(t.subtotal);
  $(root, '[data-t-ship]').textContent = t.ship ? money(t.ship) : t.shipLabel;
  $(root, '[data-t-total]').textContent = money(t.subtotal + t.ship);
  $(root, '[data-t-delivery]').textContent = home ? t.direccion || 'A domicilio' : 'Pick-up';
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

  const ticket = $(root, '[data-ticket]');
  const stamp = $(root, '[data-t-stamp]');
  const title = $(root, '#ticket-title');
  if (reduce) {
    title.focus();
    return;
  }

  root.classList.add('is-printing');
  gsap.killTweensOf([ticket, stamp, root]);
  gsap
    .timeline({ onComplete: () => title.focus() })
    .fromTo(root, { opacity: 0 }, { opacity: 1, duration: 0.2 })
    .fromTo('.printer', { y: -24, opacity: 0 }, { y: 0, opacity: 1, duration: 0.4, ease: 'power3.out' }, 0.05)
    // impresión: avanza a tirones, como un ticket de verdad
    .fromTo(ticket, { yPercent: -100 }, { yPercent: 0, duration: 1.4, ease: 'steps(12)' }, 0.3)
    .add(() => root.classList.remove('is-printing'))
    .fromTo(
      stamp,
      { scale: 2.2, opacity: 0, rotate: -36 },
      { scale: 1, opacity: 0.85, rotate: -14, duration: 0.28, ease: 'power4.in' },
      '+=0.08',
    )
    .fromTo(ticket, { x: 0 }, { keyframes: { x: [-2, 2, -1, 0] }, duration: 0.2, ease: 'none' })
    .fromTo('.done__actions > *', { y: 12, opacity: 0 }, { y: 0, opacity: 1, duration: 0.35, stagger: 0.06, ease: 'power3.out' }, '-=0.05');
}

export function hideTicket(root: HTMLElement) {
  const done = () => {
    root.hidden = true;
    root.classList.remove('is-printing');
    document.documentElement.style.overflow = '';
    lastFocus?.focus?.();
  };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return done();
  gsap.to(root, { opacity: 0, duration: 0.2, onComplete: done });
}
