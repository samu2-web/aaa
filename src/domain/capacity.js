// @ts-check
import { money } from '../core/money.js';
import { slotsOfDay, parseISODate, addDays, ISO_DATE, wallOf } from '../core/time.js';

/**
 * Capacidad instalada y cuanto de ella se vendio.
 *
 * La hora-cancha es inventario perecedero: no se guarda ni se vende manana. El
 * unico numero honesto es cuantas horas HABIA para vender, no cuantas se
 * vendieron. De ahi sale el RevPACH: ingreso por hora-cancha DISPONIBLE.
 */
export function capacity(db, venueId, { fromDate, toDate }) {
  const venue = db.prepare('SELECT * FROM venues WHERE id = ?').get(venueId);
  if (!venue) throw new Error(`No existe la sede ${venueId}`);
  const courts = db.prepare('SELECT * FROM courts WHERE venue_id = ? AND active = 1').all(venueId);

  let availableMinutes = 0;
  const perCourt = new Map();
  for (const court of courts) {
    let mins = 0;
    let d = parseISODate(fromDate);
    const end = parseISODate(toDate);
    while (ISO_DATE(d) <= ISO_DATE(end)) {
      const slots = slotsOfDay(d, venue.timezone, {
        open: venue.open_time, close: venue.close_time, slotMinutes: court.slot_minutes,
      });
      mins += slots.length * court.slot_minutes;
      d = addDays(d, 1);
    }
    availableMinutes += mins;
    perCourt.set(court.id, { court, availableMinutes: mins, soldMinutes: 0, revenueMinor: 0 });
  }

  const sold = db.prepare(`
    SELECT court_id, slot_count, net_minor, status,
           (SELECT slot_minutes FROM courts WHERE courts.id = bookings.court_id) AS slot_minutes
      FROM bookings
     WHERE venue_id = ? AND local_date BETWEEN ? AND ? AND status <> 'cancelled'`)
    .all(venueId, fromDate, toDate);

  let soldMinutes = 0, revenue = 0;
  for (const b of sold) {
    const m = b.slot_count * b.slot_minutes;
    soldMinutes += m;
    revenue += b.net_minor;
    const c = perCourt.get(b.court_id);
    if (c) { c.soldMinutes += m; c.revenueMinor += b.net_minor; }
  }

  const availableHours = availableMinutes / 60;
  const soldHours = soldMinutes / 60;
  return {
    venue,
    fromDate, toDate,
    availableHours, soldHours,
    occupancy: availableHours ? soldHours / availableHours : 0,
    revenue: money(revenue, venue.currency),
    // RevPACH: el KPI que distingue "vendi caro" de "vendi mucho"
    revpach: money(availableHours ? Math.round(revenue / availableHours) : 0, venue.currency),
    idleHours: availableHours - soldHours,
    courts: [...perCourt.values()].map((c) => ({
      id: c.court.id, name: c.court.name, sport: c.court.sport,
      availableHours: c.availableMinutes / 60,
      soldHours: c.soldMinutes / 60,
      occupancy: c.availableMinutes ? c.soldMinutes / c.availableMinutes : 0,
      revenue: money(c.revenueMinor, venue.currency),
      revpach: money(c.availableMinutes ? Math.round(c.revenueMinor / (c.availableMinutes / 60)) : 0, venue.currency),
    })),
  };
}

/**
 * Mapa de calor dia de semana x hora local. Muestra donde esta el hueco, que es
 * el primer paso para llenarlo.
 */
export function heatmap(db, venueId, { fromDate, toDate }) {
  const venue = db.prepare('SELECT * FROM venues WHERE id = ?').get(venueId);
  const rows = db.prepare(`
    SELECT start_utc, slot_count, net_minor,
           (SELECT slot_minutes FROM courts WHERE courts.id = bookings.court_id) AS slot_minutes
      FROM bookings WHERE venue_id = ? AND local_date BETWEEN ? AND ? AND status <> 'cancelled'`)
    .all(venueId, fromDate, toDate);
  /** @type {Record<string, {bookings:number, revenueMinor:number}>} */
  const cells = {};
  for (const r of rows) {
    for (let i = 0; i < r.slot_count; i++) {
      const w = wallOf(r.start_utc + i * r.slot_minutes * 60_000, venue.timezone);
      const k = `${w.weekday}:${w.h}`;
      cells[k] ??= { bookings: 0, revenueMinor: 0 };
      cells[k].bookings += 1;
      cells[k].revenueMinor += Math.round(r.net_minor / r.slot_count);
    }
  }
  return { currency: venue.currency, timezone: venue.timezone, cells };
}
