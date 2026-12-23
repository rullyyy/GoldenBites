/**
 * El ticket en versión foto (PNG): mismo formato que el de la pantalla, con todas las galletas del pedido
 * a la vista. Se dibuja a mano en un canvas para que salga igual en cualquier celular.
 */
import { cookieById, itemTitle, money, priceOf } from './store';
import type { TicketData } from './ticket';

const C = { gold: '#b28735', pink: '#cd7591', pinkDeep: '#a8527a', blush: '#fbd9e5', blushSoft: '#fcebf1', cream: '#f7f5ec', paper: '#fffdf7', cocoa: '#3b2418', soft: '#6b4a37', line: 'rgba(59,36,24,.22)' };
const BODY = "'Bricolage Grotesque Variable', system-ui, sans-serif";
const DISPLAY = "'Fraunces Variable', Georgia, serif";
const HAND = "'Caveat', cursive";

/* ------------------------------------------- compartido con el ticket de la pantalla */

export function whenText(fecha: string, hora: string) {
  const [y, m, d] = fecha.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  if (!hora) return day;
  const [h, mi] = hora.split(':').map(Number);
  return `${day} · ${((h + 11) % 12) + 1}:${String(mi).padStart(2, '0')}\u00a0${h >= 12 ? 'p.m.' : 'a.m.'}`;
}

