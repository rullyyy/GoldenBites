/**
 * Entrega a domicilio sin mapa: el cliente escribe Calle · Número · Colonia y el envío
 * se calcula solo con la distancia a la cocina. El punto para medirla sale de:
 *   1. la calle que elige en la lista de sugerencias,
 *   2. su ubicación (botón "Usar mi ubicación"), o
 *   3. buscar lo que escribió (si no eligió de la lista).
 * El cliente nunca ve zonas ni tarifas, solo el costo final.
 */
import { HMO_CENTER, maxKm, zoneFor } from '../data/delivery';
import { shipping } from '../data/menu';

export type Zone = string | null;
type Listener = (zone: Zone, hasPin: boolean) => void;

let current: { zone: Zone; hasPin: boolean } = { zone: null, hasPin: false };
let started = false;
let setPinFn: ((lat: number, lng: number) => void) | null = null;
let clearPinFn: (() => void) | null = null;

export const getDelivery = () => current;

const MSG_IDLE = 'Elige tu calle de la lista o usa tu ubicación.';

export async function startDeliveryMap(root: HTMLElement, onChange: Listener) {
  if (started) return;
  started = true;

  const msg = root.querySelector<HTMLElement>('[data-zone-msg]')!;
  const latIn = root.querySelector<HTMLInputElement>('[name="lat"]')!;
  const lngIn = root.querySelector<HTMLInputElement>('[name="lng"]')!;
  const locateBtn = root.querySelector<HTMLButtonElement>('[data-locate]')!;
  const fields = addressFields(root);

  function setPin(lat: number, lng: number) {
    const hit = zoneFor(lat, lng);
    latIn.value = lat.toFixed(6);
    lngIn.value = lng.toFixed(6);
    current = { zone: hit?.id ?? null, hasPin: true };
    msg.className = `ship__zone ${hit ? 'is-in' : 'is-none'}`;
    msg.textContent = hit
      ? '✓ ¡Sí llegamos! El envío ya está sumado en tu total.'
      : 'Por ahora no llegamos a esa dirección. Escríbenos por WhatsApp y lo vemos 💛';
    onChange(current.zone, true);
  }
  function clearPin(text = MSG_IDLE) {
    latIn.value = lngIn.value = '';
    current = { zone: null, hasPin: false };
    msg.className = 'ship__zone';
    msg.textContent = text;
    onChange(null, false);
  }
  setPinFn = setPin;
  clearPinFn = () => clearPin();

  // 1. calle elegida de la lista
  let picked = '';
  setupAddressSearch(
    root,
    async (h, typedNumber) => {
      picked = h.calle;
      fields.set({ calle: h.calle, colonia: h.colonia, numero: typedNumber || undefined });
      setPin(h.lat, h.lng);
      fields.focusNumber();
      if (!h.colonia) {
        const r = await reverseGeocode(h.lat, h.lng);
        if (r?.colonia && !fields.get().colonia) fields.set({ colonia: r.colonia });
      }
    },
    msg,
  );

  // 3. si escribió la calle a mano (o la cambió), se busca al salir del campo
  let seq = 0;
  async function locateTyped() {
    const { calle, colonia } = fields.get();
    if (!calle.trim()) return clearPin();
    if (calle === picked && current.hasPin) return;
    const mine = ++seq;
    msg.className = 'ship__zone';
    msg.textContent = 'Buscando tu dirección…';
    const hit = await geocode(`${calle}${colonia ? `, ${colonia}` : ''}`);
    if (mine !== seq) return;
    if (hit) {
      picked = calle;
      setPin(hit.lat, hit.lng);
    } else clearPin('No encontramos esa calle. Elígela de la lista o usa tu ubicación 📍');
  }
  root.querySelector('[name="calle"]')!.addEventListener('change', locateTyped);
  root.querySelector('[name="colonia"]')!.addEventListener('change', () => {
    if (!current.hasPin) locateTyped();
  });

  // 2. ubicación del teléfono: la más exacta; además llena calle y colonia
  locateBtn.addEventListener('click', () => {
    if (!('geolocation' in navigator)) {
      msg.textContent = 'Tu navegador no comparte ubicación. Elige tu calle de la lista.';
      return;
    }
    locateBtn.disabled = true;
    locateBtn.textContent = 'Buscando…';
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude: lat, longitude: lng } = pos.coords;
        setPin(lat, lng);
        locateBtn.disabled = false;
        locateBtn.textContent = '📍 Usar mi ubicación';
        const r = await reverseGeocode(lat, lng);
        if (r) {
          picked = r.calle;
          fields.set({ calle: r.calle, colonia: r.colonia, numero: fields.get().numero ? undefined : r.numero });
          fields.focusNumber();
        }
      },
      () => {
        msg.className = 'ship__zone';
        msg.textContent = 'No pudimos obtener tu ubicación. Elige tu calle de la lista.';
        locateBtn.disabled = false;
        locateBtn.textContent = '📍 Usar mi ubicación';
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  });
}

