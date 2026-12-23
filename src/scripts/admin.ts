/**
 * Panel /admin
 *   Pedidos     tablero por estado (Nuevo → Confirmado → Horneando → Listo); al tocar un pedido se abre su detalle
 *   Calendario  mes con la carga de cada día; a un lado, el día elegido con "Galletas" o "Pedidos"
 *   Métricas    ventas, sabores, semanas y clientes
 *   Tarjetas    las tarjetas del Golden Club de todos los clientes
 */
import { boxes, cookies, shipping } from '../data/menu';
import { isVacationDay } from '../data/vacation';
import { todayHermosillo } from '../data/discounts';
import { nivelDe } from '../data/loyalty';
import { clubIcons } from '../data/clubIcons';

type Item = { kind: 'box'; boxId: string; cookies: string[] } | { kind: 'loose'; cookies: string[] };
type Estado = 'nuevo' | 'confirmado' | 'horneando' | 'listo' | 'entregado' | 'cancelado';
type Pedido = {
  folio: string;
  creado: string;
  estado: Estado;
  pagado: boolean;
  nombre: string;
  telefono: string;
  email: string;
  entrega: string;
  zona: string;
  direccion: string;
  lat: number | null;
  lng: number | null;
  fecha: string;
  hora: string;
  pago: string;
  notas: string;
  codigo: string;
  subtotal: number;
  descuento: number;
  envio: number;
  total: number;
  items: Item[];
  nota_admin: string;
  /** premio canjeado: "Box 3 · REGALO-XXXXXX" */
  premio?: string;
  club_nivel?: number | null;
  club_sellos?: number | null;
  club_token?: string | null;
  /** ya se le mandó el correo de "pedido entregado" */
  correo_entrega?: number;
  /** ya se le mandó el recordatorio de pago */
  correo_pago?: number;
};
type Tarjeta = { tel10: string; token: string; nombre: string; nivel: number; sellos: number; total: number; pedidos: number; ultimo: string | null; premios: number };

/** Cada estado: cómo se ve y qué dice el botón que lleva al siguiente. */
const ST: Record<Estado, { label: string; icon: string; hint: string; next?: Estado; action?: string; toast?: string }> = {
  nuevo: { label: 'Nuevo', icon: '✨', hint: 'Por confirmar con el cliente', next: 'confirmado', action: 'Confirmar' },
  confirmado: { label: 'Confirmado', icon: '📋', hint: 'Listos para hornear', next: 'horneando', action: 'A hornear', toast: 'Pedido confirmado' },
  horneando: { label: 'Horneando', icon: '🔥', hint: 'En el horno ahora', next: 'listo', action: '¡Ya salieron!', toast: 'Al horno' },
  listo: { label: 'Listo', icon: '✅', hint: 'Empacados, por entregar', next: 'entregado', action: 'Entregar', toast: '¡Listo para entregar!' },
  entregado: { label: 'Entregado', icon: '🎁', hint: 'Ya en manos del cliente', toast: 'Entregado · +1 sello Golden Club' },
  cancelado: { label: 'Cancelado', icon: '✕', hint: '', toast: 'Pedido cancelado' },
};
const FLOW: Estado[] = ['nuevo', 'confirmado', 'horneando', 'listo', 'entregado'];
const BOARD: Estado[] = ['nuevo', 'confirmado', 'horneando', 'listo'];

