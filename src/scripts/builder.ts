import { gsap } from 'gsap';
import { boxes, cookies } from '../data/menu';
import { addItem, cookieById, money, priceOf } from './store';

const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<T>(sel)!;
const $$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => [...root.querySelectorAll<T>(sel)];

type Mode = { id: string; name: string; slots: number; cols: number };
const LOOSE: Mode = { id: 'loose', name: 'Sueltas', slots: 0, cols: 4 };
const modeFor = (id: string): Mode => boxes.find((b) => b.id === id) ?? LOOSE;

export function initBuilder() {
  const grid = $('[data-slots-grid]');
  const ribbon = $('[data-ribbon]');
  const seal = $('[data-seal]');
  const addBtn = $<HTMLButtonElement>('[data-add-to-order]');
  const totalEl = $('[data-total]');
  const fillEl = $('[data-fill]');
  const slotsEl = $('[data-slots]');
  const labelEl = $('[data-box-label]');
  const msgEl = $('[data-msg]');
  const progress = $('.stage__progress');

  let mode = modeFor($<HTMLInputElement>('input[name="box-size"]:checked').value);
  let picks: string[] = [];
  let closed = false;
  const total = { v: 0 };

  const capacity = () => (mode.slots || Math.max(4, Math.ceil((picks.length + 1) / 4) * 4));
  const isFull = () => mode.slots > 0 && picks.length >= mode.slots;
  const ready = () => (mode.slots ? isFull() : picks.length > 0);

  /* ---------- rendering ---------- */
  function renderSlots() {
    grid.style.setProperty('--cols', String(mode.cols));
    const cap = capacity();
    const existing = $$('.slot', grid);
    // add / remove slot elements to match capacity
    for (let i = existing.length; i < cap; i++) {
      const li = document.createElement('li');
      li.className = 'slot';
      li.textContent = String(i + 1);
      grid.append(li);
    }
    existing.slice(cap).forEach((el) => el.remove());
    $$('.slot', grid).forEach((li, i) => {
      const id = picks[i];
      const current = li.querySelector<HTMLElement>('.slot__cookie');
      if (id && current?.dataset.id === id) return;
      if (!id) {
        li.classList.remove('is-full');
        li.textContent = String(i + 1);
        return;
      }
      li.classList.add('is-full');
      li.textContent = '';
      li.append(cookieNode(id, i));
    });
  }

  function cookieNode(id: string, i: number) {
    const c = cookieById(id);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'slot__cookie';
    b.dataset.id = id;
    b.setAttribute('aria-label', `Quitar ${c.name}`);
    b.innerHTML = `<img src="${c.img.replace('.webp', '-sm.webp')}" alt="" draggable="false"><span class="slot__x" aria-hidden="true">✕</span>`;
    gsap.set(b.firstElementChild, { rotate: (i * 47) % 360 });
    b.addEventListener('click', () => removeAt(i));
    return b;
  }

  function renderMeta() {
    const n = picks.length;
    fillEl.textContent = String(n);
    slotsEl.textContent = mode.slots ? String(mode.slots) : '∞';
    labelEl.textContent = mode.name;
    addBtn.disabled = !ready();
    gsap.to(total, {
      v: priceOf(picks),
      duration: reduce() ? 0 : 0.6,
      ease: 'power3.out',
      onUpdate: () => (totalEl.textContent = money(Math.round(total.v))),
    });
    // per-flavor counters
    $$('[data-flavor]').forEach((btn) => {
      const count = picks.filter((p) => p === btn.dataset.flavor).length;
      const badge = $('[data-flavor-count]', btn);
      badge.hidden = count === 0;
      badge.textContent = String(count);
      btn.classList.toggle('is-locked', isFull());
    });
    // avisa el estado de la caja (la barra inferior del pedido lo usa)
    document.dispatchEvent(
      new CustomEvent<BoxState>('gb:box', {
        detail: { name: mode.name, count: n, slots: mode.slots, ready: ready(), total: priceOf(picks) },
      }),
    );
    const left = mode.slots - n;
    msgEl.textContent = !mode.slots
      ? n
        ? `${n} galleta${n > 1 ? 's' : ''} suelta${n > 1 ? 's' : ''}`
        : 'Agrega las que quieras'
      : isFull()
        ? '¡Lista para hornear el pedido! ✦'
        : n === 0
          ? 'Tu caja está vacía… por ahora'
          : `Te ${left === 1 ? 'falta' : 'faltan'} ${left} 🍪`;
  }

  /* ---------- ribbon: the box gets tied when it's full ---------- */
  function setLid(close: boolean, animate = true) {
    if (close === closed) return;
    closed = close;
    const d = animate && !reduce() ? 1 : 0;
    if (close) {
      gsap.timeline()
        .to(ribbon, { scaleY: 1, duration: 0.7 * d, ease: 'power3.inOut' })
        .to(seal, { opacity: 1, scale: 1, rotate: -8, duration: 0.45 * d, ease: 'power2.out' }, d ? '-=0.15' : 0);
    } else {
      gsap.to(seal, { opacity: 0, scale: 0.6, duration: 0.2 * d });
      gsap.to(ribbon, { scaleY: 0, duration: 0.35 * d, ease: 'power2.in' });
    }
  }
  gsap.set(ribbon, { scaleY: 0 });
  gsap.set(seal, { opacity: 0, scale: 0.6, rotate: -30 });

  /* ---------- actions ---------- */
  function add(id: string, from?: Element | null) {
    if (isFull()) {
      nudge();
      return false;
    }
    picks.push(id);
    const index = picks.length - 1;
    renderSlots();
    renderMeta();
    const slot = $$('.slot', grid)[index];
    const node = slot?.querySelector<HTMLElement>('.slot__cookie');
    if (node && !reduce()) {
      const fromImg = from?.querySelector('img') ?? from;
      if (fromImg && isVisible(fromImg) && isVisible(slot)) flyIn(fromImg, node);
      else gsap.from(node, { scale: 0.6, opacity: 0, duration: 0.4, ease: 'power2.out' });
    }
    if (isFull()) setTimeout(() => setLid(true), reduce() ? 0 : 520);
    return true;
  }

  function isVisible(el: Element) {
    const r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < innerHeight && r.width > 0;
  }

  function flyIn(fromEl: Element, target: HTMLElement) {
    const a = fromEl.getBoundingClientRect();
    const b = target.getBoundingClientRect();
    const img = target.querySelector('img')!;
    const ghost = img.cloneNode(true) as HTMLImageElement;
    ghost.style.cssText = `position:fixed;left:${a.left}px;top:${a.top}px;width:${a.width}px;height:${a.height}px;z-index:85;pointer-events:none;filter:drop-shadow(0 18px 18px rgba(0,0,0,.35))`;
    document.body.append(ghost);
    gsap.set(target, { opacity: 0 });
    const dx = b.left + b.width / 2 - (a.left + a.width / 2);
    const dy = b.top + b.height / 2 - (a.top + a.height / 2);
    const scale = b.width / a.width;
    const lift = Math.min(-80, dy * 0.4 - 120);
    gsap
      .timeline({
        onComplete: () => {
          ghost.remove();
          gsap.set(target, { opacity: 1 });
          gsap.fromTo(target, { scale: 1.08 }, { scale: 1, duration: 0.35, ease: 'power2.out' });
        },
      })
      .to(ghost, { x: dx, duration: 0.55, ease: 'power1.inOut' }, 0)
      .to(ghost, { y: lift, duration: 0.25, ease: 'power2.out' }, 0)
      .to(ghost, { y: dy, duration: 0.3, ease: 'power2.in' }, 0.25)
      .to(ghost, { scale, rotate: 200, duration: 0.55, ease: 'power1.inOut' }, 0);
  }

  function removeAt(i: number) {
    const slot = $$('.slot', grid)[i];
    const node = slot?.querySelector('.slot__cookie');
    const done = () => {
      picks.splice(i, 1);
      // rebuild cookies so order stays compact
      $$('.slot__cookie', grid).forEach((n) => n.remove());
      $$('.slot', grid).forEach((s) => s.classList.remove('is-full'));
      renderSlots();
      renderMeta();
    };
    setLid(false);
    if (node && !reduce()) gsap.to(node, { scale: 0, rotate: 120, y: -30, duration: 0.3, ease: 'back.in(2)', onComplete: done });
    else done();
  }

  function empty(animate = true) {
    setLid(false, animate);
    const nodes = $$('.slot__cookie', grid);
    const done = () => {
      picks = [];
      nodes.forEach((n) => n.remove());
      renderSlots();
      renderMeta();
    };
    if (animate && nodes.length && !reduce())
      gsap.to(nodes, { scale: 0, rotate: -120, duration: 0.3, stagger: 0.03, ease: 'back.in(2)', onComplete: done });
    else done();
  }

  function nudge() {
    if (reduce()) return;
    gsap.fromTo('[data-box]', { x: 0 }, { keyframes: { x: [-10, 10, -6, 6, 0] }, duration: 0.45, ease: 'none' });
    msgEl.textContent = 'Caja llena: agrégala al pedido o cambia de tamaño';
    gsap.fromTo(progress, { scale: 1.3 }, { scale: 1, duration: 0.5, ease: 'back.out(3)' });
  }

  function setMode(id: string) {
    const next = modeFor(id);
    const keep = picks.slice(0, next.slots || picks.length);
    mode = next;
    setLid(false, false);
    picks = keep;
    $$('.slot__cookie', grid).forEach((n) => n.remove());
    grid.innerHTML = '';
    renderSlots();
    renderMeta();
    if (!reduce()) gsap.from($$('.slot', grid), { scale: 0.4, opacity: 0, duration: 0.5, stagger: 0.025, ease: 'back.out(2)' });
    if (isFull()) setLid(true);
    $('[data-stage]').toggleAttribute('data-loose', !mode.slots);
    ribbon.style.display = seal.style.display = mode.slots ? '' : 'none';
  }

  /* ---------- wiring ---------- */
  $$<HTMLInputElement>('input[name="box-size"]').forEach((r) => r.addEventListener('change', () => setMode(r.value)));
  $$('[data-flavor]').forEach((btn) => btn.addEventListener('click', () => add(btn.dataset.flavor!, btn)));

  $('[data-surprise]').addEventListener('click', () => {
    if (isFull()) empty(false);
    const n = mode.slots ? mode.slots - picks.length : 6;
    const ids = cookies.map((c) => c.id);
    for (let i = 0; i < n; i++) {
      setTimeout(() => {
        const id = ids[Math.floor(Math.random() * ids.length)];
        add(id, document.querySelector(`[data-flavor="${id}"]`));
      }, i * (reduce() ? 0 : 140));
    }
  });
  $('[data-empty]').addEventListener('click', () => empty());

  addBtn.addEventListener('click', () => {
    if (!ready()) return;
    addItem(mode.slots ? { kind: 'box', boxId: mode.id, cookies: [...picks] } : { kind: 'loose', cookies: [...picks] });
    toast(`${mode.name} agregada`, 'Ya está en tu pedido 🍪', picks[0]);
    const box = $('[data-box]');
    const cartLink = document.querySelector('[data-flow-cart]') ?? document.querySelector('[data-cart-link]');
    if (!reduce() && cartLink) {
      const a = box.getBoundingClientRect();
      const b = cartLink.getBoundingClientRect();
      gsap.timeline()
        .to(box, {
          x: b.left + b.width / 2 - (a.left + a.width / 2),
          y: b.top + b.height / 2 - (a.top + a.height / 2),
          scale: 0.08,
          rotate: 20,
          opacity: 0.2,
          duration: 0.7,
          ease: 'power2.in',
        })
        .add(() => empty(false))
        .set(box, { x: 0, y: 0, rotate: 0 })
        .fromTo(box, { scale: 0.6, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.6, ease: 'back.out(2)' });
    } else empty(false);
  });

  // la barra inferior del pedido puede pedir "agregar esta caja"
  document.addEventListener('gb:add-box', () => addBtn.click());

  renderSlots();
  renderMeta();

  // viene del menú: /pedido?sabor=nutella → esa galleta ya entra a la caja
  const params = new URLSearchParams(location.search);
  const sabor = params.get('sabor');
  if (sabor && cookies.some((c) => c.id === sabor)) {
    params.delete('sabor');
    history.replaceState(history.state, '', `${location.pathname}${params.size ? `?${params}` : ''}${location.hash}`);
    setTimeout(() => {
      add(sabor, document.querySelector(`[data-flavor="${sabor}"]`));
      toast(`${cookieById(sabor).name} ya está en tu caja`, 'Agrégale más o completa tu caja', sabor, true);
    }, reduce() ? 0 : 500);
  }
}

export type BoxState = { name: string; count: number; slots: number; ready: boolean; total: number };

let toastTimer = 0;
document.addEventListener('click', (e) => {
  if ((e.target as Element).closest('[data-see-box]'))
    document.querySelector('[data-box]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
});
/** Aviso flotante: foto, título, una línea de apoyo y, si aplica, el botón "Ver caja". */
function toast(title: string, sub: string, cookieId?: string, seeBox = false) {
  const t = document.querySelector<HTMLElement>('[data-toast]');
  if (!t) return;
  const esc = (x: string) => x.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const img = cookieId ? `<span class="toast__pic"><img src="${cookieById(cookieId).img.replace('.webp', '-sm.webp')}" alt=""></span>` : '';
  t.innerHTML = `${img}<span class="toast__txt"><b>${esc(title)}</b><small>${esc(sub)}</small></span>${
    seeBox ? '<button type="button" class="toast__btn" data-see-box>Ver caja</button>' : ''
  }`;
  t.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('is-on'), 2600);
}