/** Busca un texto (calle y colonia) dentro de Hermosillo; regresa su punto o null. */
async function geocode(q: string) {
  try {
    const res = await fetch(`${PHOTON}/api/?q=${encodeURIComponent(`${q}, Hermosillo`)}&${BIAS}&${BBOX}&limit=1`);
    const f = (await res.json()).features?.[0];
    return f ? { lat: f.geometry.coordinates[1] as number, lng: f.geometry.coordinates[0] as number } : null;
  } catch {
    return null;
  }
}

/* ---------------------------------------------------------------------------
 * Buscador de direcciones: Photon (komoot), gratis y basado en OpenStreetMap.
 * Encuentra calles, colonias y lugares; casi nunca el número exacto, por eso el
 * punto cae en la calle; el número lo escribe el cliente.
 * ------------------------------------------------------------------------- */
const PHOTON = 'https://photon.komoot.io';
const BIAS = `lat=${HMO_CENTER[0]}&lon=${HMO_CENTER[1]}`;
// recuadro de búsqueda: el círculo de cobertura más grande (1° de latitud ≈ 111 km)
const dLat = maxKm() / 111;
const dLng = maxKm() / (111 * Math.cos((shipping.origin[0] * Math.PI) / 180));
const BBOX = `bbox=${shipping.origin[1] - dLng},${shipping.origin[0] - dLat},${shipping.origin[1] + dLng},${shipping.origin[0] + dLat}`;

type Hit = { title: string; sub: string; calle: string; colonia: string; lat: number; lng: number };

const colonyOf = (p: any) => p.district ?? p.locality ?? '';

function toHit(f: any): Hit {
  const p = f.properties ?? {};
  const isStreet = p.osm_key === 'highway';
  const calle = isStreet ? p.name : (p.street ?? p.name ?? '');
  const title = [p.name ?? p.street, p.housenumber].filter(Boolean).join(' ');
  const sub = [!isStreet && p.street !== p.name ? p.street : '', colonyOf(p), p.city].filter(Boolean).join(', ');
  return { title, sub, calle, colonia: colonyOf(p), lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] };
}

/** Calle, número (si OpenStreetMap lo tiene) y colonia del punto marcado. */
async function reverseGeocode(lat: number, lng: number) {
  try {
    // varias respuestas: la primera a veces es un negocio; se prefiere la calle más cercana
    const res = await fetch(`${PHOTON}/reverse?lat=${lat}&lon=${lng}&limit=5&radius=0.3`);
    const fs: any[] = (await res.json()).features ?? [];
    if (!fs.length) return null;
    const p = (fs.find((f) => f.properties?.street || f.properties?.osm_key === 'highway') ?? fs[0]).properties ?? {};
    let colonia = colonyOf(p) || colonyOf(fs.find((f) => colonyOf(f.properties ?? {}))?.properties ?? {});
    let numero = p.housenumber ?? '';
    if (!colonia || !numero) {
      const n = await nominatimReverse(lat, lng);
      colonia ||= n.colonia;
      numero ||= n.numero;
    }
    return { calle: p.street ?? (p.osm_key === 'highway' ? p.name : '') ?? '', numero, colonia };
  } catch {
    return null;
  }
}

