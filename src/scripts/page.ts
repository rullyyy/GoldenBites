/**
 * Comportamiento común a todas las páginas: barra superior, contador del pedido,
 * animaciones de aparición y la firma en la consola.
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { credits } from '../data/menu';
import { cartCount, subscribe } from './store';

gsap.registerPlugin(ScrollTrigger);

export function initPage({ hideNavOnScroll = true } = {}) {
  console.log(
    `%c🍪 Golden Bites%c\nDiseño y desarrollo por ${credits.name} · ${credits.url}`,
    'font: 700 16px Georgia, serif; color: #b28735',
    'font: 12px system-ui, sans-serif; color: #cd7591',
  );
  // solo en desarrollo: permite adelantar animaciones al revisar
  if (import.meta.env.DEV) (window as any).gsap = gsap;

  // barra superior: sólida al bajar, se esconde al bajar rápido y vuelve al subir
  const nav = document.querySelector<HTMLElement>('[data-nav]');
  if (nav) {
    let lastY = scrollY;
    addEventListener(
      'scroll',
      () => {
        const y = scrollY;
        nav.classList.toggle('is-scrolled', y > 20);
        if (hideNavOnScroll) nav.classList.toggle('is-hidden', y > 400 && y > lastY + 4);
        if (y < lastY - 4) nav.classList.remove('is-hidden');
        lastY = y;
      },
      { passive: true },
    );
  }

  // contador del pedido (barra superior y barra inferior en celular)
  let last = -1;
  subscribe((cart) => {
    const n = cartCount(cart);
    document.querySelectorAll<HTMLElement>('[data-cart-count]').forEach((el) => {
      el.textContent = String(n);
      el.toggleAttribute('data-empty', n === 0);
      if (last !== -1 && n !== last) {
        el.classList.remove('bump');
        void el.offsetWidth;
        el.classList.add('bump');
      }
    });
    last = n;
  });

  // elementos que aparecen al hacer scroll
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    gsap.set('[data-reveal]', { opacity: 1, y: 0 });
  } else {
    ScrollTrigger.batch('[data-reveal]', {
      start: 'top 88%',
      once: true,
      onEnter: (els) => gsap.to(els, { opacity: 1, y: 0, duration: 0.9, ease: 'expo.out', stagger: 0.08 }),
    });
  }
}
