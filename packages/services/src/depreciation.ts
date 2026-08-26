import { withOrg, toMinor, toBig, type Tx } from '@canchaos/db';
import { money, wallToUtc } from '@canchaos/core';
import { monthlyCharge, accumulatedFor } from '@canchaos/ledger';
import { post } from './posting.ts';
import { run } from './tx.ts';
import type { VenueContext } from './context.ts';

/**
 * Corrida mensual de depreciacion.
 *
 * Idempotente por activo y periodo: volver a correrla no duplica el cargo. El
 * gasto se imputa al centro de costo de la cancha, que es lo unico que permite
 * decidir una inversion con datos y no con intuicion.
 */
export async function runMonth(ctx: VenueContext, opts: { year: number; month: number; at?: number }, outerTx?: Tx) {
  const occurredAt = opts.at ?? wallToUtc({ y: opts.year, m: opts.month, d: 28, h: 23 }, ctx.venue.timezone);

  return run(ctx, outerTx, async (tx) => {
    const assets = await tx.asset.findMany({
      where: { inServiceUtc: { lte: toBig(occurredAt) } },
    });

    const posted: { asset: string; amount: ReturnType<typeof money> }[] = [];
    for (const a of assets) {
      const amount = monthlyCharge({
        costMinor: toMinor(a.costMinor), residualMinor: toMinor(a.residualMinor),
        lifeMonths: a.lifeMonths, method: a.method,
        depreciatedMonths: a.depreciatedMonths,
        unitsTotal: a.unitsTotal, unitsUsed: a.unitsUsed,
      });
      if (amount <= 0) continue;

      const r = await post(tx, ctx, {
        eventType: 'asset.depreciated',
        eventKey: `asset:${a.id}:dep:${opts.year}-${String(opts.month).padStart(2, '0')}`,
        sourceType: 'asset', sourceId: a.id, venueId: a.venueId, occurredAt,
        payload: { amount, cost_center: a.costCenterId },
      });
      if (r.status === 'posted') {
        await tx.asset.update({ where: { id: a.id }, data: { depreciatedMonths: { increment: 1 } } });
        posted.push({ asset: a.name, amount: money(amount, a.currency) });
      }
    }
    return posted;
  });
}

/** Valor contable actual de cada activo. */
export async function assetRegister(ctx: VenueContext, outerTx?: Tx) {
  return run(ctx, outerTx, async (tx) => {
    const rows = await tx.asset.findMany();
    return rows.map((a) => {
      const shape = {
        costMinor: toMinor(a.costMinor), residualMinor: toMinor(a.residualMinor),
        lifeMonths: a.lifeMonths, method: a.method,
        depreciatedMonths: a.depreciatedMonths, unitsTotal: a.unitsTotal, unitsUsed: a.unitsUsed,
      };
      const accumulated = accumulatedFor(shape);
      return {
        id: a.id, name: a.name, costCenterId: a.costCenterId, accountKey: a.accountKey,
        cost: money(shape.costMinor, a.currency),
        accumulated: money(accumulated, a.currency),
        bookValue: money(shape.costMinor - accumulated, a.currency),
        lifeMonths: a.lifeMonths, elapsedMonths: a.depreciatedMonths, method: a.method,
      };
    });
  });
}
