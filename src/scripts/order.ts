import { gsap } from 'gsap';
import {
  cartTotal,
  clearCart,
  cookieById,
  getCart,
  itemSummary,
  itemTitle,
  money,
  priceOf,
  removeItem,
  subscribe,
} from './store';
import { business, shipping, shippingCost } from '../data/menu';
import { getDelivery, resetDeliveryMap, startDeliveryMap } from './delivery-map';
import { hideTicket, showTicket, type TicketData } from './ticket';
import { isVacationDay, minDeliveryDate, resumeLabel, vacationPending } from '../data/vacation';
import { isPremioCode } from '../data/loyalty';
import { checkDiscount, discountAmount, findDiscount, normalizeCode, type Discount } from '../data/discounts';

/**
 * Los pedidos van a /api/order (functions/api/order.ts en Cloudflare Pages), que manda
 * los correos desde el Gmail del negocio. Si esa función no existe (astro dev),
 * se usa Web3Forms o, sin clave, la app de correo del cliente.
 */
const KEY = import.meta.env.PUBLIC_WEB3FORMS_KEY as string | undefined;
const FALLBACK_EMAIL = (import.meta.env.PUBLIC_ORDER_EMAIL as string | undefined) ?? '';

// En local (npm run dev) se usa la clave de prueba de Cloudflare, que siempre aprueba.
const TURNSTILE_KEY =
  (import.meta.env.DEV ? '' : business.turnstileSiteKey) || '1x00000000000000000000AA';
let widgetId: string | undefined;
declare const turnstile: any;

/*
 * Turnstile genera un "pase" en segundo plano (tarda 1-2 s) y lo renueva solo antes
 * de que venza (5 min). Guardamos siempre el último y, si al enviar aún no llega, lo esperamos.
 */
let currentToken = '';
let tokenWaiters: Array<(t: string) => void> = [];
const deliverToken = (t: string) => {
  currentToken = t;
  if (t) tokenWaiters.splice(0).forEach((fn) => fn(t));
};

function loadTurnstile(el: HTMLElement) {
  if (document.querySelector('script[data-cf-turnstile]')) return;
  (window as any).onGbTurnstile = () => {
    widgetId = turnstile.render(el, {
      sitekey: TURNSTILE_KEY,
      appearance: 'interaction-only',
      language: 'es',
      'refresh-expired': 'auto',
      callback: (t: string) => deliverToken(t),
      'expired-callback': () => deliverToken(''),
      'error-callback': () => {
        deliverToken('');
        return true; // deja que Turnstile reintente solo
      },
    });
  };
  const s = document.createElement('script');
  s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onGbTurnstile';
  s.async = true;
  s.dataset.cfTurnstile = '';
  document.head.append(s);
}

/** El pase actual, o espera hasta `ms` a que Turnstile lo entregue. */
function turnstileToken(ms = 12000): Promise<string> {
  if (currentToken) return Promise.resolve(currentToken);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      tokenWaiters = tokenWaiters.filter((fn) => fn !== done);
      resolve('');
    }, ms);
    const done = (t: string) => {
      clearTimeout(timer);
      resolve(t);
    };
    tokenWaiters.push(done);
  });
}
/** Un pase solo sirve una vez: después de usarlo se pide uno nuevo. */
const resetTurnstile = () => {
  currentToken = '';
  if (widgetId !== undefined) turnstile.reset(widgetId);
};

