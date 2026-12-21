/**
 * Periodo vacacional: días en que no hay entregas ni pick-up.
 * Se usa igual en la página y en el servidor (functions/api/order.ts).
 *
 *   from     primer día SIN entregas (AAAA-MM-DD, hora de Hermosillo)
 *   resume   primer día en que ya volvemos a entregar
 *
 * El aviso de arriba se ve desde `from` hasta el día anterior a `resume` y se quita solo.
 * Mientras tanto la gente puede seguir pidiendo, pero el calendario solo deja elegir
 * fechas desde `resume`. Para quitarlo antes, pon `active: false`.
 */
import { todayHermosillo } from './discounts';

export const vacation = {
  active: true,
  from: '2026-12-20',
  resume: '2027-01-04',
};

const addDays = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/** ¿Ese día cae dentro de las vacaciones? */
export const isVacationDay = (iso: string) => vacation.active && iso >= vacation.from && iso < vacation.resume;

/** ¿Hoy se debe mostrar el aviso? */
export const vacationNotice = (today = todayHermosillo()) => vacation.active && today >= vacation.from && today < vacation.resume;

/** ¿Todavía no regresamos? (para el aviso junto a la fecha, también antes de que empiecen) */
export const vacationPending = (today = todayHermosillo()) => vacation.active && today < vacation.resume;

/** Primer día que se puede elegir para entrega: mañana, o el regreso si mañana cae en vacaciones. */
export function minDeliveryDate(today = todayHermosillo()) {
  const tomorrow = addDays(today, 1);
  return isVacationDay(tomorrow) ? vacation.resume : tomorrow;
}

/** "lunes 4 de enero" */
export function resumeLabel() {
  const [y, m, d] = vacation.resume.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  const fmt = (o: Intl.DateTimeFormatOptions) => date.toLocaleDateString('es-MX', { ...o, timeZone: 'UTC' });
  return `${fmt({ weekday: 'long' })} ${d} de ${fmt({ month: 'long' })}`;
}
