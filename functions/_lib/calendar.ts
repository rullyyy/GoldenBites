/**
 * Evento de calendario para un pedido: archivo .ics (Google Calendar, iPhone, Outlook)
 * y enlace "Agregar a Google Calendar".
 * Hermosillo está en UTC-7 todo el año (Sonora no cambia de horario).
 */
const HMO_OFFSET_H = 7;
const EVENT_MINUTES = 60;

export type CalEvent = {
  uid: string;
  title: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM en hora de Hermosillo; vacío = evento de todo el día */
  time: string;
  description: string;
  location: string;
  url?: string;
};

const pad = (n: number) => String(n).padStart(2, '0');
const utcStamp = (d: Date) =>
  `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
const dateStamp = (d: Date) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;

/** Inicio y fin: en UTC si hay hora, o días completos si no. */
function range(ev: CalEvent) {
  const [y, m, d] = ev.date.split('-').map(Number);
  if (ev.time) {
    const [hh, mm] = ev.time.split(':').map(Number);
    const start = new Date(Date.UTC(y, m - 1, d, hh + HMO_OFFSET_H, mm));
    const end = new Date(start.getTime() + EVENT_MINUTES * 60_000);
    return { allDay: false, start: utcStamp(start), end: utcStamp(end) };
  }
  const start = new Date(Date.UTC(y, m - 1, d));
  const end = new Date(Date.UTC(y, m - 1, d + 1));
  return { allDay: true, start: dateStamp(start), end: dateStamp(end) };
}

/** Escapa texto según RFC 5545 (comas, punto y coma, diagonales y saltos de línea). */
const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Corta líneas a 75 bytes como pide el estándar (sin partir caracteres UTF-8). */
function fold(line: string) {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = '';
  for (const ch of line) {
    const limit = out.length ? 74 : 75; // las continuaciones empiezan con un espacio
    if (enc.encode(cur + ch).length > limit) {
      out.push(cur);
      cur = ch;
    } else cur += ch;
  }
  out.push(cur);
  return out.join('\r\n ');
}

export function toIcs(ev: CalEvent, now = new Date()) {
  const r = range(ev);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Golden Bites//Pedidos//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${ev.uid}`,
    `DTSTAMP:${utcStamp(now)}`,
    r.allDay ? `DTSTART;VALUE=DATE:${r.start}` : `DTSTART:${r.start}`,
    r.allDay ? `DTEND;VALUE=DATE:${r.end}` : `DTEND:${r.end}`,
    `SUMMARY:${icsText(ev.title)}`,
    `DESCRIPTION:${icsText(ev.description)}`,
    `LOCATION:${icsText(ev.location)}`,
    ...(ev.url ? [`URL:${ev.url}`] : []),
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsText(ev.title)}`,
    r.allDay ? 'TRIGGER:-PT15H' : 'TRIGGER:-PT1H', // aviso: 1 h antes, o a las 9 a.m. del día anterior
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

export function googleCalendarUrl(ev: CalEvent) {
  const r = range(ev);
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: ev.title,
    dates: `${r.start}/${r.end}`,
    details: ev.url ? `${ev.description}\n\n${ev.url}` : ev.description,
    location: ev.location,
    ctz: 'America/Hermosillo',
  });
  return `https://calendar.google.com/calendar/render?${p}`;
}

/**
 * Enlace que descarga el evento como .ics desde el sitio (iPhone, Outlook).
 * Se usa en lugar de adjuntar el archivo, para que Gmail no arme su propia tarjeta duplicada.
 */
export function calendarDownloadUrl(origin: string, ev: CalEvent) {
  const p = new URLSearchParams({ id: ev.uid, t: ev.title, d: ev.date, h: ev.time, l: ev.location, x: ev.description });
  if (ev.url) p.set('u', ev.url);
  return `${origin}/api/calendar?${p}`;
}

/** Lee y valida un evento desde los parámetros del enlace de descarga. */
export function eventFromQuery(q: URLSearchParams): CalEvent | null {
  const get = (k: string, max: number) => (q.get(k) ?? '').slice(0, max);
  const date = get('d', 10);
  const time = get('h', 5);
  const url = get('u', 300);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  if (time && !/^\d{2}:\d{2}$/.test(time)) return null;
  return {
    uid: get('id', 120).replace(/[^\w@.-]/g, '') || 'pedido@goldenbites.pages.dev',
    title: get('t', 140) || 'Pedido Golden Bites',
    date,
    time,
    location: get('l', 300),
    description: get('x', 1500),
    url: url.startsWith('https://www.google.com/maps/') ? url : undefined,
  };
}

/** Base64 de un texto UTF-8 (para adjuntar el .ics). */
export function base64Utf8(s: string) {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