async function legacySend(id: string, data: FormData, resumen: string) {
  if (KEY) {
    const res = await fetch('https://api.web3forms.com/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        access_key: KEY,
        subject: `🍪 Nuevo pedido ${id} · ${data.get('nombre')}`,
        from_name: 'Golden Bites · Pedidos web',
        replyto: data.get('email'),
        Pedido: resumen,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.success === false) throw new Error(json.message || 'send failed');
  } else {
    const subject = encodeURIComponent(`Pedido Golden Bites ${id}`);
    location.href = `mailto:${FALLBACK_EMAIL}?subject=${subject}&body=${encodeURIComponent(resumen)}`;
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function folio() {
  const d = new Date();
  const ymd = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `GB-${ymd}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

export function initOrder() {
  // la lista del pedido puede aparecer en varios pasos (caja y confirmar)
  const lists = [...document.querySelectorAll<HTMLElement>('[data-cart]')];
  const empties = [...document.querySelectorAll<HTMLElement>('[data-cart-empty]')];
  const totalWrap = document.querySelector<HTMLElement>('[data-cart-total]')!;
  const sumEl = document.querySelector<HTMLElement>('[data-cart-sum]')!;
  const form = document.querySelector<HTMLFormElement>('[data-order-form]')!;
  const errEl = document.querySelector<HTMLElement>('[data-error]')!;
  const submit = document.querySelector<HTMLButtonElement>('[data-submit]')!;
  const address = document.querySelector<HTMLElement>('[data-address]')!;
  const done = document.querySelector<HTMLElement>('[data-done]')!;

  /* ------------------------------------------------ código de descuento -- */
  const promoInput = document.querySelector<HTMLInputElement>('[data-promo-input]')!;
  const promoBtn = document.querySelector<HTMLButtonElement>('[data-promo-apply]')!;
  const promoMsg = document.querySelector<HTMLElement>('[data-promo-msg]')!;
  let promo: Discount | null = null;
  /** premio del Golden Club (caja de regalo), va en el mismo campo que los códigos */
  let gift: { code: string; caja: string } | null = null;

  const setPromoMsg = (text: string, kind: 'ok' | 'err' | '' = '') => {
    promoMsg.textContent = text;
    promoMsg.className = `promo__msg${kind ? ` is-${kind}` : ''}`;
  };
  function clearPromo(msg = '', kind: 'ok' | 'err' | '' = '') {
    promo = null;
    gift = null;
    promoBtn.textContent = 'Aplicar';
    promoInput.readOnly = false;
    setPromoMsg(msg, kind);
    renderTotals();
  }

  async function applyPromo() {
    if (promo || gift) {
      // segundo toque = quitar el código
      promoInput.value = '';
      return clearPromo();
    }
    const code = normalizeCode(promoInput.value);
    if (!code) return setPromoMsg('Escribe tu código.', 'err');
    const isGift = isPremioCode(code);
    if (isGift && (form.querySelector<HTMLInputElement>('[name="telefono"]')?.value ?? '').replace(/\D/g, '').length < 10)
      return setPromoMsg('Escribe tu celular arriba: el premio es de la tarjeta de ese número.', 'err');
    // revisión rápida sin servidor: existe y está vigente (los premios solo los revisa el servidor)
    const local = isGift ? ({ ok: true } as const) : checkDiscount(code);
    if (!local.ok) return setPromoMsg(local.error, 'err');
    // ¿ya lo usó este cliente? lo revisa el servidor
    promoBtn.disabled = true;
    setPromoMsg('Revisando…');
    try {
      const res = await fetch('/api/discount', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          codigo: code,
          telefono: form.querySelector<HTMLInputElement>('[name="telefono"]')?.value ?? '',
          email: form.querySelector<HTMLInputElement>('[name="email"]')?.value ?? '',
        }),
      });
      // sin funciones de Cloudflare (astro dev): se acepta con la revisión local
      const out = res.status === 404 || res.status === 405 ? { ok: true } : await res.json().catch(() => ({ ok: false }));
      if (!out.ok) return setPromoMsg(out.error || 'No pudimos revisar tu código. Intenta de nuevo.', 'err');
      promoInput.readOnly = true;
      promoBtn.textContent = 'Quitar';
      if (isGift) {
        gift = { code, caja: out.premio ?? 'caja' };
        promoInput.value = code;
        setPromoMsg(`🎁 ¡Listo! Tu ${gift.caja} de regalo va con este pedido. Te escribimos para elegir sabores.`, 'ok');
        return;
      }
      promo = (local as Extract<typeof local, { d: Discount }>).d;
      promoInput.value = promo.code;
      setPromoMsg(`✓ ¡Listo! ${promo.pct}% de descuento en tus galletas.`, 'ok');
      renderTotals();
    } catch {
      setPromoMsg('No pudimos revisar tu código. Revisa tu conexión.', 'err');
    } finally {
      promoBtn.disabled = false;
    }
  }
  promoBtn.addEventListener('click', applyPromo);
  promoInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      applyPromo();
    }
  });
  // el QR o un enlace pueden traer ?codigo=FIRSTBITE13
  const fromUrl = new URLSearchParams(location.search).get('codigo');
  if (fromUrl && findDiscount(fromUrl)) promoInput.value = normalizeCode(fromUrl);

  /** Descuento actual en pesos (0 si no hay código). */
  const promoAmount = (sub: number) => (promo ? discountAmount(promo, sub) : 0);

  /** Galletas − descuento + envío según la dirección, y la barra de "envío gratis". */
  function renderTotals() {
    const sub = cartTotal();
    const disc = promoAmount(sub);
    const discLabel = document.querySelector<HTMLElement>('[data-cart-disc-label]')!;
    const discEl = document.querySelector<HTMLElement>('[data-cart-disc]')!;
    discLabel.hidden = discEl.hidden = !disc;
    if (promo) {
      discLabel.textContent = `Descuento ${promo.code} (${promo.pct}%)`;
      discEl.textContent = `−${money(disc)}`;
    }
    const home = form.querySelector<HTMLInputElement>('[name="entrega"]:checked')?.value === 'A domicilio';
    const { zone: zoneId, hasPin } = getDelivery();
    const zone = shipping.zones.find((z) => z.id === zoneId);
    const ship = home ? shippingCost(zoneId ?? undefined, sub) : 0;
    document.querySelector('[data-cart-sub]')!.textContent = money(sub);
    document.querySelector('[data-cart-ship]')!.textContent = !home
      ? 'Pick-up · $0'
      : sub >= shipping.freeFrom
        ? 'Gratis 🎉'
        : !hasPin
          ? 'Escribe tu dirección'
          : !zone
            ? 'Fuera de cobertura'
            : money(ship);
    sumEl.textContent = money(sub - disc + ship);

    const left = shipping.freeFrom - sub;
    (document.querySelector('[data-freebar-fill]') as HTMLElement).style.width = `${Math.min(100, (sub / shipping.freeFrom) * 100)}%`;
    document.querySelector('[data-freebar-msg]')!.textContent =
      left > 0 ? `Te faltan ${money(left)} para envío gratis a domicilio 🛵` : '¡Tu envío a domicilio es gratis! 🛵';
  }

  // carga la verificación anti-robots cuando el botón de enviar está a la vista (paso 3)
  const captcha = document.querySelector<HTMLElement>('[data-turnstile]')!;
  new IntersectionObserver(
    ([e], io) => {
      if (!e.isIntersecting) return;
      loadTurnstile(captcha);
      io.disconnect();
    },
    { rootMargin: '400px' },
  ).observe(submit);
  // y en la página de pedido, desde el inicio: así el pase ya está listo al llegar al paso 3
  if (captcha.closest('[data-step]') === null) loadTurnstile(captcha);

  subscribe((cart) => {
    const html = cart
      .map(
        (it) => `<li class="cart__item" data-uid="${it.uid}">
          <span class="cart__thumbs">${[...new Set(it.cookies)]
            .slice(0, 4)
            .map((id) => `<img src="${cookieById(id).img.replace('.webp', '-sm.webp')}" alt="">`)
            .join('')}</span>
          <span><span class="cart__title">${esc(itemTitle(it))}</span><br><span class="cart__desc">${esc(itemSummary(it.cookies))}</span></span>
          <span class="cart__right"><span class="cart__price">${money(priceOf(it.cookies))}</span><button type="button" class="cart__rm" data-rm="${it.uid}">Quitar</button></span>
        </li>`,
      )
      .join('');
    lists.forEach((l) => (l.innerHTML = html));
    empties.forEach((el) => (el.hidden = cart.length > 0));
    totalWrap.hidden = cart.length === 0;
    renderTotals();
  });

  lists.forEach((list) =>
    list.addEventListener('click', (e) => {
      const btn = (e.target as Element).closest<HTMLElement>('[data-rm]');
      if (!btn) return;
      const li = btn.closest('li')!;
      gsap.to(li, { x: 40, opacity: 0, height: 0, padding: 0, duration: 0.35, ease: 'power2.in', onComplete: () => removeItem(btn.dataset.rm!) });
    }),
  );

  /**
   * Revisa los datos del paso 2 (contacto, fecha y ubicación).
   * Marca los campos con error, enfoca el primero y regresa el mensaje, o null si todo está bien.
   */
  function validateDetails(): string | null {
    const fields = [...form.querySelectorAll<HTMLInputElement>('[data-step="entrega"] input, [data-step="entrega"] textarea')];
    const invalid = fields.filter((el) => !el.checkValidity());
    fields.forEach((el) => el.classList.toggle('is-invalid', invalid.includes(el)));
    const fecha = form.querySelector<HTMLInputElement>('[name="fecha"]')!;
    if (fecha.value && (isVacationDay(fecha.value) || fecha.value < fecha.min)) {
      fecha.classList.add('is-invalid');
      fecha.focus();
      return isVacationDay(fecha.value)
        ? `Estamos de vacaciones 🎄 Elige a partir del ${resumeLabel()}.`
        : 'Elige una fecha a partir de mañana.';
    }
    if (invalid.length) {
      invalid[0].focus();
      return 'Revisa los campos marcados.';
    }
    if (form.querySelector<HTMLInputElement>('[name="entrega"]:checked')?.value === 'A domicilio') {
      const d = getDelivery();
      if (!d.hasPin || !d.zone) {
        address.querySelector('[name="calle"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return d.hasPin
          ? 'Esa ubicación está fuera de nuestra zona de entrega. Elige pick-up o escríbenos por WhatsApp.'
          : 'Elige tu calle de la lista o usa tu ubicación.';
      }
    }
    return null;
  }
  const goto = (step: string) => document.dispatchEvent(new CustomEvent('gb:goto', { detail: step }));

  /** Muestra u oculta el mapa según la opción de entrega marcada. */
  function syncEntrega() {
    const home = form.querySelector<HTMLInputElement>('[name="entrega"]:checked')?.value === 'A domicilio';
    address.hidden = !home;
    for (const n of ['calle', 'numero']) address.querySelector<HTMLInputElement>(`[name="${n}"]`)!.required = home;
    if (home) startDeliveryMap(address, renderTotals);
    renderTotals();
  }

  form.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name === 'entrega') syncEntrega();
    if (t.classList.contains('is-invalid') && t.checkValidity()) t.classList.remove('is-invalid');
  });
  // el navegador puede restaurar "A domicilio" al regresar a la página: sincroniza el mapa
  syncEntrega();
  addEventListener('pageshow', syncEntrega);

  // la página se arma al publicar: la fecha mínima y el aviso de vacaciones se calculan con el día de hoy
  const fechaInput = form.querySelector<HTMLInputElement>('[name="fecha"]')!;
  fechaInput.min = minDeliveryDate();
  const vacHint = form.querySelector<HTMLElement>('[data-vacation-hint]');
  if (vacHint) vacHint.hidden = !vacationPending();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.textContent = '';
    const cart = getCart();
    if (!cart.length) {
      goto('caja');
      return;
    }
    // si algo del paso 2 está mal, regresa ahí y lo señala
    if (validateDetails()) {
      goto('entrega');
      return;
    }

    const data = new FormData(form);
    if (data.get('botcheck')) return;
    let id = folio();
    let club: TicketData["club"];
    const lines = cart.map((it, i) => `${i + 1}. ${itemTitle(it)} — ${itemSummary(it.cookies)} — ${money(priceOf(it.cookies))}`);
    const resumen = [
      `Folio: ${id}`,
      '',
      ...lines,
      '',
      `Galletas: ${money(cartTotal(cart))}`,
      promo ? `Descuento ${promo.code}: −${money(promoAmount(cartTotal(cart)))}` : '',
      `Envío: ${document.querySelector('[data-cart-ship]')!.textContent}`,
      `TOTAL: ${document.querySelector('[data-cart-sum]')!.textContent}`,
      '',
      `Nombre: ${data.get('nombre')}`,
      `Teléfono: ${data.get('telefono')}`,
      `Correo: ${data.get('email')}`,
      `Entrega: ${data.get('entrega')}${data.get('entrega') === 'A domicilio' ? ` — ${data.get('direccion')} — https://maps.google.com/?q=${data.get('lat')},${data.get('lng')}` : ''}`,
      `Fecha: ${data.get('fecha')}${data.get('hora') ? ` a las ${data.get('hora')}` : ''}`,
      `Pago: ${data.get('pago')}`,
      data.get('notas') ? `Notas: ${data.get('notas')}` : '',
    ]
      .filter((l) => l !== null)
      .join('\n');

    submit.disabled = true;
    submit.textContent = 'Verificando…';
    try {
      loadTurnstile(captcha);
      const token = await turnstileToken();
      if (!token) {
        errEl.textContent = 'No pudimos completar la verificación de seguridad. Revisa tu conexión y vuelve a intentar.';
        resetTurnstile();
        return;
      }
      submit.textContent = 'Enviando…';
      const res = await fetch('/api/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          items: cart.map((it) => ({ kind: it.kind, boxId: it.kind === 'box' ? it.boxId : undefined, cookies: it.cookies })),
          customer: Object.fromEntries([...data].filter(([k]) => k !== 'botcheck')),
          codigo: promo?.code ?? gift?.code,
        }),
      });
      if (res.status === 404 || res.status === 405) {
        // sin la función de Cloudflare (p. ej. en astro dev): usa el respaldo
        await legacySend(id, data, resumen);
      } else {
        const out = await res.json().catch(() => ({}));
        if (!res.ok || !out.ok) {
          // si el problema es el código, se quita para que pueda enviar sin él
          if (out.field === 'codigo') clearPromo(out.error, 'err');
          errEl.textContent = out.error || 'No pudimos enviar tu pedido. Intenta de nuevo o escríbenos por WhatsApp.';
          resetTurnstile();
          return;
        }
        id = out.folio;
        club = out.club;
        // así "Mi tarjeta" se abre directo en este aparato
        const card = club && new URL(club.url).searchParams.get('t');
        if (card) localStorage.setItem('gb-card', card);
      }
      // copia del pedido para el ticket, antes de vaciar el carrito
      const sub = cartTotal(cart);
      const home = data.get('entrega') === 'A domicilio';
      const ship = home ? shippingCost(getDelivery().zone ?? undefined, sub) : 0;
      showTicket(done, {
        club,
        gift: gift?.caja,
        folio: id,
        items: cart.map((it) => ({ ...it, cookies: [...it.cookies] })),
        subtotal: sub,
        discount: promo ? { label: `Descuento ${promo.code} (${promo.pct}%)`, amount: promoAmount(sub) } : undefined,
        ship,
        shipLabel: home ? (ship ? money(ship) : 'Gratis') : 'Pick-up',
        nombre: String(data.get('nombre') ?? ''),
        email: String(data.get('email') ?? ''),
        entrega: String(data.get('entrega') ?? ''),
        direccion: String(data.get('direccion') ?? ''),
        fecha: String(data.get('fecha') ?? ''),
        hora: String(data.get('hora') ?? ''),
        pago: String(data.get('pago') ?? ''),
      });
      clearCart();
      form.reset();
      promoInput.value = '';
      clearPromo();
      address.hidden = true;
      resetDeliveryMap();
      resetTurnstile();
    } catch {
      errEl.textContent = 'No pudimos enviar tu pedido. Revisa tu conexión e intenta de nuevo.';
    } finally {
      submit.disabled = false;
      submit.textContent = 'Enviar pedido';
    }
  });

  // solo en desarrollo: permite ver el ticket sin enviar un pedido
  if (import.meta.env.DEV) (window as any).__ticket = (t: Parameters<typeof showTicket>[1]) => showTicket(done, t);

  // cerrar el ticket (botón, Esc o clic fuera) y volver al inicio del pedido
  const closeTicket = () => {
    hideTicket(done);
    goto('caja');
  };
  document.querySelector('[data-done-close]')?.addEventListener('click', closeTicket);
  done.addEventListener('click', (e) => {
    if (!(e.target as Element).closest('.done__stage')) closeTicket();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !done.hidden) closeTicket();
  });
  // mantener el foco dentro del ticket mientras está abierto
  done.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const focusables = [...done.querySelectorAll<HTMLElement>('a[href], button, [tabindex="-1"]')].filter((el) => el.offsetParent);
    const firstEl = focusables[0];
    const lastEl = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === firstEl) {
      e.preventDefault();
      lastEl.focus();
    } else if (!e.shiftKey && document.activeElement === lastEl) {
      e.preventDefault();
      firstEl.focus();
    }
  });

  return { validateDetails, form };
}
