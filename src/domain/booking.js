// @ts-check
import { id, tx } from '../db/db.js';
import { money } from '../core/money.js';
import { wallOf, ISO_DATE } from '../core/time.js';
import { quote, decomposeReceived } from './pricing.js';
import { post } from '../ledger/posting.js';

export class SlotTakenError extends Error {
  constructor(courtName, when) {
    super(`La cancha ${courtName} ya esta reservada en ese turno (${when})`);
    this.name = 'SlotTakenError';
    this.code = 'SLOT_TAKEN';
  }
}

/** Contexto de un tenant: plan de cuentas, region y sede. */
export function contextOf(db, venueId, { region, chart }) {
  const venue = db.prepare('SELECT * FROM venues WHERE id = ?').get(venueId);
  if (!venue) throw new Error(`No existe la sede ${venueId}`);
  const tenant = db.prepare('SELECT * FROM tenants WHERE id = ?').get(venue.tenant_id);
  return { venue, tenant, region, chart };
}

/**
 * Crea la reserva y ocupa sus turnos en la misma transaccion.
 *
 * La proteccion contra doble reserva es la clave primaria de booking_slots: si
 * dos operadores cargan el mismo turno a la vez, la segunda insercion viola la
 * unicidad y toda la transaccion se deshace. No hay ventana de carrera posible,
 * y funciona igual en SQLite, PostgreSQL o MySQL.
 */
export function createBooking(db, ctx, { courtId, customerId, startUtc, slotCount = 1, status = 'pending' }) {
  const court = db.prepare('SELECT * FROM courts WHERE id = ?').get(courtId);
  if (!court) throw new Error(`No existe la cancha ${courtId}`);
  const { venue, region } = ctx;
  const q = quote(db, { court, startUtc, slotCount, venue, region });
  const slotMs = court.slot_minutes * 60_000;
  const endUtc = startUtc + slotCount * slotMs;
  const bookingId = id('bk');
  const localDate = ISO_DATE(wallOf(startUtc, venue.timezone));

  return tx(db, () => {
    db.prepare(`INSERT INTO bookings
        (id, tenant_id, venue_id, court_id, customer_id, start_utc, end_utc, local_date, slot_count,
         status, currency, net_minor, tax_minor, gross_minor, paid_minor, created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?)`)
      .run(bookingId, venue.tenant_id, venue.id, courtId, customerId ?? null, startUtc, endUtc,
        localDate, slotCount, status, q.currency, q.net.amount, q.tax.amount, q.gross.amount, Date.now());

    const insSlot = db.prepare('INSERT INTO booking_slots (court_id, slot_start_utc, booking_id) VALUES (?,?,?)');
    for (let i = 0; i < slotCount; i++) {
      try {
        insSlot.run(courtId, startUtc + i * slotMs, bookingId);
      } catch (e) {
        const msg = String(e?.message ?? '');
        if (/UNIQUE|constraint/i.test(msg)) {
          throw new SlotTakenError(court.name, new Date(startUtc + i * slotMs).toISOString());
        }
        throw e;
      }
    }
    return { id: bookingId, ...q, courtId, startUtc, endUtc, slotCount, status, localDate };
  });
}

const ledgerCtx = (ctx, at) => ({
  tenantId: ctx.venue.tenant_id,
  venueId: ctx.venue.id,
  chart: ctx.chart,
  currency: ctx.venue.currency,
  occurredAt: at,
  timezone: ctx.venue.timezone,
  fiscalStartMonth: ctx.region.fiscalYearStartMonth,
  sourceType: 'booking',
});

