/** Panel /admin: lista de pedidos por día y calendario con la lista de horneado. */
import { boxes, cookies, shipping } from '../data/menu';
import { isVacationDay } from '../data/vacation';
import { todayHermosillo } from '../data/discounts';

type Item = { kind: 'box'; boxId: string; cookies: string[] } | { kind: 'loose'; cookies: string[] };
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
};
type Estado = 'nuevo' | 'confirmado' | 'horneando' | 'listo' | 'entregado' | 'cancelado';

const ESTADOS: { id: Estado; label: string; next?: string }[] = [
  { id: 'nuevo', label: 'Nuevo', next: 'Confirmar' },
  { id: 'confirmado', label: 'Confirmado', next: 'A hornear' },
  { id: 'horneando', label: 'Horneando', next: 'Ya está listo' },
  { id: 'listo', label: 'Listo', next: 'Entregado' },
  { id: 'entregado', label: 'Entregado' },
  { id: 'cancelado', label: 'Cancelado' },
];
const nextOf = (e: Estado) => ESTADOS[ESTADOS.findIndex((s) => s.id === e) + 1]?.id;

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
const longDay = (iso: string) => dayDate(iso).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const hour12 = (h: string) => {
  if (!h) return '';
  const [hh, mm] = h.split(':').map(Number);
  return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh >= 12 ? 'p.m.' : 'a.m.'}`;
};
const cookieCount = (p: Pedido) => p.items.reduce((s, it) => s + it.cookies.length, 0);

/** "2 Nutella, 1 Ferrero" */
function flavorsText(ids: string[]) {
  const n = new Map<string, number>();
  for (const id of ids) n.set(id, (n.get(id) ?? 0) + 1);
  return [...n].map(([id, k]) => `${k} ${esc(cookieById.get(id)?.name ?? id)}`).join(', ');
}

function card(p: Pedido) {
  const st = ESTADOS.find((s) => s.id === p.estado)!;
  const next = nextOf(p.estado);
  const phone = p.telefono.replace(/\D/g, '');
  const wa = `https://wa.me/${phone.length === 10 ? '52' + phone : phone}?text=${encodeURIComponent(`Hola ${p.nombre.split(' ')[0]}, te escribo de Golden Bites por tu pedido ${p.folio} 🍪`)}`;
  const maps =
    p.entrega === 'A domicilio'
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.direccion ? `${p.direccion.replace(/\s*\(.*\)\s*$/, '')}, Hermosillo, Sonora` : `${p.lat},${p.lng}`)}`
      : '';
  const items = p.items
    .map((it) => `<li><b>${it.kind === 'box' ? esc(boxById.get(it.boxId)?.name ?? 'Caja') : 'Sueltas'}:</b> ${flavorsText(it.cookies)}</li>`)
    .join('');
  const extra = [
    p.descuento ? `${esc(p.codigo || 'Descuento')} −${money(p.descuento)}` : '',
    p.entrega === 'A domicilio' ? `envío ${p.envio ? money(p.envio) : 'gratis'}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return `
  <article class="adm-card" data-folio="${esc(p.folio)}" data-estado="${p.estado}">
    <div class="adm-card__top">
      <h4 class="adm-card__name">${esc(p.nombre)}</h4>
      <span class="adm-pill">${st.label}</span>
    </div>
    <div class="adm-card__meta">
      <span><b>${p.hora ? hour12(p.hora) : 'Sin hora'}</b></span>
      <span>${p.entrega === 'A domicilio' ? `🛵 A domicilio${p.zona ? ` · ${esc(zoneName(p.zona))}` : ''}` : '🛍️ Pick-up'}</span>
      <span>${esc(p.pago)}</span>
      <span class="adm-small">${esc(p.folio)}</span>
    </div>
    <ul class="adm-items">${items}</ul>
    <div class="adm-total">
      <small>${cookieCount(p)} galletas${extra ? ` · ${extra}` : ''}</small>
      <strong>${money(p.total)}</strong>
    </div>
    ${p.entrega === 'A domicilio' && p.direccion ? `<p class="adm-addr">📍 ${esc(p.direccion)}</p>` : ''}
    ${p.notas ? `<p class="adm-note">💬 ${esc(p.notas)}</p>` : ''}
    <div class="adm-controls">
      ${next && p.estado !== 'cancelado' ? `<button type="button" class="adm-next" data-set="${next}">${st.next} →</button>` : ''}
      <label class="adm-paid"><input type="checkbox" data-paid ${p.pagado ? 'checked' : ''} /> Pagado</label>
      <select data-estado aria-label="Estado">
        ${ESTADOS.map((s) => `<option value="${s.id}" ${s.id === p.estado ? 'selected' : ''}>${s.label}</option>`).join('')}
      </select>
    </div>
    <div class="adm-actions">
      <a href="${wa}" target="_blank" rel="noopener">💬 WhatsApp</a>
      <a href="tel:${esc(phone)}">📞 Llamar</a>
      ${maps ? `<a href="${maps}" target="_blank" rel="noopener">🗺️ Mapa</a>` : ''}
      <a href="mailto:${esc(p.email)}">✉️ Correo</a>
    </div>
    <details ${p.nota_admin ? 'open' : ''}>
      <summary>Nota interna${p.nota_admin ? '' : ' (solo la ven ustedes)'}</summary>
      <textarea data-nota placeholder="Ej. ya confirmó por WhatsApp, quiere moño rosa…">${esc(p.nota_admin)}</textarea>
    </details>
    <span class="adm-small">Pedido el ${new Date(p.creado).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Hermosillo' })} · ${esc(p.telefono)} · ${esc(p.email)}</span>
  </article>`;
}