/** Segunda fuente (también OpenStreetMap) que a veces sí conoce la colonia. Máx. 1 consulta por segundo. */
let lastNominatim = 0;
async function nominatimReverse(lat: number, lng: number) {
  const wait = lastNominatim + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastNominatim = Date.now();
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=es`,
    );
    const a = (await res.json()).address ?? {};
    return { colonia: a.neighbourhood ?? a.suburb ?? a.quarter ?? '', numero: a.house_number ?? '' };
  } catch {
    return { colonia: '', numero: '' };
  }
}

/**
 * Los campos Calle · Número · Colonia · Referencias se juntan en el campo oculto
 * `direccion`, que es el que viaja en el pedido, el ticket y los correos.
 */
function addressFields(root: HTMLElement) {
  const $ = (n: string) => root.querySelector<HTMLInputElement>(`[name="${n}"]`)!;
  const calle = $('calle'), numero = $('numero'), colonia = $('colonia'), refs = $('referencias'), hidden = $('direccion');
  const compose = () => {
    const street = [calle.value.trim(), numero.value.trim()].filter(Boolean).join(' ');
    const base = [street, colonia.value.trim()].filter(Boolean).join(', ');
    hidden.value = base + (refs.value.trim() ? ` (${refs.value.trim()})` : '');
    hidden.dispatchEvent(new Event('change', { bubbles: true }));
  };
  [calle, numero, colonia, refs].forEach((el) => el.addEventListener('input', compose));
  return {
    get: () => ({ calle: calle.value, numero: numero.value, colonia: colonia.value }),
    set(v: { calle?: string; numero?: string; colonia?: string }) {
      if (v.calle) calle.value = v.calle;
      if (v.numero) numero.value = v.numero;
      if (v.colonia) colonia.value = v.colonia;
      [calle, numero, colonia].forEach((el) => el.classList.remove('is-invalid'));
      compose();
    },
    focusNumber: () => !numero.value && numero.focus(),
  };
}

function setupAddressSearch(root: HTMLElement, onPick: (h: Hit, typedNumber: string) => void, msg: HTMLElement) {
  const input = root.querySelector<HTMLInputElement>('[name="calle"]')!;
  const list = root.querySelector<HTMLUListElement>('[data-addr-list]')!;
  let hits: Hit[] = [];
  let active = -1;
  let timer = 0;
  let ctrl: AbortController | null = null;

  const close = () => {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    active = -1;
  };
  const render = () => {
    list.innerHTML = hits.length
      ? hits
          .map(
            (h, i) =>
              `<li role="option" id="addr-${i}" data-i="${i}" aria-selected="${i === active}">📍 <span>${esc(h.title)}<br><small>${esc(h.sub)}</small></span></li>`,
          )
          .join('')
      : '<li class="is-note">No la encontramos. Revisa cómo se escribe o usa tu ubicación 📍</li>';
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-activedescendant', active >= 0 ? `addr-${active}` : '');
  };
  const pick = (i: number) => {
    const h = hits[i];
    if (!h) return;
    // si escribió "Reforma 150", el 150 pasa al campo Número
    const typedNumber = input.value.trim().match(/\s#?(\d+[a-z]?)$/i)?.[1] ?? '';
    close();
    onPick(h, typedNumber);
  };

  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 4) return close();
    timer = window.setTimeout(async () => {
      ctrl?.abort();
      ctrl = new AbortController();
      try {
        // si escriben el número junto a la calle, se busca solo la calle
        const street = q.replace(/\s+#?\d+[a-z]?$/i, '') || q;
        const url = `${PHOTON}/api/?q=${encodeURIComponent(`${street}, Hermosillo`)}&${BIAS}&${BBOX}&limit=5`;
        const res = await fetch(url, { signal: ctrl.signal });
        const seen = new Set<string>();
        hits = ((await res.json()).features ?? []).map(toHit).filter((h: Hit) => {
          const k = `${h.title}|${h.sub}`;
          return h.title && !seen.has(k) && seen.add(k);
        });
        active = -1;
        render();
      } catch (e) {
        if ((e as Error).name !== 'AbortError') close();
      }
    }, 350);
  });

  input.addEventListener('keydown', (e) => {
    if (list.hidden || !hits.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length;
      render();
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      pick(active);
    } else if (e.key === 'Escape') close();
  });
  list.addEventListener('mousedown', (e) => {
    const li = (e.target as Element).closest<HTMLElement>('li[data-i]');
    if (!li) return;
    e.preventDefault(); // keep focus in the input
    pick(Number(li.dataset.i));
  });
  input.addEventListener('blur', () => setTimeout(close, 150));
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const resetDeliveryMap = () => clearPinFn?.();
/** Solo para pruebas y para restaurar un pin. */
export const setDeliveryPin = (lat: number, lng: number) => setPinFn?.(lat, lng);