/** Cobra una sena o el total. Entra como PASIVO, no como ingreso. */
export function takePayment(db, ctx, bookingId, { amountMinor, account = 'CASH', at = Date.now() }) {
  const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
  if (!b) throw new Error(`No existe la reserva ${bookingId}`);
  if (b.status === 'cancelled') throw new Error('La reserva esta cancelada');
  const paid = b.paid_minor + amountMinor;
  const full = paid >= b.gross_minor;

  return tx(db, () => {
    db.prepare('UPDATE bookings SET paid_minor = ?, status = ? WHERE id = ?')
      .run(paid, full ? 'paid' : 'deposit', bookingId);
    post(db, {
      ...ledgerCtx(ctx, at),
      eventType: full ? 'booking.paid_in_full' : 'booking.deposit_paid',
      eventKey: `booking:${bookingId}:pay:${paid}`,
      sourceId: bookingId,
      payload: { payment_account: account, amount: amountMinor, cost_center: b.court_id },
    });
    return { bookingId, paid, status: full ? 'paid' : 'deposit' };
  });
}

/**
 * El turno se jugo. Recien aqui el anticipo se convierte en ingreso, y lo que
 * no estaba cobrado pasa a cuenta corriente del cliente.
 */
export function markPlayed(db, ctx, bookingId, { at = Date.now() } = {}) {
  const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
  if (!b) throw new Error(`No existe la reserva ${bookingId}`);
  if (b.status === 'played') return { bookingId, status: 'played', alreadyPosted: true };
  const advance = Math.min(b.paid_minor, b.gross_minor);
  const onAccount = b.gross_minor - advance;

  return tx(db, () => {
    db.prepare('UPDATE bookings SET status = ? WHERE id = ?').run('played', bookingId);
    post(db, {
      ...ledgerCtx(ctx, at),
      eventType: 'booking.consumed',
      eventKey: `booking:${bookingId}:consumed`,
      sourceId: bookingId,
      payload: {
        advance, on_account: onAccount,
        net: b.net_minor, tax: b.tax_minor,
        cost_center: b.court_id,
      },
    });
    return { bookingId, status: 'played', advance, onAccount };
  });
}

/** No se presento: lo cobrado se transforma en penalidad, no se devuelve. */
export function markNoShow(db, ctx, bookingId, { at = Date.now() } = {}) {
  const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
  if (!b) throw new Error(`No existe la reserva ${bookingId}`);
  const advance = Math.min(b.paid_minor, b.gross_minor);

  return tx(db, () => {
    db.prepare('UPDATE bookings SET status = ? WHERE id = ?').run('no_show', bookingId);
    if (b.customer_id) {
      db.prepare('UPDATE customers SET no_shows = no_shows + 1 WHERE id = ?').run(b.customer_id);
    }
    if (advance > 0) {
      const s = decomposeReceived(money(advance, b.currency), ctx.region);
      post(db, {
        ...ledgerCtx(ctx, at),
        eventType: 'booking.no_show',
        eventKey: `booking:${bookingId}:noshow`,
        sourceId: bookingId,
        payload: { advance, net: s.net.amount, tax: s.tax.amount, cost_center: b.court_id },
      });
    }
    return { bookingId, status: 'no_show', forfeited: advance };
  });
}

/** Cancela y libera los turnos, con reintegro opcional. */
export function cancelBooking(db, ctx, bookingId, { refund = true, account = 'CASH', at = Date.now() } = {}) {
  const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
  if (!b) throw new Error(`No existe la reserva ${bookingId}`);

  return tx(db, () => {
    db.prepare('DELETE FROM booking_slots WHERE booking_id = ?').run(bookingId);
    db.prepare('UPDATE bookings SET status = ? WHERE id = ?').run('cancelled', bookingId);
    if (refund && b.paid_minor > 0) {
      post(db, {
        ...ledgerCtx(ctx, at),
        eventType: 'booking.refunded',
        eventKey: `booking:${bookingId}:refund`,
        sourceId: bookingId,
        payload: { payment_account: account, amount: b.paid_minor, cost_center: b.court_id },
      });
      db.prepare('UPDATE bookings SET paid_minor = 0 WHERE id = ?').run(bookingId);
    }
    return { bookingId, status: 'cancelled', refunded: refund ? b.paid_minor : 0 };
  });
}