const cookieById = new Map(cookies.map((c) => [c.id, c]));
const boxById = new Map(boxes.map((b) => [b.id, b]));
const zoneName = (id: string) => shipping.zones.find((z) => z.id === id)?.name ?? '';

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
const money = (n: number) => `$${n.toLocaleString('es-MX')}`;
const dayDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
};
const isoOf = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => isoOf(new Date(dayDate(iso).getTime() + n * 864e5));
const longDay = (iso: string) => dayDate(iso).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const shortDay = (iso: string) => dayDate(iso).toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const hour12 = (h: string) => {
  if (!h) return '';
  const [hh, mm] = h.split(':').map(Number);
  return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh >= 12 ? 'p.m.' : 'a.m.'}`;
};
const cookieCount = (p: Pedido) => p.items.reduce((s, it) => s + it.cookies.length, 0);
const boxesText = (p: Pedido) => p.items.map((it) => (it.kind === 'box' ? (boxById.get(it.boxId)?.name ?? 'Caja') : `${it.cookies.length} sueltas`)).join(' + ');
/** "Hoy", "Mañana" o "mié 23 dic" */
function whenLabel(fecha: string) {
  const t = todayHermosillo();
  if (fecha === t) return 'Hoy';
  if (fecha === addDays(t, 1)) return 'Mañana';
  return shortDay(fecha).replace('.', '');
}
const countBy = (ids: string[]) => {
  const n = new Map<string, number>();
  for (const id of ids) n.set(id, (n.get(id) ?? 0) + 1);
  return [...n];
};

/** Galletas por sabor para un grupo de pedidos (sin cancelados). */
function bakeList(list: Pedido[]) {
  return countBy(list.filter((p) => p.estado !== 'cancelado').flatMap((p) => p.items.flatMap((it) => it.cookies))).sort((a, b) => b[1] - a[1]);
}

/* ------------------------------------------------------------------ login */

/** Pantalla de login. Regresa la función que la vuelve a mostrar. */
function initLogin(onIn: () => void) {
  const wrap = document.querySelector<HTMLElement>('[data-login]')!;
  const form = wrap.querySelector<HTMLFormElement>('[data-login-form]')!;
  const msg = wrap.querySelector<HTMLElement>('[data-login-msg]')!;
  const stepEmail = wrap.querySelector<HTMLElement>('[data-login-step="email"]')!;
  const stepCode = wrap.querySelector<HTMLElement>('[data-login-step="code"]')!;
  const emailIn = form.querySelector<HTMLInputElement>('[name="email"]')!;
  const codeIn = form.querySelector<HTMLInputElement>('[name="code"]')!;
  emailIn.value = localStorage.getItem('gb-admin-email') ?? '';

  const post = async (url: string, body: unknown) => {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  const show = (step: 'email' | 'code') => {
    stepEmail.hidden = step !== 'email';
    stepCode.hidden = step !== 'code';
    (step === 'email' ? emailIn : codeIn).focus();
  };
  const busy = (on: boolean) => form.querySelectorAll('button').forEach((b) => (b.disabled = on));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    msg.textContent = '';
    busy(true);
    try {
      if (!stepEmail.hidden) {
        const email = emailIn.value.trim().toLowerCase();
        const r = await post('/api/admin/login', { email });
        if (!r.body.ok) return void (msg.textContent = r.body.error || 'No se pudo mandar el código.');
        localStorage.setItem('gb-admin-email', email);
        wrap.querySelector('[data-login-sent]')!.textContent = `Te mandamos un código a ${email}. Revisa también spam.`;
        codeIn.value = r.body.devCode ?? '';
        show('code');
      } else {
        const r = await post('/api/admin/verify', { email: emailIn.value.trim().toLowerCase(), code: codeIn.value });
        if (!r.body.ok) return void (msg.textContent = r.body.error || 'Ese código no es correcto.');
        wrap.hidden = true;
        onIn();
      }
    } catch {
      msg.textContent = 'Sin conexión. Intenta otra vez.';
    } finally {
      busy(false);
    }
  });
  // al completar 6 dígitos entra solo
  codeIn.addEventListener('input', () => {
    codeIn.value = codeIn.value.replace(/\D/g, '').slice(0, 6);
    if (codeIn.value.length === 6) form.requestSubmit();
  });
  wrap.querySelector('[data-login-back]')!.addEventListener('click', () => {
    msg.textContent = '';
    codeIn.value = '';
    show('email');
  });

  return () => {
    document.querySelector<HTMLElement>('[data-admin]')!.hidden = true;
    wrap.hidden = false;
    show('email');
  };
}

/* ------------------------------------------------------------------ panel */

export async function initAdmin() {
  const found = document.querySelector<HTMLElement>('[data-admin]');
  if (!found) return;
  const root: HTMLElement = found;
  // al entrar se recarga: así todo arranca limpio con la sesión nueva
  const showLogin = initLogin(() => location.reload());
  const me = await fetch('/api/admin/me', { credentials: 'same-origin' }).catch(() => null);
  if (me?.ok) {
    root.hidden = false;
    start();
  } else showLogin();

  document.querySelector('[data-logout]')?.addEventListener('click', async () => {
    await fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => null);
    showLogin();
  });

  function start() {
    const $ = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
    const boardEl = $('[data-board]');
    const boardKpis = $('[data-board-kpis]');
    const jumpEl = $('[data-kb-jump]');
    const gridEl = $('[data-grid]');
    const dayEl = $('[data-day]');
    const monthSumEl = $('[data-month-sum]');
    const metricsEl = $('[data-metrics]');
    const refreshBtn = $('[data-refresh]');
    const sheet = $<HTMLDialogElement>('[data-sheet]');
    const toastsEl = $('[data-toasts]');

    let tab: 'pedidos' | 'calendario' | 'metricas' | 'tarjetas' = (['calendario', 'metricas', 'tarjetas'] as const).find((t) => location.hash === `#${t}`) ?? 'pedidos';
    let vista: 'activos' | 'sinpagar' | 'entregado' | 'cancelado' = 'activos';
    let when: 'todos' | 'hoy' | 'manana' | 'semana' = 'todos';
    let range = 'mes';
    let month = todayHermosillo().slice(0, 7); // AAAA-MM
    let selected = todayHermosillo();
    let dayMode: 'galletas' | 'pedidos' = 'galletas';
    let list: Pedido[] = []; // lo que muestra la pestaña Pedidos
    let monthOrders: Pedido[] = [];
    let openFolio = '';
    const cache = new Map<string, Pedido>();
    const seen = new Set<string>(); // folios ya vistos, para avisar cuando llega uno nuevo
    let firstLoad = true;

    /* ---------- avisos y confirmaciones con el diseño de la página ---------- */
    function toast(title: string, sub = '', opts: { icon?: string; st?: Estado; error?: boolean; action?: { label: string; run: () => void } } = {}) {
      const el = document.createElement('div');
      el.className = `adm-toast ${opts.st ? `st-${opts.st}` : ''} ${opts.error ? 'is-error' : ''}`;
      el.innerHTML = `<span class="adm-toast__icon">${opts.icon ?? '🍪'}</span><span><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>${opts.action ? `<button type="button">${esc(opts.action.label)}</button>` : ''}`;
      const close = () => {
        el.classList.add('is-out');
        setTimeout(() => el.remove(), 260);
      };
      el.querySelector('button')?.addEventListener('click', () => {
        opts.action!.run();
        close();
      });
      toastsEl.append(el);
      raiseToasts();
      while (toastsEl.children.length > 3) toastsEl.firstElementChild!.remove();
      setTimeout(close, opts.action ? 6000 : 3200);
    }

    /** Vuelve a poner los avisos hasta arriba (encima de cualquier ventana abierta). */
    function raiseToasts() {
      try {
        if (toastsEl.matches(':popover-open')) toastsEl.hidePopover();
        if (toastsEl.childElementCount) toastsEl.showPopover();
      } catch {
        /* navegador sin popover: se queda con z-index */
      }
    }

    const askDlg = $<HTMLDialogElement>('[data-ask]');
    function ask(o: { title: string; text: string; yes: string; no?: string; icon?: string; danger?: boolean }): Promise<boolean> {
      askDlg.querySelector('[data-ask-title]')!.textContent = o.title;
      askDlg.querySelector('[data-ask-text]')!.textContent = o.text;
      askDlg.querySelector('[data-ask-icon]')!.textContent = o.icon ?? '🍪';
      askDlg.querySelector('[data-ask-yes]')!.textContent = o.yes;
      askDlg.querySelector('[data-ask-no]')!.textContent = o.no ?? 'Mejor no';
      askDlg.classList.toggle('is-danger', !!o.danger);
      askDlg.returnValue = '';
      askDlg.showModal();
      raiseToasts();
      return new Promise((resolve) => askDlg.addEventListener('close', () => resolve(askDlg.returnValue === 'si'), { once: true }));
    }

    async function api<T>(url: string, init?: RequestInit): Promise<T> {
      const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin' });
      const body = await res.json().catch(() => ({}));
      if (res.status === 401) {
        showLogin();
        throw new Error('Tu sesión venció. Entra otra vez.');
      }
      if (!res.ok || !body.ok) throw new Error(body.error || `Error ${res.status}`);
      return body;
    }

    /* ---------- tablero ---------- */
    async function loadBoard() {
      const { pedidos } = await api<{ pedidos: Pedido[] }>(`/api/admin/orders?vista=${vista}`);
      pedidos.forEach((p) => cache.set(p.folio, p));
      if (vista === 'activos') {
        const nuevos = pedidos.filter((p) => !seen.has(p.folio));
        if (!firstLoad) for (const p of nuevos.filter((x) => x.estado === 'nuevo')) toast(`Nuevo pedido de ${p.nombre.split(' ')[0]}`, `${cookieCount(p)} galletas · ${money(p.total)} · ${whenLabel(p.fecha)}`, { icon: '🔔', st: 'nuevo', action: { label: 'Ver', run: () => openSheet(p.folio) } });
        pedidos.forEach((p) => seen.add(p.folio));
        firstLoad = false;
        setNewCount(pedidos.filter((p) => p.estado === 'nuevo').length);
      }
      list = pedidos;
      renderBoard();
    }

    function inWhen(p: Pedido) {
      const t = todayHermosillo();
      if (when === 'hoy') return p.fecha === t;
      if (when === 'manana') return p.fecha === addDays(t, 1);
      if (when === 'semana') return p.fecha <= addDays(t, 6);
      return true;
    }

    function renderBoard() {
      const t = todayHermosillo();
      const shown = list.filter(inWhen);
      // números de arriba (siempre de todo lo pendiente)
      if (vista === 'activos') {
        const hoy = list.filter((p) => p.fecha === t);
        const horno = list.filter((p) => p.estado === 'horneando');
        const late = list.filter((p) => p.fecha < t);
        const unpaid = list.filter((p) => !p.pagado);
        boardKpis.innerHTML = `
          <div class="adm-stat adm-stat--accent"><small>Para hoy</small><strong>${hoy.length} ${hoy.length === 1 ? 'pedido' : 'pedidos'}</strong><span>${hoy.reduce((s, p) => s + cookieCount(p), 0)} galletas</span></div>
          <div class="adm-stat"><small>Por hacer</small><strong>${list.length}</strong><span>${list.reduce((s, p) => s + cookieCount(p), 0)} galletas en total</span></div>
          <div class="adm-stat ${horno.length ? 'adm-stat--fire' : ''}"><small>🔥 En el horno</small><strong>${horno.length}</strong><span>${horno.length ? horno.map((p) => p.nombre.split(' ')[0]).join(', ') : 'nada horneándose'}</span></div>
          <div class="adm-stat"><small>Por cobrar</small><strong>${money(unpaid.reduce((s, p) => s + p.total, 0))}</strong><span>${unpaid.length} sin pagar${late.length ? ` · ⚠️ ${late.length} atrasados` : ''}</span></div>`;
      } else if (vista === 'sinpagar') {
        const debe = shown.filter((p) => p.estado === 'entregado');
        const sum = (ps: Pedido[]) => money(ps.reduce((s, p) => s + p.total, 0));
        boardKpis.innerHTML = `
          <div class="adm-stat adm-stat--accent"><small>Por cobrar</small><strong>${sum(shown)}</strong><span>${shown.length} ${shown.length === 1 ? 'pedido' : 'pedidos'} sin pagar</span></div>
          <div class="adm-stat"><small>Ya entregados</small><strong>${sum(debe)}</strong><span>${debe.length} sin pagar</span></div>`;
      } else {
        const tot = shown.reduce((s, p) => s + p.total, 0);
        boardKpis.innerHTML = `
          <div class="adm-stat"><small>${vista === 'entregado' ? 'Entregados' : 'Cancelados'}</small><strong>${shown.length}</strong><span>últimos 300</span></div>
          <div class="adm-stat"><small>Monto</small><strong>${money(tot)}</strong><span>${shown.reduce((s, p) => s + cookieCount(p), 0)} galletas</span></div>`;
      }

      if (vista !== 'activos') {
        jumpEl.innerHTML = '';
        boardEl.innerHTML = shown.length
          ? `<div class="kb-list adm-scroll ${vista === 'sinpagar' ? 'is-debt' : ''}">${shown
              .map(
                (p) => `<button type="button" class="kb-row st-${p.estado}" data-open="${esc(p.folio)}">
                  <small>${esc(whenLabel(p.fecha))}${p.hora ? ` · ${hour12(p.hora)}` : ''}</small>
                  <b>${esc(p.nombre)}</b>
                  <small>${esc(boxesText(p))}</small>
                  ${vista === 'sinpagar' ? `<span class="adm-pill">${ST[p.estado].icon} ${ST[p.estado].label}</span>` : p.pagado ? '<span class="adm-tag adm-tag--ok">✓ Pagado</span>' : '<span class="adm-tag">Sin pagar</span>'}
                  <strong>${money(p.total)}</strong>
                </button>`,
              )
              .join('')}</div>`
          : `<p class="adm-empty">${vista === 'sinpagar' ? 'Todo está pagado 🎉' : 'Nada por aquí todavía.'}</p>`;
        return;
      }

      const cols = BOARD.map((e) => ({ e, ps: shown.filter((p) => p.estado === e) }));
      jumpEl.innerHTML = cols.map(({ e, ps }) => `<button type="button" class="st-${e}" data-jump="${e}">${ST[e].icon} ${ST[e].label} <b>${ps.length}</b></button>`).join('');
      boardEl.innerHTML = `<div class="kb">${cols
        .map(
          ({ e, ps }) => `
          <section class="kb-col st-${e}" data-col="${e}">
            <header class="kb-col__head">
              <span class="kb-col__icon">${ST[e].icon}</span>
              <h3 class="kb-col__title">${ST[e].label}<small>${ps.length ? `${ps.reduce((s, p) => s + cookieCount(p), 0)} galletas` : ST[e].hint}</small></h3>
              <span class="kb-col__count">${ps.length}</span>
            </header>
            <div class="kb-col__list adm-scroll">
              ${ps.length ? ps.map(kbCard).join('') : `<p class="kb-col__empty">${e === 'nuevo' ? 'Sin pedidos nuevos 🎉' : 'Arrastra un pedido aquí'}</p>`}
            </div>
          </section>`,
        )
        .join('')}</div>`;
      // en celular, arrancar en la primera columna que tenga pedidos
      if (matchMedia('(max-width: 767px)').matches && !boardEl.dataset.positioned) {
        boardEl.dataset.positioned = '1';
        const first = cols.find((c) => c.ps.length);
        if (first) requestAnimationFrame(() => {
          const kb = boardEl.querySelector<HTMLElement>('.kb')!;
          const col = boardEl.querySelector<HTMLElement>(`[data-col="${first.e}"]`)!;
          kb.scrollLeft = col.offsetLeft - kb.offsetLeft - 12;
        });
      }
    }

    function kbCard(p: Pedido) {
      const t = todayHermosillo();
      const late = p.fecha < t;
      return `
        <article class="kb-card st-${p.estado} ${late ? 'is-late' : ''}" data-open="${esc(p.folio)}" tabindex="0" style="view-transition-name: c-${p.folio.replace(/[^\w-]/g, '')}">
          <div class="kb-card__top"><h4 class="kb-card__name">${esc(p.nombre)}</h4><span class="kb-card__total">${money(p.total)}</span></div>
          <p class="kb-card__what">${esc(boxesText(p))} · ${cookieCount(p)} 🍪</p>
          <div class="kb-card__tags">
            <span class="adm-tag ${late ? 'adm-tag--late' : p.fecha === t ? 'adm-tag--today' : ''}">${late ? '⚠️ ' : '📅 '}${esc(whenLabel(p.fecha))}${p.hora ? ` · ${hour12(p.hora)}` : ''}</span>
            <span class="adm-tag">${p.entrega === 'A domicilio' ? '🛵 Domicilio' : '🛍️ Pick-up'}</span>
            ${p.pagado ? '<span class="adm-tag adm-tag--ok">✓ Pagado</span>' : ''}
            ${p.notas ? '<span class="adm-tag">💬 Nota</span>' : ''}
            ${p.premio ? `<span class="adm-tag adm-tag--gift">🎁 ${esc(p.premio.split(' · ')[0])} de regalo</span>` : ''}
          </div>
        </article>`;
    }

    function setNewCount(n: number) {
      const b = $('[data-new-count]');
      b.textContent = String(n);
      b.hidden = !n;
      document.title = `${n ? `(${n}) ` : ''}Panel · Golden Bites`;
    }

    /* ---------- calendario ---------- */
    function monthRange() {
      const [y, m] = month.split('-').map(Number);
      const first = new Date(Date.UTC(y, m - 1, 1, 12));
      const start = new Date(first);
      start.setUTCDate(1 - ((first.getUTCDay() + 6) % 7)); // lunes antes del día 1
      const last = new Date(Date.UTC(y, m, 0, 12));
      const end = new Date(last);
      end.setUTCDate(last.getUTCDate() + ((7 - last.getUTCDay()) % 7)); // domingo después del último
      return { first, start, end };
    }

    async function loadMonth() {
      const { start, end } = monthRange();
      const { pedidos } = await api<{ pedidos: Pedido[] }>(`/api/admin/orders?from=${isoOf(start)}&to=${isoOf(end)}`);
      pedidos.forEach((p) => cache.set(p.folio, p));
      monthOrders = pedidos;
      renderMonth();
    }

    function renderMonth() {
      const { first, start, end } = monthRange();
      $('[data-month-label]').textContent = first.toLocaleDateString('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' });
      const byDay = new Map<string, Pedido[]>();
      for (const p of monthOrders) byDay.set(p.fecha, [...(byDay.get(p.fecha) ?? []), p]);
      const today = todayHermosillo();
      const inMonth = monthOrders.filter((p) => p.fecha.slice(0, 7) === month);
      const maxG = Math.max(1, ...[...byDay].filter(([d]) => d.slice(0, 7) === month).map(([, ps]) => ps.reduce((s, p) => s + cookieCount(p), 0)));
      const cells: string[] = [];
      for (const d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
        const iso = isoOf(d);
        const ps = byDay.get(iso) ?? [];
        const g = ps.reduce((s, p) => s + cookieCount(p), 0);
        const cls = ['adm-cal__day', iso.slice(0, 7) !== month && 'is-out', iso === today && 'is-today', ps.length && 'has-orders', isVacationDay(iso) && 'is-vac'].filter(Boolean).join(' ');
        cells.push(`
          <button type="button" class="${cls}" style="--heat:${(g / maxG).toFixed(2)}" data-date="${iso}" aria-pressed="${iso === selected}" aria-label="${longDay(iso)}: ${ps.length} pedidos, ${g} galletas">
            <span class="adm-cal__n">${d.getUTCDate()}</span>
            ${ps.length ? `<span class="adm-cal__big">${g}<small>🍪</small></span><span class="adm-cal__dots">${ps.slice(0, 12).map((p) => `<i class="st-${p.estado}"></i>`).join('')}</span>` : ''}
          </button>`);
      }
      gridEl.style.setProperty('--weeks', String(cells.length / 7));
      gridEl.innerHTML = cells.join('');

      const ventas = inMonth.reduce((s, p) => s + p.total, 0);
      const gall = inMonth.reduce((s, p) => s + cookieCount(p), 0);
      const porCobrar = inMonth.filter((p) => !p.pagado);
      const pendientes = inMonth.filter((p) => BOARD.includes(p.estado));
      monthSumEl.innerHTML = `
        <div class="adm-stat adm-stat--accent"><small>Pedidos del mes</small><strong>${inMonth.length}</strong><span>${pendientes.length} por entregar</span></div>
        <div class="adm-stat"><small>Galletas</small><strong>${gall}</strong><span>en el mes</span></div>
        <div class="adm-stat"><small>Ventas</small><strong>${money(ventas)}</strong><span>sin cancelados</span></div>
        <div class="adm-stat"><small>Por cobrar</small><strong>${money(porCobrar.reduce((s, p) => s + p.total, 0))}</strong><span>${porCobrar.length} sin marcar pagado</span></div>`;
      renderDay();
    }

    function renderDay() {
      const ps = monthOrders.filter((p) => p.fecha === selected);
      const bake = bakeList(ps);
      const total = bake.reduce((s, [, n]) => s + n, 0);
      const maxN = Math.max(1, ...bake.map(([, n]) => n));
      const boxCount = countBy(ps.flatMap((p) => p.items.map((it) => (it.kind === 'box' ? (boxById.get(it.boxId)?.name ?? 'Caja') : 'Sueltas'))));
      const pick = ps.filter((p) => p.entrega !== 'A domicilio').length;
      const paid = ps.filter((p) => p.pagado).length;
      const body = !ps.length
        ? `<p class="cal-empty">${isVacationDay(selected) ? 'Vacaciones 🎄' : 'Día libre 🍪'}</p>`
        : dayMode === 'galletas'
          ? `<h4>Por hornear</h4>
             <ul class="bake">${bake
               .map(([id, n]) => {
                 const c = cookieById.get(id);
                 return `<li><img src="${c?.img ?? ''}" alt="" loading="lazy" /><span>${esc(c?.name ?? id)}</span><strong>${n}</strong><span class="bar"><i style="width:${(n / maxN) * 100}%"></i></span></li>`;
               })
               .join('')}</ul>
             <h4>Para armar</h4>
             <div class="cal-boxes">${boxCount.map(([k, n]) => `<span>${n}× ${esc(k)}</span>`).join('')}</div>`
          : `<div class="cal-orders">${ps
              .map(
                (p) => `<button type="button" class="cal-order st-${p.estado}" data-open="${esc(p.folio)}">
                  <span class="cal-order__time">${p.hora ? hour12(p.hora) : 'Sin hora'}</span>
                  <span class="cal-order__who"><b>${esc(p.nombre)}</b><small>${p.entrega === 'A domicilio' ? '🛵' : '🛍️'} ${esc(boxesText(p))}</small></span>
                  <span class="cal-order__end"><strong>${money(p.total)}</strong><span class="adm-pill st-${p.estado}">${ST[p.estado].icon} ${ST[p.estado].label}</span></span>
                </button>`,
              )
              .join('')}</div>`;
      dayEl.innerHTML = `
        <div class="cal-day__head">
          <h3>${longDay(selected)}</h3>
          <p>${ps.length ? `${ps.length} ${ps.length === 1 ? 'pedido' : 'pedidos'} · ${total} galletas` : 'Sin pedidos'}</p>
          ${ps.length ? `<div class="cal-day__chips"><span>🛍️ ${pick} pick-up</span><span>🛵 ${ps.length - pick} domicilio</span><span>${money(ps.reduce((s, p) => s + p.total, 0))}</span><span>✓ ${paid}/${ps.length} pagados</span></div>` : ''}
        </div>
        ${ps.length ? `<div class="adm-seg" role="radiogroup" aria-label="Ver"><button type="button" data-daymode="galletas" aria-pressed="${dayMode === 'galletas'}">🍪 Galletas</button><button type="button" data-daymode="pedidos" aria-pressed="${dayMode === 'pedidos'}">🧾 Pedidos (${ps.length})</button></div>` : ''}
        <div class="cal-day__body adm-scroll">${body}</div>`;
    }

    /* ---------- detalle de un pedido ---------- */
    function sheetHtml(p: Pedido) {
      const st = ST[p.estado];
      const next = st.next;
      const phone = p.telefono.replace(/\D/g, '');
      const wa = `https://wa.me/${phone.length === 10 ? '52' + phone : phone}?text=${encodeURIComponent(`Hola ${p.nombre.split(' ')[0]}, te escribo de Golden Bites por tu pedido ${p.folio} 🍪`)}`;
      const maps =
        p.entrega === 'A domicilio'
          ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.direccion ? `${p.direccion.replace(/\s*\(.*\)\s*$/, '')}, Hermosillo, Sonora` : `${p.lat},${p.lng}`)}`
          : '';
      const idx = FLOW.indexOf(p.estado);
      const late = BOARD.includes(p.estado) && p.fecha < todayHermosillo();
      return `
        <header class="sh-head st-${p.estado}">
          <small>${esc(p.folio)} · ${st.icon} ${st.label.toUpperCase()}</small>
          <h2>${esc(p.nombre)}</h2>
          <p>${late ? '⚠️ ' : ''}${esc(longDay(p.fecha))}${p.hora ? ` · ${hour12(p.hora)}` : ''}</p>
          <button type="button" class="sh-close" data-close aria-label="Cerrar">×</button>
        </header>
        <div class="sh-body adm-scroll">
          ${
            p.estado === 'cancelado'
              ? `<button type="button" class="sh-next" style="--to: var(--st-confirmado)" data-set="confirmado">↺ Reactivar pedido</button>`
              : `<div class="sh-steps">${FLOW.map(
                  (e, i) => `<button type="button" class="sh-step st-${e} ${i < idx ? 'is-done' : ''} ${i === idx ? 'is-now' : ''}" data-set="${e}" ${i === idx ? 'aria-current="step"' : ''}><i>${ST[e].icon}</i>${ST[e].label}</button>`,
                ).join('')}</div>
                 ${next ? `<button type="button" class="sh-next" style="--to: var(--st-${next})" data-set="${next}">${ST[next].icon} ${st.action}</button>` : ''}`
          }
          <div class="sh-card">
            <ul class="sh-items">${p.items
              .map(
                (it) => `<li><b>${it.kind === 'box' ? esc(boxById.get(it.boxId)?.name ?? 'Caja') : 'Galletas sueltas'}</b>
                  <div class="sh-flavors">${countBy(it.cookies)
                    .map(([id, n]) => `<span><img src="${cookieById.get(id)?.img ?? ''}" alt="" loading="lazy" />${n}× ${esc(cookieById.get(id)?.name ?? id)}</span>`)
                    .join('')}</div></li>`,
              )
              .join('')}</ul>
            <div class="sh-sum">
              <div><span>Galletas (${cookieCount(p)})</span><span>${money(p.subtotal)}</span></div>
              ${p.descuento ? `<div><span>Código ${esc(p.codigo)}</span><span>−${money(p.descuento)}</span></div>` : ''}
              ${p.entrega === 'A domicilio' ? `<div><span>Envío</span><span>${p.envio ? money(p.envio) : 'Gratis'}</span></div>` : ''}
              <div class="tot"><span>Total</span><b>${money(p.total)}</b></div>
            </div>
          </div>
          <label class="sh-paid"><input type="checkbox" data-paid ${p.pagado ? 'checked' : ''} /><span class="sw"></span><span>${p.pagado ? 'Pagado' : 'Sin pagar'}<small>${esc(p.pago)}</small></span></label>
          <div class="sh-card sh-facts">
            <div><small>Entrega</small><b>${p.entrega === 'A domicilio' ? `🛵 A domicilio${p.zona ? ` · ${esc(zoneName(p.zona))}` : ''}` : '🛍️ Pick-up'}</b></div>
            <div><small>Pago</small><b>${esc(p.pago)}</b></div>
            ${p.entrega === 'A domicilio' && p.direccion ? `<div class="wide"><small>Dirección</small><b>📍 ${esc(p.direccion)}</b></div>` : ''}
            <div><small>Teléfono</small><b>${esc(p.telefono)}</b></div>
            <div><small>Correo</small><b>${esc(p.email || '—')}</b></div>
            <button type="button" class="sh-edit wide" data-edit-open>✏️ Editar datos</button>
          </div>
          ${p.notas ? `<p class="sh-note">💬 ${esc(p.notas)}</p>` : ''}
          ${p.premio ? `<p class="sh-gift">🎁 <b>Premio Golden Club:</b> ${esc(p.premio.split(' · ')[0])} de regalo (no está en el total ni en la lista de horneado). Pregúntale los sabores.<small>${esc(p.premio.split(' · ')[1] ?? '')}</small></p>` : ''}
          ${
            p.club_token
              ? `<a class="sh-club" href="/tarjeta/?t=${esc(p.club_token)}" target="_blank" rel="noopener">
                  <span class="sh-club__icon">${clubIcons[nivelDe(p.club_nivel ?? 1).icono]}</span>
                  <span><small>Golden Club · Nivel ${esc(nivelDe(p.club_nivel ?? 1).nombre)}</small><b>${p.club_sellos} de ${nivelDe(p.club_nivel ?? 1).meta} sellos · siguiente: ${esc(nivelDe(p.club_nivel ?? 1).premioNombre)}</b></span>
                  <span>→</span>
                </a>`
              : ''
          }
          ${p.correo_pago && !p.pagado ? '<p class="sh-note">✉️ Ya se le mandó el recordatorio de pago. Al marcarlo pagado le llega el de gracias.</p>' : ''}
          ${p.correo_entrega ? '<p class="sh-note">✉️ Ya se le mandó su correo de agradecimiento con su tarjeta.</p>' : ''}
          <div class="sh-contact">
            <a href="${wa}" target="_blank" rel="noopener"><span>💬</span>WhatsApp</a>
            <a href="tel:${esc(phone)}"><span>📞</span>Llamar</a>
            ${maps ? `<a href="${maps}" target="_blank" rel="noopener"><span>🗺️</span>Mapa</a>` : ''}
            ${p.email ? `<a href="mailto:${esc(p.email)}"><span>✉️</span>Correo</a>` : ''}
          </div>
          <div>
            <span class="sh-label">Nota interna (solo la ven ustedes)</span>
            <textarea data-nota placeholder="Ej. ya confirmó por WhatsApp, quiere moño rosa…">${esc(p.nota_admin)}</textarea>
          </div>
          <div class="sh-foot">
            <span>Pedido el ${new Date(p.creado).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Hermosillo' })}</span>
            ${p.estado !== 'cancelado' ? '<button type="button" class="sh-danger" data-cancel>Cancelar pedido</button>' : ''}
          </div>
        </div>`;
    }

    function openSheet(folio: string) {
      const p = cache.get(folio);
      if (!p) return;
      openFolio = folio;
      sheet.className = 'adm-sheet';
      sheet.innerHTML = sheetHtml(p);
      if (!sheet.open) sheet.showModal();
      raiseToasts();
      sheet.querySelector<HTMLElement>('.sh-body')!.scrollTop = 0;
    }
    function closeSheet() {
      if (!sheet.open) return;
      sheet.classList.add('is-closing');
      setTimeout(() => {
        sheet.close();
        sheet.classList.remove('is-closing');
        openFolio = '';
      }, 200);
    }
    sheet.addEventListener('click', (e) => {
      if (e.target === sheet) closeSheet(); // tocar fuera del panel
    });
    sheet.addEventListener('cancel', (e) => {
      e.preventDefault();
      closeSheet();
    });

    /* ---------- cambios a un pedido ---------- */
    const animate = (fn: () => void) => {
      const d = document as Document & { startViewTransition?: (cb: () => void) => unknown };
      if (d.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) d.startViewTransition(fn);
      else fn();
    };

    function applyLocal(pedido: Pedido) {
      cache.set(pedido.folio, pedido);
      monthOrders = monthOrders.map((p) => (p.folio === pedido.folio ? pedido : p));
      list = list.map((p) => (p.folio === pedido.folio ? pedido : p));
      // en "Por hacer" lo entregado o cancelado sale del tablero
      if (vista === 'activos') list = list.filter((p) => BOARD.includes(p.estado));
      else if (vista === 'sinpagar') list = list.filter((p) => !p.pagado && p.estado !== 'cancelado');
      else list = list.filter((p) => p.estado === vista);
      if (tab === 'pedidos') {
        renderBoard();
        if (vista === 'activos') setNewCount(list.filter((p) => p.estado === 'nuevo').length);
      }
      if (tab === 'calendario') renderMonth();
      if (openFolio === pedido.folio && sheet.open) {
        const body = sheet.querySelector<HTMLElement>('.sh-body');
        const top = body?.scrollTop ?? 0;
        sheet.innerHTML = sheetHtml(pedido);
        sheet.querySelector<HTMLElement>('.sh-body')!.scrollTop = top;
      }
    }

    /** Qué correo está por salirle al cliente (cada uno sale una sola vez). */
    const mailNote = (p: Pedido) => (p.pagado ? (p.correo_entrega ? '' : ' · le llegará su correo de gracias') : p.correo_pago ? '' : ' · le llegará el recordatorio de pago');

    async function patch(folio: string, body: Partial<Pick<Pedido, 'estado' | 'pagado' | 'nota_admin'>>, quiet = false) {
      const before = cache.get(folio);
      if (!before) return;
      // se ve al instante; si el servidor falla, se regresa
      animate(() => applyLocal({ ...before, ...body } as Pedido));
      if (body.estado) {
        const card = () => root.querySelector<HTMLElement>(`.kb-card[data-open="${CSS.escape(folio)}"]`);
        requestAnimationFrame(() => card()?.classList.add('is-pop'));
      }
      try {
        const { pedido } = await api<{ pedido: Pedido }>(`/api/admin/orders?folio=${encodeURIComponent(folio)}`, { method: 'PATCH', body: JSON.stringify(body) });
        applyLocal(pedido);
        if (quiet) return;
        const name = pedido.nombre.split(' ')[0];
        if (body.estado) {
          const info = ST[body.estado];
          const correo = body.estado === 'entregado' ? mailNote(pedido) : '';
          toast(`${info.toast ?? info.label}`, `${name} · ${boxesText(pedido)}${correo}`, {
            icon: info.icon,
            st: body.estado,
            action: before.estado !== body.estado ? { label: 'Deshacer', run: () => patch(folio, { estado: before.estado }, true) } : undefined,
          });
        } else if (body.pagado !== undefined) toast(body.pagado ? 'Marcado como pagado' : 'Marcado sin pagar', `${name} · ${money(pedido.total)}${body.pagado && pedido.estado === 'entregado' ? mailNote(pedido) : ''}`, { icon: body.pagado ? '💸' : '↺', st: body.pagado ? 'listo' : undefined });
        else if (body.nota_admin !== undefined) toast('Nota guardada', name, { icon: '📝' });
      } catch (e) {
        animate(() => applyLocal(before));
        toast('No se guardó el cambio', (e as Error).message, { icon: '!', error: true });
      }
    }

    /* ---------- corregir datos del cliente ---------- */
    const editDlg = $<HTMLDialogElement>('[data-edit]');
    const editForm = $<HTMLFormElement>('[data-edit-form]');
    const editMsg = $('[data-edit-msg]');
    const editIn = (k: string) => editForm.elements.namedItem(k) as HTMLInputElement;
    const EDITABLE = ['nombre', 'telefono', 'email', 'direccion'] as const;
    let editFolio = '';

    function openEdit(p: Pedido) {
      editFolio = p.folio;
      editMsg.textContent = '';
      for (const k of EDITABLE) editIn(k).value = p[k];
      $('[data-edit-dir]').hidden = p.entrega !== 'A domicilio';
      editDlg.showModal();
      raiseToasts();
    }
    $('[data-edit-close]').addEventListener('click', () => editDlg.close());
    editForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const before = cache.get(editFolio);
      if (!before) return;
      const body: Record<string, string> = {};
      for (const k of EDITABLE) if (editIn(k).value.trim() !== before[k]) body[k] = editIn(k).value.trim();
      if (!Object.keys(body).length) return editDlg.close();
      const url = `/api/admin/orders?folio=${encodeURIComponent(before.folio)}`;
      const btns = editForm.querySelectorAll('button');
      editMsg.textContent = '';
      btns.forEach((b) => (b.disabled = true));
      let pedido: Pedido;
      try {
        pedido = (await api<{ pedido: Pedido }>(url, { method: 'PATCH', body: JSON.stringify(body) })).pedido;
      } catch (err) {
        editMsg.textContent = (err as Error).message;
        return;
      } finally {
        btns.forEach((b) => (b.disabled = false));
      }
      editDlg.close();
      applyLocal(pedido);
      const name = pedido.nombre.split(' ')[0];
      toast('Datos guardados', name, { icon: '✏️' });
      // ya entregado y con otro correo: el que le tocaba no le llegó, se ofrece mandarlo
      if (pedido.estado !== 'entregado' || pedido.email === before.email) return;
      const cual = pedido.pagado ? 'el correo de gracias con su tarjeta' : 'el recordatorio de pago';
      const ok = await ask({ title: '¿Mandarle su correo?', text: `Este pedido ya está entregado. ¿Le mandamos ${cual} a ${pedido.email}?`, yes: 'Sí, mandar', icon: '✉️' });
      if (!ok) return;
      try {
        applyLocal((await api<{ pedido: Pedido }>(url, { method: 'PATCH', body: JSON.stringify({ reenviar: true }) })).pedido);
        toast('Correo enviado', pedido.email, { icon: '✉️' });
      } catch (err) {
        toast('No se mandó el correo', (err as Error).message, { icon: '!', error: true });
      }
    });

    async function setEstado(folio: string, to: Estado) {
      const p = cache.get(folio);
      if (!p || p.estado === to) return;
      if (to === 'entregado' && !p.pagado) {
        const ok = await ask({ title: '¿Entregar sin pago?', text: `El pedido de ${p.nombre.split(' ')[0]} no está marcado como pagado. Le llegará un correo recordándole el pago.`, yes: 'Sí, entregar', icon: '💸' });
        if (!ok) return;
      }
      patch(folio, { estado: to });
    }

    /* ---------- métricas ---------- */
    type Metrics = {
      resumen: Record<string, number>;
      galletas: { galleta: string; n: number; pedidos: number }[];
      clientes: { nombre: string; telefono: string; pedidos: number; total: number; galletas: number; ultimo: string }[];
      dias: { fecha: string; pedidos: number; ventas: number; galletas: number }[];
      cajas: { caja: string; n: number }[];
      pagos: { pago: string; n: number; total: number }[];
    };
    function rangeDates(): { from?: string; to?: string; label: string } {
      const today = todayHermosillo();
      const [y, m] = today.split('-').map(Number);
      if (range === 'mes') return { from: `${today.slice(0, 7)}-01`, to: isoOf(new Date(Date.UTC(y, m, 0, 12))), label: 'este mes' };
      if (range === 'pasado') {
        const f = new Date(Date.UTC(y, m - 2, 1, 12));
        return { from: isoOf(f), to: isoOf(new Date(Date.UTC(y, m - 1, 0, 12))), label: f.toLocaleDateString('es-MX', { month: 'long', timeZone: 'UTC' }) };
      }
      if (range === '30') return { from: addDays(today, -29), to: today, label: 'los últimos 30 días' };
      return { label: 'todo el tiempo' };
    }
    async function loadMetrics() {
      const r = rangeDates();
      const qs = r.from ? `?from=${r.from}&to=${r.to}` : '';
      renderMetrics(await api<Metrics>(`/api/admin/metrics${qs}`), r.label);
    }
    const hbars = (rows: { label: string; value: number; sub?: string; img?: string }[]) => {
      const max = Math.max(1, ...rows.map((r) => r.value));
      return `<ul class="adm-hbars">${rows
        .map(
          (r) => `<li class="${r.img ? '' : 'no-img'}">${r.img ? `<img src="${r.img}" alt="" loading="lazy" />` : ''}
            <span class="lbl">${esc(r.label)}</span><span class="val">${r.value}${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</span>
            <span class="track"><i style="width:${(r.value / max) * 100}%"></i></span></li>`,
        )
        .join('')}</ul>`;
    };
    function weeks(dias: Metrics['dias']) {
      const w = new Map<string, { ventas: number; pedidos: number; galletas: number }>();
      for (const d of dias) {
        const dt = dayDate(d.fecha);
        dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
        const k = isoOf(dt);
        const cur = w.get(k) ?? { ventas: 0, pedidos: 0, galletas: 0 };
        w.set(k, { ventas: cur.ventas + d.ventas, pedidos: cur.pedidos + d.pedidos, galletas: cur.galletas + (d.galletas ?? 0) });
      }
      // semanas sin ventas también aparecen (en cero), para no esconder huecos
      const keys = [...w.keys()].sort();
      if (keys.length) for (let k = keys[0]; k <= keys[keys.length - 1]; k = addDays(k, 7)) if (!w.has(k)) w.set(k, { ventas: 0, pedidos: 0, galletas: 0 });
      return [...w].sort(([a], [b]) => a.localeCompare(b)).slice(-12);
    }
    function renderMetrics(m: Metrics, label: string) {
      const r = m.resumen;
      if (!r.pedidos) {
        metricsEl.innerHTML = `<p class="adm-empty">Todavía no hay pedidos en ${esc(label)}.</p>`;
        return;
      }
      const gTotal = m.galletas.reduce((s, g) => s + g.n, 0);
      const ws = weeks(m.dias);
      const maxW = Math.max(1, ...ws.map(([, v]) => v.ventas));
      const dm = (iso: string) => dayDate(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', timeZone: 'UTC' });
      const top = m.galletas[0];
      metricsEl.innerHTML = `
        <div class="adm-kpis">
          <div class="adm-stat adm-stat--accent"><small>Ventas</small><strong>${money(r.ventas)}</strong><span>${esc(label)}</span></div>
          <div class="adm-stat"><small>Pedidos</small><strong>${r.pedidos}</strong><span>${r.clientes} clientes</span></div>
          <div class="adm-stat"><small>Ticket promedio</small><strong>${money(Math.round(r.ventas / r.pedidos))}</strong><span>por pedido</span></div>
          <div class="adm-stat"><small>Galletas</small><strong>${gTotal}</strong><span>${(gTotal / r.pedidos).toFixed(1)} por pedido</span></div>
          <div class="adm-stat"><small>Por cobrar</small><strong>${money(r.por_cobrar)}</strong><span>${r.sin_pagar} sin marcar pagado</span></div>
        </div>
        <div class="adm-chips">
          <span>⭐ La favorita: ${esc(cookieById.get(top?.galleta)?.name ?? '—')}</span>
          <span>🛵 ${Math.round((r.domicilio / r.pedidos) * 100)}% a domicilio</span>
          <span>🏷️ ${r.con_codigo} con código · −${money(r.descuentos)}</span>
          <span>🚚 ${money(r.envios)} de envíos</span>
        </div>
        <div class="mx-grid">
          <section class="adm-box mx-gal">
            <h3>Galletas más pedidas</h3>
            <p>Cuántas se vendieron de cada sabor</p>
            <div class="adm-scroll">${hbars(m.galletas.map((g) => ({ label: cookieById.get(g.galleta)?.name ?? g.galleta, value: g.n, sub: `${Math.round((g.n / gTotal) * 100)}%`, img: cookieById.get(g.galleta)?.img })))}</div>
          </section>
          <section class="adm-box mx-sem">
            <h3>Ventas por semana</h3>
            <p>Por día de entrega · pasa el dedo o el mouse por cada barra</p>
            <div class="adm-weeks">${ws
              .map(([k, v]) => {
                const h = Math.max(2, (v.ventas / maxW) * 100);
                return `<div class="adm-week ${v.ventas === maxW ? 'is-max' : ''}" tabindex="0" style="--h:${h}%" data-tip="Semana del ${dm(k)}&#10;${money(v.ventas)} · ${v.pedidos} ped. · ${v.galletas} gall." aria-label="Semana del ${dm(k)}: ${money(v.ventas)}, ${v.pedidos} pedidos">
                  ${v.ventas === maxW ? `<b>${money(v.ventas)}</b>` : ''}<i style="height:${h}%"></i></div>`;
              })
              .join('')}</div>
            <div class="adm-weeklbl">${ws.map(([k]) => `<span>${dm(k)}</span>`).join('')}</div>
          </section>
          <section class="adm-box mx-mix">
            <div><h3>Cajas</h3>${hbars(m.cajas.map((c) => ({ label: c.caja === 'loose' ? 'Sueltas' : (boxById.get(c.caja)?.name ?? c.caja), value: c.n })))}</div>
            <div><h3>Forma de pago</h3>${hbars(m.pagos.map((p) => ({ label: p.pago, value: p.n, sub: money(p.total) })))}</div>
          </section>
          <section class="adm-box mx-cli">
            <div class="mx-cli__head"><h3>Clientes que más piden</h3><button type="button" class="adm-chipbtn" data-club-backfill>🍪 Activar Golden Club</button></div>
            <p>Ordenados por lo que han gastado</p>
            <div class="adm-scroll">
              <table class="adm-table">
                <thead><tr><th></th><th>Cliente</th><th class="num">Ped.</th><th class="num adm-hide-sm">Gall.</th><th class="num">Total</th><th></th></tr></thead>
                <tbody>${m.clientes
                  .map((c, i) => {
                    const ph = c.telefono.replace(/\D/g, '');
                    return `<tr><td><span class="adm-rank">${i + 1}</span></td>
                      <td><b>${esc(c.nombre)}</b><small>Último: ${dm(c.ultimo)}</small></td>
                      <td class="num">${c.pedidos}</td><td class="num adm-hide-sm">${c.galletas ?? 0}</td><td class="num"><b>${money(c.total)}</b></td>
                      <td class="num"><a href="https://wa.me/${ph.length === 10 ? '52' + ph : ph}" target="_blank" rel="noopener">💬</a></td></tr>`;
                  })
                  .join('')}</tbody>
              </table>
            </div>
          </section>
        </div>`;
    }

    /* ---------- tarjetas del Golden Club ---------- */
    let tarjetas: Tarjeta[] = [];
    const cardsEl = $('[data-cards]');
    const searchEl = $<HTMLInputElement>('[data-cards-search]');
    const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    async function loadCards() {
      tarjetas = (await api<{ tarjetas: Tarjeta[] }>('/api/admin/club')).tarjetas;
      const casi = tarjetas.filter((c) => nivelDe(c.nivel).meta - c.sellos === 1).length;
      const premios = tarjetas.reduce((s, c) => s + c.premios, 0);
      $('[data-cards-kpis]').innerHTML = `
        <div class="adm-stat adm-stat--accent"><small>Tarjetas</small><strong>${tarjetas.length}</strong><span>clientes en el Golden Club</span></div>
        <div class="adm-stat"><small>A un sello</small><strong>${casi}</strong><span>de ganar su cajita</span></div>
        <div class="adm-stat"><small>Premios</small><strong>${premios}</strong><span>ganados sin usar</span></div>`;
      renderCards();
    }
    function renderCards() {
      const q = plain(searchEl.value.trim());
      const digits = q.replace(/\D/g, '');
      const shown = tarjetas.filter((c) => !q || plain(c.nombre).includes(q) || (digits.length > 2 && c.tel10.includes(digits)));
      cardsEl.innerHTML = shown.length
        ? `<div class="gcl">${shown
            .map((c) => {
              const lv = nivelDe(c.nivel);
              const url = `/tarjeta/?t=${encodeURIComponent(c.token)}`;
              const wa = `https://wa.me/52${c.tel10}?text=${encodeURIComponent(`Hola ${c.nombre.split(' ')[0]}, aquí está tu tarjeta del Golden Club 🍪 Llevas ${c.sellos} de ${lv.meta} sellos: ${location.origin}${url}`)}`;
              return `<article class="gcl-card">
                <header class="gcl-card__head">${clubIcons[lv.icono]}<div><h3>${esc(c.nombre || 'Sin nombre')}</h3><small>Nivel ${esc(lv.nombre)} · ${c.sellos} de ${lv.meta} sellos</small></div></header>
                <div class="gcl-dots" aria-hidden="true">${Array.from({ length: lv.meta }, (_, i) => `<i class="${i < c.sellos ? 'on' : ''}">${i < c.sellos ? clubIcons.sello : ''}</i>`).join('')}</div>
                <p>📱 ${esc(c.tel10.replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3'))}<br />${c.pedidos} ${c.pedidos === 1 ? 'pedido' : 'pedidos'}${c.ultimo ? ` · último: ${esc(shortDay(c.ultimo))}` : ''}</p>
                ${c.premios ? `<div><span class="adm-tag adm-tag--gift">🎁 ${c.premios} ${c.premios === 1 ? 'premio' : 'premios'} por usar</span></div>` : ''}
                <div class="gcl-card__btns"><a href="${url}" target="_blank" rel="noopener">Ver tarjeta</a><a href="${esc(wa)}" target="_blank" rel="noopener">Mandar por WhatsApp</a></div>
              </article>`;
            })
            .join('')}</div>`
        : `<p class="adm-empty">${tarjetas.length ? 'Ninguna tarjeta coincide.' : 'Todavía no hay tarjetas.'}</p>`;
    }
    searchEl.addEventListener('input', renderCards);

    /* ---------- clics ---------- */
    root.addEventListener('click', async (e) => {
      if (justDragged) return; // el clic que sigue a soltar una tarjeta no abre nada
      const t = e.target as HTMLElement;

      const set = t.closest<HTMLElement>('[data-set]');
      if (set) {
        e.stopPropagation();
        const folio = set.dataset.folio || openFolio;
        if (folio) setEstado(folio, set.dataset.set as Estado);
        return;
      }
      if (t.closest('[data-close]')) return closeSheet();
      if (t.closest('[data-club-backfill]')) {
        const ok = await ask({
          title: 'Activar Golden Club',
          text: 'Cada cliente que ya pidió recibe 1 sello por pedido más 1 de cortesía (una sola vez). Si ya se activó antes, no se duplica y se corrige la cortesía.',
          yes: 'Activar',
          icon: '🍪',
        });
        if (!ok) return;
        try {
          const { clientes, ajustadas } = await api<{ clientes: { nombre: string; sellos: number; nivel: number; premios: number }[]; ajustadas: number }>('/api/admin/club', { method: 'POST' });
          const gan = clientes.reduce((s, c) => s + c.premios, 0);
          toast(
            clientes.length ? `${clientes.length} tarjetas listas` : ajustadas ? `${ajustadas} tarjetas corregidas` : 'Ya estaban todas activas',
            [ajustadas && clientes.length ? `${ajustadas} corregidas` : '', gan ? `${gan} premios ganados` : '', clientes.length ? 'se ven en el detalle de cada pedido' : ''].filter(Boolean).join(' · '),
            { icon: '🍪' },
          );
          refresh();
        } catch (err) {
          toast('No se pudo activar', (err as Error).message, { icon: '!', error: true });
        }
        return;
      }
      if (t.closest('[data-edit-open]')) {
        const p = cache.get(openFolio);
        if (p) openEdit(p);
        return;
      }
      if (t.closest('[data-cancel]')) {
        const p = cache.get(openFolio);
        if (!p) return;
        const ok = await ask({ title: '¿Cancelar este pedido?', text: `${p.nombre} · ${money(p.total)}. Lo puedes reactivar después desde Cancelados.`, yes: 'Sí, cancelar', icon: '✕', danger: true });
        if (ok) patch(p.folio, { estado: 'cancelado' });
        return;
      }
      const open = t.closest<HTMLElement>('[data-open]');
      if (open && !t.closest('a')) return openSheet(open.dataset.open!);

      const tabBtn = t.closest<HTMLElement>('[data-tab]');
      if (tabBtn) return setTab(tabBtn.dataset.tab as typeof tab);
      const vistaBtn = t.closest<HTMLElement>('[data-vista]');
      if (vistaBtn) {
        vista = vistaBtn.dataset.vista as typeof vista;
        root.querySelectorAll('[data-vista]').forEach((b) => b.setAttribute('aria-pressed', String(b === vistaBtn)));
        return void refresh();
      }
      const whenBtn = t.closest<HTMLElement>('[data-when]');
      if (whenBtn) {
        when = whenBtn.dataset.when as typeof when;
        root.querySelectorAll('[data-when]').forEach((b) => b.setAttribute('aria-pressed', String(b === whenBtn)));
        return animate(renderBoard);
      }
      const jump = t.closest<HTMLElement>('[data-jump]');
      if (jump) return root.querySelector(`[data-col="${jump.dataset.jump}"]`)?.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' });
      const rangeBtn = t.closest<HTMLElement>('[data-range]');
      if (rangeBtn) {
        range = rangeBtn.dataset.range!;
        root.querySelectorAll('[data-range]').forEach((b) => b.setAttribute('aria-pressed', String(b === rangeBtn)));
        return void refresh();
      }
      const modeBtn = t.closest<HTMLElement>('[data-daymode]');
      if (modeBtn) {
        dayMode = modeBtn.dataset.daymode as typeof dayMode;
        return renderDay();
      }
      const monthBtn = t.closest<HTMLElement>('[data-month]');
      if (monthBtn) {
        const step = Number(monthBtn.dataset.month);
        if (step === 0) {
          month = todayHermosillo().slice(0, 7);
          selected = todayHermosillo();
        } else {
          const [y, m] = month.split('-').map(Number);
          month = isoOf(new Date(Date.UTC(y, m - 1 + step, 1, 12))).slice(0, 7);
          selected = `${month}-01`;
        }
        return void refresh();
      }
      const day = t.closest<HTMLElement>('[data-date]');
      if (day) {
        selected = day.dataset.date!;
        if (selected.slice(0, 7) !== month) {
          month = selected.slice(0, 7);
          return void refresh();
        }
        gridEl.querySelectorAll('[data-date]').forEach((b) => b.setAttribute('aria-pressed', String(b === day)));
        renderDay();
        if (matchMedia('(max-width: 767px)').matches) dayEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });

    /* ---------- arrastrar y soltar tarjetas ----------
     * Mouse: se arrastra al moverse unos pixeles. Dedo: se mantiene presionado un momento y luego se arrastra
     * (así deslizar para ver otras columnas sigue funcionando). Se puede soltar en una columna, en los chips
     * de arriba (celular) o en la zona "Entregar" que aparece abajo.
     */
    let justDragged = false;
    let pending: { card: HTMLElement; x: number; y: number; id: number; touch: boolean; timer: number } | null = null;
    let drag: { folio: string; card: HTMLElement; ghost: HTMLElement; dx: number; dy: number; from: Estado; to?: Estado; overEl?: HTMLElement; x: number; y: number; raf: number } | null = null;
    const dock = $('[data-dock]');

    const cancelPending = () => {
      if (pending) clearTimeout(pending.timer);
      pending = null;
    };

    function beginDrag() {
      if (!pending) return;
      const { card, x, y } = pending;
      const folio = card.dataset.open!;
      const p = cache.get(folio);
      cancelPending();
      if (!p) return;
      const r = card.getBoundingClientRect();
      const ghost = card.cloneNode(true) as HTMLElement;
      ghost.classList.add('kb-ghost');
      ghost.style.width = `${r.width}px`;
      ghost.style.viewTransitionName = 'none';
      root.append(ghost);
      card.classList.add('is-dragging');
      root.classList.add('is-dragging-board');
      dock.setAttribute('aria-hidden', 'false');
      navigator.vibrate?.(12);
      drag = { folio, card, ghost, dx: x - r.left, dy: y - r.top, from: p.estado, x, y, raf: 0 };
      moveDrag(x, y);
      drag.raf = requestAnimationFrame(autoScroll);
    }

    function moveDrag(x: number, y: number) {
      if (!drag) return;
      drag.x = x;
      drag.y = y;
      drag.ghost.style.transform = `translate(${x - drag.dx}px, ${y - drag.dy}px) rotate(2deg)`;
      const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-col], [data-jump], [data-drop]') ?? undefined;
      if (el !== drag.overEl) {
        drag.overEl?.classList.remove('is-over');
        el?.classList.add('is-over');
        drag.overEl = el;
      }
      drag.to = (el?.dataset.col || el?.dataset.jump || el?.dataset.drop) as Estado | undefined;
    }

    // si la tarjeta llega a la orilla, se desplaza el tablero (celular) o la columna
    function autoScroll() {
      if (!drag) return;
      const kb = boardEl.querySelector<HTMLElement>('.kb');
      const edge = 48;
      if (kb && kb.scrollWidth > kb.clientWidth) {
        if (drag.x < edge) kb.scrollLeft -= 12;
        else if (drag.x > innerWidth - edge) kb.scrollLeft += 12;
      }
      const list = document.elementFromPoint(drag.x, drag.y)?.closest<HTMLElement>('.kb-col__list');
      if (list) {
        const r = list.getBoundingClientRect();
        if (drag.y < r.top + edge) list.scrollTop -= 10;
        else if (drag.y > r.bottom - edge) list.scrollTop += 10;
      }
      drag.raf = requestAnimationFrame(autoScroll);
    }

    function endDrag(commit: boolean) {
      if (!drag) return;
      const { folio, from, to, card, ghost, overEl, raf } = drag;
      cancelAnimationFrame(raf);
      ghost.remove();
      card.classList.remove('is-dragging');
      overEl?.classList.remove('is-over');
      root.classList.remove('is-dragging-board');
      dock.setAttribute('aria-hidden', 'true');
      drag = null;
      justDragged = true;
      setTimeout(() => (justDragged = false), 60);
      if (commit && to && to !== from) setEstado(folio, to);
    }

    boardEl.addEventListener('pointerdown', (e) => {
      if (vista !== 'activos' || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const t = e.target as HTMLElement;
      const card = t.closest<HTMLElement>('.kb-card');
      if (!card || t.closest('a, button, input, textarea')) return;
      const touch = e.pointerType !== 'mouse';
      pending = { card, x: e.clientX, y: e.clientY, id: e.pointerId, touch, timer: 0 };
      if (touch) pending.timer = window.setTimeout(beginDrag, 260);
    });
    window.addEventListener('pointermove', (e) => {
      if (drag) return moveDrag(e.clientX, e.clientY);
      if (!pending || e.pointerId !== pending.id) return;
      const moved = Math.hypot(e.clientX - pending.x, e.clientY - pending.y);
      if (pending.touch) {
        if (moved > 10) cancelPending(); // se movió antes de tiempo: está deslizando, no arrastrando
      } else if (moved > 6) {
        pending.x = e.clientX;
        pending.y = e.clientY;
        beginDrag();
      }
    });
    window.addEventListener('pointerup', () => {
      if (drag) endDrag(true);
      cancelPending();
    });
    window.addEventListener('pointercancel', () => {
      if (drag) endDrag(false);
      cancelPending();
    });
    window.addEventListener('keydown', (e) => e.key === 'Escape' && drag && endDrag(false));
    // mientras se arrastra con el dedo, la pantalla no se desplaza
    document.addEventListener('touchmove', (e) => drag && e.preventDefault(), { passive: false });
    boardEl.addEventListener('contextmenu', (e) => (e.target as HTMLElement).closest('.kb-card') && e.preventDefault());

    // tarjetas con teclado
    root.addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement;
      if ((e.key === 'Enter' || e.key === ' ') && t.matches('.kb-card')) {
        e.preventDefault();
        openSheet(t.dataset.open!);
      }
    });

    sheet.addEventListener('change', (e) => {
      const t = e.target as HTMLInputElement;
      if (!openFolio) return;
      if (t.matches('[data-paid]')) patch(openFolio, { pagado: t.checked });
      if (t.matches('[data-nota]') && t.value !== (cache.get(openFolio)?.nota_admin ?? '')) patch(openFolio, { nota_admin: t.value });
    });

    function setTab(next: typeof tab) {
      tab = next;
      root.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String((b as HTMLElement).dataset.tab === tab)));
      root.querySelectorAll<HTMLElement>('[data-view]').forEach((v) => (v.hidden = v.dataset.view !== tab));
      history.replaceState(null, '', tab === 'pedidos' ? location.pathname : `#${tab}`);
      refresh();
    }

    let busy = false;
    async function refresh() {
      if (busy) return;
      busy = true;
      refreshBtn.classList.add('is-busy');
      try {
        await (tab === 'pedidos' ? loadBoard() : tab === 'calendario' ? loadMonth() : tab === 'tarjetas' ? loadCards() : loadMetrics());
      } catch (e) {
        toast('No se pudo cargar', (e as Error).message, { icon: '!', error: true });
      } finally {
        busy = false;
        refreshBtn.classList.remove('is-busy');
      }
    }
    refreshBtn.addEventListener('click', refresh);

    // pedidos nuevos: revisa cada minuto mientras la pestaña está abierta (sin interrumpir si hay algo abierto)
    setInterval(() => {
      if (document.visibilityState !== 'visible' || sheet.open || askDlg.open) return;
      if ((document.activeElement as HTMLElement)?.matches?.('textarea, select, input')) return;
      refresh();
    }, 60_000);
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && !sheet.open && refresh());

    setTab(tab);
  }
}
