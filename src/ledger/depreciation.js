// @ts-check
import { divRound, money } from '../core/money.js';
import { post } from './posting.js';
import { wallToUtc } from '../core/time.js';

/**
 * Depreciacion mensual.
 *
 * Sin esta corrida toda cancha parece rentable, hasta el dia en que hay que
 * cambiar el cesped. El cargo se imputa al centro de costo de la cancha, que es
 * lo unico que permite decidir una inversion con datos y no con intuicion.
 *
 * La vida util no es universal: lo que en un pais se amortiza en ocho anos en
 * otro son diez. Por eso vive en el activo, configurable, y no en el codigo.
 */
export function monthlyCharge(asset) {
  const depreciable = asset.cost_minor - asset.residual_minor;
  if (asset.method === 'declining_balance') {
    const rate = 2_000_000 / asset.life_months; // doble saldo decreciente, en ppm
    const accumulated = Math.round((depreciable * asset.depreciated_months) / asset.life_months);
    const book = asset.cost_minor - accumulated;
    return Math.max(0, Math.min(divRound(book * rate, 1_000_000), book - asset.residual_minor));
  }
  return divRound(depreciable, asset.life_months, 'half-up');
}

/**
 * Corre la depreciacion de un mes. Idempotente por activo y periodo: volver a
 * correrla no duplica el cargo.
 */
export function runMonth(db, ctx, { year, month, at = null }) {
  const occurredAt = at ?? wallToUtc({ y: year, m: month, d: 28, h: 23, mi: 0 }, ctx.venue.timezone);
  const assets = db.prepare(
    'SELECT * FROM assets WHERE tenant_id = ? AND in_service_utc <= ? AND depreciated_months < life_months',
  ).all(ctx.venue.tenant_id, occurredAt);

  const posted = [];
  for (const a of assets) {
    const amount = monthlyCharge(a);
    if (amount <= 0) continue;
    const r = post(db, {
      tenantId: a.tenant_id, venueId: a.venue_id, chart: ctx.chart, currency: a.currency,
      occurredAt, timezone: ctx.venue.timezone, fiscalStartMonth: ctx.region.fiscalYearStartMonth,
      eventType: 'asset.depreciated',
      eventKey: `asset:${a.id}:dep:${year}-${String(month).padStart(2, '0')}`,
      sourceType: 'asset', sourceId: a.id,
      payload: { amount, cost_center: a.cost_center },
    });
    if (r.status === 'posted') {
      db.prepare('UPDATE assets SET depreciated_months = depreciated_months + 1 WHERE id = ?').run(a.id);
      posted.push({ asset: a.name, amount: money(amount, a.currency) });
    }
  }
  return posted;
}

/** Valor contable actual de cada activo. */
export function assetRegister(db, tenantId) {
  return db.prepare('SELECT * FROM assets WHERE tenant_id = ?').all(tenantId).map((a) => {
    const depreciable = a.cost_minor - a.residual_minor;
    const accumulated = Math.min(
      depreciable,
      divRound(depreciable * a.depreciated_months, a.life_months, 'half-up'),
    );
    return {
      id: a.id, name: a.name, costCenter: a.cost_center, accountKey: a.account_key,
      cost: money(a.cost_minor, a.currency),
      accumulated: money(accumulated, a.currency),
      bookValue: money(a.cost_minor - accumulated, a.currency),
      lifeMonths: a.life_months, elapsedMonths: a.depreciated_months,
      method: a.method,
    };
  });
}
