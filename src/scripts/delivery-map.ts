/**
 * Mapa de entrega: el cliente marca su casa y el envío se calcula solo según la
 * distancia a la cocina. Leaflet + OpenStreetMap, sin cuentas ni costo.
 * Se carga solo cuando el cliente elige "A domicilio".
 */
import { HMO_CENTER, maxKm, zoneFor } from '../data/delivery';
import { shipping } from '../data/menu';

export type Zone = string | null;
type Listener = (zone: Zone, hasPin: boolean) => void;

let current: { zone: Zone; hasPin: boolean } = { zone: null, hasPin: false };
let started = false;
let setPinFn: ((lat: number, lng: number, fly?: boolean) => void) | null = null;
let clearPinFn: (() => void) | null = null;

export const getDelivery = () => current;

export async function startDeliveryMap(root: HTMLElement, onChange: Listener) {
  if (started) return;
  started = true;
  const L = (await import('leaflet')).default;
  await import('leaflet/dist/leaflet.css');

  const mapEl = root.querySelector<HTMLElement>('[data-map]')!;
  const msg = root.querySelector<HTMLElement>('[data-zone-msg]')!;
  const latIn = root.querySelector<HTMLInputElement>('[name="lat"]')!;
  const lngIn = root.querySelector<HTMLInputElement>('[name="lng"]')!;
  const locateBtn = root.querySelector<HTMLButtonElement>('[data-locate]')!;

  const map = L.map(mapEl, { zoomControl: true, scrollWheelZoom: false, tap: true } as L.MapOptions).setView(HMO_CENTER, 12);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);

  // círculos de cobertura (del más grande al más chico) para que el cliente entienda el precio.
  // No se marca el centro: es un punto aproximado de la colonia, no la dirección.
  [...shipping.zones].reverse().forEach((z, i) =>
    L.circle(shipping.origin, {
      radius: z.maxKm * 1000,
      color: i === 0 ? '#cd7591' : '#b28735',
      weight: 2,
      dashArray: i === 0 ? '6 6' : undefined,
      fillColor: i === 0 ? '#cd7591' : '#b28735',
      fillOpacity: i === 0 ? 0.05 : 0.12,
      interactive: false,
    }).addTo(map),
  );
  // vista inicial: el círculo cercano completo
  const home = L.latLng(shipping.origin).toBounds(shipping.zones[0].maxKm * 2000).pad(0.1);
  const resetView = () => map.fitBounds(home);
  resetView();

  const icon = L.divIcon({ className: '', html: '<div class="gb-pin"></div>', iconSize: [34, 34], iconAnchor: [17, 41] });
  let marker: L.Marker | null = null;

  function update(lat: number, lng: number) {
    const hit = zoneFor(lat, lng);
    const zone = shipping.zones.find((z) => z.id === hit?.id);
    latIn.value = lat.toFixed(6);
    lngIn.value = lng.toFixed(6);
    current = { zone: hit?.id ?? null, hasPin: true };
    msg.className = `ship__zone ${!zone ? 'is-none' : zone === shipping.zones[0] ? 'is-in' : 'is-out'}`;
    msg.textContent = zone
      ? `✓ A unos ${hit!.km.toLocaleString('es-MX')} km · envío $${zone.price}`
      : `Por ahora solo entregamos a ${maxKm()} km a la redonda. Escríbenos por WhatsApp y lo vemos 💛`;
    onChange(current.zone, true);
  }

  function setPin(lat: number, lng: number, fly = false) {
    if (!marker) {
      marker = L.marker([lat, lng], { icon, draggable: true, keyboard: true, title: 'Tu ubicación de entrega' }).addTo(map);
      marker.on('dragend', () => {
        const p = marker!.getLatLng();
        update(p.lat, p.lng);
      });
    } else marker.setLatLng([lat, lng]);
    if (fly) map.flyTo([lat, lng], 16, { duration: 0.8 });
    update(lat, lng);
  }
  setPinFn = setPin;
  clearPinFn = () => {
    marker?.remove();
    marker = null;
    latIn.value = lngIn.value = '';
    current = { zone: null, hasPin: false };
    msg.className = 'ship__zone';
    msg.textContent = 'Escribe tu dirección, toca el mapa o usa tu ubicación.';
    resetView();
    onChange(null, false);
  };

  map.on('click', (e: L.LeafletMouseEvent) => setPin(e.latlng.lat, e.latlng.lng));

  locateBtn.addEventListener('click', () => {
    if (!('geolocation' in navigator)) {
      msg.textContent = 'Tu navegador no comparte ubicación. Toca el mapa para marcar tu casa.';
      return;
    }
    locateBtn.disabled = true;
    locateBtn.textContent = 'Buscando…';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPin(pos.coords.latitude, pos.coords.longitude, true);
        locateBtn.dispatchEvent(new Event('gb:located'));
        locateBtn.disabled = false;
        locateBtn.textContent = '📍 Usar mi ubicación';
      },
      () => {
        msg.className = 'ship__zone';
        msg.textContent = 'No pudimos obtener tu ubicación. Toca el mapa para marcar tu casa.';
        locateBtn.disabled = false;
        locateBtn.textContent = '📍 Usar mi ubicación';
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  });

  setupAddressSearch(root, (lat, lng) => setPin(lat, lng, true), msg);

  // al marcar en el mapa o con "Usar mi ubicación", sugiere la calle si la dirección está vacía
  const addr = root.querySelector<HTMLInputElement>('[name="direccion"]')!;
  const fillFromPin = async () => {
    if (addr.value.trim() || !latIn.value) return;
    const label = await reverseGeocode(Number(latIn.value), Number(lngIn.value));
    if (label && !addr.value.trim()) {
      addr.value = `${label}, `;
      addr.dispatchEvent(new Event('change', { bubbles: true }));
    }
  };
  map.on('click', fillFromPin);
  locateBtn.addEventListener('gb:located', fillFromPin);

  // el contenedor estaba oculto: Leaflet necesita recalcular su tamaño
  requestAnimationFrame(() => {
    map.invalidateSize();
    if (!current.hasPin) resetView();
  });
}

