/**
 * Flujo del pedido en 3 pasos: caja → entrega → confirmar.
 * El paso vive en la URL (#caja, #entrega, #confirmar), así que el botón "atrás"
 * del navegador regresa de paso y "Mi pedido" puede abrir directo en confirmar.
 */
import { gsap } from 'gsap';
import { cartCount, cartTotal, getCart, money, subscribe } from './store';
import { getDelivery } from './delivery-map';
import type { BoxState } from './builder';

const STEPS = ['caja', 'entrega', 'confirmar'] as const;
type Step = (typeof STEPS)[number];

type OrderApi = { validateDetails: () => string | null; form: HTMLFormElement };

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const isStep = (s: string): s is Step => (STEPS as readonly string[]).includes(s);
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function initFlow(order: OrderApi) {
  const { form, validateDetails } = order;
  const bar = $('[data-flowbar]');
  const label = $('[data-flow-label]');
  const amount = $('[data-flow-amount]');
  const next = $<HTMLButtonElement>('[data-flow-next]');
  const back = $<HTMLButtonElement>('[data-flow-back]');
  const submit = $<HTMLButtonElement>('[data-submit]');
  const sumEl = $('[data-cart-sum]');
  const stepErr = $('[data-step-error]');

  let current: Step = 'caja';
  let box: BoxState = { name: 'Box 6', count: 0, slots: 6, ready: false, total: 0 };

  /** ¿Los datos del paso 2 están completos? (sin marcar errores) */
  function detailsOk() {
    const fields = [...form.querySelectorAll<HTMLInputElement>('[data-step="entrega"] input, [data-step="entrega"] textarea')];
    if (!fields.every((el) => el.checkValidity())) return false;
    if (form.querySelector<HTMLInputElement>('[name="entrega"]:checked')?.value !== 'A domicilio') return true;
    const d = getDelivery();
    return d.hasPin && !!d.zone;
  }

  /** El paso más avanzado al que se puede entrar ahora mismo. */
  function allowed(step: Step): Step {
    if (step !== 'caja' && !getCart().length) return 'caja';
    if (step === 'confirmar' && !detailsOk()) return 'entrega';
    return step;
  }

  /* ---------------------------------------------------------- mostrar paso */
  function show(want: Step, { push = true, animate = true } = {}) {
    const step = allowed(want);
    const prevIndex = STEPS.indexOf(current);
    const index = STEPS.indexOf(step);
    current = step;

    document.querySelectorAll<HTMLElement>('[data-step]').forEach((el) => (el.hidden = el.dataset.step !== step));
    document.querySelectorAll<HTMLElement>('[data-stepper]').forEach((li, i) => {
      li.toggleAttribute('aria-current', i === index);
      if (i === index) li.setAttribute('aria-current', 'step');
      li.classList.toggle('is-done', i < index);
    });
    stepErr.textContent = '';
    if (step === 'confirmar') fillReview();
    if (step === 'entrega') requestAnimationFrame(() => dispatchEvent(new Event('resize'))); // el mapa recalcula su tamaño

    const url = `${location.pathname}${location.search}#${step}`;
    if (push && location.hash !== `#${step}`) history.pushState({ step }, '', url);
    else history.replaceState({ step }, '', url);

    scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    const panel = document.querySelector<HTMLElement>(`[data-step="${step}"]`);
    if (panel && animate && !reduce() && index !== prevIndex) {
      gsap.fromTo(panel, { opacity: 0, x: index > prevIndex ? 40 : -40 }, { opacity: 1, x: 0, duration: 0.45, ease: 'power3.out', clearProps: 'transform,opacity' });
    }
    // enfoca el título del paso para lectores de pantalla (sin mover el scroll)
    panel?.querySelector<HTMLElement>('h2[tabindex="-1"]')?.focus({ preventScroll: true });
    renderBar();
  }

  /* ------------------------------------------------------ barra inferior */
  // En el paso 3 la barra no repite el botón "Enviar pedido":
  //  - en computadora se oculta (el resumen y el botón ya se ven juntos);
  //  - en celular solo aparece mientras el botón principal está fuera de la pantalla.
  const wide = matchMedia('(min-width: 861px)');
  let submitVisible = false;
  new IntersectionObserver(([e]) => {
    submitVisible = e.isIntersecting;
    syncBarVisibility();
  }).observe(submit);
  wide.addEventListener('change', () => syncBarVisibility());
  function syncBarVisibility() {
    const hide = current === 'confirmar' && (wide.matches || submitVisible);
    bar.classList.toggle('is-away', hide);
    bar.toggleAttribute('inert', hide);
    document.documentElement.classList.toggle('flowbar-away', hide && wide.matches);
  }

  function renderBar() {
    syncBarVisibility();
    const n = cartCount();
    back.hidden = current === 'caja';
    next.disabled = false;

    if (current === 'caja') {
      const sub = cartTotal() + box.total;
      amount.textContent = money(sub);
      if (box.count > 0) {
        label.textContent = box.slots
          ? `${box.name}: ${box.count}/${box.slots}${n ? ` · ${n} en el pedido` : ''}`
          : `${box.count} sueltas${n ? ` · ${n} en el pedido` : ''}`;
      } else {
        label.textContent = n ? `${n} galleta${n === 1 ? '' : 's'} en tu pedido` : 'Tu pedido';
      }
      if (box.ready) next.textContent = `Agregar ${box.slots ? box.name : 'galletas'}`;
      else if (n) next.textContent = 'Continuar →';
      else {
        next.textContent = box.slots ? `Faltan ${box.slots - box.count}` : 'Elige tus galletas';
        next.disabled = true;
      }
    } else {
      label.textContent = `Total · ${n} galleta${n === 1 ? '' : 's'}`;
      amount.textContent = sumEl.textContent || money(cartTotal());
      next.textContent = current === 'entrega' ? 'Revisar pedido →' : submit.disabled ? 'Enviando…' : 'Enviar pedido';
      if (current === 'confirmar') next.disabled = submit.disabled;
    }
  }

  function nudge(msg?: string) {
    if (msg) stepErr.textContent = msg;
    bar.classList.remove('is-nudge');
    void bar.offsetWidth;
    bar.classList.add('is-nudge');
  }

  /* ----------------------------------------------------------- acciones */
  next.addEventListener('click', () => {
    if (current === 'caja') {
      if (box.ready) document.dispatchEvent(new Event('gb:add-box'));
      else if (getCart().length) show('entrega');
      else nudge();
    } else if (current === 'entrega') {
      const msg = validateDetails();
      if (msg) nudge(msg);
      else show('confirmar');
    } else {
      form.requestSubmit();
    }
  });
  back.addEventListener('click', () => show(STEPS[Math.max(0, STEPS.indexOf(current) - 1)]));

  document.addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-goto]');
    if (btn && isStep(btn.dataset.goto!)) show(btn.dataset.goto);
  });
  document.addEventListener('gb:goto', (e) => {
    const step = (e as CustomEvent<string>).detail;
    if (isStep(step)) show(step);
  });
  document.addEventListener('gb:box', (e) => {
    box = (e as CustomEvent<BoxState>).detail;
    renderBar();
  });
  addEventListener('popstate', () => {
    const h = location.hash.slice(1);
    show(isStep(h) ? h : 'caja', { push: false });
  });

  // el total cambia con la zona de envío y el botón de enviar se deshabilita mientras envía
  new MutationObserver(renderBar).observe(sumEl, { childList: true, characterData: true, subtree: true });
  new MutationObserver(renderBar).observe(submit, { attributes: true, attributeFilter: ['disabled'] });
  subscribe(() => renderBar());

  /* ------------------------------------------------- resumen del paso 3 */
  function fillReview() {
    const d = new FormData(form);
    const get = (k: string) => String(d.get(k) ?? '').trim();
    const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    const home = get('entrega') === 'A domicilio';
    const [y, m, day] = get('fecha').split('-').map(Number);
    let when = y
      ? new Date(Date.UTC(y, m - 1, day, 12)).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
      : '';
    if (get('hora')) {
      const [h, mi] = get('hora').split(':').map(Number);
      when += ` · ${((h + 11) % 12) + 1}:${String(mi).padStart(2, '0')} ${h >= 12 ? 'p.m.' : 'a.m.'}`;
    }
    const rows: [string, string][] = [
      ['Nombre', get('nombre')],
      ['Teléfono', get('telefono')],
      ['Correo', get('email')],
      ['Entrega', home ? `A domicilio · ${get('direccion')}` : 'Pick-up (te mandamos la ubicación)'],
      ['Para', when],
      ['Pago', get('pago')],
    ];
    if (get('notas')) rows.push(['Notas', get('notas')]);
    $('[data-review]').innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('');
  }

  // paso inicial según la URL
  const h = location.hash.slice(1);
  show(isStep(h) ? h : 'caja', { push: false, animate: false });
}
