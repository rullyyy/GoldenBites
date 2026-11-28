// Builds recolorable brand masks from the original logo and cuts out the HQ cookie photos.
// Run: node tools/brand.mjs
import sharp from 'sharp';
import { writeFileSync } from 'node:fs';

const A = 'Assets';
const OUT = 'public';

/* ---------------------------------------------------------------- logo ---- */
const logo = sharp(`${A}/Golden Bites Logo.png`).ensureAlpha();
const { data: L, info: li } = await logo.raw().toBuffer({ resolveWithObject: true });
const W = li.width;

const px = (x, y) => {
  const i = (y * W + x) * 4;
  return [L[i], L[i + 1], L[i + 2], L[i + 3]];
};

// The logo sits on opaque white: unmix each pixel against white to recover
// an anti-aliased alpha for a given ink color.
const INK = { gold: [178, 135, 53], blush: [251, 217, 229], pink: [205, 117, 145] };
function coverage(p, ink) {
  const d = [255 - ink[0], 255 - ink[1], 255 - ink[2]];
  const v = [255 - p[0], 255 - p[1], 255 - p[2]];
  const dd = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
  const t = (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / dd;
  const res = Math.hypot(v[0] - t * d[0], v[1] - t * d[1], v[2] - t * d[2]);
  return { t: Math.max(0, Math.min(1, t)), res };
}
function inkAlpha(p, cls) {
  const c = coverage(p, INK[cls]);
  if (c.t < 0.04 || c.res > 22) return 0;
  if (cls === 'pink') {
    const bl = coverage(p, INK.blush);
    if (bl.t > 0.5 && bl.res < c.res) return 0; // that's the Bites letters
  }
  if (cls === 'blush' && coverage(p, INK.pink).t > 0.4 && coverage(p, INK.pink).res < c.res) return 0;
  return Math.round(c.t * 255);
}

function mask(name, cls, [x0, y0, x1, y1]) {
  let minX = 1e9, minY = 1e9, maxX = -1, maxY = -1;
  const w = x1 - x0, h = y1 - y0;
  const buf = Buffer.alloc(w * h * 4);
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const al = inkAlpha(px(x, y), cls);
      if (al < 6) continue;
      const o = ((y - y0) * w + (x - x0)) * 4;
      buf[o] = buf[o + 1] = buf[o + 2] = 255;
      buf[o + 3] = al;
      if (al > 60) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
    }
  return { name, buf, w, h, x0, y0, box: [Math.max(x0, minX - 1), Math.max(y0, minY - 1), Math.min(x1, maxX + 2), Math.min(y1, maxY + 2)] };
}

async function save(m, file) {
  const [bx0, by0, bx1, by1] = m.box;
  await sharp(m.buf, { raw: { width: m.w, height: m.h, channels: 4 } })
    .extract({ left: bx0 - m.x0, top: by0 - m.y0, width: bx1 - bx0, height: by1 - by0 })
    .png({ compressionLevel: 9 })
    .toFile(`${OUT}/brand/${file}`);
  return m.box;
}

const golden = await save(mask('golden', 'gold', [360, 140, 1286, 420]), 'golden-mask.png');
const bites = await save(mask('bites', 'blush', [950, 440, 1560, 700]), 'bites-mask.png');
const script = await save(mask('script', 'pink', [900, 410, 1060, 670]), 'script-mask.png');
const g = await save(mask('g', 'gold', [360, 140, 565, 420]), 'g-mask.png');
const b = await save(mask('b', 'blush', [950, 440, 1118, 700]), 'b-mask.png');

// Cookie illustration: flood-fill the white paper away from the crop border
const cookieBox = [1284, 190, 1680, 500];
{
  const [x0, y0, x1, y1] = cookieBox;
  const w = x1 - x0, h = y1 - y0;
  const buf = Buffer.alloc(w * h * 4);
  const bg = new Uint8Array(w * h);
  const white = (x, y) => { const p = px(x0 + x, y0 + y); return Math.min(p[0], p[1], p[2]) > 236; };
  const st = [];
  for (let x = 0; x < w; x++) st.push([x, 0], [x, h - 1]);
  for (let y = 0; y < h; y++) st.push([0, y], [w - 1, y]);
  while (st.length) {
    const [x, y] = st.pop();
    if (x < 0 || y < 0 || x >= w || y >= h || bg[y * w + x] || !white(x, y)) continue;
    bg[y * w + x] = 1;
    st.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  let minX = 1e9, minY = 1e9, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = px(x0 + x, y0 + y), o = (y * w + x) * 4;
      buf[o] = p[0]; buf[o + 1] = p[1]; buf[o + 2] = p[2];
      buf[o + 3] = bg[y * w + x] ? 0 : 255;
      if (!bg[y * w + x]) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    }
  await sharp(buf, { raw: { width: w, height: h, channels: 4 } })
    .extract({ left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 })
    .png()
    .toFile(OUT + '/brand/cookies.png');
  var cookies = [x0 + minX, y0 + minY, x0 + maxX + 1, y0 + maxY + 1];
}