export const createdText = () =>
  new Date().toLocaleString('es-MX', { timeZone: 'America/Hermosillo', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Barras del código decorativo, siempre las mismas para el mismo folio: [x, ancho] sobre `width`. */
export function barcodeBars(code: string) {
  let x = 0;
  const bars: [number, number][] = [];
  const put = (w: number, on: boolean) => {
    if (on) bars.push([x, w]);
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
  return { bars, width: x };
}

/* ------------------------------------------------------------------ dibujo */

type Img = CanvasImageSource & { width: number; height: number };
export type TicketArt = {
  golden: Img; bites: Img; script: Img; crumbs: Img; g: Img; b: Img;
  cookies: Map<string, Img>;
  makeCanvas: (w: number, h: number) => HTMLCanvasElement;
};

const M = 24; // margen de la foto
const W = 362; // ancho del papel
const PAD = 22;
export const PHOTO_W = W + M * 2;

/** Dibuja el ticket y regresa el alto total. Con `height` en 0 solo mide. */
export function drawTicket(ctx: CanvasRenderingContext2D, t: TicketData, created: string, art: TicketArt, height: number): number {
  const L = M + PAD;
  const R = M + W - PAD;
  const inner = R - L;
  const mid = M + W / 2;

  const font = (weight: number, px: number, family = BODY) => (ctx.font = `${weight} ${px}px ${family}`);
  const widthOf = (s: string, sp = 0) => (sp ? [...s].reduce((w, ch) => w + ctx.measureText(ch).width + sp, -sp) : ctx.measureText(s).width);
  /** `sp` = espacio entre letras (a mano: Safari no lo trae en canvas) */
  const text = (s: string, x: number, y: number, color: string, align: 'left' | 'center' | 'right' = 'left', sp = 0) => {
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    let at = align === 'left' ? x : align === 'right' ? x - widthOf(s, sp) : x - widthOf(s, sp) / 2;
    if (!sp) return void ctx.fillText(s, at, y);
    for (const ch of s) {
      ctx.fillText(ch, at, y);
      at += ctx.measureText(ch).width + sp;
    }
  };
  const clip = (s: string, max: number) => {
    if (widthOf(s) <= max) return s;
    while (s && widthOf(`${s}…`) > max) s = s.slice(0, -1);
    return `${s.trimEnd()}…`;
  };
  const wrap = (s: string, max: number) => {
    const lines: string[] = [];
    let cur = '';
    for (const w of s.split(' ')) {
      const next = cur ? `${cur} ${w}` : w;
      if (cur && widthOf(next) > max) {
        lines.push(cur);
        cur = w;
      } else cur = next;
    }
    return [...lines, cur].map((l) => clip(l, max));
  };
  const dashed = (x1: number, x2: number, y: number, dash = [5, 4]) => {
    ctx.save();
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 2;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(x1, y);
    ctx.lineTo(x2, y);
    ctx.stroke();
    ctx.restore();
  };
  const star = (x: number, y: number, r: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 - Math.PI / 2;
      const q = i % 2 ? r * 0.32 : r;
      ctx.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
    }
    ctx.closePath();
    ctx.fill();
  };
  const box = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };
  /** Pinta una máscara de la marca (letras del logo) del color que se pida. */
  const tint = (img: Img, color: string, x: number, y: number, w: number, h: number) => {
    const c = art.makeCanvas(img.width, img.height);
    const k = c.getContext('2d')!;
    k.drawImage(img, 0, 0);
    k.globalCompositeOperation = 'source-in';
    k.fillStyle = color;
    k.fillRect(0, 0, img.width, img.height);
    ctx.drawImage(c, x, y, w, h);
  };
  /** Dentro del cuadro sin deformarse. */
  const contain = (img: Img, x: number, y: number, w: number, h: number) => {
    const s = Math.min(w / img.width, h / img.height);
    return [x + (w - img.width * s) / 2, y + (h - img.height * s) / 2, img.width * s, img.height * s] as const;
  };

  /* fondo y papel con la orilla dentada */
  if (height) {
    ctx.fillStyle = C.blush;
    ctx.fillRect(0, 0, PHOTO_W, height);
    const bottom = height - M;
    const teeth = Math.round(W / 18);
    const tw = W / teeth;
    ctx.save();
    ctx.shadowColor = 'rgba(59,36,24,.28)';
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 16;
    ctx.fillStyle = C.paper;
    ctx.beginPath();
    ctx.moveTo(M, M);
    ctx.lineTo(M + W, M);
    ctx.lineTo(M + W, bottom - 9);
    for (let i = teeth; i > 0; i--) {
      ctx.lineTo(M + (i - 0.5) * tw, bottom);
      ctx.lineTo(M + (i - 1) * tw, bottom - 9);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.textBaseline = 'alphabetic';

  /* encabezado: el logo, con las mismas medidas que src/styles/brand.css */
  let y = M + 20;
  const lw = 130;
  const lh = (lw * 531) / 1289;
  const lx = mid - lw / 2;
  const part = (x: number, py: number, w: number, h: number) => [lx + lw * x, y + lh * py, lw * w, lh * h] as const;
  tint(art.golden, C.gold, ...part(0, 0, 0.69977, 0.46893));
  tint(art.bites, C.blush, ...part(0.44143, 0.53107, 0.47324, 0.46893));
  tint(art.script, C.pink, ...part(0.41427, 0.49718, 0.10396, 0.44633));
  ctx.drawImage(art.crumbs, ...part(0.70054, 0.07345, 0.29946, 0.55367));
  y += lh + 18;
  font(500, 12);
  text('Hermosillo, Sonora · @goldenbiteshmo', mid, y, C.soft, 'center', 0.8);

  y += 32;
  font(800, 11.5);
  const kick = 'PEDIDO RECIBIDO';
  const kw = widthOf(kick, 2.7);
  text(kick, mid, y, C.pinkDeep, 'center', 2.7);
  star(mid - kw / 2 - 13, y - 4, 5, C.pinkDeep);
  star(mid + kw / 2 + 13, y - 4, 5, C.pinkDeep);

  y += 34;
  font(800, 30, DISPLAY);
  text(clip(`¡Gracias, ${t.nombre.trim().split(/\s+/)[0]}!`, inner), mid, y, C.cocoa, 'center');

  y += 16;
  const bw = (inner - 8) / 2;
  ([['FOLIO', t.folio], ['EMITIDO', created]] as const).forEach(([k, v], i) => {
    const x = L + i * (bw + 8);
    ctx.fillStyle = C.blushSoft;
    box(x, y, bw, 48, 10);
    ctx.fill();
    font(800, 10.5);
    text(k, x + bw / 2, y + 18, C.pinkDeep, 'center', 1.7);
    font(700, 14);
    text(clip(v, bw - 10), x + bw / 2, y + 37, C.cocoa, 'center');
  });
  y += 48 + 18;
  dashed(M, M + W, y);

  /* el pedido, caja por caja y con cada galleta */
  y += 8;
  for (const it of t.items) {
    y += 24;
    const n = it.cookies.length;
    const price = money(priceOf(it.cookies));
    font(800, 17);
    const pw = widthOf(price);
    text(price, R, y, C.cocoa, 'right');
    const name = clip(itemTitle(it), inner - pw - 100);
    const nw = widthOf(name);
    text(name, L, y, C.cocoa);
    font(500, 13.5);
    text(`· ${n} galleta${n === 1 ? '' : 's'}`, L + nw + 6, y, C.soft);
    const counts = new Map<string, number>();
    it.cookies.forEach((id) => counts.set(id, (counts.get(id) ?? 0) + 1));
    for (const [id, q] of counts) {
      y += 25;
      const c = cookieById(id);
      const img = art.cookies.get(id);
      if (img) ctx.drawImage(img, ...contain(img, L, y - 16, 22, 22));
      font(500, 14.5);
      const label = `${q}× ${c.name}`;
      const sum = money(c.price * q);
      text(label, L + 30, y, C.soft);
      text(sum, R, y, C.soft, 'right');
      dashed(L + 30 + widthOf(label) + 8, R - widthOf(sum) - 8, y - 2, [2, 4]);
    }
    y += 8;
  }

  /* totales */
  y += 14;
  dashed(L, R, y);
  y += 2;
  const disc = t.discount?.amount ?? 0;
  const pair = (k: string, v: string, color: string = C.cocoa, kColor: string = C.soft) => {
    font(700, 15.5);
    const lines = wrap(v, inner * 0.68);
    lines.forEach((l, i) => text(l, R, y + 22 + i * 20, color, 'right'));
    font(500, 15);
    text(clip(k, inner * 0.68), L, y + 22, kColor);
    y += 24 + (lines.length - 1) * 20;
  };
  pair('Galletas', money(t.subtotal));
  if (t.discount) pair(t.discount.label, `−${money(disc)}`, C.pinkDeep, C.pinkDeep);
  pair('Envío', t.ship ? money(t.ship) : t.shipLabel);
  if (t.gift) pair('Premio Golden Club', `${t.gift} de regalo`, C.pinkDeep, C.pinkDeep);
  y += 38;
  font(800, 12);
  text('TOTAL', L, y, C.pinkDeep, 'left', 2.4);
  font(800, 34, DISPLAY);
  text(money(t.subtotal - disc + t.ship), R, y, C.gold, 'right');

  /* entrega */
  y += 18;
  dashed(L, R, y);
  y += 2;
  pair('Entrega', t.entrega === 'A domicilio' ? `A domicilio · ${t.direccion}` : 'Pasas por él (te mandamos la ubicación)');
  pair('Para', whenText(t.fecha, t.hora));
  pair('Pago', t.pago);

  y += 36;
  font(600, 20, HAND);
  text('Te escribimos muy pronto para confirmar 💛', mid, y, C.pinkDeep, 'center');

  /* código de barras y sello */
  y += 18;
  const { bars, width } = barcodeBars(t.folio);
  const barW = inner - 94;
  ctx.fillStyle = C.cocoa;
  for (const [x, w] of bars) ctx.fillRect(L + 2 + (x / width) * barW, y, (w / width) * barW, 40);
  y += 56;
  font(700, 12);
  text(t.folio, L + 2 + barW / 2, y, C.soft, 'center', 2);

  ctx.save();
  ctx.translate(R - 32, y - 30);
  ctx.rotate((-14 * Math.PI) / 180);
  ctx.scale(80 / 120, 80 / 120);
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = C.pinkDeep;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 56, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.setLineDash([2, 3]);
  ctx.beginPath();
  ctx.arc(0, 0, 33, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  font(800, 10.5);
  const ring = 'RECIBIDO * GOLDEN BITES * RECIBIDO * ';
  const adv = [...ring].map((ch) => (ch === '*' ? 9 : ctx.measureText(ch).width));
  const gap = (2 * Math.PI * 43 - adv.reduce((s, w) => s + w, 0)) / ring.length; // da la vuelta completa
  let arc = 0;
  [...ring].forEach((ch, i) => {
    ctx.save();
    ctx.rotate(-Math.PI / 2 + (arc + adv[i] / 2) / 43);
    ctx.translate(0, -43);
    if (ch === '*') star(0, -3.5, 4.5, C.pinkDeep);
    else text(ch, 0, 0, C.pinkDeep, 'center');
    ctx.restore();
    arc += adv[i] + gap;
  });
  const s = 43; // monograma GB, mismas medidas que src/components/GB.astro
  const at = (img: Img, x: number, py: number, w: number, h: number) => contain(img, -s / 2 + s * x, -s / 2 + s * py, s * w, s * h);
  tint(art.b, C.pinkDeep, ...at(art.b, 0.4, 0.4, 0.44, 0.58));
  tint(art.g, C.pinkDeep, ...at(art.g, 0.02, 0.04, 0.52, 0.66));
  ctx.restore();

  return Math.ceil(y + 28 + M);
}

/* ------------------------------------------------------------------ foto */

const loadImg = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`no cargó ${src}`));
    img.src = src;
  });

