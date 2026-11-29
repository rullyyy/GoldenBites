// Fotos de perfil con el monograma GB (1000×1000, con margen para el recorte en círculo).
// Usa las mismas máscaras y proporciones que src/components/GB.astro.
// Uso: node tools/profile-pics.mjs  → Assets/Perfil/*.png
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

const OUT = 'Assets/Perfil';
mkdirSync(OUT, { recursive: true });

const S = 1000; // lienzo
const BOX = 660; // tamaño del monograma dentro del lienzo
const OX = (S - BOX) / 2 + BOX * -0.02; // compensa que el GB está un poco cargado a la izquierda
const OY = (S - BOX) / 2;

/** Pinta una máscara (blanco + alfa) de un color, ajustada "contain" y centrada en su caja. */
async function letter(file, color, box) {
  const meta = await sharp(file).metadata();
  const scale = Math.min(box.w / meta.width, box.h / meta.height);
  const w = Math.round(meta.width * scale);
  const h = Math.round(meta.height * scale);
  const alpha = await sharp(file)
    .resize(w, h, { kernel: 'lanczos3' })
    .extractChannel(3)
    // bordes nítidos después de escalar
    .linear(1.25, -32)
    .raw()
    .toBuffer();
  keepLargest(alpha, w, h);
  const img = await sharp({ create: { width: w, height: h, channels: 3, background: color } })
    .joinChannel(alpha, { raw: { width: w, height: h, channels: 1 } })
    .png()
    .toBuffer();
  return { input: img, left: Math.round(box.x + (box.w - w) / 2), top: Math.round(box.y + (box.h - h) / 2) };
}

/** Deja solo la figura más grande (la letra) y borra puntitos sueltos de la cursiva del logo. */
function keepLargest(a, w, h) {
  const label = new Int32Array(w * h);
  let best = 0, bestSize = 0, id = 0;
  for (let s = 0; s < w * h; s++) {
    if (label[s] || a[s] < 24) continue;
    id++;
    let size = 0;
    const st = [s];
    label[s] = id;
    while (st.length) {
      const i = st.pop();
      size++;
      const x = i % w, y = (i / w) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1])
        if (j >= 0 && !label[j] && a[j] >= 24) { label[j] = id; st.push(j); }
    }
    if (size > bestSize) { bestSize = size; best = id; }
  }
  // conserva el borde suave (alfa < 24) solo si toca la letra
  for (let i = 0; i < w * h; i++) {
    if (label[i] === best) continue;
    if (label[i]) { a[i] = 0; continue; }
    const x = i % w, y = (i / w) | 0;
    const near = [i - 1, i + 1, i - w, i + w].some((j, k) =>
      (k === 0 && x > 0) || (k === 1 && x < w - 1) || (k === 2 && y > 0) || (k === 3 && y < h - 1) ? label[j] === best : false,
    );
    if (!near) a[i] = 0;
  }
}

let shiftX = 0; // sin galletas el GB queda cargado a la izquierda: se recorre al centro
const pct = (x, y, w, h) => ({ x: OX + shiftX + BOX * x, y: OY + BOX * y, w: BOX * w, h: BOX * h });

async function make(name, { bg, g, b, cookies = true }) {
  shiftX = cookies ? 0 : BOX * 0.07;
  const layers = [
    await letter('public/brand/b-mask.png', b, pct(0.4, 0.4, 0.44, 0.58)),
    await letter('public/brand/g-mask.png', g, pct(0.02, 0.04, 0.52, 0.66)),
  ];
  if (cookies) {
    const w = Math.round(BOX * 0.46);
    layers.push({
      input: await sharp('public/brand/cookies.png').resize({ width: w, kernel: 'lanczos3' }).toBuffer(),
      left: Math.round(OX + BOX * 0.5),
      top: Math.round(OY + BOX * 0.12),
    });
  }
  await sharp({ create: { width: S, height: S, channels: 3, background: bg } })
    .composite(layers)
    .png()
    .toFile(`${OUT}/${name}.png`);
  console.log(`${OUT}/${name}.png`);
}

const C = { gold: '#b28735', blush: '#fbd9e5', pink: '#cd7591', cream: '#f7f5ec', cocoa: '#3b2418' };

await make('gb-original-crema', { bg: C.cream, g: C.gold, b: C.blush });
await make('gb-blanco-dorado', { bg: C.gold, g: '#ffffff', b: '#ffffff', cookies: false });
await make('gb-cafe', { bg: C.cocoa, g: C.gold, b: C.blush });
await make('gb-rosa', { bg: C.blush, g: C.gold, b: C.pink });
