/**
 * Tiempo con zona horaria real.
 *
 * Una reserva se vende en la hora de pared de la sede ("sabado 20:00") pero se
 * guarda como instante UTC. Entre esas dos cosas esta el horario de verano, que
 * en el hemisferio sur cae en octubre y en el norte en marzo, que Marruecos
 * mueve por Ramadan y que media Asia directamente no aplica. Nada de esto puede
 * mover una reserva ya vendida.
 */

/** Una fecha de calendario, sin hora. */
export type CalendarDate = { y: number; m: number; d: number };
/** Una hora de pared: fecha con hora y minuto opcionales. */
export type WallInput = CalendarDate & { h?: number; mi?: number };
/** Hora de pared resuelta, con el dia de semana ISO (1 = lunes). */
export type Wall = { y: number; m: number; d: number; h: number; mi: number; s: number; weekday: number };
export type FiscalYear = { label: string; from: CalendarDate; to: CalendarDate };
export type OpeningHours = { open: string; close: string; slotMinutes: number };
export type Slot = { startUtc: number; wall: WallInput };

const DTF = new Map<string, Intl.DateTimeFormat>();

function formatterFor(tz: string): Intl.DateTimeFormat {
  let f = DTF.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short',
    });
    DTF.set(tz, f);
  }
  return f;
}

const WEEKDAYS: Record<string, number> = { Sun: 7, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Hora de pared en una zona para un instante dado. @param {number} ms @param {string} tz */
export function wallOf(ms: number, tz: string): Wall {
  const p: Record<string, string> = Object.fromEntries(
    formatterFor(tz).formatToParts(new Date(ms)).map((x) => [x.type, x.value]),
  );
  return {
    y: Number(p.year), m: Number(p.month), d: Number(p.day),
    h: Number(p.hour), mi: Number(p.minute), s: Number(p.second),
    weekday: WEEKDAYS[p.weekday], // 1 = lunes ... 7 = domingo (ISO 8601)
  };
}

/** Desfase de la zona respecto de UTC, en ms, para ese instante. */
export function tzOffset(ms: number, tz: string): number {
  const w = wallOf(ms, tz);
  return Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s) - Math.floor(ms / 1000) * 1000;
}

/**
 * Hora de pared local -> instante UTC. Dos pasadas, porque la primera puede
 * caer del lado equivocado de un salto de horario de verano.
 */
export function wallToUtc(wall: WallInput, tz: string): number {
  const naive = Date.UTC(wall.y, wall.m - 1, wall.d, wall.h ?? 0, wall.mi ?? 0, 0);
  let ms = naive - tzOffset(naive, tz);
  ms = naive - tzOffset(ms, tz);
  return ms;
}

/** true si esa hora de pared no existe (salto de primavera). */
export function isSkippedLocalTime(wall: WallInput, tz: string): boolean {
  const ms = wallToUtc(wall, tz);
  const back = wallOf(ms, tz);
  return back.h !== (wall.h ?? 0) || back.mi !== (wall.mi ?? 0);
}

export const ISO_DATE = (wall: CalendarDate): string =>
  `${String(wall.y).padStart(4, '0')}-${String(wall.m).padStart(2, '0')}-${String(wall.d).padStart(2, '0')}`;

export function parseISODate(s: string): CalendarDate {
  const [y, m, d] = s.split('-').map(Number);
  if (!y || !m || !d) throw new TypeError(`Fecha invalida: ${s}`);
  return { y, m, d };
}

export function addDays(date: CalendarDate, n: number): CalendarDate {
  const t = Date.UTC(date.y, date.m - 1, date.d + n);
  const dt = new Date(t);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

/**
 * Primer dia de la semana del calendario. Lunes en Europa y LatAm, domingo en
 * Estados Unidos y Japon, sabado en buena parte de Medio Oriente. La grilla de
 * la agenda tiene que arrancar donde el operador espera.
 */
export function startOfWeek(date: CalendarDate, tz: string, weekStart = 1): CalendarDate {
  const ms = wallToUtc({ ...date, h: 12 }, tz);
  const wd = wallOf(ms, tz).weekday;
  const back = (wd - weekStart + 7) % 7;
  return addDays(date, -back);
}

/**
 * Ejercicio fiscal. Enero en la mayor parte del mundo, abril en Reino Unido,
 * India y Japon, julio en Australia y Egipto, octubre en el sector publico
 * de Estados Unidos.
 */
export function fiscalYearOf(date: CalendarDate, startMonth = 1): FiscalYear {
  const startsBefore = date.m >= startMonth;
  const startYear = startsBefore ? date.y : date.y - 1;
  const from = { y: startYear, m: startMonth, d: 1 };
  const to = addDays({ y: startYear + 1, m: startMonth, d: 1 }, -1);
  const label = startMonth === 1 ? `${startYear}` : `${startYear}/${startYear + 1}`;
  return { label, from, to };
}

/** Genera los inicios de turno de un dia, en UTC, saltando huecos de horario de verano. */
export function slotsOfDay(date: CalendarDate, tz: string, { open, close, slotMinutes }: OpeningHours): Slot[] {
  const out: Slot[] = [];
  const [oh, om] = open.split(':').map(Number);
  const [ch, cm] = close.split(':').map(Number);
  const closeMin = ch * 60 + cm + (ch * 60 + cm <= oh * 60 + om ? 24 * 60 : 0); // cierra pasada la medianoche
  for (let t = oh * 60 + om; t + slotMinutes <= closeMin; t += slotMinutes) {
    const dayOffset = Math.floor(t / (24 * 60));
    const mins = t % (24 * 60);
    const wall = { ...addDays(date, dayOffset), h: Math.floor(mins / 60), mi: mins % 60 };
    if (isSkippedLocalTime(wall, tz)) continue;
    out.push({ startUtc: wallToUtc(wall, tz), wall });
  }
  return out;
}

/** Etiqueta de hora local para la interfaz, en el idioma del usuario. */
export function formatTime(ms: number, tz: string, locale: string, options: Intl.DateTimeFormatOptions = {}): string {
  return new Intl.DateTimeFormat(locale, { timeZone: tz, hour: '2-digit', minute: '2-digit', ...options })
    .format(new Date(ms));
}

export function formatDate(ms: number, tz: string, locale: string, options: Intl.DateTimeFormatOptions = {}): string {
  return new Intl.DateTimeFormat(locale, { timeZone: tz, dateStyle: 'full', ...options })
    .format(new Date(ms));
}

/** Primer dia de semana que declara el propio locale, si el runtime lo expone. */
export function weekStartFor(locale: string, fallback = 1): number {
  try {
    const loc = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    const info = loc.getWeekInfo?.() ?? loc.weekInfo;
    if (info && typeof info.firstDay === 'number') return info.firstDay;
  } catch { /* runtime sin weekInfo */ }
  return fallback;
}