/* ---------------------------------------------------------------------------
 * Buscador de direcciones: Photon (komoot), gratis y basado en OpenStreetMap.
 * Encuentra calles, colonias y lugares; casi nunca el número exacto, por eso el
 * pin cae en la calle y el cliente lo afina.
 * ------------------------------------------------------------------------- */
const PHOTON = 'https://photon.komoot.io';
const BIAS = `lat=${HMO_CENTER[0]}&lon=${HMO_CENTER[1]}`;
// recuadro de búsqueda: el círculo de cobertura más grande (1° de latitud ≈ 111 km)
const dLat = maxKm() / 111;
const dLng = maxKm() / (111 * Math.cos((shipping.origin[0] * Math.PI) / 180));
const BBOX = `bbox=${shipping.origin[1] - dLng},${shipping.origin[0] - dLat},${shipping.origin[1] + dLng},${shipping.origin[0] + dLat}`;

type Hit = { title: string; sub: string; lat: number; lng: number };

function toHit(f: any): Hit {
  const p = f.properties ?? {};
  const street = p.street && p.street !== p.name ? p.street : '';
  const title = [p.name ?? p.street, p.housenumber].filter(Boolean).join(' ');
  const sub = [street, p.district ?? p.locality, p.city].filter(Boolean).join(', ');
  return { title, sub, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] };
}

async function reverseGeocode(lat: number, lng: number) {
  try {
    const res = await fetch(`${PHOTON}/reverse?lat=${lat}&lon=${lng}&limit=1`);
    const f = (await res.json()).features?.[0];
    if (!f) return '';
    const p = f.properties ?? {};
    const street = [p.street ?? p.name, p.housenumber].filter(Boolean).join(' ');
    return [street, p.district ?? p.locality].filter(Boolean).join(', ');
  } catch {
    return '';
  }
}

function setupAddressSearch(root: HTMLElement, onPick: (lat: number, lng: number) => void, msg: HTMLElement) {
  const input = root.querySelector<HTMLInputElement>('[name="direccion"]')!;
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
      : '<li class="is-note">No encontramos esa calle. Marca tu casa directo en el mapa 👇</li>';
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-activedescendant', active >= 0 ? `addr-${active}` : '');
  };
  const pick = (i: number) => {
    const h = hits[i];
    if (!h) return;
    onPick(h.lat, h.lng);
    msg.insertAdjacentHTML('beforeend', '<br><small>Si no es tu casa exacta, arrastra el pin.</small>');
    close();
    input.focus();
  };

  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 4) return close();
    timer = window.setTimeout(async () => {
      ctrl?.abort();
      ctrl = new AbortController();
      try {
        const url = `${PHOTON}/api/?q=${encodeURIComponent(`${q}, Hermosillo`)}&${BIAS}&${BBOX}&limit=5`;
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
export const setDeliveryPin = (lat: number, lng: number) => setPinFn?.(lat, lng, true);