// overall canvas
const all = [golden, bites, script, cookies];
const X0 = Math.min(...all.map((r) => r[0])), Y0 = Math.min(...all.map((r) => r[1]));
const X1 = Math.max(...all.map((r) => r[2])), Y1 = Math.max(...all.map((r) => r[3]));
const CW = X1 - X0, CH = Y1 - Y0;
const pct = (v) => `${(v * 100).toFixed(3)}%`;
const vars = (n, [x0, y0, x1, y1]) =>
  `  --${n}-x: ${pct((x0 - X0) / CW)};\n  --${n}-y: ${pct((y0 - Y0) / CH)};\n  --${n}-w: ${pct((x1 - x0) / CW)};\n  --${n}-h: ${pct((y1 - y0) / CH)};\n`;

writeFileSync(
  'src/styles/brand.css',
  `/* generated by tools/brand.mjs */\n.logo {\n  --logo-ar: ${CW} / ${CH};\n` +
    vars('golden', golden) + vars('bites', bites) + vars('script', script) + vars('cookies', cookies) +
    `}\n/* G ${g.join(',')}  B ${b.join(',')} */\n`,
);
console.log('logo canvas', CW, CH, { golden, bites, script, cookies, g, b });

/* ------------------------------------------------------------- cookies ---- */
const HQ = `${A}/HQ Cookies`;
const photos = {
  chispas: 'Chispas de Chocolate (1).png',
  'red-velvet': 'Red Velvet (1).png',
  nutella: 'Nutella (1).png',
  pistache: 'Pistache (1).png',
  smores: 'Smores.png',
  ferrero: 'Ferrero (1).png',
  reeses: "Reese's (1).png",
  bday: 'Happy Birthday.png',
};

/** Round cookies with a cast shadow: keep only what lies near the largest inscribed circle. */
function clipToInscribedCircle(alpha, w, h, k) {
  const d = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) d[i] = alpha[i] ? 1e9 : 0;
  const D = 1, D2 = Math.SQRT2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!d[i]) continue;
      let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + D);
      if (y > 0) v = Math.min(v, d[i - w] + D);
      if (x > 0 && y > 0) v = Math.min(v, d[i - w - 1] + D2);
      if (x < w - 1 && y > 0) v = Math.min(v, d[i - w + 1] + D2);
      d[i] = x === 0 || y === 0 ? Math.min(v, 1) : v;
    }
  let best = 0, bi = 0;
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (!d[i]) continue;
      let v = d[i];
      if (x < w - 1) v = Math.min(v, d[i + 1] + D);
      if (y < h - 1) v = Math.min(v, d[i + w] + D);
      if (x < w - 1 && y < h - 1) v = Math.min(v, d[i + w + 1] + D2);
      if (x > 0 && y < h - 1) v = Math.min(v, d[i + w - 1] + D2);
      d[i] = x === w - 1 || y === h - 1 ? Math.min(v, 1) : v;
      if (d[i] > best) { best = d[i]; bi = i; }
    }
  const cx = bi % w, cy = (bi / w) | 0, r = best * k;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) alpha[y * w + x] = 0;
}

