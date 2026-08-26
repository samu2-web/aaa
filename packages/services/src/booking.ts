import { randomUUID } from 'node:crypto';
import { withOrg, toBig, toMinor, type Tx } from '@canchaos/db';
import { money, quote, decomposeReceived, wallOf, ISO_DATE, type PriceRuleLike, type Quote } from '@canchaos/core';
import { post } from './posting.ts';
import { run } from './tx.ts';
import type { VenueContext } from './context.ts';

/**
 * La reserva ya estaba tomada.
 *
 * Ahora puede venir de dos rechazos distintos de PostgreSQL, y los dos son
 * legitimos: la clave primaria de booking_slots (la grilla de turnos) o la
 * restriccion de exclusion por rango (lo que la grilla no puede expresar, como
 * un evento de tres horas y cuarto).
 */
export class SlotTakenError extends Error {
  readonly code = 'SLOT_TAKEN';
  /** Cual de los dos guardianes de la base la rechazo. */
  readonly guard: 'slot' | 'range';
  constructor(courtName: string, when: string, guard: 'slot' | 'range') {
    super(`La cancha ${courtName} ya esta reservada en ese turno (${when})`);
    this.name = 'SlotTakenError';
    this.guard = guard;
  }
}

/** Reconoce los dos guardianes de la base y solo esos: cualquier otro error sube. */
function asSlotTaken(e: unknown, courtName: string, when: string): SlotTakenError | null {
  const msg = String((e as { message?: string })?.message ?? '');
  const code = (e as { code?: string })?.code;
  if (code === 'P2002' || /booking_slots_pkey|Unique constraint/i.test(msg)) {
    return new SlotTakenError(courtName, when, 'slot');
  }
  if (/bookings_no_overlap|exclusion constraint/i.test(msg)) {
    return new SlotTakenError(courtName, when, 'range');
  }
  return null;
}

async function priceRulesFor(tx: Tx, courtId: string): Promise<PriceRuleLike[]> {
  const rows = await tx.priceRule.findMany({ where: { courtId } });
  return rows.map((r) => ({
    id: r.id, weekday: r.weekday, startMin: r.startMin, endMin: r.endMin,
    priceMinor: toMinor(r.priceMinor), label: r.label, priority: r.priority,
  }));
}

/**
 * Las canchas relacionadas que un turno ocupa a la vez.
 *
 * Un futbol 11 son dos canchas de futbol 5: alquilar la grande tiene que
 * bloquear las chicas, y alquilar una chica tiene que bloquear la grande. Se
 * resuelve sin logica nueva de solape -- se insertan tambien los turnos de las
 * relacionadas, y la misma clave primaria sigue siendo la garantia.
 */
async function relatedCourtIds(tx: Tx, courtId: string): Promise<string[]> {
  const court = await tx.court.findUnique({
    where: { id: courtId },
    select: { id: true, parentCourtId: true, children: { select: { id: true } } },
  });
  if (!court) return [courtId];
  const ids = new Set<string>([court.id]);
  for (const c of court.children) ids.add(c.id);
  if (court.parentCourtId) {
    ids.add(court.parentCourtId);
    const siblings = await tx.court.findMany({
      where: { parentCourtId: court.parentCourtId }, select: { id: true },
    });
    for (const s of siblings) ids.add(s.id);
  }
  return [...ids];
}

export type CreatedBooking = Quote & {
  id: string; courtId: string; startUtc: number; endUtc: number;
  slotCount: number; status: string; localDate: string;
};

export async function createBooking(ctx: VenueContext, args: {
  courtId: string; customerId?: string | null; startUtc: number; slotCount?: number;
  status?: 'PENDING' | 'DEPOSIT' | 'PAID'; source?: 'FRONT_DESK' | 'ONLINE' | 'RECURRING' | 'TOURNAMENT' | 'BLOCK';
}, outerTx?: Tx): Promise<CreatedBooking> {
  const slotCount = args.slotCount ?? 1;
  return run(ctx, outerTx, async (tx) => {
    const court = await tx.court.findUnique({ where: { id: args.courtId } });
    if (!court) throw new Error(`No existe la cancha ${args.courtId}`);

    const q = quote({
      rules: await priceRulesFor(tx, court.id),
      startUtc: args.startUtc, slotCount, slotMinutes: court.slotMinutes,
      timezone: ctx.venue.timezone, currency: ctx.venue.currency,
      region: ctx.region, courtName: court.name,
    });

    const slotMs = court.slotMinutes * 60_000;
    const endUtc = args.startUtc + slotCount * slotMs;
    const bookingId = randomUUID();
    const localDate = ISO_DATE(wallOf(args.startUtc, ctx.venue.timezone));
    const when = new Date(args.startUtc).toISOString();

    try {
      await tx.booking.create({
        data: {
          id: bookingId, orgId: ctx.orgId, venueId: ctx.venueId, courtId: court.id,
          customerId: args.customerId ?? null,
          startUtc: toBig(args.startUtc), endUtc: toBig(endUtc), localDate, slotCount,
          status: args.status ?? 'PENDING', source: args.source ?? 'FRONT_DESK',
          currency: q.currency,
          netMinor: toBig(q.net.amount), taxMinor: toBig(q.tax.amount), grossMinor: toBig(q.gross.amount),
        },
      });

      const courts = await relatedCourtIds(tx, court.id);
      await tx.bookingSlot.createMany({
        data: courts.flatMap((cid) =>
          Array.from({ length: slotCount }, (_, i) => ({
            courtId: cid, slotStartUtc: toBig(args.startUtc + i * slotMs),
            bookingId, orgId: ctx.orgId,
          }))),
      });
    } catch (e) {
      const taken = asSlotTaken(e, court.name, when);
      if (taken) throw taken;
      throw e;
    }

    return { id: bookingId, ...q, courtId: court.id, startUtc: args.startUtc, endUtc, slotCount, status: args.status ?? 'PENDING', localDate };
  });
}