/** Galletas por sabor para un grupo de pedidos (sin cancelados). */
function bakeList(list: Pedido[]) {
  const n = new Map<string, number>();
  for (const p of list) if (p.estado !== 'cancelado') for (const it of p.items) for (const id of it.cookies) n.set(id, (n.get(id) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]);
}

/** Pantalla de login. Llama a onIn cuando ya hay sesión. */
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
  const alertEl = $('[data-alert]');
  const listEl = $('[data-list]');
  const gridEl = $('[data-grid]');
  const dayEl = $('[data-day]');
  const refreshBtn = $('[data-refresh]');

  let tab: 'pedidos' | 'calendario' = location.hash === '#calendario' ? 'calendario' : 'pedidos';
  let vista = 'activos';
  let month = todayHermosillo().slice(0, 7); // AAAA-MM
  let selected = todayHermosillo();
  let monthOrders: Pedido[] = [];
  const cache = new Map<string, Pedido>();

  const showAlert = (msg: string) => {
    alertEl.textContent = msg;
    alertEl.hidden = !msg;
  };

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

  // ---------- pedidos ----------
  async function loadList() {
    const { pedidos } = await api<{ pedidos: Pedido[] }>(`/api/admin/orders?vista=${vista}`);
    pedidos.forEach((p) => cache.set(p.folio, p));
    renderList(pedidos);
    if (vista === 'activos') setNewCount(pedidos.filter((p) => p.estado === 'nuevo').length);
  }

  function renderList(pedidos: Pedido[]) {
    if (!pedidos.length) {
      listEl.innerHTML = `<p class="adm-empty">${vista === 'activos' ? 'No hay pedidos pendientes 🍪' : 'Nada por aquí todavía.'}</p>`;
      return;
    }
    // agrupar por día de entrega
    const groups = new Map<string, Pedido[]>();
    for (const p of pedidos) groups.set(p.fecha, [...(groups.get(p.fecha) ?? []), p]);
    const today = todayHermosillo();
    listEl.innerHTML = [...groups]
      .map(([fecha, ps]) => {
        const late = vista === 'activos' && fecha < today;
        const galletas = ps.reduce((s, p) => s + cookieCount(p), 0);
        return `
        <div class="adm-dayhead">
          <h3>${fecha === today ? 'Hoy · ' : ''}${longDay(fecha)}</h3>
          <small class="${late ? 'is-late' : ''}">${late ? '⚠️ ya pasó · ' : ''}${ps.length} ${ps.length === 1 ? 'pedido' : 'pedidos'} · ${galletas} galletas</small>
        </div>
        <div class="adm-cards">${ps.map(card).join('')}</div>`;
      })
      .join('');
  }

  function setNewCount(n: number) {
    const b = $('[data-new-count]');
    b.textContent = String(n);
    b.hidden = !n;
    document.title = `${n ? `(${n}) ` : ''}Panel · Golden Bites`;
  }

  // ---------- calendario ----------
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
    const cells: string[] = [];
    for (const d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
      const iso = isoOf(d);
      const ps = byDay.get(iso) ?? [];
      const g = ps.reduce((s, p) => s + cookieCount(p), 0);
      const cls = ['adm-cal__day', iso.slice(0, 7) !== month && 'is-out', iso === today && 'is-today', ps.length && 'has-orders', isVacationDay(iso) && 'is-vac']
        .filter(Boolean)
        .join(' ');
      cells.push(`
        <button type="button" class="${cls}" data-date="${iso}" aria-pressed="${iso === selected}" aria-label="${longDay(iso)}: ${ps.length} pedidos">
          <span class="adm-cal__n">${d.getUTCDate()}</span>
          ${ps.length ? `<span class="adm-cal__info"><b>${ps.length}</b><span> ped.</span><br />${g}<span> gall.</span></span>` : ''}
        </button>`);
    }
    gridEl.innerHTML = cells.join('');
    renderDay();
  }

  function renderDay() {
    const ps = monthOrders.filter((p) => p.fecha === selected);
    const bake = bakeList(ps);
    const total = bake.reduce((s, [, n]) => s + n, 0);
    dayEl.innerHTML = `
      <div class="adm-bake">
        <h3>${longDay(selected)}</h3>
        <p>${
          ps.length
            ? `${ps.length} ${ps.length === 1 ? 'pedido' : 'pedidos'} · ${total} galletas por hornear`
            : isVacationDay(selected)
              ? 'Vacaciones 🎄'
              : 'Sin pedidos este día'
        }</p>
        ${
          bake.length
            ? `<ul>${bake
                .map(([id, n]) => {
                  const c = cookieById.get(id);
                  return `<li><img src="${c?.img ?? ''}" alt="" loading="lazy" /><span>${esc(c?.name ?? id)}</span><strong>${n}</strong></li>`;
                })
                .join('')}</ul>`
            : ''
        }
      </div>
      <div class="adm-cards">${ps.map(card).join('')}</div>`;
  }

  // ---------- cambios a un pedido ----------
  async function patch(folio: string, body: Record<string, unknown>) {
    const el = root!.querySelectorAll<HTMLElement>(`.adm-card[data-folio="${CSS.escape(folio)}"]`);
    el.forEach((c) => c.classList.add('is-saving'));
    try {
      const { pedido } = await api<{ pedido: Pedido }>(`/api/admin/orders?folio=${encodeURIComponent(folio)}`, { method: 'PATCH', body: JSON.stringify(body) });
      cache.set(folio, pedido);
      monthOrders = monthOrders.map((p) => (p.folio === folio ? pedido : p));
      // la tarjeta se redibuja en su lugar; si ya no corresponde a la vista, se recarga la lista
      root!.querySelectorAll<HTMLElement>(`.adm-card[data-folio="${CSS.escape(folio)}"]`).forEach((c) => (c.outerHTML = card(pedido)));
      showAlert('');
      if (body.estado && tab === 'pedidos') setTimeout(() => refresh(), 900);
    } catch (e) {
      el.forEach((c) => c.classList.remove('is-saving'));
      showAlert((e as Error).message);
    }
  }

  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const folio = t.closest<HTMLElement>('.adm-card')?.dataset.folio;
    const next = t.closest<HTMLElement>('[data-set]');
    if (next && folio) {
      const to = next.dataset.set as Estado;
      if (to === 'entregado' && !cache.get(folio)?.pagado && !confirm('Este pedido no está marcado como pagado. ¿Marcarlo como entregado de todos modos?')) return;
      patch(folio, { estado: to });
      return;
    }
    const tabBtn = t.closest<HTMLElement>('[data-tab]');
    if (tabBtn) return setTab(tabBtn.dataset.tab as typeof tab);
    const vistaBtn = t.closest<HTMLElement>('[data-vista]');
    if (vistaBtn) {
      vista = vistaBtn.dataset.vista!;
      root!.querySelectorAll('[data-vista]').forEach((b) => b.setAttribute('aria-pressed', String(b === vistaBtn)));
      return void refresh();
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
      if (matchMedia('(max-width: 860px)').matches) dayEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  root.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    const folio = t.closest<HTMLElement>('.adm-card')?.dataset.folio;
    if (!folio) return;
    if (t.matches('[data-paid]')) patch(folio, { pagado: t.checked });
    if (t.matches('[data-estado]')) {
      if (t.value === 'cancelado' && !confirm('¿Cancelar este pedido?')) {
        t.value = cache.get(folio)?.estado ?? 'nuevo';
        return;
      }
      patch(folio, { estado: t.value });
    }
    if (t.matches('[data-nota]') && t.value !== (cache.get(folio)?.nota_admin ?? '')) patch(folio, { nota_admin: t.value });
  });

  function setTab(next: typeof tab) {
    tab = next;
    root!.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String((b as HTMLElement).dataset.tab === tab)));
    root!.querySelectorAll<HTMLElement>('[data-view]').forEach((v) => (v.hidden = v.dataset.view !== tab));
    history.replaceState(null, '', tab === 'calendario' ? '#calendario' : location.pathname);
    refresh();
  }

  let busy = false;
  async function refresh() {
    if (busy) return;
    busy = true;
    refreshBtn.classList.add('is-busy');
    try {
      await (tab === 'pedidos' ? loadList() : loadMonth());
      showAlert('');
    } catch (e) {
      showAlert((e as Error).message);
    } finally {
      busy = false;
      refreshBtn.classList.remove('is-busy');
    }
  }
  refreshBtn.addEventListener('click', refresh);

  // pedidos nuevos: revisa cada minuto mientras la pestaña está abierta (sin interrumpir si está escribiendo)
  setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    if ((document.activeElement as HTMLElement)?.matches?.('textarea, select')) return;
    refresh();
  }, 60_000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refresh());

  setTab(tab);
  }
}