async function cutout(id, file, strict = false, round = false, darkBg = false) {
  const img = sharp(`${HQ}/${file}`).ensureAlpha();
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const n = w * h;
  const bg = new Uint8Array(n); // 1 = background
  const isBgLike = (i) => {
    const o = i * 4;
    const r = data[o], g = data[o + 1], b = data[o + 2], a = data[o + 3];
    if (a < 40) return true;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    // strict: only near-pure white studio backgrounds (protects pale frosting)
    if (strict) return mx - mn < 16 && mx > 200;
    // low-saturation greys / whites: paper, metal trays and soft shadows
    const sat = (mx - mn) / mx;
    return mx < (darkBg ? 110 : 40) || sat < 0.2 || (mx < 150 && sat < 0.4); // last clause: warm cast shadows
  };
  // flood fill from the borders
  const stack = [];
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  while (stack.length) {
    const i = stack.pop();
    if (bg[i] || !isBgLike(i)) continue;
    bg[i] = 1;
    const x = i % w, y = (i / w) | 0;
    if (x > 0) stack.push(i - 1);
    if (x < w - 1) stack.push(i + 1);
    if (y > 0) stack.push(i - w);
    if (y < h - 1) stack.push(i + w);
  }
  // keep the largest foreground component (drops stray crumbs/noise)
  const label = new Int32Array(n);
  let best = 0, bestSize = 0, cur = 0;
  for (let s = 0; s < n; s++) {
    if (bg[s] || label[s]) continue;
    cur++;
    let size = 0;
    const st = [s];
    label[s] = cur;
    while (st.length) {
      const i = st.pop();
      size++;
      const x = i % w, y = (i / w) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1])
        if (j >= 0 && !bg[j] && !label[j]) { label[j] = cur; st.push(j); }
    }
    if (size > bestSize) { bestSize = size; best = cur; }
  }
  let alpha = Buffer.alloc(n);
  for (let i = 0; i < n; i++) alpha[i] = label[i] === best ? 255 : 0;
  // morphological opening: shaves thin bits of tray/paper stuck to the edge
  const R = Math.round(Math.min(w, h) / 120);
  const pass = (src, horiz, useMax) => {
    const dst = Buffer.alloc(n);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let v = useMax ? 0 : 255;
        for (let k = -R; k <= R; k++) {
          const xx = horiz ? x + k : x, yy = horiz ? y : y + k;
          const s2 = xx < 0 || yy < 0 || xx >= w || yy >= h ? 0 : src[yy * w + xx];
          v = useMax ? Math.max(v, s2) : Math.min(v, s2);
        }
        dst[y * w + x] = v;
      }
    return dst;
  };
  alpha = pass(pass(pass(pass(alpha, true, false), false, false), true, true), false, true);
  if (round) clipToInscribedCircle(alpha, w, h, 1.07);
  // soften the edge with a 3x3 box blur on the alpha, then write it back into the RGBA buffer
  const out = Buffer.from(data);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0, cnt = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          sum += alpha[yy * w + xx]; cnt++;
        }
      out[(y * w + x) * 4 + 3] = Math.round(sum / cnt);
    }
  const png = await sharp(out, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
  const trimmed = sharp(png).trim({ threshold: 1 });
  await trimmed
    .clone()
    .resize(640, 640, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 84, alphaQuality: 90 })
    .toFile(`${OUT}/cookies/${id}.webp`);
  await trimmed
    .clone()
    .resize(240, 240, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 80 })
    .toFile(`${OUT}/cookies/${id}-sm.webp`);
  console.log('cookie', id, w, h, 'fg', bestSize);
}

for (const [id, file] of Object.entries(photos)) await cutout(id, file, id === 'bday', id === 'nutella');

// Social preview / favicon from GB
await sharp(`${A}/GB.png`).resize(64, 64).png().toFile(`${OUT}/favicon.png`);

// Social share image (WhatsApp / Instagram link previews)
{
  const logoImg = await sharp(`${A}/Golden Bites Logo.png`).extract({ left: 360, top: 140, width: 1330, height: 570 }).resize(620).png().toBuffer();
  const cookie = await sharp(`${OUT}/cookies/nutella.webp`).resize(470).png().toBuffer();
  await sharp({ create: { width: 1200, height: 630, channels: 3, background: '#ffffff' } })
    .composite([
      { input: Buffer.from('<svg width="1200" height="630"><circle cx="930" cy="315" r="270" fill="#fbd9e5"/></svg>'), left: 0, top: 0 },
      { input: logoImg, left: 50, top: 180 },
      { input: cookie, left: 695, top: 80 },
    ])
    .jpeg({ quality: 86 })
    .toFile(`${OUT}/og.jpg`);
}