export async function ticketPhoto(t: TicketData, created: string): Promise<Blob> {
  const makeCanvas = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ids = [...new Set(t.items.flatMap((it) => it.cookies))];
  const [golden, bites, script, crumbs, g, b, ...pics] = await Promise.all([
    ...['golden-mask', 'bites-mask', 'script-mask', 'cookies', 'g-mask', 'b-mask'].map((n) => loadImg(`/brand/${n}.png`)),
    ...ids.map((id) => loadImg(cookieById(id).img.replace('.webp', '-sm.webp'))),
  ]);
  // el canvas no espera a que lleguen las letras: hay que pedirlas antes
  await Promise.all([500, 700, 800].map((w) => document.fonts.load(`${w} 16px ${BODY}`)).concat(document.fonts.load(`800 30px ${DISPLAY}`), document.fonts.load(`600 23px ${HAND}`))).catch(() => null);
  const art: TicketArt = { golden, bites, script, crumbs, g, b, cookies: new Map(ids.map((id, i) => [id, pics[i]])), makeCanvas };

  const h = drawTicket(makeCanvas(1, 1).getContext('2d')!, t, created, art, 0);
  // 3× para que se lea nítido; en pedidos enormes baja, porque iPhone no acepta fotos de más de ~16 MP
  const scale = Math.min(3, Math.sqrt(14e6 / (PHOTO_W * h)));
  const canvas = makeCanvas(Math.round(PHOTO_W * scale), Math.round(h * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  drawTicket(ctx, t, created, art, h);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('sin foto'))), 'image/png'));
}

/** Guarda la foto como lo permita el aparato. 'mostrar' = hay que enseñarla para mantenerla presionada. */
export async function savePhoto(blob: Blob, folio: string): Promise<'guardada' | 'compartida' | 'cancelada' | 'mostrar'> {
  const ua = navigator.userAgent;
  const ios = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  // el navegador de Instagram o Facebook no deja descargar ni compartir archivos
  if (/instagram|fban|fbav|fb_iab|; wv\)/i.test(ua)) return 'mostrar';
  const file = new File([blob], `Golden-Bites-${folio}.png`, { type: 'image/png' });
  if (ios) {
    // hoja de compartir → "Guardar imagen" la manda a Fotos
    if (!navigator.canShare?.({ files: [file] })) return 'mostrar';
    try {
      await navigator.share({ files: [file] });
      return 'compartida';
    } catch (e) {
      return (e as Error).name === 'AbortError' ? 'cancelada' : 'mostrar';
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  return 'guardada';
}
