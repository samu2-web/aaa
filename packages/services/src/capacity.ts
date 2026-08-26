import { withOrg, toMinor, type Tx } from '@canchaos/db';
import { money, slotsOfDay, parseISODate, addDays, ISO_DATE, wallOf, type Money } from '@canchaos/core';
import { run } from './tx.ts';
import type { VenueContext } from './context.ts';

/**
 * Capacidad instalada y cuanto de ella se vendio.
 *
 * La hora-cancha es inventario perecedero: no se guarda ni se vende mañana. El
 * unico numero honesto es cuantas horas HABIA para vender, no cuantas se
 * vendieron. De ahi sale el RevPACH: ingreso por hora-cancha DISPONIBLE.
 */
export type CapacityReport = {
  fromDate: string; toDate: string;
  availableHours: number; soldHours: number; idleHours: number; occupancy: number;
  revenue: Money; revpach: Money;
  courts: { id: string; name: string; sport: string; availableHours: number; soldHours: number; occupancy: number; revenue: Money; revpach: Money }[];
};

export async function capacity(ctx: VenueContext, opts: { fromDate: string; toDate: string }, outerTx?: Tx): Promise<CapacityReport> {
  const { fromDate, toDate } = opts;
  const cur = ctx.venue.currency;

  return run(ctx, outerTx, async (tx) => {
    // Solo las canchas hoja: una cancha de futbol 11 y sus dos de futbol 5 son
    // la misma superficie. Contar las tres inflaria la capacidad instalada.
    const all = await tx.court.findMany({ where: { venueId: ctx.venueId, active: true } });
    const hasChildren = new Set(all.filter((c) => c.parentCourtId).map((c) => c.parentCourtId!));
    const courts = all.filter((c) => !hasChildren.has(c.id));

    const perCourt = new Map<string, { name: string; sport: string; availableMinutes: number; soldMinutes: number; revenueMinor: number }>();
    let availableMinutes = 0;

    for (const court of courts) {
      let mins = 0;
      let d = parseISODate(fromDate);
      const end = parseISODate(toDate);
      while (ISO_DATE(d) <= ISO_DATE(end)) {
        mins += slotsOfDay(d, ctx.venue.timezone, {
          open: ctx.venue.openTime, close: ctx.venue.closeTime, slotMinutes: court.slotMinutes,
        }).length * court.slotMinutes;
        d = addDays(d, 1);
      }
      availableMinutes += mins;
      perCourt.set(court.id, { name: court.name, sport: court.sport, availableMinutes: mins, soldMinutes: 0, revenueMinor: 0 });
    }

    const sold = await tx.booking.findMany({
      where: { venueId: ctx.venueId, localDate: { gte: fromDate, lte: toDate }, status: { not: 'CANCELLED' } },
      select: { courtId: true, slotCount: true, netMinor: true, court: { select: { slotMinutes: true } } },
    });

    let soldMinutes = 0, revenue = 0;
    for (const b of sold) {
      const m = b.slotCount * b.court.slotMinutes;
      const net = toMinor(b.netMinor);
      soldMinutes += m; revenue += net;
      const c = perCourt.get(b.courtId);
      if (c) { c.soldMinutes += m; c.revenueMinor += net; }
    }

    const availableHours = availableMinutes / 60;
    const soldHours = soldMinutes / 60;
    return {
      fromDate, toDate, availableHours, soldHours,
      idleHours: availableHours - soldHours,
      occupancy: availableHours ? soldHours / availableHours : 0,
      revenue: money(revenue, cur),
      revpach: money(availableHours ? Math.round(revenue / availableHours) : 0, cur),
      courts: [...perCourt.entries()].map(([id, c]) => ({
        id, name: c.name, sport: c.sport,
        availableHours: c.availableMinutes / 60,
        soldHours: c.soldMinutes / 60,
        occupancy: c.availableMinutes ? c.soldMinutes / c.availableMinutes : 0,
        revenue: money(c.revenueMinor, cur),
        revpach: money(c.availableMinutes ? Math.round(c.revenueMinor / (c.availableMinutes / 60)) : 0, cur),
      })),
    };
  });
}

/** Mapa de calor dia de semana x hora local: donde esta el hueco. */
export async function heatmap(ctx: VenueContext, opts: { fromDate: string; toDate: string }, outerTx?: Tx) {
  return run(ctx, outerTx, async (tx) => {
    const rows = await tx.booking.findMany({
      where: { venueId: ctx.venueId, localDate: { gte: opts.fromDate, lte: opts.toDate }, status: { not: 'CANCELLED' } },
      select: { startUtc: true, slotCount: true, netMinor: true, court: { select: { slotMinutes: true } } },
    });
    const cells: Record<string, { bookings: number; revenueMinor: number }> = {};
    for (const r of rows) {
      const net = toMinor(r.netMinor);
      for (let i = 0; i < r.slotCount; i++) {
        const w = wallOf(Number(r.startUtc) + i * r.court.slotMinutes * 60_000, ctx.venue.timezone);
        const k = `${w.weekday}:${w.h}`;
        cells[k] ??= { bookings: 0, revenueMinor: 0 };
        cells[k].bookings += 1;
        cells[k].revenueMinor += Math.round(net / r.slotCount);
      }
    }
    return { currency: ctx.venue.currency, timezone: ctx.venue.timezone, cells };
  });
}