/** Cobra una seña o el total. Entra como PASIVO, no como ingreso. */
export async function takePayment(ctx: VenueContext, bookingId: string, args: {
  amountMinor: number; accountKey?: string; methodId?: string; at?: number; externalId?: string;
}, outerTx?: Tx) {
  const at = args.at ?? Date.now();
  const accountKey = args.accountKey ?? 'CASH';
  return run(ctx, outerTx, async (tx) => {
    const b = await tx.booking.findUnique({ where: { id: bookingId } });
    if (!b) throw new Error(`No existe la reserva ${bookingId}`);
    if (b.status === 'CANCELLED') throw new Error('La reserva esta cancelada');

    const paid = toMinor(b.paidMinor) + args.amountMinor;
    const full = paid >= toMinor(b.grossMinor);

    await tx.booking.update({
      where: { id: bookingId },
      data: { paidMinor: toBig(paid), status: full ? 'PAID' : 'DEPOSIT' },
    });
    await tx.payment.create({
      data: {
        id: randomUUID(), orgId: ctx.orgId, bookingId, customerId: b.customerId,
        methodId: args.methodId ?? 'cash', accountKey,
        amountMinor: toBig(args.amountMinor), currency: b.currency,
        externalId: args.externalId ?? null,
      },
    });
    await post(tx, ctx, {
      eventType: full ? 'booking.paid_in_full' : 'booking.deposit_paid',
      eventKey: `booking:${bookingId}:pay:${paid}`,
      sourceType: 'booking', sourceId: bookingId, occurredAt: at,
      payload: { payment_account: accountKey, amount: args.amountMinor, cost_center: b.courtId },
    });
    return { bookingId, paid, status: full ? 'PAID' : 'DEPOSIT' };
  });
}

/**
 * El turno se jugo.
 *
 * Recien aqui el anticipo deja de ser deuda y se convierte en ingreso; lo que no
 * estaba cobrado pasa a la cuenta corriente del cliente.
 */
export async function markPlayed(ctx: VenueContext, bookingId: string, { at = Date.now() } = {}, outerTx?: Tx) {
  return run(ctx, outerTx, async (tx) => {
    const b = await tx.booking.findUnique({ where: { id: bookingId } });
    if (!b) throw new Error(`No existe la reserva ${bookingId}`);
    if (b.status === 'PLAYED') return { bookingId, status: 'PLAYED', alreadyPosted: true };

    const gross = toMinor(b.grossMinor);
    const advance = Math.min(toMinor(b.paidMinor), gross);
    const onAccount = gross - advance;

    await tx.booking.update({ where: { id: bookingId }, data: { status: 'PLAYED' } });
    await post(tx, ctx, {
      eventType: 'booking.consumed',
      eventKey: `booking:${bookingId}:consumed`,
      sourceType: 'booking', sourceId: bookingId, occurredAt: at,
      payload: {
        advance, on_account: onAccount,
        net: toMinor(b.netMinor), tax: toMinor(b.taxMinor),
        cost_center: b.courtId,
      },
    });
    return { bookingId, status: 'PLAYED', advance, onAccount };
  });
}

/** No se presento: lo cobrado se transforma en penalidad, no se devuelve. */
export async function markNoShow(ctx: VenueContext, bookingId: string, { at = Date.now() } = {}, outerTx?: Tx) {
  return run(ctx, outerTx, async (tx) => {
    const b = await tx.booking.findUnique({ where: { id: bookingId } });
    if (!b) throw new Error(`No existe la reserva ${bookingId}`);
    const advance = Math.min(toMinor(b.paidMinor), toMinor(b.grossMinor));

    await tx.booking.update({ where: { id: bookingId }, data: { status: 'NO_SHOW' } });
    if (b.customerId) {
      await tx.customer.update({ where: { id: b.customerId }, data: { noShowCount: { increment: 1 } } });
    }
    if (advance > 0) {
      const s = decomposeReceived(money(advance, b.currency), ctx.region);
      await post(tx, ctx, {
        eventType: 'booking.no_show',
        eventKey: `booking:${bookingId}:noshow`,
        sourceType: 'booking', sourceId: bookingId, occurredAt: at,
        payload: { advance, net: s.net.amount, tax: s.tax.amount, cost_center: b.courtId },
      });
    }
    return { bookingId, status: 'NO_SHOW', forfeited: advance };
  });
}

/** Cancela y libera los turnos, con reintegro opcional. */
export async function cancelBooking(ctx: VenueContext, bookingId: string, opts: {
  refund?: boolean; accountKey?: string; at?: number;
} = {}, outerTx?: Tx) {
  const { refund = true, accountKey = 'CASH', at = Date.now() } = opts;
  return run(ctx, outerTx, async (tx) => {
    const b = await tx.booking.findUnique({ where: { id: bookingId } });
    if (!b) throw new Error(`No existe la reserva ${bookingId}`);
    const paid = toMinor(b.paidMinor);

    await tx.bookingSlot.deleteMany({ where: { bookingId } });
    await tx.booking.update({
      where: { id: bookingId },
      data: { status: 'CANCELLED', paidMinor: refund ? toBig(0) : b.paidMinor },
    });
    if (refund && paid > 0) {
      await post(tx, ctx, {
        eventType: 'booking.refunded',
        eventKey: `booking:${bookingId}:refund`,
        sourceType: 'booking', sourceId: bookingId, occurredAt: at,
        payload: { payment_account: accountKey, amount: paid, cost_center: b.courtId },
      });
    }
    return { bookingId, status: 'CANCELLED', refunded: refund ? paid : 0 };
  });
}