// Crumbs: split Migajas.png into its separate pieces for the hero
{
  const { data, info } = await sharp(`${HQ}/Migajas.png`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const n = w * h;
  const label = new Int32Array(n);
  const comps = [];
  for (let s = 0; s < n; s++) {
    if (label[s] || data[s * 4 + 3] < 100) continue;
    const id = comps.length + 1;
    let minX = w, minY = h, maxX = 0, maxY = 0, area = 0;
    const st = [s];
    label[s] = id;
    while (st.length) {
      const i = st.pop();
      area++;
      const x = i % w, y = (i / w) | 0;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1])
        if (j >= 0 && !label[j] && data[j * 4 + 3] >= 100) { label[j] = id; st.push(j); }
    }
    comps.push({ id, area, minX, minY, maxX, maxY });
  }
  const keep = comps.sort((a, b) => b.area - a.area).slice(0, 18);
  const meta = [];
  for (const [k, c] of keep.entries()) {
    const pad = 4;
    const left = Math.max(0, c.minX - pad), top = Math.max(0, c.minY - pad);
    const cw = Math.min(w, c.maxX + pad + 1) - left, ch = Math.min(h, c.maxY + pad + 1) - top;
    const buf = Buffer.alloc(cw * ch * 4);
    for (let y = 0; y < ch; y++)
      for (let x = 0; x < cw; x++) {
        const i = (top + y) * w + left + x, o = (y * cw + x) * 4;
        // keep this piece and its soft edge (alpha < 100 next to it), drop neighbours
        if (label[i] && label[i] !== c.id) continue;
        data.copy(buf, o, i * 4, i * 4 + 4);
      }
    await sharp(buf, { raw: { width: cw, height: ch, channels: 4 } })
      .resize({ width: Math.min(cw, 360), withoutEnlargement: true })
      .webp({ quality: 82, alphaQuality: 90 })
      .toFile(`${OUT}/crumbs/c${k}.webp`);
    meta.push({ src: `/crumbs/c${k}.webp`, w: cw, h: ch });
  }
  writeFileSync('src/data/crumbs.json', JSON.stringify(meta, null, 1));
  console.log('crumbs', meta.map((m) => `${m.w}x${m.h}`).join(' '));
}

// Email assets: PNG (WebP isn't safe in every mail client)
{
  const { mkdirSync } = await import('node:fs');
  mkdirSync(`${OUT}/email`, { recursive: true });
  for (const id of Object.keys(photos))
    await sharp(`${OUT}/cookies/${id}.webp`).resize(160, 160).png({ compressionLevel: 9 }).toFile(`${OUT}/email/${id}.png`);
  // logo sin fondo: se borra el blanco conectado al borde (el blanco dentro de las galletas se queda)
  const { data: ld, info: linfo } = await sharp(`${A}/Golden Bites Logo.png`)
    .extract({ left: 360, top: 140, width: 1330, height: 570 })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const lw = linfo.width, lh = linfo.height;
  const seen = new Uint8Array(lw * lh);
  const isWhite = (i) => Math.min(ld[i * 4], ld[i * 4 + 1], ld[i * 4 + 2]) > 238;
  const q = [];
  for (let x = 0; x < lw; x++) q.push(x, (lh - 1) * lw + x);
  for (let y = 0; y < lh; y++) q.push(y * lw, y * lw + lw - 1);
  while (q.length) {
    const i = q.pop();
    if (seen[i] || !isWhite(i)) continue;
    seen[i] = 1;
    ld[i * 4 + 3] = 0;
    const x = i % lw, y = (i / lw) | 0;
    if (x > 0) q.push(i - 1);
    if (x < lw - 1) q.push(i + 1);
    if (y > 0) q.push(i - lw);
    if (y < lh - 1) q.push(i + lw);
  }
  // huecos de las letras (o, d, e, B): fuera de la ilustración de galletas, todo el blanco se va
  const [cx0, cy0, cx1, cy1] = [cookies[0] - 360, cookies[1] - 140, cookies[2] - 360, cookies[3] - 140];
  for (let y = 0; y < lh; y++)
    for (let x = 0; x < lw; x++) {
      const i = y * lw + x;
      const inCookies = x >= cx0 && x < cx1 && y >= cy0 && y < cy1;
      if (!inCookies && isWhite(i)) ld[i * 4 + 3] = 0;
    }
  await sharp(ld, { raw: { width: lw, height: lh, channels: 4 } })
    .trim({ threshold: 1 })
    .resize(480)
    .png({ compressionLevel: 9 })
    .toFile(`${OUT}/email/golden-bites-logo.png`);
}
